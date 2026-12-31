// Shared voice picker, wake-word, speaker-verification (voiceprint), and rejection-phrase
// configuration. Client- and server-safe (no server imports or secrets).

export const GEMINI_LIVE_VOICE_NAMES = [
  "Aoede",
  "Puck",
  "Charon",
  "Kore",
  "Fenrir",
] as const;

export type GeminiLiveVoiceName = (typeof GEMINI_LIVE_VOICE_NAMES)[number];

export interface VoicePresetOption {
  id: GeminiLiveVoiceName;
  label: string;
  tone: string;
  sampleLine: string;
  /** Subtle fallback pitch/rate hints for browser speechSynthesis preview/TTS. */
  pitch: number;
  rate: number;
  preferGender: "female" | "male" | "neutral";
}

export const AURA_VOICE_PRESETS: ReadonlyArray<VoicePresetOption> = [
  {
    id: "Aoede",
    label: "Aoede",
    tone: "Warm, calm & natural",
    sampleLine: "Hey! I'm Aura. Everything in your workspace is ready whenever you are.",
    pitch: 1.05,
    rate: 1.0,
    preferGender: "female",
  },
  {
    id: "Puck",
    label: "Puck",
    tone: "Upbeat, quick & lively",
    sampleLine: "Hey there! Ready to knock out today's goals and keep the streak alive?",
    pitch: 1.12,
    rate: 1.08,
    preferGender: "male",
  },
  {
    id: "Charon",
    label: "Charon",
    tone: "Deep, steady & focused",
    sampleLine: "Good to hear you. Tell me what you want to schedule or check off next.",
    pitch: 0.85,
    rate: 0.96,
    preferGender: "male",
  },
  {
    id: "Kore",
    label: "Kore",
    tone: "Crisp, clear & composed",
    sampleLine: "Aura Live is active. Ask me anything about your tasks, habits, or calendar.",
    pitch: 1.0,
    rate: 1.02,
    preferGender: "female",
  },
  {
    id: "Fenrir",
    label: "Fenrir",
    tone: "Bold, energetic & sharp",
    sampleLine: "Let's move. Say the word and I'll handle your tasks and schedule.",
    pitch: 0.92,
    rate: 1.05,
    preferGender: "male",
  },
];

export type VoiceLockSensitivity = "strict" | "balanced" | "relaxed";

export const VOICE_SENSITIVITY_THRESHOLDS: Readonly<Record<VoiceLockSensitivity, number>> = {
  strict: 0.92,
  balanced: 0.82,
  relaxed: 0.7,
};

export interface WakePhraseItem {
  id: string;
  phrase: string;
  enabled: boolean;
}

export interface AuraVoiceSettings {
  voiceName: GeminiLiveVoiceName;
  wakeEnabled: boolean;
  wakePhrases: WakePhraseItem[];
  voiceLockEnabled: boolean;
  sensitivity: VoiceLockSensitivity;
  ownerVoiceprint: number[] | null;
  voiceprintSampleCount: number;
  roastModeEnabled: boolean;
  rejectionPhrases: string[];
}

export const VOICE_SETTINGS_STORAGE_KEY = "aura-voice-settings-v1";
export const VOICE_SETTINGS_EVENT = "aura:voice-settings-change";
export const VOICEPRINT_VECTOR_LENGTH = 24;

export const DEFAULT_WAKE_PHRASES: ReadonlyArray<WakePhraseItem> = [
  { id: "wp-hey-aura", phrase: "hey aura", enabled: true },
  { id: "wp-feel-aura", phrase: "i feel the aura", enabled: true },
];

export const DEFAULT_REJECTION_PHRASES: ReadonlyArray<string> = [
  "Nice try, you don't sound like {username}.",
  "Voice mismatch — step aside, only {username} gets to wake me up.",
  "Access denied. I only answer to {username}.",
  "Impostor alert! Only {username} has the keys to Aura.",
];

export const DEFAULT_VOICE_SETTINGS: AuraVoiceSettings = {
  voiceName: "Aoede",
  wakeEnabled: false,
  wakePhrases: DEFAULT_WAKE_PHRASES.map((p) => ({ ...p })),
  voiceLockEnabled: false,
  sensitivity: "balanced",
  ownerVoiceprint: null,
  voiceprintSampleCount: 0,
  roastModeEnabled: true,
  rejectionPhrases: [...DEFAULT_REJECTION_PHRASES],
};

export function isValidGeminiLiveVoice(raw: unknown): raw is GeminiLiveVoiceName {
  return (
    typeof raw === "string" &&
    (GEMINI_LIVE_VOICE_NAMES as ReadonlyArray<string>).includes(raw)
  );
}

