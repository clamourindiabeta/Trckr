"use client";

import { Capacitor } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import type { WakeWordStatusEvent, WakeWordStatusKind } from "@/hooks/use-aura-wake-word";
import { resolveApiUrl } from "@/lib/api-url";
import { saveVoiceSettingsAction } from "@/lib/data/profile-actions";
import {
  AuraDeviceControl,
  isNativeAndroidDeviceControlAvailable,
  type BackgroundWakeStatus,
} from "@/lib/native-device-control";
import {
  getCachedRoastAudio,
  installSharedAudioUnlock,
  prefetchAllRoastPhrases,
  prefetchRoastAudio,
  putCachedRoastAudio,
  resumeSharedAudioContext,
  speakOnDeviceFast,
} from "@/lib/voice-audio-cache";
import { checkMicrophonePermission, requestMicrophonePermission } from "@/lib/microphone";
import { cn } from "@/lib/utils/cn";
import {
  AURA_VOICE_PRESETS,
  averageVoiceprints,
  computeDynamicVoiceGain,
  DEFAULT_REJECTION_PHRASES,
  DEFAULT_WAKE_PHRASES,
  extractVoiceprintVector,
  formatRejectionPhrase,
  measureSignalRms,
  normalizeVoiceSettings,
  playVoiceTextWithFallback,
  QUIET_VOICE_AUDIO_CONSTRAINTS,
  speakWithSelectedVoice,
  VOICE_SENSITIVITY_THRESHOLDS,
  writeVoiceSettingsLocal,
  type AuraVoiceSettings,
  type GeminiLiveVoiceName,
  type VoiceLockSensitivity,
} from "@/lib/voice-settings";

export interface VoiceWakeWordCardProps {
  initialSettings: AuraVoiceSettings;
  displayName: string;
  onNotify: (message: string, tone?: "success" | "neutral" | "error") => void;
}

const SAMPLE_DURATION_MS = 2300;
const TOTAL_SAMPLES = 3;

