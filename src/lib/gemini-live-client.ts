"use client";

import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AURA_LIVE_FUNCTION_DECLARATIONS,
  buildLiveSystemInstruction,
  normalizeLiveRoute,
} from "@/lib/ai/live-tools";
import { resolveApiUrl } from "@/lib/api-url";
import {
  checkMicrophonePermission,
  isSecureMicContext,
  MIC_BLOCKED_NATIVE_MESSAGE,
  MIC_BLOCKED_WEB_MESSAGE,
  MIC_INSECURE_CONTEXT_MESSAGE,
  readAuraLiveEnabled,
} from "@/lib/microphone";
import {
  isValidGeminiLiveVoice,
  readVoiceSettingsLocal,
  speakWithSelectedVoice,
  type GeminiLiveVoiceName,
} from "@/lib/voice-settings";

declare global {
  interface Window {
    AuraNative?: {
      openAppSettings?: () => void;
      checkMicPermission?: () => string;
    };
  }
}

export function isInstalledAppContext(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      Capacitor.isNativePlatform() ||
      window.matchMedia("(display-mode: standalone)").matches
    );
  } catch {
    return Capacitor.isNativePlatform();
  }
}

export function canOpenNativeAppSettings(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.AuraNative?.openAppSettings === "function"
  );
}

export function openNativeAppSettings(): void {
  try {
    window.AuraNative?.openAppSettings?.();
  } catch {
    // Ignore if bridge unavailable.
  }
}

export type LiveVoiceState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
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
  voiceName?: string;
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

function isPermissionDeniedError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")
  );
}

function getFriendlyMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return isInstalledAppContext()
        ? MIC_BLOCKED_NATIVE_MESSAGE
        : MIC_BLOCKED_WEB_MESSAGE;
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "No microphone found on this device.";
    }
    if (err.name === "NotReadableError" || err.name === "TrackStartError") {
      return "Microphone is busy in another app. Close other audio apps and try again.";
    }
    if (err.name === "SecurityError") {
      return MIC_INSECURE_CONTEXT_MESSAGE;
    }
    if (
      err.name === "OverconstrainedError" ||
      err.name === "ConstraintNotSatisfiedError"
    ) {
      return "Microphone settings aren't supported on this device.";
    }
    if (err.name === "AbortError") {
      return "Microphone request was interrupted. Tap Try again to retry.";
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "Could not start Live Voice. Please try again.";
}

interface LiveToolFunctionCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
}