export function normalizeVoiceSettings(raw: unknown): AuraVoiceSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_VOICE_SETTINGS,
      wakePhrases: DEFAULT_WAKE_PHRASES.map((p) => ({ ...p })),
      rejectionPhrases: [...DEFAULT_REJECTION_PHRASES],
    };
  }
  const obj = raw as Partial<Record<keyof AuraVoiceSettings, unknown>>;

  const voiceName: GeminiLiveVoiceName = isValidGeminiLiveVoice(obj.voiceName)
    ? obj.voiceName
    : "Aoede";

  const wakeEnabled = Boolean(obj.wakeEnabled);

  let wakePhrases: WakePhraseItem[] = [];
  if (Array.isArray(obj.wakePhrases)) {
    const seen = new Set<string>();
    for (const item of obj.wakePhrases.slice(0, 12)) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<WakePhraseItem>;
      const clean =
        typeof rec.phrase === "string"
          ? rec.phrase.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 48)
          : "";
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      wakePhrases.push({
        id:
          typeof rec.id === "string" && rec.id.trim()
            ? rec.id.trim().slice(0, 48)
            : `wp-${seen.size}`,
        phrase: clean,
        enabled: rec.enabled !== false,
      });
    }
  }
  if (wakePhrases.length === 0) {
    wakePhrases = DEFAULT_WAKE_PHRASES.map((p) => ({ ...p }));
  }

  const sensitivity: VoiceLockSensitivity =
    obj.sensitivity === "strict" ||
    obj.sensitivity === "balanced" ||
    obj.sensitivity === "relaxed"
      ? obj.sensitivity
      : "balanced";

  let ownerVoiceprint: number[] | null = null;
  if (
    Array.isArray(obj.ownerVoiceprint) &&
    obj.ownerVoiceprint.length === VOICEPRINT_VECTOR_LENGTH &&
    obj.ownerVoiceprint.every((n) => typeof n === "number" && Number.isFinite(n))
  ) {
    ownerVoiceprint = normalizeVector(obj.ownerVoiceprint);
  }

  const voiceprintSampleCount =
    ownerVoiceprint &&
    typeof obj.voiceprintSampleCount === "number" &&
    Number.isFinite(obj.voiceprintSampleCount)
      ? Math.max(0, Math.min(20, Math.round(obj.voiceprintSampleCount)))
      : ownerVoiceprint
        ? 3
        : 0;

  const voiceLockEnabled = Boolean(obj.voiceLockEnabled) && ownerVoiceprint !== null;
  const roastModeEnabled = obj.roastModeEnabled !== false;

  let rejectionPhrases: string[] = [];
  if (Array.isArray(obj.rejectionPhrases)) {
    rejectionPhrases = obj.rejectionPhrases
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 12);
  }
  if (rejectionPhrases.length === 0) {
    rejectionPhrases = [...DEFAULT_REJECTION_PHRASES];
  }

  return {
    voiceName,
    wakeEnabled,
    wakePhrases,
    voiceLockEnabled,
    sensitivity,
    ownerVoiceprint,
    voiceprintSampleCount,
    roastModeEnabled,
    rejectionPhrases,
  };
}

export function readVoiceSettingsLocal(): AuraVoiceSettings {
  if (typeof window === "undefined") {
    return normalizeVoiceSettings(null);
  }
  try {
    const raw = window.localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (raw) {
      return normalizeVoiceSettings(JSON.parse(raw));
    }
    // Migrate legacy wake-phrase toggle cleanly on first load.
    const legacyWake = window.localStorage.getItem("aura-live-wake-phrase-v1") === "true";
    return normalizeVoiceSettings({ wakeEnabled: legacyWake });
  } catch {
    return normalizeVoiceSettings(null);
  }
}

export function writeVoiceSettingsLocal(next: AuraVoiceSettings): void {
  if (typeof window === "undefined") return;
  const clean = normalizeVoiceSettings(next);
  try {
    window.localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    window.localStorage.setItem("aura-live-wake-phrase-v1", clean.wakeEnabled ? "true" : "false");
  } catch {
    // Ignore storage quota errors.
  }
  window.dispatchEvent(new CustomEvent<AuraVoiceSettings>(VOICE_SETTINGS_EVENT, { detail: clean }));
  window.dispatchEvent(
    new CustomEvent<boolean>("aura:wake-phrase-change", { detail: clean.wakeEnabled }),
  );
}

/**
 * Fuzzy case-insensitive wake-phrase matcher against the user's configured enabled phrases.
 */
