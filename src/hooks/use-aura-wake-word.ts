"use client";

import { Capacitor } from "@capacitor/core";
import { useEffect, useRef } from "react";
import {
  checkMicrophonePermission,
  isSecureMicContext,
  readAuraLiveEnabled,
} from "@/lib/microphone";
import {
  extractVoiceprintVector,
  formatRejectionPhrase,
  matchConfiguredWakePhrase,
  playVoiceTextWithFallback,
  verifyVoiceprint,
  type AuraVoiceSettings,
} from "@/lib/voice-settings";

export type WakeWordStatusKind =
  | "idle"
  | "listening"
  | "restarting"
  | "paused"
  | "mic-required"
  | "mic-denied"
  | "unsupported";

export interface WakeWordStatusEvent {
  status: WakeWordStatusKind;
  heard?: string;
  reason?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface UseAuraWakeWordOptions {
  settings: AuraVoiceSettings;
  ownerName: string | null | undefined;
  /** Pause wake listening while an active Aura Live call is in progress. */
  paused: boolean;
  onWakeMatch: (phrase: string, score?: number) => void;
  onWakeRejected: (rejectionLine: string, score: number) => void;
}

const ROLLING_WINDOW_SECONDS = 2.4;
const TRIGGER_COOLDOWN_MS = 2800;
const RESTART_DELAY_MS = 300;

function emitWakeStatus(detail: WakeWordStatusEvent): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<WakeWordStatusEvent>("aura:wake-status", { detail }));
}

function normalizeWakeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D'"`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Continuous low-power wake-word listener supporting custom wake phrases,
 * auto-restart on silence, live status/transcript telemetry, and optional
 * Owner Voice Lock speaker verification using a rolling Web Audio PCM buffer.
 */
