"use client";

import { Capacitor } from "@capacitor/core";
import { useEffect, useRef } from "react";
import {
  checkMicrophonePermission,
  isSecureMicContext,
  readAuraLiveEnabled,
} from "@/lib/microphone";
import {
  computeDynamicVoiceGain,
  extractVoiceprintVector,
  formatRejectionPhrase,
  matchConfiguredWakePhrase,
  measureSignalRms,
  playVoiceTextWithFallback,
  QUIET_VOICE_AUDIO_CONSTRAINTS,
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
  length: number;
  isFinal?: boolean;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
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
const TRIGGER_COOLDOWN_MS = 1500;
const RESTART_DELAY_MS = 180;
const NATIVE_RESTART_DELAY_MS = 200;
const HEARTBEAT_INTERVAL_MS = 3000;
const STUCK_PAUSE_WATCHDOG_MS = 12_000;
const MIC_GRANTED_STORAGE_KEY = "micPermissionGranted";
const NETWORK_BACKOFF_MS: ReadonlyArray<number> = [500, 1500, 3000, 5000];

function setMicPermissionHint(granted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (granted) {
      window.localStorage.setItem(MIC_GRANTED_STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(MIC_GRANTED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

// Global singleton guard so React Strict Mode, fast navigation, or double mounts
// never leave two SpeechRecognition instances fighting over the microphone.
let activeGlobalCleanup: (() => void) | null = null;

function getNetworkBackoffDelay(retryIndex: number): number {
  const idx = Math.max(0, Math.min(NETWORK_BACKOFF_MS.length - 1, retryIndex));
  return NETWORK_BACKOFF_MS[idx] ?? 5000;
}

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
    ((Array.isArray(settings.ownerVoiceprints) && settings.ownerVoiceprints.length > 0) ||
      (Array.isArray(settings.ownerVoiceprint) && settings.ownerVoiceprint.length > 0));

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

    const isNative = Capacitor.isNativePlatform();
    const SpeechRecCtor = !isNative
      ? (
          window as unknown as {
            SpeechRecognition?: new () => SpeechRecognitionLike;
            webkitSpeechRecognition?: new () => SpeechRecognitionLike;
          }
        ).SpeechRecognition ||
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => SpeechRecognitionLike;
          }
        ).webkitSpeechRecognition
      : undefined;

    if (!isNative && !SpeechRecCtor) {
      emitWakeStatus({ status: "unsupported", reason: "Unsupported in this browser" });
      return;
    }

    if (activeGlobalCleanup) {
      try {
        activeGlobalCleanup();
      } catch {
        // Ignore stale cleanup error.
      }
      activeGlobalCleanup = null;
    }

    let cancelled = false;
    let rec: SpeechRecognitionLike | null = null;
    let restartTimer: number | null = null;
    let pauseWatchdogTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let lastTriggerMs = 0;
    let networkRetryCount = 0;
    let waitingForOnline = false;
    let waitingForGesture = false;
    let pausedByMatch = false;

    const clearPauseWatchdog = () => {
      if (pauseWatchdogTimer !== null) {
        window.clearTimeout(pauseWatchdogTimer);
        pauseWatchdogTimer = null;
      }
    };

    const armPauseWatchdog = (resumeFn: () => void) => {
      clearPauseWatchdog();
      pausedByMatch = true;
      pauseWatchdogTimer = window.setTimeout(() => {
        pauseWatchdogTimer = null;
        if (cancelled) return;
        pausedByMatch = false;
        resumeFn();
      }, STUCK_PAUSE_WATCHDOG_MS);
    };

    // Rolling PCM ring buffer populated only when Owner Voice Lock is enabled.
    let audioCtx: AudioContext | null = null;
    let audioStream: MediaStream | null = null;
    let gainNode: GainNode | null = null;
    let compressorNode: DynamicsCompressorNode | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sourceNode: MediaStreamAudioSourceNode | null = null;
    let ringBuffer: Float32Array | null = null;
    let ringWrite = 0;
    let ringFilled = 0;
    let sampleRate = 16000;
    let lastDebugEmitMs = 0;

    const emitVoiceDebug = (detail: {
      rms?: number;
      score?: number;
      threshold?: number;
      matched?: boolean;
    }) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(new CustomEvent("aura:voice-debug", { detail }));
    };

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
        // On native Android, don't overwrite native speech status if OS mic is still resolving.
        if (!isNative) {
          emitWakeStatus({
            status: perm === "denied" ? "mic-denied" : "mic-required",
            reason: perm === "denied" ? "Microphone denied" : "Mic permission required",
          });
        }
        return;
      }
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const stream = await navigator.mediaDevices.getUserMedia(QUIET_VOICE_AUDIO_CONSTRAINTS);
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
        gainNode = audioCtx.createGain();
        gainNode.gain.value = 2.0;
        compressorNode = audioCtx.createDynamicsCompressor();
        compressorNode.threshold.value = -12;
        compressorNode.knee.value = 12;
        compressorNode.ratio.value = 6;
        compressorNode.attack.value = 0.003;
        compressorNode.release.value = 0.12;
        processor = audioCtx.createScriptProcessor(1024, 1, 1);
        const silentGain = audioCtx.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = (ev) => {
          if (!ringBuffer || cancelled) return;
          const input = ev.inputBuffer.getChannelData(0);
          const rms = measureSignalRms(input);
          if (gainNode && audioCtx) {
            const targetGain = computeDynamicVoiceGain(rms);
            gainNode.gain.setTargetAtTime(targetGain, audioCtx.currentTime, 0.08);
          }
          if (rms >= 0.004) {
            const nowMs = Date.now();
            if (nowMs - lastDebugEmitMs >= 250) {
              lastDebugEmitMs = nowMs;
              emitVoiceDebug({ rms: Number(rms.toFixed(4)) });
            }
          }
          for (let i = 0; i < input.length; i += 1) {
            ringBuffer[ringWrite] = input[i] ?? 0;
            ringWrite = (ringWrite + 1) % ringBuffer.length;
          }
          ringFilled = Math.min(ringBuffer.length, ringFilled + input.length);
        };

        sourceNode.connect(gainNode);
        gainNode.connect(compressorNode);
        compressorNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(audioCtx.destination);
        if (audioCtx.state === "suspended") {
          void audioCtx.resume().catch(() => undefined);
        }
      } catch {
        if (!isNative) {
          emitWakeStatus({ status: "mic-required", reason: "Mic permission required" });
        }
      }
    };

    const stopRollingAudio = () => {
      try {
        processor?.disconnect();
        compressorNode?.disconnect();
        gainNode?.disconnect();
        sourceNode?.disconnect();
      } catch {
        // Ignore.
      }
      processor = null;
      compressorNode = null;
      gainNode = null;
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

    const getRecognizerLang = (): string => {
      try {
        return window.localStorage.getItem("aura-chat-lang") === "hi" ? "hi-IN" : "en-IN";
      } catch {
        return "en-IN";
      }
    };

    const handleWakeCandidates = (
      candidates: ReadonlyArray<string>,
      listeningLabel: string | undefined,
      stopRecognizer: () => void,
    ): boolean => {
      if (cancelled) return false;
      const topRaw = candidates[0] ?? "";
      if (topRaw.trim()) {
        emitWakeStatus({
          status: "listening",
          reason: listeningLabel,
          heard: topRaw.trim().slice(0, 60),
        });
      }

      const now = Date.now();
      if (now - lastTriggerMs < TRIGGER_COOLDOWN_MS) return false;

      const activeSettings = settingsRef.current;
      const normalizedPhrases = activeSettings.wakePhrases.map((p) => ({
        ...p,
        phrase: normalizeWakeText(p.phrase),
      }));

      let matchedPhrase: string | null = null;
      for (const rawTranscript of candidates) {
        const cleaned = normalizeWakeText(rawTranscript);
        if (!cleaned) continue;
        const hit = matchConfiguredWakePhrase(cleaned, normalizedPhrases);
        if (hit) {
          matchedPhrase = hit;
          break;
        }
      }
      if (!matchedPhrase) return false;

      lastTriggerMs = now;

      // Owner Voice Lock verification (multi-style max cosine + quiet-speech tolerance).
      const hasEnrolled =
        (activeSettings.ownerVoiceprints && activeSettings.ownerVoiceprints.length > 0) ||
        (activeSettings.ownerVoiceprint && activeSettings.ownerVoiceprint.length > 0);
      if (activeSettings.voiceLockEnabled && hasEnrolled) {
        const pcm = getRecentSamples();
        const probe = pcm ? extractVoiceprintVector(pcm, sampleRate) : null;
        if (!probe || !pcm) {
          const line = formatRejectionPhrase(activeSettings, ownerNameRef.current);
          void playVoiceTextWithFallback(line, activeSettings.voiceName);
          onWakeRejectedRef.current(line, 0);
          return true;
        }

        const inputRms = measureSignalRms(pcm);
        const verification = verifyVoiceprint(
          probe,
          activeSettings.ownerVoiceprint ?? activeSettings.ownerVoiceprints?.[0] ?? [],
          activeSettings.sensitivity,
          {
            enrolledList: activeSettings.ownerVoiceprints,
            inputRms,
          },
        );
        emitVoiceDebug({
          rms: Number(inputRms.toFixed(4)),
          score: verification.score,
          threshold: verification.effectiveThreshold,
          matched: verification.matched,
        });
        if (!verification.matched) {
          const line = formatRejectionPhrase(activeSettings, ownerNameRef.current);
          void playVoiceTextWithFallback(line, activeSettings.voiceName);
          onWakeRejectedRef.current(line, verification.score);
          return true;
        }

        stopRecognizer();
        stopRollingAudio();
        emitWakeStatus({ status: "paused", reason: "Paused while Aura is speaking" });
        onWakeMatchRef.current(matchedPhrase, verification.score);
        return true;
      }

      stopRecognizer();
      stopRollingAudio();
      emitWakeStatus({ status: "paused", reason: "Paused while Aura is speaking" });
      onWakeMatchRef.current(matchedPhrase);
      return true;
    };

    // ── Native Android / iOS Capacitor SpeechRecognition branch ──────────────
    if (isNative) {
      let nativePlugin: Awaited<typeof import("@capacitor-community/speech-recognition")>["SpeechRecognition"] | null = null;
      let partialHandle: { remove: () => Promise<void> } | null = null;
      let stateHandle: { remove: () => Promise<void> } | null = null;
      let nativeActive = false;
      let matchedAndPaused = false;
      let onOnlineNative: (() => void) | null = null;
      let onOfflineNative: (() => void) | null = null;

      const stopNative = () => {
        nativeActive = false;
        if (restartTimer !== null) {
          window.clearTimeout(restartTimer);
          restartTimer = null;
        }
        const ph = partialHandle;
        const sh = stateHandle;
        partialHandle = null;
        stateHandle = null;
        void ph?.remove().catch(() => undefined);
        void sh?.remove().catch(() => undefined);
        void nativePlugin?.stop().catch(() => undefined);
      };

      const scheduleNativeRestart = (isNetworkIssue: boolean) => {
        if (cancelled || matchedAndPaused || restartTimer !== null) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          waitingForOnline = true;
          emitWakeStatus({ status: "restarting", reason: "Offline — waiting to reconnect" });
          return;
        }
        let delay = NATIVE_RESTART_DELAY_MS;
        if (isNetworkIssue) {
          networkRetryCount += 1;
          delay = getNetworkBackoffDelay(networkRetryCount - 1);
          if (networkRetryCount >= 2) {
            emitWakeStatus({ status: "restarting", reason: "Network hiccup — restarting…" });
          }
        }
        restartTimer = window.setTimeout(() => {
          restartTimer = null;
          void startNativeListen();
        }, delay);
      };

      const startNativeListen = async () => {
        if (cancelled || matchedAndPaused || !nativePlugin || nativeActive) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          waitingForOnline = true;
          emitWakeStatus({ status: "restarting", reason: "Offline — waiting to reconnect" });
          return;
        }
        nativeActive = true;
        try {
          await nativePlugin.start({
            language: getRecognizerLang(),
            maxResults: 5,
            partialResults: true,
            popup: false,
          });
          if (!cancelled && !matchedAndPaused) {
            networkRetryCount = 0;
            waitingForOnline = false;
            emitWakeStatus({
              status: "listening",
              reason: "Listening (native Android)...",
            });
          }
        } catch (err) {
          nativeActive = false;
          if (cancelled || matchedAndPaused) return;
          const msg = err instanceof Error ? err.message : String(err);
          const isNetErr = /network|offline|timeout|connection/i.test(msg);
          scheduleNativeRestart(isNetErr);
        }
      };

      const cleanupAllNative = () => {
        cancelled = true;
        clearPauseWatchdog();
        if (heartbeatTimer !== null) {
          window.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (onOnlineNative) window.removeEventListener("online", onOnlineNative);
        if (onOfflineNative) window.removeEventListener("offline", onOfflineNative);
        window.removeEventListener("visibilitychange", onResumeNative);
        window.removeEventListener("focus", onResumeNative);
        stopNative();
        stopRollingAudio();
        if (activeGlobalCleanup === cleanupAllNative) {
          activeGlobalCleanup = null;
        }
      };
      activeGlobalCleanup = cleanupAllNative;

      const onResumeNative = () => {
        if (cancelled) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        // Never stay stuck paused after returning to foreground when no call is active.
        if (pausedByMatch || matchedAndPaused) {
          clearPauseWatchdog();
          pausedByMatch = false;
          matchedAndPaused = false;
          void startNativeListen();
        } else if (!nativeActive && !waitingForOnline) {
          void startNativeListen();
        }
      };
      window.addEventListener("visibilitychange", onResumeNative);
      window.addEventListener("focus", onResumeNative);

      onOnlineNative = () => {
        if (cancelled || matchedAndPaused) return;
        waitingForOnline = false;
        networkRetryCount = 0;
        void startNativeListen();
      };
      onOfflineNative = () => {
        if (cancelled || matchedAndPaused) return;
        waitingForOnline = true;
        if (restartTimer !== null) {
          window.clearTimeout(restartTimer);
          restartTimer = null;
        }
        emitWakeStatus({ status: "restarting", reason: "Offline — waiting to reconnect" });
      };
      window.addEventListener("online", onOnlineNative);
      window.addEventListener("offline", onOfflineNative);

      const initNative = async () => {
        try {
          const mod = await import("@capacitor-community/speech-recognition");
          if (cancelled) return;
          nativePlugin = mod.SpeechRecognition;

          const avail = await nativePlugin.available();
          if (cancelled) return;
          if (!avail.available) {
            emitWakeStatus({
              status: "unsupported",
              reason: "Native speech recognition is unavailable on this device.",
            });
            return;
          }

          // Check existing permission FIRST so we never re-prompt when already granted.
          let perm = await nativePlugin.checkPermissions();
          if (cancelled) return;
          if (perm.speechRecognition !== "granted") {
            perm = await nativePlugin.requestPermissions();
            if (cancelled) return;
          }
          if (perm.speechRecognition !== "granted") {
            setMicPermissionHint(false);
            emitWakeStatus({
              status: "mic-denied",
              reason: "Microphone permission denied in Android settings.",
            });
            return;
          }
          setMicPermissionHint(true);

          // Start optional quiet-voice PCM buffer only if Owner Voice Lock is ON.
          if (needsAudioBuffer) {
            void startRollingAudio();
          }

          partialHandle = await nativePlugin.addListener("partialResults", (data) => {
            if (cancelled || matchedAndPaused) return;
            networkRetryCount = 0;
            const matches = Array.isArray(data?.matches) ? data.matches.slice(0, 5) : [];
            if (matches.length === 0) return;
            handleWakeCandidates(matches, "Listening (native Android)...", () => {
              matchedAndPaused = true;
              stopNative();
              armPauseWatchdog(() => {
                matchedAndPaused = false;
                void startNativeListen();
              });
            });
          });

          stateHandle = await nativePlugin.addListener("listeningState", (data) => {
            if (cancelled || matchedAndPaused) return;
            if (data.status === "started") {
              nativeActive = true;
              networkRetryCount = 0;
              waitingForOnline = false;
              emitWakeStatus({
                status: "listening",
                reason: "Listening (native Android)...",
              });
            } else if (data.status === "stopped") {
              nativeActive = false;
              if (!waitingForOnline) {
                scheduleNativeRestart(false);
              }
            }
          });

          // 3s heartbeat watchdog keeps native listening alive if Android drops it silently.
          heartbeatTimer = window.setInterval(() => {
            if (cancelled || matchedAndPaused || pausedByMatch || waitingForOnline) return;
            if (!nativeActive && restartTimer === null) {
              void startNativeListen();
            }
          }, HEARTBEAT_INTERVAL_MS);

          await startNativeListen();
        } catch (err) {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message : String(err);
          emitWakeStatus({
            status: "unsupported",
            reason: msg || "Native speech recognition failed to start.",
          });
        }
      };

      void initNative();

      return cleanupAllNative;
    }

    // ── Web / Chrome SpeechRecognition branch ────────────────────────────────
    let pendingNetworkRestart = false;

    const stopRec = () => {
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (!rec) return;
      const old = rec;
      rec = null;
      try {
        old.onstart = null;
        old.onresult = null;
        old.onerror = null;
        old.onend = null;
        old.abort();
      } catch {
        // Ignore.
      }
    };

    const scheduleRestart = (opts?: { isNetworkError?: boolean; reason?: string }) => {
      if (cancelled || restartTimer !== null) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        waitingForOnline = true;
        emitWakeStatus({ status: "restarting", reason: "Offline — waiting to reconnect" });
        return;
      }

      let delay = RESTART_DELAY_MS;
      if (opts?.isNetworkError) {
        networkRetryCount += 1;
        delay = getNetworkBackoffDelay(networkRetryCount - 1);
        // Calm badge: only surface network hiccup after 2 consecutive failures.
        if (networkRetryCount >= 2) {
          emitWakeStatus({
            status: "restarting",
            reason: opts.reason ?? "Network hiccup — restarting…",
          });
        }
      } else if (opts?.reason) {
        emitWakeStatus({ status: "restarting", reason: opts.reason });
      }

      restartTimer = window.setTimeout(() => {
        restartTimer = null;
        startRec();
      }, delay);
    };

    const onGestureRetry = () => {
      if (!waitingForGesture || cancelled) return;
      waitingForGesture = false;
      networkRetryCount = 0;
      void startRollingAudio();
      startRec();
    };

    const onOnlineWeb = () => {
      if (cancelled) return;
      waitingForOnline = false;
      pendingNetworkRestart = false;
      networkRetryCount = 0;
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      startRec();
    };

    const onOfflineWeb = () => {
      if (cancelled) return;
      waitingForOnline = true;
      stopRec();
      emitWakeStatus({ status: "restarting", reason: "Offline — waiting to reconnect" });
    };

    const onResumeWeb = () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (pausedByMatch) {
        clearPauseWatchdog();
        pausedByMatch = false;
      }
      if (!rec && !waitingForOnline && !waitingForGesture) {
        startRec();
      }
    };

    const cleanupAllWeb = () => {
      cancelled = true;
      clearPauseWatchdog();
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      window.removeEventListener("online", onOnlineWeb);
      window.removeEventListener("offline", onOfflineWeb);
      window.removeEventListener("visibilitychange", onResumeWeb);
      window.removeEventListener("focus", onResumeWeb);
      window.removeEventListener("pointerdown", onGestureRetry);
      window.removeEventListener("touchstart", onGestureRetry);
      window.removeEventListener("keydown", onGestureRetry);
      stopRec();
      stopRollingAudio();
      if (activeGlobalCleanup === cleanupAllWeb) {
        activeGlobalCleanup = null;
      }
    };
    activeGlobalCleanup = cleanupAllWeb;

    window.addEventListener("online", onOnlineWeb);
    window.addEventListener("offline", onOfflineWeb);
    window.addEventListener("visibilitychange", onResumeWeb);
    window.addEventListener("focus", onResumeWeb);
    window.addEventListener("pointerdown", onGestureRetry, { passive: true });
    window.addEventListener("touchstart", onGestureRetry, { passive: true });
    window.addEventListener("keydown", onGestureRetry, { passive: true });

    const startRec = () => {
      if (cancelled || rec || !SpeechRecCtor) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        waitingForOnline = true;
        emitWakeStatus({ status: "restarting", reason: "Offline — waiting to reconnect" });
        return;
      }
      pendingNetworkRestart = false;
      try {
        const nextRec = new SpeechRecCtor();
        nextRec.continuous = true;
        nextRec.interimResults = true;
        nextRec.maxAlternatives = 5;
        nextRec.lang = getRecognizerLang();

        nextRec.onstart = () => {
          if (cancelled || rec !== nextRec) return;
          networkRetryCount = 0;
          waitingForOnline = false;
          waitingForGesture = false;
          pausedByMatch = false;
          clearPauseWatchdog();
          setMicPermissionHint(true);
          emitWakeStatus({ status: "listening" });
        };

        nextRec.onresult = (event) => {
          if (cancelled || rec !== nextRec) return;
          networkRetryCount = 0;
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            if (!result) continue;
            const altCount = Math.min(5, Math.max(1, result.length || 1));
            const candidates: string[] = [];
            for (let altIdx = 0; altIdx < altCount; altIdx += 1) {
              const t = result[altIdx]?.transcript;
              if (t) candidates.push(t);
            }
            if (candidates.length === 0) continue;
            const matched = handleWakeCandidates(candidates, undefined, () => {
              stopRec();
              armPauseWatchdog(() => {
                startRec();
              });
            });
            if (matched) return;
          }
        };

        nextRec.onerror = (ev) => {
          if (cancelled || rec !== nextRec) return;
          const code = ev.error || "";
          if (code === "no-speech" || code === "aborted") {
            return;
          }
          if (code === "not-allowed" || code === "service-not-allowed") {
            waitingForGesture = true;
            stopRec();
            stopRollingAudio();
            emitWakeStatus({ status: "mic-denied", reason: "Microphone denied" });
            return;
          }
          if (code === "audio-capture") {
            emitWakeStatus({ status: "mic-required", reason: "No microphone detected" });
            return;
          }
          if (code === "network") {
            pendingNetworkRestart = true;
            scheduleRestart({ isNetworkError: true });
          }
        };

        nextRec.onend = () => {
          if (rec !== nextRec) return;
          rec = null;
          if (!cancelled && !waitingForOnline && !waitingForGesture) {
            if (pendingNetworkRestart) {
              pendingNetworkRestart = false;
              scheduleRestart({ isNetworkError: false });
            } else {
              scheduleRestart();
            }
          }
        };

        rec = nextRec;
        nextRec.start();
        if (networkRetryCount === 0) {
          emitWakeStatus({ status: "listening" });
        }
      } catch {
        rec = null;
        waitingForGesture = true;
        scheduleRestart({ isNetworkError: false });
      }
    };

    // 3s heartbeat watchdog ensures web listener auto-resumes if stopped silently.
    heartbeatTimer = window.setInterval(() => {
      if (cancelled || pausedByMatch || waitingForOnline || waitingForGesture) return;
      if (!rec && restartTimer === null) {
        startRec();
      }
    }, HEARTBEAT_INTERVAL_MS);

    void checkMicrophonePermission()
      .then((perm) => {
        if (cancelled) return;
        if (perm === "granted") {
          setMicPermissionHint(true);
          void startRollingAudio();
        } else if (perm === "denied") {
          setMicPermissionHint(false);
          emitWakeStatus({ status: "mic-denied", reason: "Microphone denied" });
        }
      })
      .catch(() => {
        void startRollingAudio();
      });
    startRec();

    return cleanupAllWeb;
  }, [settings.wakeEnabled, paused, shouldRun, needsAudioBuffer]);
}