export function matchConfiguredWakePhrase(
  transcript: string,
  phrases: ReadonlyArray<WakePhraseItem>,
): string | null {
  const normalized = transcript
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return null;

  for (const item of phrases) {
    if (!item.enabled) continue;
    const target = item.phrase
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!target) continue;
    if (normalized.includes(target)) return item.phrase;

    // Minor Web Speech recognition fuzzy variants for default Aura phrases.
    if (target === "hey aura" && /\b(?:hey|hay|hi)\s+(?:aura|ora|auraa|laura)\b/.test(normalized)) {
      return item.phrase;
    }
    if (
      target === "i feel the aura" &&
      /\bi\s+feel\s+(?:the\s+)?(?:aura|ora|auraa)\b/.test(normalized)
    ) {
      return item.phrase;
    }
  }
  return null;
}

export function formatRejectionPhrase(
  settings: Pick<AuraVoiceSettings, "roastModeEnabled" | "rejectionPhrases">,
  rawUsername?: string | null,
): string {
  const username = (rawUsername ?? "").trim() || "boss";
  if (!settings.roastModeEnabled) {
    return `Voice not recognized. Only ${username} can wake Aura.`;
  }
  const pool =
    settings.rejectionPhrases.length > 0
      ? settings.rejectionPhrases
      : DEFAULT_REJECTION_PHRASES;
  const template = pool[Math.floor(Math.random() * pool.length)] ?? DEFAULT_REJECTION_PHRASES[0]!;
  return template.replace(/\{username\}/gi, username);
}

// ── Lightweight Acoustic Speaker-Feature Extractor & Cosine Matcher ──────────

function normalizeVector(vec: ReadonlyArray<number>): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const v = vec[i] ?? 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm <= 1e-8) {
    return new Array<number>(vec.length).fill(0);
  }
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export function cosineSimilarity(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    magA += va * va;
    magB += vb * vb;
  }
  if (magA <= 1e-8 || magB <= 1e-8) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function averageVoiceprints(vectors: ReadonlyArray<ReadonlyArray<number>>): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0]!.length;
  const sum = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dim; i += 1) {
      sum[i] = (sum[i] ?? 0) + (vec[i] ?? 0);
    }
  }
  return normalizeVector(sum.map((v) => v / vectors.length));
}

export function verifyVoiceprint(
  probe: ReadonlyArray<number>,
  enrolled: ReadonlyArray<number>,
  sensitivity: VoiceLockSensitivity,
): { matched: boolean; score: number; threshold: number } {
  const threshold = VOICE_SENSITIVITY_THRESHOLDS[sensitivity];
  const score = cosineSimilarity(probe, enrolled);
  return {
    matched: score >= threshold,
    score: Math.round(score * 1000) / 1000,
    threshold,
  };
}

// 16 logarithmically spaced voice-critical center frequencies (90 Hz – 3800 Hz).
const VOICE_BAND_FREQS_HZ: ReadonlyArray<number> = [
  95, 130, 175, 230, 300, 390, 500, 640, 810, 1020, 1280, 1600, 1980, 2450, 3020, 3700,
];

function goertzelPower(frame: Float32Array, freqHz: number, sampleRate: number): number {
  const n = frame.length;
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i += 1) {
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / Math.max(1, n - 1));
    const s0 = (frame[i] ?? 0) * w + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / Math.max(1, n * n);
}

function estimatePitchHz(frame: Float32Array, sampleRate: number): number {
  const minLag = Math.max(2, Math.floor(sampleRate / 380));
  const maxLag = Math.min(frame.length - 2, Math.floor(sampleRate / 70));
  let bestLag = 0;
  let bestCorr = 0;
  let zeroLag = 0;
  for (let i = 0; i < frame.length; i += 1) {
    const s = frame[i] ?? 0;
    zeroLag += s * s;
  }
  if (zeroLag <= 1e-6) return 0;

  for (let lag = minLag; lag <= maxLag; lag += 2) {
    let corr = 0;
    for (let i = 0; i < frame.length - lag; i += 2) {
      corr += (frame[i] ?? 0) * (frame[i + lag] ?? 0);
    }
    const normCorr = corr / zeroLag;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }
  return bestCorr > 0.25 && bestLag > 0 ? sampleRate / bestLag : 0;
}

/**
 * Extracts a compact, L2-normalized 24-dimensional speaker feature vector from raw mono PCM:
 * - 16 log-power spectral band energies (Goertzel across 95–3700 Hz)
 * - 8 prosodic/timbral stats (mean/std F0 pitch, ZCR, RMS envelope, spectral centroid & rolloff,
 *   low/mid ratio, mid/high ratio).
 */