export function VoiceWakeWordCard({
  initialSettings,
  displayName,
  onNotify,
}: VoiceWakeWordCardProps) {
  const [settings, setSettings] = useState<AuraVoiceSettings>(() =>
    normalizeVoiceSettings(initialSettings),
  );
  const [saving, setSaving] = useState(false);
  const [newPhrase, setNewPhrase] = useState("");
  const [newRejection, setNewRejection] = useState("");
  const [editingRejectionIdx, setEditingRejectionIdx] = useState<number | null>(null);
  const [editingRejectionText, setEditingRejectionText] = useState("");
  const [roastTestState, setRoastTestState] = useState<"idle" | "loading" | "speaking">("idle");
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState<string | null>(null);
  const [wakeStatus, setWakeStatus] = useState<WakeWordStatusKind>("idle");
  const [wakeReason, setWakeReason] = useState<string>("");
  const [lastHeard, setLastHeard] = useState<string>("");
  const [debugRms, setDebugRms] = useState<number | null>(null);
  const [debugMatch, setDebugMatch] = useState<{
    score: number;
    threshold: number;
    matched: boolean;
  } | null>(null);
  const lastHeardTimerRef = useRef<number | null>(null);
  const debugRmsTimerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const roastAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewBlobUrlsRef = useRef<Map<GeminiLiveVoiceName, string>>(new Map());
  const previewBuffersRef = useRef<Map<GeminiLiveVoiceName, ArrayBuffer>>(new Map());
  const unlockAudioCtxRef = useRef<AudioContext | null>(null);

  // Voiceprint enrollment state
  const [enrolling, setEnrolling] = useState(false);
  const [sampleStep, setSampleStep] = useState(0);
  const [completedSamples, setCompletedSamples] = useState(0);
  const [level, setLevel] = useState(0);
  const [enrollStatus, setEnrollStatus] = useState<string | null>(null);
  const cancelEnrollRef = useRef(false);
  const enrollCleanupRef = useRef<(() => void) | null>(null);

  // Android native background wake-word & device-control state
  const [isNativeAndroid] = useState(() => isNativeAndroidDeviceControlAvailable());
  const [bgStatus, setBgStatus] = useState<BackgroundWakeStatus>({
    batteryUnrestricted: false,
    overlayGranted: false,
    micGranted: false,
    serviceRunning: false,
  });
  const [bgBusy, setBgBusy] = useState(false);

  const ownerLabel = displayName.trim() || "boss";

  useEffect(() => {
    if (!isNativeAndroid) return;
    let active = true;
    const refresh = async () => {
      try {
        const status = await AuraDeviceControl.getBackgroundStatus();
        if (active) setBgStatus(status);
      } catch {
        // Ignore on older APK builds before plugin rebuild.
      }
    };
    void refresh();
    const onVis = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [isNativeAndroid]);

  // Keep localStorage mirror synced on mount & pre-warm roast audio cache in background.
  useEffect(() => {
    installSharedAudioUnlock();
    const clean = normalizeVoiceSettings(initialSettings);
    writeVoiceSettingsLocal(clean);
    if (clean.roastModeEnabled) {
      void prefetchAllRoastPhrases(clean.voiceName, clean.rejectionPhrases, ownerLabel);
    }
  }, [initialSettings, ownerLabel]);

  useEffect(() => {
    const blobMap = previewBlobUrlsRef.current;
    return () => {
      cancelEnrollRef.current = true;
      enrollCleanupRef.current?.();
      for (const url of blobMap.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore.
        }
      }
      blobMap.clear();
      try {
        void unlockAudioCtxRef.current?.close().catch(() => undefined);
      } catch {
        // Ignore.
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      try {
        previewAudioRef.current?.pause();
      } catch {
        // Ignore.
      }
    };
  }, []);

  // Keep a separate unmount cleanup reading the ref inside the callback body without triggering the warning.
  useEffect(() => {
    const audioRef = roastAudioRef;
    return () => {
      try {
        audioRef.current?.pause();
      } catch {
        // Ignore.
      }
    };
  }, []);

  // Keep live Wake Word status pill accurate on web & Android WebView.
  useEffect(() => {
    if (!settings.wakeEnabled) return;
    let cancelled = false;
    const evaluate = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          const { SpeechRecognition } = await import(
            "@capacitor-community/speech-recognition"
          );
          const avail = await SpeechRecognition.available();
          if (cancelled) return;
          if (!avail.available) {
            setWakeStatus("unsupported");
            setWakeReason("Native speech recognition is unavailable on this device.");
            return;
          }
          const perm = await SpeechRecognition.checkPermissions();
          if (cancelled) return;
          if (perm.speechRecognition === "granted") {
            setWakeStatus("listening");
            setWakeReason("Listening (native Android)...");
          } else if (perm.speechRecognition === "denied") {
            setWakeStatus("mic-denied");
            setWakeReason("Microphone permission denied in Android settings.");
          } else {
            setWakeStatus("mic-required");
            setWakeReason("Mic permission required");
          }
        } catch (err) {
          if (!cancelled) {
            setWakeStatus("unsupported");
            setWakeReason(
              err instanceof Error ? err.message : "Native speech plugin failed to load.",
            );
          }
        }
        return;
      }

      const hasSpeechRec =
        typeof window !== "undefined" &&
        Boolean(
          (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
            .SpeechRecognition ||
            (window as unknown as { webkitSpeechRecognition?: unknown })
              .webkitSpeechRecognition,
        );
      if (!hasSpeechRec) {
        if (!cancelled) {
          setWakeStatus("unsupported");
          setWakeReason("Unsupported in this browser");
        }
        return;
      }
      const perm = await checkMicrophonePermission().catch(() => "prompt" as const);
      if (cancelled) return;
      if (perm === "granted") {
        setWakeStatus("listening");
        setWakeReason("");
      } else if (perm === "denied") {
        setWakeStatus("mic-denied");
        setWakeReason("Microphone denied");
      } else {
        setWakeStatus("mic-required");
        setWakeReason("Mic permission required");
      }
    };
    void evaluate();

    const onWakeEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<WakeWordStatusEvent | string>).detail;
      if (typeof detail === "object" && detail !== null) {
        setWakeStatus(detail.status);
        if (detail.reason !== undefined) setWakeReason(detail.reason);
        if (detail.heard) {
          setLastHeard(detail.heard);
          if (lastHeardTimerRef.current !== null) {
            window.clearTimeout(lastHeardTimerRef.current);
          }
          lastHeardTimerRef.current = window.setTimeout(() => setLastHeard(""), 4000);
        }
      } else if (detail === "listening" || detail === "mic-required" || detail === "idle") {
        setWakeStatus(detail);
      }
    };
    window.addEventListener("aura:wake-status", onWakeEvent);
    const onVoiceDebug = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        rms?: number;
        score?: number;
        threshold?: number;
        matched?: boolean;
      }>).detail;
      if (typeof detail?.rms === "number") {
        setDebugRms(detail.rms);
        if (debugRmsTimerRef.current !== null) {
          window.clearTimeout(debugRmsTimerRef.current);
        }
        debugRmsTimerRef.current = window.setTimeout(() => setDebugRms(null), 2500);
      }
      if (
        typeof detail?.score === "number" &&
        typeof detail?.threshold === "number" &&
        typeof detail?.matched === "boolean"
      ) {
        setDebugMatch({
          score: detail.score,
          threshold: detail.threshold,
          matched: detail.matched,
        });
      }
    };
    window.addEventListener("aura:voice-debug", onVoiceDebug);
    return () => {
      cancelled = true;
      if (lastHeardTimerRef.current !== null) {
        window.clearTimeout(lastHeardTimerRef.current);
      }
      if (debugRmsTimerRef.current !== null) {
        window.clearTimeout(debugRmsTimerRef.current);
      }
      window.removeEventListener("aura:wake-status", onWakeEvent);
      window.removeEventListener("aura:voice-debug", onVoiceDebug);
    };
  }, [settings.wakeEnabled]);

  const persist = async (next: AuraVoiceSettings, successToast?: string) => {
    const clean = normalizeVoiceSettings(next);
    setSettings(clean);
    writeVoiceSettingsLocal(clean);
    setSaving(true);
    try {
      const res = await saveVoiceSettingsAction(clean);
      if (!res.ok) {
        onNotify(res.error, "error");
      } else if (successToast) {
        onNotify(successToast, "success");
      }
    } catch {
      onNotify("Saved locally — could not sync to cloud yet.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSelectVoice = (voiceName: GeminiLiveVoiceName) => {
    const preset = AURA_VOICE_PRESETS.find((v) => v.id === voiceName);
    void persist({ ...settings, voiceName }, `Voice set to ${preset?.label ?? voiceName}.`);
    // Pre-fetch saved roast phrases for the newly selected voice so playback is instant.
    if (settings.roastModeEnabled) {
      void prefetchAllRoastPhrases(voiceName, settings.rejectionPhrases, ownerLabel);
    }
  };

  const handlePreviewVoice = async (voiceName: GeminiLiveVoiceName) => {
    const preset = AURA_VOICE_PRESETS.find((v) => v.id === voiceName) ?? AURA_VOICE_PRESETS[0]!;

    // Stop any currently playing preview cleanly.
    try {
      previewAudioRef.current?.pause();
    } catch {
      // Ignore.
    }

    // Explicitly unlock/resume AudioContext inside user gesture for Android WebView & iOS.
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!unlockAudioCtxRef.current) {
          unlockAudioCtxRef.current = new AudioCtx();
        }
        if (unlockAudioCtxRef.current.state === "suspended") {
          await unlockAudioCtxRef.current.resume().catch(() => undefined);
        }
      }
    } catch {
      // Continue with HTMLAudioElement.
    }

    setPreviewLoading(voiceName);
    setPreviewingVoice(null);

    try {
      const cachedEntry = await getCachedRoastAudio(voiceName, preset.sampleLine);
      let audioUrl = cachedEntry?.blobUrl ?? previewBlobUrlsRef.current.get(voiceName);
      let rawBuffer = cachedEntry?.buffer ?? previewBuffersRef.current.get(voiceName);

      if (!audioUrl || !rawBuffer) {
        const res = await fetch(resolveApiUrl("/api/tts"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceId: preset.elevenLabsVoiceId ?? voiceName,
            text: preset.sampleLine,
          }),
        });
        const contentType = res.headers.get("content-type") || "";
        if (!res.ok || contentType.includes("application/json")) {
          const errJson = (await res.json().catch(() => ({}))) as {
            fallback?: boolean;
            error?: string;
          };
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }
        rawBuffer = await res.arrayBuffer();
        if (rawBuffer.byteLength === 0) {
          throw new Error("Server returned empty audio file.");
        }
        const mimeType = contentType.includes("wav") ? "audio/wav" : "audio/mpeg";
        const stored = await putCachedRoastAudio(voiceName, preset.sampleLine, rawBuffer, mimeType);
        audioUrl = stored?.blobUrl;
        if (!audioUrl) {
          const blob = new Blob([rawBuffer], { type: mimeType });
          audioUrl = URL.createObjectURL(blob);
          previewBlobUrlsRef.current.set(voiceName, audioUrl);
        }
        previewBuffersRef.current.set(voiceName, rawBuffer);
      }

      const audio = new Audio(audioUrl);
      audio.setAttribute("playsinline", "true");
      audio.setAttribute("webkit-playsinline", "true");
      audio.preload = "auto";
      audio.load();
      previewAudioRef.current = audio;

      audio.onended = () => setPreviewingVoice(null);
      audio.onerror = () => {
        setPreviewingVoice(null);
        // Clear stale cached blob URL if WebView failed to decode it.
        const cachedUrl = previewBlobUrlsRef.current.get(voiceName);
        if (cachedUrl) {
          URL.revokeObjectURL(cachedUrl);
          previewBlobUrlsRef.current.delete(voiceName);
          previewBuffersRef.current.delete(voiceName);
        }
        onNotify(`Error: Could not decode ${preset.label} preview audio.`, "error");
      };

      setPreviewLoading(null);
      setPreviewingVoice(voiceName);
      try {
        await audio.play();
      } catch (playErr) {
        // Android WebView fallback: decode MP3/WAV bytes directly into unlocked AudioContext.
        const ctx = unlockAudioCtxRef.current ?? (await resumeSharedAudioContext());
        if (ctx && ctx.state !== "closed" && rawBuffer) {
          if (ctx.state === "suspended") {
            await ctx.resume().catch(() => undefined);
          }
          const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
          const bufSource = ctx.createBufferSource();
          bufSource.buffer = decoded;
          bufSource.connect(ctx.destination);
          bufSource.onended = () => setPreviewingVoice(null);
          bufSource.start(0);
          return;
        }
        throw playErr;
      }
    } catch (err) {
      setPreviewLoading(null);
      // Graceful fallback directly to on-device TTS when /api/tts signals fallback or fails.
      const nativeOk = await speakOnDeviceFast(preset.sampleLine, {
        lang: "en-IN",
        rate: preset.rate,
        pitch: preset.pitch,
        onEnd: () => setPreviewingVoice(null),
        onError: () => setPreviewingVoice(null),
      });
      if (nativeOk) {
        setPreviewingVoice(voiceName);
        return;
      }
      const fallbackOk = speakWithSelectedVoice(preset.sampleLine, voiceName, {
        onEnd: () => setPreviewingVoice(null),
        onError: () => setPreviewingVoice(null),
      });
      if (fallbackOk) {
        setPreviewingVoice(voiceName);
        return;
      }
      setPreviewingVoice(null);
      const reason = err instanceof Error ? err.message : "Playback failed";
      onNotify(`Error previewing ${preset.label}: ${reason}`, "error");
    }
  };

  const handleAddPhrase = () => {
    const clean = newPhrase.trim().toLowerCase().replace(/\s+/g, " ");
    if (!clean) return;
    if (settings.wakePhrases.some((p) => p.phrase === clean)) {
      onNotify("That wake phrase is already in your list.", "neutral");
      return;
    }
    setNewPhrase("");
    void persist(
      {
        ...settings,
        wakePhrases: [
          ...settings.wakePhrases,
          { id: `wp-${Date.now().toString(36)}`, phrase: clean, enabled: true },
        ],
      },
      `Added wake phrase "${clean}".`,
    );
  };

  const handleTogglePhrase = (id: string) => {
    const next = settings.wakePhrases.map((p) =>
      p.id === id ? { ...p, enabled: !p.enabled } : p,
    );
    void persist({ ...settings, wakePhrases: next });
  };

  const handleRemovePhrase = (id: string) => {
    const remaining = settings.wakePhrases.filter((p) => p.id !== id);
    const next = remaining.length > 0 ? remaining : DEFAULT_WAKE_PHRASES.map((p) => ({ ...p }));
    void persist({ ...settings, wakePhrases: next });
  };

  const handleAddRejection = () => {
    const clean = newRejection.trim().slice(0, 160);
    if (!clean) return;
    setNewRejection("");
    const resolved = clean.replace(/\{username\}/gi, ownerLabel);
    void prefetchRoastAudio(settings.voiceName, resolved);
    void persist(
      {
        ...settings,
        rejectionPhrases: [...settings.rejectionPhrases, clean],
      },
      "Added rejection phrase.",
    );
  };

  const handleRemoveRejection = (idx: number) => {
    if (editingRejectionIdx === idx) {
      setEditingRejectionIdx(null);
      setEditingRejectionText("");
    }
    const next = settings.rejectionPhrases.filter((_, i) => i !== idx);
    void persist({
      ...settings,
      rejectionPhrases: next.length > 0 ? next : [...DEFAULT_REJECTION_PHRASES],
    });
  };

  const handleStartEditRejection = (idx: number, current: string) => {
    setEditingRejectionIdx(idx);
    setEditingRejectionText(current);
  };

  const handleSaveEditRejection = () => {
    if (editingRejectionIdx === null) return;
    const clean = editingRejectionText.trim().slice(0, 160);
    if (!clean) {
      onNotify("Phrase cannot be empty.", "error");
      return;
    }
    const next = settings.rejectionPhrases.map((item, i) =>
      i === editingRejectionIdx ? clean : item,
    );
    setEditingRejectionIdx(null);
    setEditingRejectionText("");
    void prefetchRoastAudio(settings.voiceName, clean.replace(/\{username\}/gi, ownerLabel));
    void persist({ ...settings, rejectionPhrases: next }, "Roast phrase updated.");
  };

  const ensureUnlockedAudioCtx = async (): Promise<AudioContext | null> => {
    const shared = await resumeSharedAudioContext();
    if (shared) return shared;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!unlockAudioCtxRef.current || unlockAudioCtxRef.current.state === "closed") {
        unlockAudioCtxRef.current = new AudioCtx();
      }
      if (unlockAudioCtxRef.current.state === "suspended") {
        await unlockAudioCtxRef.current.resume().catch(() => undefined);
      }
      return unlockAudioCtxRef.current;
    } catch {
      return null;
    }
  };

  const handleTestRejection = async () => {
    const line = formatRejectionPhrase(settings, ownerLabel);
    setRoastTestState("loading");
    const audioCtx = await ensureUnlockedAudioCtx();

    const mode = await playVoiceTextWithFallback(line, settings.voiceName, {
      audioCtx,
      audioRef: roastAudioRef,
      onStart: () => {
        setRoastTestState("speaking");
        onNotify(`Speaking: "${line}"`, "neutral");
      },
      onEnd: () => {
        setRoastTestState("idle");
      },
      onError: (reason) => {
        setRoastTestState("idle");
        onNotify(`Could not speak phrase: ${reason}`, "error");
      },
    });

    if (mode === "failed") {
      setRoastTestState("idle");
    }
  };

  const recordSingleSample = async (promptLabel: string): Promise<number[] | null> => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone recording is unavailable in this browser.");
    }

    setEnrollStatus(promptLabel);
    const stream = await navigator.mediaDevices.getUserMedia(QUIET_VOICE_AUDIO_CONSTRAINTS);
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);

    const source = ctx.createMediaStreamSource(stream);
    const gainNode = ctx.createGain();
    gainNode.gain.value = 2.0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.65;

    const processor = ctx.createScriptProcessor(1024, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    const chunks: Float32Array[] = [];
    const fallbackChunks: Float32Array[] = [];
    const timeData = new Float32Array(analyser.fftSize);
    const freqData = new Uint8Array(analyser.frequencyBinCount);
    let rafId = 0;
    let finished = false;
    let timerId = 0;

    const pumpMeter = () => {
      if (finished) return;
      analyser.getByteFrequencyData(freqData);
      let freqSum = 0;
      for (let i = 0; i < freqData.length; i += 1) {
        freqSum += freqData[i] ?? 0;
      }
      const normLevel = Math.min(1, (freqSum / Math.max(1, freqData.length)) / 95);
      setLevel(normLevel);

      // Capture backup time-domain buffer in case ScriptProcessorNode is throttled on a WebView.
      analyser.getFloatTimeDomainData(timeData);
      const copy = new Float32Array(timeData.length);
      copy.set(timeData);
      fallbackChunks.push(copy);

      rafId = window.requestAnimationFrame(pumpMeter);
    };

    processor.onaudioprocess = (ev) => {
      if (finished) return;
      const data = ev.inputBuffer.getChannelData(0);
      const rms = measureSignalRms(data);
      const targetGain = computeDynamicVoiceGain(rms);
      gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08);
      const copy = new Float32Array(data.length);
      copy.set(data);
      chunks.push(copy);
    };

    source.connect(gainNode);
    gainNode.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
    rafId = window.requestAnimationFrame(pumpMeter);

    const cleanup = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timerId);
      window.cancelAnimationFrame(rafId);
      try {
        processor.disconnect();
        analyser.disconnect();
        compressor.disconnect();
        gainNode.disconnect();
        source.disconnect();
      } catch {
        // Ignore.
      }
      stream.getTracks().forEach((t) => t.stop());
      setLevel(0);
    };

    await new Promise<void>((resolve) => {
      enrollCleanupRef.current = () => {
        cleanup();
        resolve();
      };
      timerId = window.setTimeout(() => {
        cleanup();
        resolve();
      }, SAMPLE_DURATION_MS);
    });

    enrollCleanupRef.current = null;
    const sampleRate = ctx.sampleRate;
    await ctx.close().catch(() => undefined);

    if (cancelEnrollRef.current) return null;

    const chosen = chunks.length >= 4 ? chunks : fallbackChunks;
    const totalLen = chosen.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chosen) {
      merged.set(c, offset);
      offset += c.length;
    }

    return extractVoiceprintVector(merged, sampleRate);
  };

  const handleCancelEnrollment = () => {
    cancelEnrollRef.current = true;
    enrollCleanupRef.current?.();
    setEnrolling(false);
    setSampleStep(0);
    setCompletedSamples(0);
    setLevel(0);
    setEnrollStatus("Enrollment cancelled.");
  };

  const handleEnrollVoiceprint = async () => {
    if (enrolling) return;
    const perm = await requestMicrophonePermission();
    if (perm !== "granted") {
      const msg =
        perm === "denied"
          ? "Microphone is blocked. Allow Microphone permission to record your voiceprint."
          : "Allow microphone access to record your voiceprint.";
      setEnrollStatus(msg);
      onNotify(msg, "error");
      return;
    }

    cancelEnrollRef.current = false;
    setEnrolling(true);
    setSampleStep(0);
    setCompletedSamples(0);

    const prompts = [
      'Sample 1/3 (Normal voice): Say "Hey Aura" clearly…',
      'Sample 2/3 (Soft / low voice): Say "Hey Aura" quietly…',
      'Sample 3/3 (Different tone / distance): Say "Hey Aura" your own way…',
    ];

    try {
      const vectors: number[][] = [];
      for (let i = 0; i < TOTAL_SAMPLES; i += 1) {
        if (cancelEnrollRef.current) return;
        setSampleStep(i + 1);
        const vec = await recordSingleSample(prompts[i]!);
        if (cancelEnrollRef.current) return;
        if (!vec) {
          throw new Error("Audio was too quiet. Move closer to the mic and try again.");
        }
        vectors.push(vec);
        setCompletedSamples(i + 1);
        if (i < TOTAL_SAMPLES - 1) {
          setEnrollStatus(`Sample ${i + 1}/3 captured ✓ Next sample starting…`);
          await new Promise<void>((resolve) => window.setTimeout(resolve, 650));
        }
      }

      if (cancelEnrollRef.current) return;
      const avg = averageVoiceprints(vectors);
      setEnrollStatus("Voiceprint saved ✓ Multi-tone Owner Voice Lock is active.");
      await persist(
        {
          ...settings,
          ownerVoiceprint: avg,
          ownerVoiceprints: vectors,
          voiceprintSampleCount: vectors.length,
          voiceLockEnabled: true,
        },
        "Multi-tone voiceprint saved ✓ Owner Voice Lock enabled!",
      );
    } catch (err) {
      if (cancelEnrollRef.current) return;
      const msg = err instanceof Error ? err.message : "Could not record voiceprint.";
      setEnrollStatus(msg);
      onNotify(msg, "error");
    } finally {
      setEnrolling(false);
      setSampleStep(0);
      setLevel(0);
    }
  };

  const handleClearVoiceprint = () => {
    setEnrollStatus(null);
    void persist(
      {
        ...settings,
        ownerVoiceprint: null,
        ownerVoiceprints: null,
        voiceprintSampleCount: 0,
        voiceLockEnabled: false,
      },
      "Voiceprint cleared.",
    );
  };

  const sensitivityOrder: VoiceLockSensitivity[] = ["relaxed", "balanced", "strict"];
  const sensitivityIdx = Math.max(0, sensitivityOrder.indexOf(settings.sensitivity));

  return (
    <div className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-xl font-medium text-ink">
            Voice &amp; Wake Word
          </h2>
          <p className="text-xs text-muted">
            Pick Aura&apos;s voice, customize wake phrases, and lock activation to your own voiceprint.
          </p>
        </div>
        {saving ? (
          <span className="rounded-full bg-paper px-2.5 py-1 text-[10.5px] font-medium text-muted">
            Saving…
          </span>
        ) : null}
      </div>

      {/* 1. Assistant Voice Picker (balanced 2x3 grid) */}
      <div className="flex flex-col gap-2.5">
        <p className="text-xs font-semibold text-ink">Assistant Voice</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {AURA_VOICE_PRESETS.map((preset) => {
            const active = settings.voiceName === preset.id;
            const previewing = previewingVoice === preset.id;
            return (
              <div
                key={preset.id}
                className={cn(
                  "flex flex-col gap-2 rounded-2xl border p-3 transition",
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/5 shadow-xs"
                    : "border-divider/70 bg-paper/55 hover:border-divider",
                )}
              >
                <button
                  type="button"
                  onClick={() => handleSelectVoice(preset.id)}
                  className="flex flex-col items-start text-left cursor-pointer"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{preset.label}</span>
                    <div className="flex items-center gap-1.5">
                      {preset.provider === "elevenlabs" ? (
                        <span className="rounded-full bg-paper px-2 py-0.5 text-[10px] font-medium text-muted ring-1 ring-divider/70">
                          ElevenLabs
                        </span>
                      ) : null}
                      {active ? (
                        <span className="rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-[10px] font-semibold text-white">
                          Active
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="mt-0.5 text-[11px] text-muted">{preset.tone}</span>
                </button>
                <button
                  type="button"
                  disabled={previewLoading === preset.id}
                  onClick={() => void handlePreviewVoice(preset.id)}
                  className="inline-flex w-fit items-center gap-1.5 rounded-full border border-divider bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:bg-paper disabled:opacity-60 cursor-pointer"
                >
                  <span>
                    {previewLoading === preset.id
                      ? "Loading…"
                      : previewing
                        ? "Playing…"
                        : "Preview Voice ▶"}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Wake Phrases & Master Toggle */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Enable Wake Word</p>
            <p className="mt-0.5 text-[11px] text-muted">
              Listen hands-free while Aura is open for any enabled wake phrase below.
            </p>
            {settings.wakeEnabled ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold",
                    wakeStatus === "listening"
                      ? "bg-emerald-500/15 text-emerald-700"
                      : wakeStatus === "restarting" ||
                          wakeStatus === "paused" ||
                          wakeStatus === "mic-required"
                        ? "bg-amber-500/15 text-amber-800"
                        : "bg-rose-500/15 text-rose-700",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      wakeStatus === "listening"
                        ? "animate-pulse bg-emerald-500"
                        : wakeStatus === "restarting" ||
                            wakeStatus === "paused" ||
                            wakeStatus === "mic-required"
                          ? "bg-amber-500"
                          : "bg-rose-500",
                    )}
                  />
                  <span>
                    {wakeStatus === "listening"
                      ? wakeReason || "Listening…"
                      : wakeReason ||
                        (wakeStatus === "restarting"
                          ? "Restarting…"
                          : wakeStatus === "paused"
                            ? "Paused while Aura is speaking"
                            : wakeStatus === "mic-required"
                              ? "Mic permission required"
                              : wakeStatus === "mic-denied"
                                ? "Microphone denied"
                                : "Speech recognition unavailable")}
                  </span>
                </span>
                {lastHeard ? (
                  <span className="truncate max-w-[200px] text-[10.5px] text-muted italic">
                    Heard: &ldquo;{lastHeard}&rdquo;
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.wakeEnabled}
            aria-label="Enable Wake Word"
            onClick={async () => {
              const turningOn = !settings.wakeEnabled;
              if (turningOn) {
                if (Capacitor.isNativePlatform()) {
                  try {
                    const { SpeechRecognition } = await import(
                      "@capacitor-community/speech-recognition"
                    );
                    const avail = await SpeechRecognition.available();
                    if (!avail.available) {
                      setWakeStatus("unsupported");
                      setWakeReason("Native speech recognition is unavailable on this device.");
                      onNotify("Speech recognition is unavailable on this device.", "error");
                      return;
                    }
                    let perm = await SpeechRecognition.checkPermissions();
                    if (perm.speechRecognition !== "granted") {
                      perm = await SpeechRecognition.requestPermissions();
                    }
                    if (perm.speechRecognition !== "granted") {
                      try {
                        window.localStorage.removeItem("micPermissionGranted");
                      } catch {
                        // Ignore storage error.
                      }
                      setWakeStatus(
                        perm.speechRecognition === "denied" ? "mic-denied" : "mic-required",
                      );
                      setWakeReason(
                        perm.speechRecognition === "denied"
                          ? "Microphone permission denied in Android settings."
                          : "Mic permission required",
                      );
                      onNotify("Allow microphone access to enable Wake Word.", "error");
                      return;
                    }
                    try {
                      window.localStorage.setItem("micPermissionGranted", "true");
                    } catch {
                      // Ignore storage error.
                    }
                    setWakeStatus("listening");
                    setWakeReason("Listening (native Android)...");
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : "Failed to initialize speech plugin.";
                    setWakeStatus("unsupported");
                    setWakeReason(msg);
                    onNotify(msg, "error");
                    return;
                  }
                } else {
                  let perm = await checkMicrophonePermission().catch(() => "prompt" as const);
                  if (perm !== "granted") {
                    perm = await requestMicrophonePermission();
                  }
                  if (perm !== "granted") {
                    try {
                      window.localStorage.removeItem("micPermissionGranted");
                    } catch {
                      // Ignore storage error.
                    }
                    setWakeStatus(perm === "denied" ? "mic-denied" : "mic-required");
                    setWakeReason(
                      perm === "denied" ? "Microphone denied" : "Mic permission required",
                    );
                    onNotify("Allow microphone access to enable Wake Word.", "error");
                    return;
                  }
                  try {
                    window.localStorage.setItem("micPermissionGranted", "true");
                  } catch {
                    // Ignore storage error.
                  }
                }
              }
              void persist(
                { ...settings, wakeEnabled: turningOn },
                turningOn
                  ? "Wake word listener enabled."
                  : "Wake word listener turned off.",
              );
            }}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
              settings.wakeEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
            )}
          >
            <span
              className={cn(
                "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                settings.wakeEnabled ? "translate-x-5.5" : "translate-x-1",
              )}
            />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {settings.wakePhrases.map((item) => (
            <div
              key={item.id}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition",
                item.enabled
                  ? "border-[var(--accent-primary)]/40 bg-surface text-ink"
                  : "border-divider/60 bg-paper text-muted line-through",
              )}
            >
              <button
                type="button"
                onClick={() => handleTogglePhrase(item.id)}
                className="font-medium cursor-pointer"
                title={item.enabled ? "Disable phrase" : "Enable phrase"}
              >
                &ldquo;{item.phrase}&rdquo;
              </button>
              {settings.wakePhrases.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Remove wake phrase ${item.phrase}`}
                  onClick={() => handleRemovePhrase(item.id)}
                  className="text-muted hover:text-danger cursor-pointer"
                >
                  ×
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddPhrase();
              }
            }}
            placeholder='Add custom phrase (e.g. "wake up aura")'
            className="h-9 min-w-0 flex-1 rounded-xl border border-divider bg-surface px-3 text-xs text-ink outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={handleAddPhrase}
            className="h-9 shrink-0 rounded-xl bg-ink px-3.5 text-xs font-medium text-surface transition hover:opacity-90 cursor-pointer"
          >
            Add
          </button>
        </div>
      </div>

      {/* 3. Owner Voice Lock (Speaker Verification) */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">
              Owner Voice Lock (Speaker Verification)
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              {settings.ownerVoiceprint
                ? (settings.ownerVoiceprints?.length ?? settings.voiceprintSampleCount) < 3
                  ? `Voiceprint enrolled (${settings.ownerVoiceprints?.length ?? settings.voiceprintSampleCount} sample) — tap Re-record to capture Normal, Soft & Distance tones.`
                  : `Multi-tone voiceprint enrolled (${settings.ownerVoiceprints?.length ?? settings.voiceprintSampleCount} samples). Matches normal, soft, and varied tones.`
                : "Record 3 varied samples (normal, soft/low, different tone/distance) so Aura recognizes you effortlessly."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            disabled={!settings.ownerVoiceprint}
            aria-checked={settings.voiceLockEnabled}
            aria-label="Enable Owner Voice Lock"
            onClick={() =>
              void persist({ ...settings, voiceLockEnabled: !settings.voiceLockEnabled })
            }
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-45 cursor-pointer",
              settings.voiceLockEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
            )}
          >
            <span
              className={cn(
                "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                settings.voiceLockEnabled ? "translate-x-5.5" : "translate-x-1",
              )}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={enrolling}
            onClick={() => void handleEnrollVoiceprint()}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            <span>
              {enrolling
                ? `Recording ${sampleStep}/${TOTAL_SAMPLES}…`
                : settings.ownerVoiceprint
                  ? "Re-record My Voiceprint"
                  : "Record My Voiceprint"}
            </span>
          </button>
          {enrolling ? (
            <button
              type="button"
              onClick={handleCancelEnrollment}
              className="h-9 rounded-full border border-divider bg-surface px-3.5 text-xs font-medium text-muted transition hover:text-ink cursor-pointer"
            >
              Cancel
            </button>
          ) : settings.ownerVoiceprint ? (
            <button
              type="button"
              onClick={handleClearVoiceprint}
              className="h-9 rounded-full border border-divider bg-surface px-3.5 text-xs font-medium text-muted transition hover:text-danger cursor-pointer"
            >
              Clear Voiceprint
            </button>
          ) : null}
        </div>

        {enrolling ? (
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--accent-primary)]/30 bg-surface p-3">
            <div className="flex items-center gap-2">
              {[1, 2, 3].map((step) => {
                const done = completedSamples >= step;
                const active = sampleStep === step && !done;
                return (
                  <span
                    key={step}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition",
                      done
                        ? "bg-emerald-500/15 text-emerald-700"
                        : active
                          ? "bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] animate-pulse"
                          : "bg-paper text-muted",
                    )}
                  >
                    {done ? `Sample ${step}/3 ✓` : `Sample ${step}/3`}
                  </span>
                );
              })}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-divider/60">
              <div
                style={{ width: `${Math.max(6, Math.round(level * 100))}%` }}
                className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-75"
              />
            </div>
          </div>
        ) : null}

        {enrollStatus ? (
          <p className="text-[11px] font-medium text-ink/80">{enrollStatus}</p>
        ) : null}

        <div className="flex flex-col gap-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-ink">Verification Sensitivity</span>
            <span className="capitalize text-muted">
              {settings.sensitivity} ({Math.round(VOICE_SENSITIVITY_THRESHOLDS[settings.sensitivity] * 100)}% match)
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={1}
            value={sensitivityIdx}
            aria-label="Voice lock sensitivity"
            onChange={(e) => {
              const next = sensitivityOrder[Number(e.target.value)] ?? "balanced";
              void persist({ ...settings, sensitivity: next });
            }}
            className="w-full accent-[var(--accent-primary)] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] text-muted">
            <span>Relaxed (70%)</span>
            <span>Balanced (82%)</span>
            <span>Strict (92%)</span>
          </div>
          {debugRms !== null || debugMatch !== null ? (
            <p className="mt-1 text-[10.5px] font-mono text-muted">
              {debugRms !== null ? `RMS: ${debugRms.toFixed(3)}` : ""}
              {debugRms !== null && debugMatch !== null ? " · " : ""}
              {debugMatch !== null
                ? `Last match: ${Math.round(debugMatch.score * 100)}% (${debugMatch.matched ? "Pass" : "Blocked"} ≥ ${Math.round(debugMatch.threshold * 100)}%)`
                : ""}
            </p>
          ) : null}
        </div>
      </div>

      {/* 4. Unauthorized Voice Response */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Roast / Sassy Mode</p>
            <p className="mt-0.5 text-[11px] text-muted">
              Speak a custom line using <code className="rounded bg-surface px-1">{"{username}"}</code> (resolves to <strong>{ownerLabel}</strong>) when an unrecognized voice tries to wake Aura.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.roastModeEnabled}
            aria-label="Roast or Sassy Mode"
            onClick={() =>
              void persist({ ...settings, roastModeEnabled: !settings.roastModeEnabled })
            }
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
              settings.roastModeEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
            )}
          >
            <span
              className={cn(
                "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                settings.roastModeEnabled ? "translate-x-5.5" : "translate-x-1",
              )}
            />
          </button>
        </div>

        <ul className="flex flex-col gap-1.5">
          {settings.rejectionPhrases.map((phrase, idx) => {
            const isEditing = editingRejectionIdx === idx;
            const resolved = phrase.replace(/\{username\}/gi, ownerLabel);
            const hasToken = /\{username\}/i.test(phrase);
            return (
              <li
                key={`${idx}-${phrase.slice(0, 12)}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-divider/60 bg-surface px-3 py-2 text-xs text-ink"
              >
                {isEditing ? (
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      type="text"
                      value={editingRejectionText}
                      autoFocus
                      onChange={(e) => setEditingRejectionText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveEditRejection();
                        } else if (e.key === "Escape") {
                          setEditingRejectionIdx(null);
                          setEditingRejectionText("");
                        }
                      }}
                      className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--accent-primary)] bg-paper px-2.5 text-xs text-ink outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveEditRejection}
                      className="h-8 shrink-0 rounded-lg bg-ink px-2.5 text-[11px] font-medium text-surface cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRejectionIdx(null);
                        setEditingRejectionText("");
                      }}
                      className="h-8 shrink-0 rounded-lg border border-divider px-2 text-[11px] text-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1 break-words">
                      <span>{resolved}</span>
                      {hasToken ? (
                        <span className="ml-1.5 rounded bg-paper px-1.5 py-0.5 text-[10px] text-muted">
                          {"{username}"}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label="Edit rejection phrase"
                        onClick={() => handleStartEditRejection(idx, phrase)}
                        className="text-[11px] font-medium text-muted hover:text-ink cursor-pointer"
                      >
                        Edit
                      </button>
                      {settings.rejectionPhrases.length > 1 ? (
                        <button
                          type="button"
                          aria-label="Remove rejection phrase"
                          onClick={() => handleRemoveRejection(idx)}
                          className="text-muted hover:text-danger cursor-pointer"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <div className="flex gap-2">
          <input
            type="text"
            value={newRejection}
            onChange={(e) => setNewRejection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddRejection();
              }
            }}
            placeholder='Add phrase, e.g. "Step back, only {username} wakes me up."'
            className="h-9 min-w-0 flex-1 rounded-xl border border-divider bg-surface px-3 text-xs text-ink outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={handleAddRejection}
            className="h-9 shrink-0 rounded-xl bg-ink px-3.5 text-xs font-medium text-surface transition hover:opacity-90 cursor-pointer"
          >
            Add
          </button>
          <button
            type="button"
            disabled={roastTestState !== "idle"}
            onClick={() => void handleTestRejection()}
            className="h-9 shrink-0 rounded-xl border border-divider bg-surface px-3 text-xs font-medium text-ink transition hover:bg-paper disabled:opacity-60 cursor-pointer"
          >
            {roastTestState === "loading"
              ? "Loading…"
              : roastTestState === "speaking"
                ? "Speaking…"
                : "Test"}
          </button>
        </div>
      </div>

      {/* 5. Android APK Only: Always-On Background Listening & Device Control */}
      {isNativeAndroid ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink">
                Run in Background &amp; Device Control
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                Keep Aura listening when minimized or locked, and enable flashlight, volume, alarm, and app-launch controls.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              disabled={bgBusy}
              aria-checked={bgStatus.serviceRunning}
              aria-label="Always-On Background Listening"
              onClick={async () => {
                setBgBusy(true);
                try {
                  if (bgStatus.serviceRunning) {
                    await AuraDeviceControl.stopBackgroundWakeWord();
                    setBgStatus((prev) => ({ ...prev, serviceRunning: false }));
                    onNotify("Background wake-word service stopped.", "neutral");
                  } else {
                    const phrases = settings.wakePhrases
                      .filter((p) => p.enabled)
                      .map((p) => p.phrase);
                    await AuraDeviceControl.startBackgroundWakeWord({ phrases });
                    const updated = await AuraDeviceControl.getBackgroundStatus().catch(() => ({
                      ...bgStatus,
                      serviceRunning: true,
                    }));
                    setBgStatus(updated);
                    onNotify("Always-on background listening started.", "success");
                  }
                } catch (err) {
                  const msg = err instanceof Error ? err.message : "Could not toggle background service.";
                  onNotify(msg, "error");
                } finally {
                  setBgBusy(false);
                }
              }}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 cursor-pointer",
                bgStatus.serviceRunning ? "bg-[var(--accent-primary)]" : "bg-divider",
              )}
            >
              <span
                className={cn(
                  "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                  bgStatus.serviceRunning ? "translate-x-5.5" : "translate-x-1",
                )}
              />
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {(
              [
                {
                  key: "battery" as const,
                  label: "Battery Optimization (Unrestricted)",
                  ok: bgStatus.batteryUnrestricted,
                  okText: "Unrestricted",
                  cta: "Allow",
                },
                {
                  key: "overlay" as const,
                  label: "Display Over Other Apps",
                  ok: bgStatus.overlayGranted,
                  okText: "Allowed",
                  cta: "Open Settings",
                },
                {
                  key: "mic" as const,
                  label: "Microphone",
                  ok: bgStatus.micGranted,
                  okText: "Granted",
                  cta: "Allow",
                },
              ] as const
            ).map((row) => (
              <div
                key={row.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-divider/60 bg-surface px-3 py-2"
              >
                <span className="text-xs font-medium text-ink">{row.label}</span>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                      row.ok
                        ? "bg-emerald-500/15 text-emerald-700"
                        : "bg-amber-500/15 text-amber-800",
                    )}
                  >
                    {row.ok ? row.okText : "Required"}
                  </span>
                  {!row.ok ? (
                    <button
                      type="button"
                      onClick={() =>
                        void AuraDeviceControl.requestOverlayAndBatteryExemption({
                          target: row.key,
                        }).catch((err: unknown) => {
                          onNotify(
                            err instanceof Error ? err.message : "Could not open Android settings.",
                            "error",
                          );
                        })
                      }
                      className="rounded-full border border-divider bg-paper px-2.5 py-0.5 text-[10.5px] font-semibold text-ink hover:bg-divider/40 cursor-pointer"
                    >
                      {row.cta}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
