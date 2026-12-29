"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type LiveVoiceState =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "error";

export interface LiveCaption {
  id: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
}

interface LiveTokenResponse {
  token: string;
  wsUrl: string;
  model: string;
  systemInstruction?: string;
  error?: string;
}

const INPUT_SAMPLE_RATE = 16_000;
const OUTPUT_SAMPLE_RATE = 24_000;
const CHUNK_TARGET_SAMPLES = 512; // ~32ms at 16 kHz (inside 20–40ms target)
const IDLE_TIMEOUT_MS = 120_000;

const WORKLET_PROCESSOR_CODE = `
class AuraPcmCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const copy = new Float32Array(input[0].length);
      copy.set(input[0]);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor("aura-pcm-capture", AuraPcmCaptureProcessor);
`;

function dispatchLiveState(state: LiveVoiceState) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("aura:live-state", { detail: { state } }));
}

function downsampleToInt16Pcm(input: Float32Array, inputRate: number): Int16Array {
  if (inputRate === INPUT_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / INPUT_SAMPLE_RATE;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(
      input.length,
      Math.round((offsetResult + 1) * ratio),
    );
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += input[i] ?? 0;
      count += 1;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

function parseSampleRateFromMime(mimeType?: string): number {
  if (!mimeType) return OUTPUT_SAMPLE_RATE;
  const m = /rate=(\d+)/i.exec(mimeType);
  const parsed = m ? Number(m[1]) : NaN;
  return Number.isFinite(parsed) && parsed >= 8000 ? parsed : OUTPUT_SAMPLE_RATE;
}

function getFriendlyMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return "Microphone permission denied. Allow mic access in your browser or phone settings.";
    }
    if (err.name === "NotFoundError") {
      return "No microphone found on this device.";
    }
    if (err.name === "NotReadableError") {
      return "Microphone is busy in another app.";
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "Could not start Live Voice. Please try again.";
}

interface BidiServerMessage {
  setupComplete?: Record<string, unknown>;
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  };
}

