"use client";

import { useEffect, useRef } from "react";
import { isSecureMicContext, readAuraLiveEnabled } from "@/lib/microphone";
import {
  extractVoiceprintVector,
  formatRejectionPhrase,
  matchConfiguredWakePhrase,
  speakWithSelectedVoice,
  verifyVoiceprint,
  type AuraVoiceSettings,
} from "@/lib/voice-settings";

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

/**
 * Continuous low-power wake-word listener supporting custom wake phrases and
 * optional Owner Voice Lock speaker verification using a rolling Web Audio PCM buffer.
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
    if (!shouldRun || !readAuraLiveEnabled() || !isSecureMicContext()) {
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

    if (!SpeechRecCtor) return;

    let cancelled = false;
    let rec: SpeechRecognitionLike | null = null;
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
        // Silently skip rolling audio if mic unavailable; SpeechRecognition still handles wake check.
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
      if (!rec) return;
      try {
        rec.onend = null;
        rec.abort();
      } catch {
        // Ignore.
      }
      rec = null;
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
          if (now - lastTriggerMs < TRIGGER_COOLDOWN_MS) return;

          const activeSettings = settingsRef.current;
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const transcript = event.results[i]?.[0]?.transcript ?? "";
            const matchedPhrase = matchConfiguredWakePhrase(
              transcript,
              activeSettings.wakePhrases,
            );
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
                // No usable audio frame captured — stay locked rather than bypassing verification.
                const line = formatRejectionPhrase(activeSettings, ownerNameRef.current);
                speakWithSelectedVoice(line, activeSettings.voiceName);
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
                speakWithSelectedVoice(line, activeSettings.voiceName);
                onWakeRejectedRef.current(line, verification.score);
                return;
              }

              stopRec();
              stopRollingAudio();
              onWakeMatchRef.current(matchedPhrase, verification.score);
              return;
            }

            stopRec();
            stopRollingAudio();
            onWakeMatchRef.current(matchedPhrase);
            return;
          }
        };

        nextRec.onerror = (ev) => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            cancelled = true;
            stopRec();
            stopRollingAudio();
          }
        };

        nextRec.onend = () => {
          rec = null;
          if (!cancelled) {
            window.setTimeout(startRec, 350);
          }
        };

        rec = nextRec;
        nextRec.start();
      } catch {
        rec = null;
      }
    };

    void startRollingAudio();
    startRec();

    return () => {
      cancelled = true;
      stopRec();
      stopRollingAudio();
    };
  }, [shouldRun, needsAudioBuffer]);
}