export function extractVoiceprintVector(
  samples: Float32Array,
  sampleRate: number,
): number[] | null {
  if (!samples || samples.length < Math.floor(sampleRate * 0.25)) {
    return null;
  }

  const frameSize = Math.min(1024, Math.max(256, Math.round(sampleRate * 0.032)));
  const hop = Math.floor(frameSize / 2);

  // Measure frame energies to keep only voiced/active frames above noise floor.
  const frameRms: number[] = [];
  let maxRms = 0;
  for (let start = 0; start + frameSize <= samples.length; start += hop) {
    let sumSq = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const s = samples[start + i] ?? 0;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    frameRms.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 0.008) {
    return null; // Too quiet / silence.
  }

  const activeThreshold = Math.max(0.01, maxRms * 0.22);
  const bandAccum = new Array<number>(VOICE_BAND_FREQS_HZ.length).fill(0);
  const pitches: number[] = [];
  let zcrAccum = 0;
  let rmsAccum = 0;
  let centroidAccum = 0;
  let rolloffAccum = 0;
  let activeCount = 0;

  for (let fIdx = 0; fIdx < frameRms.length; fIdx += 1) {
    const rms = frameRms[fIdx] ?? 0;
    if (rms < activeThreshold) continue;
    const start = fIdx * hop;
    const frame = samples.subarray(start, start + frameSize);
    activeCount += 1;
    rmsAccum += rms;

    let zcr = 0;
    for (let i = 1; i < frame.length; i += 1) {
      if (((frame[i] ?? 0) >= 0) !== ((frame[i - 1] ?? 0) >= 0)) zcr += 1;
    }
    zcrAccum += zcr / frame.length;

    const pitch = estimatePitchHz(frame, sampleRate);
    if (pitch >= 70 && pitch <= 380) pitches.push(pitch);

    let totalPower = 0;
    let weightedFreq = 0;
    const framePowers: number[] = [];
    for (let b = 0; b < VOICE_BAND_FREQS_HZ.length; b += 1) {
      const freq = VOICE_BAND_FREQS_HZ[b]!;
      const pwr = goertzelPower(frame, freq, sampleRate);
      framePowers.push(pwr);
      bandAccum[b] = (bandAccum[b] ?? 0) + Math.log1p(pwr * 10000);
      totalPower += pwr;
      weightedFreq += pwr * freq;
    }
    if (totalPower > 1e-12) {
      centroidAccum += weightedFreq / totalPower;
      let running = 0;
      let rollFreq = VOICE_BAND_FREQS_HZ[VOICE_BAND_FREQS_HZ.length - 1]!;
      for (let b = 0; b < framePowers.length; b += 1) {
        running += framePowers[b]!;
        if (running >= totalPower * 0.85) {
          rollFreq = VOICE_BAND_FREQS_HZ[b]!;
          break;
        }
      }
      rolloffAccum += rollFreq;
    }
  }

  if (activeCount < 3) {
    return null;
  }

  const avgBands = bandAccum.map((v) => v / activeCount);
  const bandMean = avgBands.reduce((a, b) => a + b, 0) / avgBands.length;
  // Mean-subtract log band energies for microphone volume invariance (cepstral-like shape).
  const shapedBands = avgBands.map((v) => v - bandMean);

  const avgPitch =
    pitches.length > 0 ? pitches.reduce((a, b) => a + b, 0) / pitches.length : 150;
  const pitchVar =
    pitches.length > 1
      ? pitches.reduce((acc, p) => acc + (p - avgPitch) ** 2, 0) / pitches.length
      : 0;
  const avgZcr = zcrAccum / activeCount;
  const avgRms = rmsAccum / activeCount;
  const avgCentroid = centroidAccum / activeCount;
  const avgRolloff = rolloffAccum / activeCount;

  const lowE = (avgBands.slice(0, 5).reduce((a, b) => a + b, 0) / 5) || 0.001;
  const midE = (avgBands.slice(5, 11).reduce((a, b) => a + b, 0) / 6) || 0.001;
  const highE = (avgBands.slice(11).reduce((a, b) => a + b, 0) / 5) || 0.001;

  const rawVector: number[] = [
    ...shapedBands, // 16 dims
    (avgPitch - 160) / 80, // pitch mean (centered, strong speaker cue)
    Math.sqrt(pitchVar) / 50, // pitch spread
    (avgZcr - 0.08) * 8, // zero-crossing rate
    Math.min(1, avgRms * 5) - 0.3, // energy envelope
    (avgCentroid - 1200) / 900, // spectral centroid
    (avgRolloff - 2200) / 1100, // spectral rolloff
    lowE / midE - 1, // low/mid ratio
    midE / highE - 1, // mid/high ratio
  ];

  return normalizeVector(rawVector);
}