export function useAuraWakeWord({
  settings,
  ownerName,
  paused,
  onWakeMatch,
  onWakeRejected,
}: UseAuraWakeWordOptions): void {
  const settingsRef = useRef(settings);
  const ownerNameRef = useRef(ownerName);
  const onWakeMatchRef = useRef(onWakeMatch);
  const onWakeRejectedRef = useRef(onWakeRejected);

  useEffect(() => {
    settingsRef.current = settings;
    ownerNameRef.current = ownerName;
    onWakeMatchRef.current = onWakeMatch;
    onWakeRejectedRef.current = onWakeRejected;
  }, [settings, ownerName, onWakeMatch, onWakeRejected]);

  const shouldRun =
    settings.wakeEnabled &&
    !paused &&
    settings.wakePhrases.some((p) => p.enabled);

  const needsAudioBuffer =
    settings.voiceLockEnabled &&
    Array.isArray(settings.ownerVoiceprint) &&
    settings.ownerVoiceprint.length > 0;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!settings.wakeEnabled) {
      emitWakeStatus({ status: "idle" });
      return;
    }
    if (paused) {
      emitWakeStatus({ status: "paused", reason: "Paused while Aura is speaking" });
      return;
    }
    if (!shouldRun || !readAuraLiveEnabled() || !isSecureMicContext()) {
      emitWakeStatus({ status: "idle" });
      return;
    }

    const SpeechRecCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      const reason = Capacitor.isNativePlatform()
        ? "Unsupported in Android WebView (tap Live mic to talk)"
        : "Unsupported in this browser";
      emitWakeStatus({ status: "unsupported", reason });
      return;
    }

    let cancelled = false;
    let rec: SpeechRecognitionLike | null = null;
    let restartTimer: number | null = null;
    let lastTriggerMs = 0;

    // Rolling PCM ring buffer populated only when Owner Voice Lock is enabled.
    let audioCtx: AudioContext | null = null;
    let audioStream: MediaStream | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let ringBuffer: Float32Array | null = null;
    let ringWrite = 0;
    let ringFilled = 0;
    let sampleRate = 16000;

    const getRecentSamples = (): Float32Array | null => {
      if (!ringBuffer || ringFilled === 0) return null;
      const out = new Float32Array(ringFilled);
      const start = (ringWrite - ringFilled + ringBuffer.length) % ringBuffer.length;
      for (let i = 0; i < ringFilled; i += 1) {
        out[i] = ringBuffer[(start + i) % ringBuffer.length] ?? 0;
      }
      return out;
    };

    const startRollingAudio = async () => {
      if (!needsAudioBuffer || !navigator.mediaDevices?.getUserMedia) return;
      const perm = await checkMicrophonePermission().catch(() => "prompt" as const);
      if (perm !== "granted") {
        emitWakeStatus({
          status: perm === "denied" ? "mic-denied" : "mic-required",
          reason: perm === "denied" ? "Microphone denied" : "Mic permission required",
        });
        return;
      }
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        audioStream = stream;
        audioCtx = new AudioCtx();
        sampleRate = audioCtx.sampleRate;
        const cap = Math.max(4096, Math.round(sampleRate * ROLLING_WINDOW_SECONDS));
        ringBuffer = new Float32Array(cap);
        ringWrite = 0;
        ringFilled = 0;

        sourceNode = audioCtx.createMediaStreamSource(stream);
        processor = audioCtx.createScriptProcessor(1024, 1, 1);
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = (ev) => {
          if (!ringBuffer || cancelled) return;
          const input = ev.inputBuffer.getChannelData(0);
          for (let i = 0; i < input.length; i += 1) {
            ringBuffer[ringWrite] = input[i] ?? 0;
            ringWrite = (ringWrite + 1) % ringBuffer.length;
          }
          ringFilled = Math.min(ringBuffer.length, ringFilled + input.length);
        };

        sourceNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioCtx.destination);
        if (audioCtx.state === "suspended") {
          void audioCtx.resume().catch(() => undefined);
        }
      } catch {
        emitWakeStatus({ status: "mic-required", reason: "Mic permission required" });
      }
    };

    const stopRollingAudio = () => {
      try {
        processor?.disconnect();
        sourceNode?.disconnect();
      } catch {
        // Ignore.
      }
      processor = null;
      sourceNode = null;
      try {
        audioStream?.getTracks().forEach((t) => t.stop());
      } catch {
        // Ignore.
      }
      audioStream = null;
      try {
        void audioCtx?.close().catch(() => undefined);
      } catch {
        // Ignore.
      }
      audioCtx = null;
      ringBuffer = null;
      ringFilled = 0;
      ringWrite = 0;
    };

    const stopRec = () => {
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (!rec) return;
      try {
        rec.onend = null;
        rec.abort();
      } catch {
        // Ignore.
      }
      rec = null;
    };

    const scheduleRestart = (reason = "Restarting…") => {
      if (cancelled || restartTimer !== null) return;
      emitWakeStatus({ status: "restarting", reason });
      restartTimer = window.setTimeout(() => {
        restartTimer = null;
        startRec();
      }, RESTART_DELAY_MS);
    };

    const startRec = () => {
      if (cancelled || rec) return;
      try {
        const nextRec = new SpeechRecCtor();
        nextRec.continuous = true;
        nextRec.interimResults = true;
        try {
          const lang = window.localStorage.getItem("aura-chat-lang");
          nextRec.lang = lang === "hi" ? "hi-IN" : "en-IN";
        } catch {
          nextRec.lang = "en-IN";
        }

        nextRec.onresult = (event) => {
          if (cancelled) return;
          const now = Date.now();
          const activeSettings = settingsRef.current;

          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const rawTranscript = event.results[i]?.[0]?.transcript ?? "";
            const cleaned = normalizeWakeText(rawTranscript);
            if (!cleaned) continue;

            // Flash brief live heard snippet in Settings so user confirms mic is feeding text.
            emitWakeStatus({ status: "listening", heard: rawTranscript.trim().slice(0, 60) });

            if (now - lastTriggerMs < TRIGGER_COOLDOWN_MS) continue;

            const normalizedPhrases = activeSettings.wakePhrases.map((p) => ({
              ...p,
              phrase: normalizeWakeText(p.phrase),
            }));
            const matchedPhrase = matchConfiguredWakePhrase(cleaned, normalizedPhrases);
            if (!matchedPhrase) continue;

            lastTriggerMs = now;

            // Owner Voice Lock verification.
            if (
              activeSettings.voiceLockEnabled &&
              activeSettings.ownerVoiceprint &&
              activeSettings.ownerVoiceprint.length > 0
            ) {
              const pcm = getRecentSamples();
              const probe = pcm ? extractVoiceprintVector(pcm, sampleRate) : null;
              if (!probe) {
                const line = formatRejectionPhrase(activeSettings, ownerNameRef.current);
                void playVoiceTextWithFallback(line, activeSettings.voiceName);
                onWakeRejectedRef.current(line, 0);
                return;
              }

              const verification = verifyVoiceprint(
                probe,
                activeSettings.ownerVoiceprint,
                activeSettings.sensitivity,
              );
              if (!verification.matched) {
                const line = formatRejectionPhrase(activeSettings, ownerNameRef.current);
                void playVoiceTextWithFallback(line, activeSettings.voiceName);
                onWakeRejectedRef.current(line, verification.score);
                return;
              }

              stopRec();
              stopRollingAudio();
              emitWakeStatus({ status: "paused", reason: "Paused while Aura is speaking" });
              onWakeMatchRef.current(matchedPhrase, verification.score);
              return;
            }

            stopRec();
            stopRollingAudio();
            emitWakeStatus({ status: "paused", reason: "Paused while Aura is speaking" });
            onWakeMatchRef.current(matchedPhrase);
            return;
          }
        };

        nextRec.onerror = (ev) => {
          const code = ev.error || "";
          if (code === "not-allowed" || code === "service-not-allowed") {
            cancelled = true;
            stopRec();
            stopRollingAudio();
            emitWakeStatus({
              status: "mic-denied",
              reason: Capacitor.isNativePlatform()
                ? "Unsupported or denied in Android WebView"
                : "Microphone denied",
            });
            return;
          }
          if (code === "audio-capture") {
            emitWakeStatus({ status: "mic-required", reason: "No microphone detected" });
            return;
          }
          if (code === "network") {
            scheduleRestart("Network hiccup — restarting…");
          }
        };

        nextRec.onend = () => {
          rec = null;
          if (!cancelled) {
            scheduleRestart("Restarting…");
          }
        };

        rec = nextRec;
        nextRec.start();
        emitWakeStatus({ status: "listening" });
      } catch {
        rec = null;
        scheduleRestart("Restarting…");
      }
    };

    void startRollingAudio();
    startRec();

    return () => {
      cancelled = true;
      stopRec();
      stopRollingAudio();
    };
  }, [settings.wakeEnabled, paused, shouldRun, needsAudioBuffer]);
}