interface BidiServerMessage {
  setupComplete?: Record<string, unknown>;
  toolCall?: {
    functionCalls?: LiveToolFunctionCall[];
  };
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

export interface LiveToolActionEvent {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  action: string;
  item?: Record<string, unknown>;
  message?: string;
  mutated?: boolean;
  chip?: { celebrate?: boolean; module?: string; href?: string; label?: string };
}

export interface UseGeminiLiveVoiceOptions {
  onNavigate?: (path: string) => void;
  onToast?: (message: string, tone?: "success" | "neutral" | "error") => void;
  onActionPerformed?: (event: LiveToolActionEvent) => void;
  onEndCall?: () => void;
}

export interface StartLiveCallOptions {
  greetingText?: string;
}

export function useGeminiLiveVoice(hookOptions: UseGeminiLiveVoiceOptions = {}) {
  const onNavigateRef = useRef(hookOptions.onNavigate);
  const onToastRef = useRef(hookOptions.onToast);
  const onActionPerformedRef = useRef(hookOptions.onActionPerformed);
  const onEndCallRef = useRef(hookOptions.onEndCall);
  useEffect(() => {
    onNavigateRef.current = hookOptions.onNavigate;
    onToastRef.current = hookOptions.onToast;
    onActionPerformedRef.current = hookOptions.onActionPerformed;
    onEndCallRef.current = hookOptions.onEndCall;
  }, [
    hookOptions.onNavigate,
    hookOptions.onToast,
    hookOptions.onActionPerformed,
    hookOptions.onEndCall,
  ]);
  const [state, setState] = useState<LiveVoiceState>("idle");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [captions, setCaptions] = useState<LiveCaption[]>([]);
  const [open, setOpen] = useState(false);

  const stateRef = useRef<LiveVoiceState>("idle");
  const mutedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const workletGainRef = useRef<GainNode | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const callSeqRef = useRef(0);
  const pcmQueueRef = useRef<number[]>([]);
  const captionSeqRef = useRef(0);
  const lastLevelUpdateRef = useRef(0);
  const receivedAudioInTurnRef = useRef(false);
  const assistantTextInTurnRef = useRef("");
  const greetedRef = useRef(false);
  const customGreetingRef = useRef<string | null>(null);
  const pendingEndCallRef = useRef(false);
  const endCallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors.
      }
    }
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
      if (endCallTimerRef.current) {
        clearTimeout(endCallTimerRef.current);
        endCallTimerRef.current = null;
      }
      pendingEndCallRef.current = false;

      try {
        fetchAbortRef.current?.abort();
      } catch {
        // Ignore abort errors.
      }
      fetchAbortRef.current = null;

      try {
        const ws = wsRef.current;
        if (ws) {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          if (
            ws.readyState === WebSocket.OPEN ||
            ws.readyState === WebSocket.CONNECTING
          ) {
            ws.close(1000, "Call ended");
          }
        }
      } catch {
        // Ignore close errors.
      }
      wsRef.current = null;

      try {
        flushPlayback();
      } catch {
        // Ignore playback flush errors.
      }

      try {
        workletNodeRef.current?.disconnect();
      } catch {
        // Ignore.
      }
      workletNodeRef.current = null;

      try {
        workletGainRef.current?.disconnect();
      } catch {
        // Ignore.
      }
      workletGainRef.current = null;

      try {
        scriptNodeRef.current?.disconnect();
      } catch {
        // Ignore.
      }
      scriptNodeRef.current = null;

      if (workletUrlRef.current) {
        try {
          URL.revokeObjectURL(workletUrlRef.current);
        } catch {
          // Ignore.
        }
        workletUrlRef.current = null;
      }

      try {
        streamRef.current?.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore per-track stop errors.
          }
        });
      } catch {
        // Ignore missing/denied stream errors.
      }
      streamRef.current = null;

      try {
        void inputCtxRef.current?.close()?.catch?.(() => undefined);
      } catch {
        // Ignore AudioContext close errors.
      }
      inputCtxRef.current = null;

      try {
        void outputCtxRef.current?.close()?.catch?.(() => undefined);
      } catch {
        // Ignore AudioContext close errors.
      }
      outputCtxRef.current = null;

      pcmQueueRef.current = [];
      nextPlayTimeRef.current = 0;
      receivedAudioInTurnRef.current = false;
      assistantTextInTurnRef.current = "";
      greetedRef.current = false;
      setMicLevel(0);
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

  const finishPendingEndCall = useCallback(() => {
    if (!pendingEndCallRef.current) return;
    pendingEndCallRef.current = false;
    if (endCallTimerRef.current) {
      clearTimeout(endCallTimerRef.current);
      endCallTimerRef.current = null;
    }
    if (onEndCallRef.current) {
      onEndCallRef.current();
    } else {
      callSeqRef.current += 1;
      setOpen(false);
      setError(null);
      setPermissionDenied(false);
      setMuted(false);
      mutedRef.current = false;
      stateRef.current = "idle";
      setState("idle");
      dispatchLiveState("idle");
      try {
        teardown("idle");
      } catch {
        setLiveState("idle");
      }
    }
  }, [setLiveState, teardown]);

  const scheduleAudioChunk = useCallback(
    async (base64Pcm: string, mimeType?: string) => {
      const ctx = outputCtxRef.current;
      if (!ctx) return;

      // Ensure playback AudioContext is running before scheduling any incoming PCM buffer.
      if (ctx.state === "suspended") {
        try {
          await ctx.resume();
        } catch (err) {
          console.warn("[AuraLive] AudioContext resume failed:", err);
        }
      }

      const floatData = base64ToFloat32Pcm(base64Pcm);
      if (floatData.length === 0) return;

      receivedAudioInTurnRef.current = true;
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
        if (activeSourcesRef.current.size === 0) {
          if (pendingEndCallRef.current) {
            // Brief natural beat after goodbye audio completes before hanging up.
            if (endCallTimerRef.current) clearTimeout(endCallTimerRef.current);
            endCallTimerRef.current = setTimeout(finishPendingEndCall, 350);
            return;
          }
          if (
            stateRef.current === "speaking" &&
            wsRef.current?.readyState === WebSocket.OPEN
          ) {
            // Immediately return to listening so mic frames flow freely after Aura finishes speaking.
            setLiveState("listening");
          }
        }
      };

      source.start(startAt);
    },
    [finishPendingEndCall, resetIdleTimer, setLiveState],
  );

  const speakFallbackText = useCallback(
    (text: string) => {
      const activeVoice = readVoiceSettingsLocal().voiceName;
      setLiveState("speaking");
      const started = speakWithSelectedVoice(text, activeVoice, {
        onEnd: () => {
          if (
            stateRef.current === "speaking" &&
            wsRef.current?.readyState === WebSocket.OPEN
          ) {
            setLiveState("listening");
          }
        },
        onError: () => {
          if (stateRef.current === "speaking") {
            setLiveState("listening");
          }
        },
      });
      if (!started) {
        setLiveState("listening");
      }
    },
    [setLiveState],
  );

  const sendPcmFrames = useCallback((floatChunk: Float32Array, inputRate: number) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    // Compute smoothed live mic level (RMS) for the modal audio meter.
    let sumSq = 0;
    for (let i = 0; i < floatChunk.length; i += 1) {
      const s = floatChunk[i] ?? 0;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, floatChunk.length));
    const level = mutedRef.current ? 0 : Math.min(1, rms * 6.5);
    const nowMs = Date.now();
    if (nowMs - lastLevelUpdateRef.current >= 75) {
      lastLevelUpdateRef.current = nowMs;
      setMicLevel(level);
    }

    if (mutedRef.current) return;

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

  const startCall = useCallback(
    async (
      preAcquiredStream?: MediaStream,
      preAcquiredError?: unknown,
      callOptions?: StartLiveCallOptions,
    ) => {
    if (typeof window === "undefined") return;
    customGreetingRef.current = callOptions?.greetingText?.trim() || null;
    const stopStream = (s?: MediaStream | null) => {
      try {
        s?.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore per-track stop errors.
          }
        });
      } catch {
        // Ignore missing/stopped streams.
      }
    };

    // Cleanly tear down any previous/failed attempt before starting a retry.
    callSeqRef.current += 1;
    const mySeq = callSeqRef.current;
    try {
      teardown("connecting");
    } catch {
      // Safe fallback; keep proceeding with fresh session.
    }

    const abortController = new AbortController();
    fetchAbortRef.current = abortController;

    setOpen(true);
    setError(null);
    setPermissionDenied(false);
    setCaptions([]);
    setMuted(false);
    mutedRef.current = false;
    setMicLevel(0);
    setLiveState("connecting");

    if (!readAuraLiveEnabled()) {
      stopStream(preAcquiredStream);
      setError("Aura Live Voice is turned off in Settings. Enable it under Settings → Permissions → Microphone & Voice.");
      setLiveState("error");
      return;
    }

    if (!isSecureMicContext()) {
      stopStream(preAcquiredStream);
      setError(MIC_INSECURE_CONTEXT_MESSAGE);
      setLiveState("error");
      return;
    }

    // Create & unlock AudioContexts SYNCHRONOUSLY inside the user click gesture (BEFORE any await)
    // so Chrome/Safari autoplay policies never leave playback suspended or silent.
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      stopStream(preAcquiredStream);
      setError("Web Audio is unavailable on this browser.");
      setLiveState("error");
      return;
    }

    const inputCtx = new AudioCtx();
    const outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;
    nextPlayTimeRef.current = 0;
    void inputCtx.resume().catch(() => undefined);
    void outputCtx.resume().catch(() => undefined);

    try {
      if (!preAcquiredStream && !navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          !isSecureMicContext()
            ? MIC_INSECURE_CONTEXT_MESSAGE
            : "Audio recording is not supported on this device or browser.",
        );
      }

      let micStream: MediaStream;
      if (preAcquiredError !== undefined) {
        const permState = await checkMicrophonePermission().catch(() => "prompt" as const);
        if (permState === "denied" || isPermissionDeniedError(preAcquiredError)) {
          setPermissionDenied(true);
          setError(
            isInstalledAppContext()
              ? MIC_BLOCKED_NATIVE_MESSAGE
              : MIC_BLOCKED_WEB_MESSAGE,
          );
          teardown("error");
          return;
        }
        throw preAcquiredError;
      } else if (preAcquiredStream) {
        // Caller already triggered getUserMedia inside the click gesture — reuse without re-prompting.
        micStream = preAcquiredStream;
      } else {
        // Check permission state in parallel while invoking getUserMedia IMMEDIATELY inside the
        // user click gesture (zero prior awaits) so the native "Allow microphone?" popup fires
        // whenever state is "prompt", and "granted" connects with zero friction.
        const permPromise = checkMicrophonePermission().catch(() => "prompt" as const);
        const streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });

        try {
          micStream = await streamPromise;
        } catch (micErr) {
          const permState = await permPromise;
          if (permState === "denied" || isPermissionDeniedError(micErr)) {
            setPermissionDenied(true);
            setError(
              isInstalledAppContext()
                ? MIC_BLOCKED_NATIVE_MESSAGE
                : MIC_BLOCKED_WEB_MESSAGE,
            );
            teardown("error");
            return;
          }
          throw micErr;
        }
      }

      // If the user closed/cancelled while the mic prompt was open, stop tracks immediately.
      if (mySeq !== callSeqRef.current) {
        stopStream(micStream);
        return;
      }

      streamRef.current = micStream;

      // Ensure both AudioContexts remain active once permission resolves.
      if (inputCtx.state === "suspended") {
        await inputCtx.resume().catch(() => undefined);
      }
      if (outputCtx.state === "suspended") {
        await outputCtx.resume().catch(() => undefined);
      }

      const preferredVoice: GeminiLiveVoiceName = readVoiceSettingsLocal().voiceName;
      const tokenRes = await fetch(resolveApiUrl("/api/ai/live-token"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voiceName: preferredVoice }),
        signal: abortController.signal,
      });

      if (mySeq !== callSeqRef.current) return;

      const tokenJson = (await tokenRes.json().catch(() => ({}))) as Partial<LiveTokenResponse>;
      if (!tokenRes.ok || !tokenJson.wsUrl || !tokenJson.model) {
        throw new Error(
          tokenJson.error ||
            "Live Voice is temporarily unavailable. Try the Push-to-Talk mic instead.",
        );
      }
      const activeVoiceName: GeminiLiveVoiceName = isValidGeminiLiveVoice(tokenJson.voiceName)
        ? tokenJson.voiceName
        : preferredVoice;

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
            // Route through a zero-gain sink so Chromium/WebKit keeps pulling audio frames with zero echo.
            const silentSink = inputCtx.createGain();
            silentSink.gain.value = 0;
            workletGainRef.current = silentSink;
            node.port.onmessage = (event: MessageEvent<Float32Array>) => {
              if (event.data) sendPcmFrames(event.data, inputCtx.sampleRate);
            };
            source.connect(node);
            node.connect(silentSink);
            silentSink.connect(inputCtx.destination);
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
                      voiceName: activeVoiceName,
                    },
                  },
                },
              },
              systemInstruction: {
                parts: [
                  {
                    text:
                      tokenJson.systemInstruction ||
                      buildLiveSystemInstruction(),
                  },
                ],
              },
              tools: [{ functionDeclarations: AURA_LIVE_FUNCTION_DECLARATIONS }],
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

          // Auto-greet out loud immediately once the session opens (1 short sentence matching active language).
          if (!greetedRef.current && ws.readyState === WebSocket.OPEN) {
            greetedRef.current = true;
            let greetingPrompt = customGreetingRef.current
              ? `Greet the user warmly out loud with this exact short phrase: "${customGreetingRef.current}"`
              : 'Greet the user warmly out loud in one short natural sentence: "Hey Sambhav, how can I help you today?"';
            if (!customGreetingRef.current) {
              try {
                const activeLang = window.localStorage.getItem("aura-chat-lang");
                if (activeLang === "hi") {
                  greetingPrompt =
                    'Greet the user warmly out loud in one short Hindi sentence: "नमस्ते संभव, आज मैं आपकी क्या मदद कर सकता हूँ?"';
                } else if (activeLang === "hinglish") {
                  greetingPrompt =
                    'Greet the user warmly out loud in one short Hinglish sentence: "Hey Sambhav, aaj main aapki kya help kar sakta hoon?"';
                }
              } catch {
                // Default to English greeting.
              }
            }
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [
                    {
                      role: "user",
                      parts: [{ text: greetingPrompt }],
                    },
                  ],
                  turnComplete: true,
                },
              }),
            );
          }
          return;
        }

        // Execute Gemini Live function calls and reply with toolResponse so Aura confirms verbally.
        if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
          setLiveState("thinking");
          const functionResponses: Array<{
            id?: string;
            name: string;
            response: Record<string, unknown>;
          }> = [];

          for (const fc of msg.toolCall.functionCalls) {
            const fnName = fc.name?.trim() || "";
            const fnArgs = fc.args ?? {};
            if (!fnName) continue;

            if (fnName === "end_call") {
              pendingEndCallRef.current = true;
              onToastRef.current?.("Ending call…", "neutral");
              functionResponses.push({
                ...(fc.id ? { id: fc.id } : {}),
                name: fnName,
                response: { ok: true, ending: true },
              });
              // Safety timeout so call always closes even if no extra goodbye audio follows.
              if (endCallTimerRef.current) clearTimeout(endCallTimerRef.current);
              const waitMs = activeSourcesRef.current.size > 0 ? 4500 : 1400;
              endCallTimerRef.current = setTimeout(finishPendingEndCall, waitMs);
              continue;
            }

            if (fnName === "navigate_to_page") {
              const rawPage =
                typeof fnArgs.page === "string"
                  ? fnArgs.page
                  : typeof fnArgs.path === "string"
                    ? fnArgs.path
                    : "dashboard";
              const targetPath = normalizeLiveRoute(rawPage);
              onNavigateRef.current?.(targetPath);
              onToastRef.current?.(`Opened ${targetPath.replace("/", "")}`, "neutral");
              functionResponses.push({
                ...(fc.id ? { id: fc.id } : {}),
                name: fnName,
                response: { ok: true, navigatedTo: targetPath, page: rawPage },
              });
              continue;
            }

            try {
              const toolRes = await fetch(resolveApiUrl("/api/ai/execute-tool"), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: fnName, args: fnArgs }),
              });
              const toolJson = (await toolRes.json().catch(() => ({}))) as {
                ok?: boolean;
                action?: string;
                item?: Record<string, unknown>;
                items?: Array<Record<string, unknown>>;
                matches?: Array<{ id: string; label: string }>;
                needsClarification?: boolean;
                message?: string;
                mutated?: boolean;
                chip?: { celebrate?: boolean; module?: string; href?: string; label?: string };
                toast?: string;
                result?: Record<string, unknown>;
                error?: string;
              };
              if (toolRes.ok && toolJson.ok) {
                if (toolJson.toast) {
                  onToastRef.current?.(toolJson.toast, "success");
                }
                if (toolJson.mutated) {
                  onActionPerformedRef.current?.({
                    name: fnName,
                    args: fnArgs,
                    ok: true,
                    action: toolJson.action || fnName,
                    ...(toolJson.item ? { item: toolJson.item } : {}),
                    ...(toolJson.message ? { message: toolJson.message } : {}),
                    mutated: true,
                    ...(toolJson.chip ? { chip: toolJson.chip } : {}),
                  });
                }
                functionResponses.push({
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fnName,
                  response: {
                    ok: true,
                    action: toolJson.action || fnName,
                    ...(toolJson.item ? { item: toolJson.item } : {}),
                    ...(toolJson.items ? { items: toolJson.items } : {}),
                    message: toolJson.message || "Done.",
                  },
                });
              } else if (toolJson.needsClarification || toolJson.action === "not_found") {
                functionResponses.push({
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fnName,
                  response: {
                    ok: false,
                    action: toolJson.action || "not_found",
                    needsClarification: Boolean(toolJson.needsClarification),
                    ...(toolJson.matches ? { matches: toolJson.matches } : {}),
                    message: toolJson.message || "No matching item found.",
                  },
                });
              } else {
                const errText = toolJson.message || toolJson.error || "Could not complete action.";
                onToastRef.current?.(errText, "error");
                functionResponses.push({
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fnName,
                  response: { ok: false, error: errText, message: errText },
                });
              }
            } catch {
              functionResponses.push({
                ...(fc.id ? { id: fc.id } : {}),
                name: fnName,
                response: { ok: false, error: "Network error executing action." },
              });
            }
          }

          if (ws.readyState === WebSocket.OPEN && functionResponses.length > 0) {
            ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
          }
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          flushPlayback();
          finalizeCaptions();
          receivedAudioInTurnRef.current = false;
          assistantTextInTurnRef.current = "";
          setLiveState("listening");
          return;
        }

        if (sc.inputTranscription?.text) {
          appendCaption("user", sc.inputTranscription.text, false);
          if (stateRef.current === "listening") {
            setLiveState("thinking");
          }
        }

        if (sc.outputTranscription?.text) {
          appendCaption("assistant", sc.outputTranscription.text, false);
          assistantTextInTurnRef.current += ` ${sc.outputTranscription.text}`;
        }

        const parts = sc.modelTurn?.parts ?? [];
        for (const part of parts) {
          if (part.inlineData?.data) {
            await scheduleAudioChunk(part.inlineData.data, part.inlineData.mimeType);
          } else if (part.text) {
            appendCaption("assistant", part.text, false);
            assistantTextInTurnRef.current += ` ${part.text}`;
          }
        }

        if (sc.turnComplete) {
          finalizeCaptions();
          const spokenText = assistantTextInTurnRef.current.trim();
          const gotPcmAudio = receivedAudioInTurnRef.current;
          receivedAudioInTurnRef.current = false;
          assistantTextInTurnRef.current = "";

          if (!gotPcmAudio && spokenText) {
            // Fallback TTS if a reply arrived as text-only without PCM audio bytes.
            speakFallbackText(spokenText);
          } else if (pendingEndCallRef.current && activeSourcesRef.current.size === 0) {
            if (endCallTimerRef.current) clearTimeout(endCallTimerRef.current);
            endCallTimerRef.current = setTimeout(finishPendingEndCall, 300);
          } else if (activeSourcesRef.current.size === 0) {
            setLiveState("listening");
          }
        }
      };

      ws.onerror = () => {
        if (mySeq !== callSeqRef.current) return;
        setError("Live Voice connection interrupted. Please try again.");
        teardown("error");
      };

      ws.onclose = (ev) => {
        if (mySeq !== callSeqRef.current) return;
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
      if (mySeq !== callSeqRef.current) return;
      if (err instanceof DOMException && err.name === "AbortError") {
        teardown("idle");
        return;
      }
      console.error("[AuraLive] startCall error:", err);
      setPermissionDenied(isPermissionDeniedError(err));
      setError(getFriendlyMicError(err));
      teardown("error");
    }
  }, [
    appendCaption,
    finalizeCaptions,
    finishPendingEndCall,
    flushPlayback,
    resetIdleTimer,
    scheduleAudioChunk,
    sendPcmFrames,
    setLiveState,
    speakFallbackText,
    teardown,
  ]);

  const endCall = useCallback(() => {
    callSeqRef.current += 1;
    // Reset ALL live voice flags synchronously BEFORE any teardown so the modal always closes.
    setOpen(false);
    setError(null);
    setPermissionDenied(false);
    setMuted(false);
    mutedRef.current = false;
    stateRef.current = "idle";
    setState("idle");
    dispatchLiveState("idle");
    try {
      teardown("idle");
    } catch {
      setLiveState("idle");
    }
  }, [setLiveState, teardown]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      // Mute ONLY the microphone input tracks — never the speaker playback AudioContext.
      try {
        streamRef.current?.getAudioTracks().forEach((track) => {
          track.enabled = !next;
        });
      } catch {
        // Ignore track toggle errors.
      }
      if (next) setMicLevel(0);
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
    micLevel,
    error,
    permissionDenied,
    canOpenSettings: canOpenNativeAppSettings(),
    openAppSettings: openNativeAppSettings,
    captions,
    startCall,
    endCall,
    toggleMute,
  };
}