/**
 * Speaks arbitrary text using Aura's TTS endpoint (`/api/ai/voice-preview` POST)
 * with `<audio playsInline>` + unlocked `AudioContext` so playback works inside
 * Android WebView, falling back to `window.speechSynthesis` only if the API fails.
 */
export async function playVoiceTextWithFallback(
  text: string,
  voiceName: GeminiLiveVoiceName,
  opts?: {
    audioCtx?: AudioContext | null;
    audioRef?: { current: HTMLAudioElement | null };
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
    timeoutMs?: number;
  },
): Promise<"tts" | "speech-synthesis" | "failed"> {
  if (typeof window === "undefined") {
    opts?.onError?.("Audio playback is unavailable.");
    return "failed";
  }
  const clean = text.trim().slice(0, 240);
  if (!clean) {
    opts?.onError?.("Phrase is empty.");
    return "failed";
  }

  // Stop any previously playing clip cleanly.
  try {
    opts?.audioRef?.current?.pause();
  } catch {
    // Ignore.
  }

  // Unlock/resume AudioContext synchronously inside the user tap gesture (Android WebView / iOS).
  let tempCtx: AudioContext | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = opts?.audioCtx ?? new AudioCtx();
      if (!opts?.audioCtx) tempCtx = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
    }
  } catch {
    // Continue with HTMLAudioElement.
  }

  const closeTempCtx = () => {
    if (tempCtx) {
      void tempCtx.close().catch(() => undefined);
      tempCtx = null;
    }
  };

  let ttsError = "TTS endpoint unreachable";
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), opts?.timeoutMs ?? 12000);

  try {
    const res = await fetch("/api/ai/voice-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voice: voiceName, text: clean }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      ttsError = errJson.error || `HTTP ${res.status}`;
      throw new Error(ttsError);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.setAttribute("playsinline", "true");
    audio.setAttribute("webkit-playsinline", "true");
    audio.preload = "auto";
    if (opts?.audioRef) opts.audioRef.current = audio;

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      URL.revokeObjectURL(url);
      closeTempCtx();
    };

    audio.onended = () => {
      cleanup();
      opts?.onEnd?.();
    };
    audio.onerror = () => {
      cleanup();
      opts?.onError?.("Could not play audio clip.");
    };

    opts?.onStart?.();
    await audio.play();
    return "tts";
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof Error && err.message) {
      ttsError = err.message;
    }
  }

  // Fallback to browser speechSynthesis only when the TTS API is unreachable/failed.
  const ok = speakWithSelectedVoice(clean, voiceName, {
    onEnd: () => {
      closeTempCtx();
      opts?.onEnd?.();
    },
    onError: () => {
      closeTempCtx();
      opts?.onError?.(ttsError);
    },
  });

  if (ok) {
    opts?.onStart?.();
    return "speech-synthesis";
  }

  closeTempCtx();
  opts?.onError?.(ttsError);
  return "failed";
}

/**
 * Speaks text immediately via browser `speechSynthesis`, tuned to the user's selected Aura voice.
 */
export function speakWithSelectedVoice(
  text: string,
  voiceName: GeminiLiveVoiceName,
  opts?: { onEnd?: () => void; onError?: () => void },
): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    opts?.onError?.();
    return false;
  }
  const clean = text.trim();
  if (!clean) return false;
  try {
    window.speechSynthesis.cancel();
    const preset = AURA_VOICE_PRESETS.find((v) => v.id === voiceName) ?? AURA_VOICE_PRESETS[0]!;
    const utter = new SpeechSynthesisUtterance(clean);
    utter.pitch = preset.pitch;
    utter.rate = preset.rate;

    try {
      const lang = window.localStorage.getItem("aura-chat-lang");
      utter.lang = lang === "hi" ? "hi-IN" : lang === "hinglish" ? "en-IN" : "en-US";
    } catch {
      utter.lang = "en-US";
    }

    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      const langPrefix = utter.lang.slice(0, 2).toLowerCase();
      const genderRe =
        preset.preferGender === "female"
          ? /female|zira|samantha|aria|sonia|karen|tessa|veena|heera|google.*english/i
          : /male|david|mark|alex|daniel|george|rishi|prabhat/i;
      const match =
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix) && genderRe.test(v.name)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
        voices[0];
      if (match) utter.voice = match;
    }

    if (opts?.onEnd) utter.onend = opts.onEnd;
    if (opts?.onError) utter.onerror = opts.onError;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    opts?.onError?.();
    return false;
  }
}
