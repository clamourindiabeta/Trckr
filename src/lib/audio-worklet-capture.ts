"use client";

const WORKLET_URL = "/audio/aura-pcm-worklet.js";
const WORKLET_NAME = "aura-pcm-processor";

export interface PcmCaptureHandle {
  disconnect: () => void;
  mode: "worklet" | "script-processor";
}

/**
 * Attaches an off-main-thread `AudioWorkletNode` to `sourceNode` to deliver
 * 1024-sample mono `Float32Array` PCM frames without triggering `ScriptProcessorNode`
 * deprecation warnings. Falls back cleanly to `ScriptProcessorNode` only if `AudioWorklet`
 * is unavailable or fails to load.
 */
export async function attachPcmCaptureNode(
  audioCtx: AudioContext,
  sourceNode: AudioNode,
  onFrame: (samples: Float32Array) => void,
  isCancelled?: () => boolean,
): Promise<PcmCaptureHandle> {
  if (audioCtx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
    try {
      await audioCtx.audioWorklet.addModule(WORKLET_URL);
      if (isCancelled?.()) {
        return { disconnect: () => undefined, mode: "worklet" };
      }
      const workletNode = new AudioWorkletNode(audioCtx, WORKLET_NAME);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      workletNode.port.onmessage = (ev) => {
        if (isCancelled?.()) return;
        const data = ev.data;
        if (data instanceof Float32Array) {
          onFrame(data);
        }
      };

      sourceNode.connect(workletNode);
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      return {
        mode: "worklet",
        disconnect: () => {
          try {
            workletNode.port.onmessage = null;
            workletNode.disconnect();
            silentGain.disconnect();
          } catch {
            // Ignore cleanup errors.
          }
        },
      };
    } catch {
      // Fall through cleanly to ScriptProcessorNode fallback.
    }
  }

  const processor = audioCtx.createScriptProcessor(1024, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  processor.onaudioprocess = (ev) => {
    if (isCancelled?.()) return;
    onFrame(ev.inputBuffer.getChannelData(0));
  };

  sourceNode.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  return {
    mode: "script-processor",
    disconnect: () => {
      try {
        processor.onaudioprocess = null;
        processor.disconnect();
        silentGain.disconnect();
      } catch {
        // Ignore cleanup errors.
      }
    },
  };
}