export function useGeminiLiveVoice() {
  const [state, setState] = useState<LiveVoiceState>("idle");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captions, setCaptions] = useState<LiveCaption[]>([]);
  const [open, setOpen] = useState(false);

  const stateRef = useRef<LiveVoiceState>("idle");
  const mutedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pcmQueueRef = useRef<number[]>([]);
  const captionSeqRef = useRef(0);

  const setLiveState = useCallback((next: LiveVoiceState) => {
    stateRef.current = next;
    setState(next);
    dispatchLiveState(next);
  }, []);

  const flushPlayback = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextPlayTimeRef.current = 0;
    }
  }, []);

  const teardown = useCallback(
    (nextState: LiveVoiceState = "idle") => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }

      if (wsRef.current) {
        try {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onerror = null;
          wsRef.current.onclose = null;
          if (
            wsRef.current.readyState === WebSocket.OPEN ||
            wsRef.current.readyState === WebSocket.CONNECTING
          ) {
            wsRef.current.close(1000, "Call ended");
          }
        } catch {
          // Ignore close errors.
        }
        wsRef.current = null;
      }

      flushPlayback();

      try {
        workletNodeRef.current?.disconnect();
      } catch {
        // Ignore.
      }
      workletNodeRef.current = null;

      try {
        scriptNodeRef.current?.disconnect();
      } catch {
        // Ignore.
      }
      scriptNodeRef.current = null;

      if (workletUrlRef.current) {
        URL.revokeObjectURL(workletUrlRef.current);
        workletUrlRef.current = null;
      }

      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }

      if (inputCtxRef.current) {
        void inputCtxRef.current.close().catch(() => undefined);
        inputCtxRef.current = null;
      }

      if (outputCtxRef.current) {
        void outputCtxRef.current.close().catch(() => undefined);
        outputCtxRef.current = null;
      }

      pcmQueueRef.current = [];
      setLiveState(nextState);
    },
    [flushPlayback, setLiveState],
  );

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      setError("Live Voice closed after 2 minutes of inactivity.");
      teardown("error");
    }, IDLE_TIMEOUT_MS);
  }, [teardown]);

  const appendCaption = useCallback((role: "user" | "assistant", text: string, final = false) => {
    const clean = text.trim();
    if (!clean) return;
    setCaptions((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && !last.final) {
        return [
          ...prev.slice(0, -1),
          {
            ...last,
            text: last.text ? `${last.text} ${clean}`.replace(/\s+/g, " ") : clean,
            final,
          },
        ];
      }
      captionSeqRef.current += 1;
      const next: LiveCaption = {
        id: `cap-${captionSeqRef.current}`,
        role,
        text: clean,
        final,
      };
      return [...prev.slice(-19), next];
    });
  }, []);

  const finalizeCaptions = useCallback(() => {
    setCaptions((prev) => prev.map((c) => (c.final ? c : { ...c, final: true })));
  }, []);

  const scheduleAudioChunk = useCallback(
    (base64Pcm: string, mimeType?: string) => {
      const ctx = outputCtxRef.current;
      if (!ctx) return;

      const floatData = base64ToFloat32Pcm(base64Pcm);
      if (floatData.length === 0) return;

      const sampleRate = parseSampleRateFromMime(mimeType);
      const buffer = ctx.createBuffer(1, floatData.length, sampleRate);
      buffer.getChannelData(0).set(floatData);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.015, nextPlayTimeRef.current);
      nextPlayTimeRef.current = startAt + buffer.duration;

      activeSourcesRef.current.add(source);
      setLiveState("speaking");
      resetIdleTimer();

      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (
          activeSourcesRef.current.size === 0 &&
          stateRef.current === "speaking" &&
          wsRef.current?.readyState === WebSocket.OPEN
        ) {
          setLiveState("listening");
        }
      };

      source.start(startAt);
    },
    [resetIdleTimer, setLiveState],
  );

  const sendPcmFrames = useCallback((floatChunk: Float32Array, inputRate: number) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || mutedRef.current) return;

    const pcm = downsampleToInt16Pcm(floatChunk, inputRate);
    const queue = pcmQueueRef.current;
    for (let i = 0; i < pcm.length; i += 1) {
      queue.push(pcm[i]!);
    }

    while (queue.length >= CHUNK_TARGET_SAMPLES) {
      const slice = queue.splice(0, CHUNK_TARGET_SAMPLES);
      const chunk = Int16Array.from(slice);
      const data = int16ToBase64(chunk);
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: "audio/pcm;rate=16000",
              data,
            },
          },
        }),
      );
    }
  }, []);

  const startCall = useCallback(async () => {
    if (typeof window === "undefined") return;
    setOpen(true);
    setError(null);
    setCaptions([]);
    setMuted(false);
    mutedRef.current = false;
    setLiveState("connecting");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Audio recording is not supported on this device or browser.");
      }

      // Create & resume AudioContexts inside user-gesture flow for mobile / Capacitor APK.
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        throw new Error("Web Audio is unavailable on this browser.");
      }

      const inputCtx = new AudioCtx();
      const outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      await Promise.all([
        inputCtx.resume().catch(() => undefined),
        outputCtx.resume().catch(() => undefined),
      ]);

      const [micStream, tokenRes] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        }),
        fetch("/api/ai/live-token", { method: "POST" }),
      ]);

      streamRef.current = micStream;

      const tokenJson = (await tokenRes.json().catch(() => ({}))) as Partial<LiveTokenResponse>;
      if (!tokenRes.ok || !tokenJson.wsUrl || !tokenJson.model) {
        throw new Error(
          tokenJson.error ||
            "Live Voice is temporarily unavailable. Try the Push-to-Talk mic instead.",
        );
      }

      const ws = new WebSocket(tokenJson.wsUrl);
      wsRef.current = ws;

      const wireMicCapture = async () => {
        const source = inputCtx.createMediaStreamSource(micStream);
        // Prefer AudioWorklet; fall back cleanly to ScriptProcessorNode on older WebViews.
        if (inputCtx.audioWorklet) {
          try {
            const blob = new Blob([WORKLET_PROCESSOR_CODE], {
              type: "application/javascript",
            });
            const url = URL.createObjectURL(blob);
            workletUrlRef.current = url;
            await inputCtx.audioWorklet.addModule(url);
            const node = new AudioWorkletNode(inputCtx, "aura-pcm-capture");
            workletNodeRef.current = node;
            node.port.onmessage = (event: MessageEvent<Float32Array>) => {
              if (event.data) sendPcmFrames(event.data, inputCtx.sampleRate);
            };
            source.connect(node);
            return;
          } catch {
            // Fall through to ScriptProcessor fallback.
          }
        }
        const processor = inputCtx.createScriptProcessor(1024, 1, 1);
        scriptNodeRef.current = processor;
        processor.onaudioprocess = (event: AudioProcessingEvent) => {
          const data = event.inputBuffer.getChannelData(0);
          sendPcmFrames(data, inputCtx.sampleRate);
        };
        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onopen = () => {
        resetIdleTimer();
        ws.send(
          JSON.stringify({
            setup: {
              model: tokenJson.model,
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: "Aoede",
                    },
                  },
                },
              },
              systemInstruction: {
                parts: [
                  {
                    text:
                      tokenJson.systemInstruction ||
                      "You are Aura, Sambhav's personal AI companion. Keep replies warm, concise, and natural.",
                  },
                ],
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
            },
          }),
        );
      };

      ws.onmessage = async (event: MessageEvent) => {
        resetIdleTimer();
        let textPayload = "";
        if (typeof event.data === "string") {
          textPayload = event.data;
        } else if (event.data instanceof Blob) {
          textPayload = await event.data.text();
        }
        if (!textPayload) return;

        let msg: BidiServerMessage;
        try {
          msg = JSON.parse(textPayload) as BidiServerMessage;
        } catch {
          return;
        }

        if (msg.setupComplete) {
          setLiveState("listening");
          await wireMicCapture();
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          flushPlayback();
          finalizeCaptions();
          setLiveState("listening");
          return;
        }

        if (sc.inputTranscription?.text) {
          appendCaption("user", sc.inputTranscription.text, false);
        }

        if (sc.outputTranscription?.text) {
          appendCaption("assistant", sc.outputTranscription.text, false);
        }

        const parts = sc.modelTurn?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            scheduleAudioChunk(part.inlineData.data, part.inlineData.mimeType);
          } else if (part.text) {
            appendCaption("assistant", part.text, false);
          }
        }

        if (sc.turnComplete) {
          finalizeCaptions();
          if (activeSourcesRef.current.size === 0) {
            setLiveState("listening");
          }
        }
      };

      ws.onerror = () => {
        setError("Live Voice connection interrupted. Please try again.");
        teardown("error");
      };

      ws.onclose = (ev) => {
        if (stateRef.current !== "idle" && stateRef.current !== "error") {
          if (ev.code !== 1000) {
            setError("Live Voice session ended unexpectedly.");
            teardown("error");
          } else {
            teardown("idle");
          }
        }
      };
    } catch (err) {
      setError(getFriendlyMicError(err));
      teardown("error");
    }
  }, [
    appendCaption,
    finalizeCaptions,
    flushPlayback,
    resetIdleTimer,
    scheduleAudioChunk,
    sendPcmFrames,
    setLiveState,
    teardown,
  ]);

  const endCall = useCallback(() => {
    setError(null);
    setOpen(false);
    teardown("idle");
  }, [teardown]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      teardown("idle");
    };
  }, [teardown]);

  return {
    open,
    state,
    muted,
    error,
    captions,
    startCall,
    endCall,
    toggleMute,
  };
}
