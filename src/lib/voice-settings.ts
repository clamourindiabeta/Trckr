import {
  clearExclusiveRoastAbort,
  getCachedRoastAudio,
  playCachedAudioEntry,
  prefetchRoastAudio,
  resumeSharedAudioContext,
  speakOnDeviceFast,
  startExclusiveRoastAbort,
} from "@/lib/voice-audio-cache";

// Shared voice picker, wake-word, speaker-verification (voiceprint), and rejection-phrase
// configuration. Client- and server-safe (no server imports or secrets).

export const GEMINI_LIVE_VOICE_NAMES = [
  "Aoede",
  "Puck",
  "Charon",
  "Kore",
  "Fenrir",
  "Ash",
] as const;

export type GeminiLiveVoiceName = (typeof GEMINI_LIVE_VOICE_NAMES)[number];
export type GeminiNativeVoiceName = "Aoede" | "Puck" | "Charon" | "Kore" | "Fenrir";

export interface VoicePresetOption {
  id: GeminiLiveVoiceName;
  label: string;
  tone: string;
  sampleLine: string;
  /** Optional provider badge (e.g. ElevenLabs for Ash). */
  provider?: "elevenlabs" | "gemini";
  /** Optional ElevenLabs voice ID for instant override/swap. */
  elevenLabsVoiceId?: string;
  /** Subtle fallback pitch/rate hints for browser speechSynthesis preview/TTS. */
  pitch: number;
  rate: number;
  preferGender: "female" | "male" | "neutral";
}

export const AURA_VOICE_PRESETS: ReadonlyArray<VoicePresetOption> = [
  {
    id: "Aoede",
    label: "Maya",
    tone: "Warm, calm & natural",
    sampleLine: "Hey! I'm Maya. Everything in your workspace is ready whenever you are.",
    pitch: 1.05,
    rate: 1.0,
    preferGender: "female",
  },
  {
    id: "Puck",
    label: "Leo",
    tone: "Upbeat, quick & lively",
    sampleLine: "Hey there! Ready to knock out today's goals and keep the streak alive?",
    pitch: 1.12,
    rate: 1.08,
    preferGender: "male",
  },
  {
    id: "Charon",
    label: "Orion",
    tone: "Deep, steady & focused",
    sampleLine: "Good to hear you. Tell me what you want to schedule or check off next.",
    pitch: 0.85,
    rate: 0.96,
    preferGender: "male",
  },
  {
    id: "Kore",
    label: "Clara",
    tone: "Crisp, clear & composed",
    sampleLine: "Aura Live is active. Ask me anything about your tasks, habits, or calendar.",
    pitch: 1.0,
    rate: 1.02,
    preferGender: "female",
  },
  {
    id: "Fenrir",
    label: "Rex",
    tone: "Bold, energetic & sharp",
    sampleLine: "Let's move. Say the word and I'll handle your tasks and schedule.",
    pitch: 0.92,
    rate: 1.05,
    preferGender: "male",
  },
  {
    id: "Ash",
    label: "Ash",
    tone: "Soft, graceful & expressive",
    sampleLine: "Hey, I'm Ash. Everything is ready whenever you want to talk.",
    provider: "elevenlabs",
    elevenLabsVoiceId: "EXAVITQu4vr4xnSDxMaL",
    pitch: 1.04,
    rate: 0.98,
    preferGender: "female",
  },
];

/**
 * Maps any Aura voice preset (including ElevenLabs-only `Ash`) to a valid
 * Gemini Live prebuilt voice name so live WebSocket sessions never error.
 */
export function resolveGeminiLivePrebuiltVoice(
  voiceName: GeminiLiveVoiceName,
): GeminiNativeVoiceName {
  return voiceName === "Ash" ? "Aoede" : voiceName;
}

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

export const QUIET_VOICE_AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: true,
    noiseSuppression: false,
    autoGainControl: true,
  },
};

export interface AuraVoiceSettings {
  voiceName: GeminiLiveVoiceName;
  wakeEnabled: boolean;
  wakePhrases: WakePhraseItem[];
  voiceLockEnabled: boolean;
  sensitivity: VoiceLockSensitivity;
  /** Averaged owner voiceprint vector (kept for backwards compatibility). */
  ownerVoiceprint: number[] | null;
  /** Individual enrolled multi-style vectors (normal, soft/low, fast/loud). */
  ownerVoiceprints: number[][] | null;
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
  sensitivity: "relaxed",
  ownerVoiceprint: null,
  ownerVoiceprints: null,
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
      : "relaxed";

  const isValidVector = (v: unknown): v is number[] =>
    Array.isArray(v) &&
    v.length === VOICEPRINT_VECTOR_LENGTH &&
    v.every((n) => typeof n === "number" && Number.isFinite(n));

  let ownerVoiceprints: number[][] | null = null;
  if (Array.isArray(obj.ownerVoiceprints)) {
    const validList = obj.ownerVoiceprints
      .filter(isValidVector)
      .slice(0, 6)
      .map((vec) => normalizeVector(vec));
    if (validList.length > 0) {
      ownerVoiceprints = validList;
    }
  }

  let ownerVoiceprint: number[] | null = null;
  if (isValidVector(obj.ownerVoiceprint)) {
    ownerVoiceprint = normalizeVector(obj.ownerVoiceprint);
  }

  // Keep single average vector and multi-style vector array strictly synchronized.
  if (!ownerVoiceprints && ownerVoiceprint) {
    ownerVoiceprints = [ownerVoiceprint];
  } else if (ownerVoiceprints && !ownerVoiceprint) {
    ownerVoiceprint = averageVoiceprints(ownerVoiceprints);
  }

  const voiceprintSampleCount =
    ownerVoiceprint &&
    typeof obj.voiceprintSampleCount === "number" &&
    Number.isFinite(obj.voiceprintSampleCount)
      ? Math.max(0, Math.min(20, Math.round(obj.voiceprintSampleCount)))
      : ownerVoiceprints
        ? ownerVoiceprints.length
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
    ownerVoiceprints,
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

const HEY_AURA_ALIASES: ReadonlyArray<string> = [
  "hey aura",
  "hey ora",
  "hey order",
  "hey laura",
  "hey aurora",
  "hey are a",
  "hey or a",
  "hey error",
  "a aura",
  "he aura",
  "ok aura",
  "hi aura",
  "hay aura",
  "hey auraa",
];

const I_FEEL_THE_AURA_ALIASES: ReadonlyArray<string> = [
  "i feel the aura",
  "i feel the order",
  "i feel the ora",
  "feel the aura",
  "i feel aura",
  "i feel laura",
  "i feel the auraa",
];

function normalizePhraseText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D'"`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] ?? Math.max(m, n);
}

function slidingWindowFuzzyMatch(
  transcriptWords: ReadonlyArray<string>,
  target: string,
  minSimilarity = 0.75,
): boolean {
  if (target.length < 4 || transcriptWords.length === 0) return false;
  const targetWordCount = target.split(" ").length;
  const winSizes = Array.from(
    new Set(
      [targetWordCount, targetWordCount - 1, targetWordCount + 1].filter(
        (s) => s >= 1 && s <= transcriptWords.length,
      ),
    ),
  );
  for (const winSize of winSizes) {
    for (let start = 0; start + winSize <= transcriptWords.length; start += 1) {
      const candidate = transcriptWords.slice(start, start + winSize).join(" ");
      const maxLen = Math.max(candidate.length, target.length);
      if (maxLen === 0) continue;
      // Fast length-difference prune before running DP edit distance.
      if (Math.abs(candidate.length - target.length) / maxLen > 1 - minSimilarity) {
        continue;
      }
      const dist = levenshteinDistance(candidate, target);
      const sim = 1 - dist / maxLen;
      if (sim >= minSimilarity) {
        return true;
      }
    }
  }
  return false;
}

const JARVIS_ALIASES: ReadonlyArray<string> = [
  "jarvis",
  "jarvish",
  "jarves",
  "hi service",
  "hey service",
];

const WAKE_FILLER_WORDS = new Set<string>([
  "hey",
  "hay",
  "hi",
  "hello",
  "ok",
  "okay",
  "yo",
  "the",
  "i",
  "feel",
  "wake",
  "up",
  "a",
  "an",
  "to",
  "my",
  "me",
  "please",
]);

function extractCoreKeywords(target: string): string[] {
  const words = target.split(" ").filter(Boolean);
  const meaningful = words.filter((w) => w.length >= 3 && !WAKE_FILLER_WORDS.has(w));
  return Array.from(new Set(meaningful));
}

function hasWordBoundaryMatch(normalizedTranscript: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(normalizedTranscript);
}

/**
 * Fast, keyword-anywhere + phonetic-alias + Levenshtein fuzzy wake-phrase matcher
 * against the user's enabled phrases. Works on interim transcripts and ignores punctuation.
 */
export function matchConfiguredWakePhrase(
  transcript: string,
  phrases: ReadonlyArray<WakePhraseItem>,
): string | null {
  const normalized = normalizePhraseText(transcript);
  if (!normalized) return null;
  const transcriptWords = normalized.split(" ");

  for (const item of phrases) {
    if (!item.enabled) continue;
    const target = normalizePhraseText(item.phrase);
    if (!target) continue;

    // 1. Direct substring match anywhere in utterance (fastest path).
    if (normalized.includes(target)) return item.phrase;

    // 2. Phonetic alias checks for Aura & Jarvis phrases.
    if (target === "hey aura" || target.includes("aura")) {
      if (HEY_AURA_ALIASES.some((alias) => normalized.includes(alias))) {
        return item.phrase;
      }
      if (
        hasWordBoundaryMatch(normalized, "aura") ||
        hasWordBoundaryMatch(normalized, "ora") ||
        hasWordBoundaryMatch(normalized, "laura")
      ) {
        return item.phrase;
      }
    }
    if (target === "i feel the aura") {
      if (I_FEEL_THE_AURA_ALIASES.some((alias) => normalized.includes(alias))) {
        return item.phrase;
      }
    }
    if (target.includes("jarvis")) {
      if (JARVIS_ALIASES.some((alias) => normalized.includes(alias))) {
        return item.phrase;
      }
    }

    // 3. Single-word core keywords extracted from enabled phrases (e.g., "hi jarvis" → "jarvis").
    const coreKeywords = extractCoreKeywords(target);
    for (const kw of coreKeywords) {
      if (hasWordBoundaryMatch(normalized, kw)) {
        return item.phrase;
      }
      // Fuzzy check individual words against core keyword (similarity >= 0.78).
      if (kw.length >= 4 && slidingWindowFuzzyMatch(transcriptWords, kw, 0.78)) {
        return item.phrase;
      }
    }

    // 4. Sliding-window Levenshtein fuzzy match (similarity >= 0.78) for full phrases.
    if (slidingWindowFuzzyMatch(transcriptWords, target, 0.78)) {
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

export function measureSignalRms(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Computes a dynamic gain factor (1.25x–2.5x) to boost soft/whispered voices
 * while backing off on loud speech (paired with a DynamicsCompressorNode soft limiter).
 */
export function computeDynamicVoiceGain(rms: number): number {
  if (rms <= 0.015) return 2.5;
  if (rms <= 0.04) return 2.2;
  if (rms <= 0.09) return 1.8;
  return 1.25;
}

export function verifyVoiceprint(
  probe: ReadonlyArray<number>,
  enrolled: ReadonlyArray<number>,
  sensitivity: VoiceLockSensitivity,
  opts?: {
    enrolledList?: ReadonlyArray<ReadonlyArray<number>> | null;
    /** Raw/boosted RMS energy; enables gentle tolerance for quiet/whispered speech. */
    inputRms?: number;
  },
): {
  matched: boolean;
  score: number;
  threshold: number;
  effectiveThreshold: number;
  matchedSampleIndex: number;
} {
  const threshold = VOICE_SENSITIVITY_THRESHOLDS[sensitivity];
  const isQuiet =
    typeof opts?.inputRms === "number" &&
    opts.inputRms > 0 &&
    opts.inputRms < 0.05;
  // Lower floor by 0.05 when input energy is low (Relaxed 0.70 → 0.65 for quiet speech).
  const effectiveThreshold = isQuiet
    ? Math.max(0.6, Math.round((threshold - 0.05) * 100) / 100)
    : threshold;

  const candidates: ReadonlyArray<number>[] = [];
  if (opts?.enrolledList && opts.enrolledList.length > 0) {
    for (const vec of opts.enrolledList) {
      if (vec && vec.length > 0) candidates.push(vec);
    }
  }
  if (candidates.length === 0 && enrolled.length > 0) {
    candidates.push(enrolled);
  }

  let bestScore = -1;
  let bestIdx = -1;
  for (let i = 0; i < candidates.length; i += 1) {
    const score = cosineSimilarity(probe, candidates[i]!);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  const finalScore = bestScore < 0 ? 0 : Math.round(bestScore * 1000) / 1000;
  return {
    matched: finalScore >= effectiveThreshold,
    score: finalScore,
    threshold,
    effectiveThreshold,
    matchedSampleIndex: bestIdx,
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

  if (maxRms < 0.0025) {
    return null; // Too quiet / silence.
  }

  // RMS-normalize incoming signal energy so soft vs loud speaking levels match consistently.
  const globalRms = measureSignalRms(samples);
  const scaleFactor = globalRms > 1e-5 ? Math.min(8, 0.12 / globalRms) : 1;
  const activeThreshold = Math.max(0.0028, maxRms * 0.16);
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
    const rawFrame = samples.subarray(start, start + frameSize);
    const frame = new Float32Array(rawFrame.length);
    for (let i = 0; i < rawFrame.length; i += 1) {
      frame[i] = Math.max(-1, Math.min(1, (rawFrame[i] ?? 0) * scaleFactor));
    }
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
 * Speaks arbitrary text **instantly**:
 * 1. Checks local audio cache (`memoryCache` → `CacheStorage`) first for zero-delay playback.
 * 2. If not cached yet, races the TTS API call against a `1200ms` timeout:
 *    - If API finishes within `1200ms`, caches and plays the high-quality WAV immediately.
 *    - Otherwise speaks immediately with on-device TTS (`@capacitor-community/text-to-speech`
 *      on Android APK, `window.speechSynthesis` on web) while finishing the API fetch in the
 *      background so the next trigger plays instantly from cache.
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
): Promise<"cache" | "tts" | "native-tts" | "speech-synthesis" | "failed"> {
  if (typeof window === "undefined") {
    opts?.onError?.("Audio playback is unavailable.");
    return "failed";
  }
  const clean = text.trim().slice(0, 240);
  if (!clean) {
    opts?.onError?.("Phrase is empty.");
    return "failed";
  }

  // Abort any overlapping/slow previous roast request so rapid triggers never queue up.
  const abortController = startExclusiveRoastAbort();
  try {
    opts?.audioRef?.current?.pause();
  } catch {
    // Ignore.
  }

  // Safety watchdog guarantees onEnd fires even if browser/WebView drops audio callbacks.
  let settled = false;
  const watchdogId = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    clearExclusiveRoastAbort(abortController);
    opts?.onEnd?.();
  }, 12_000);

  const safeEnd = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(watchdogId);
    clearExclusiveRoastAbort(abortController);
    opts?.onEnd?.();
  };

  const safeError = (reason: string) => {
    if (settled) return;
    settled = true;
    window.clearTimeout(watchdogId);
    clearExclusiveRoastAbort(abortController);
    opts?.onError?.(reason);
  };

  // Pre-warmed shared AudioContext (resumed on first tap in the app).
  const audioCtx = opts?.audioCtx ?? (await resumeSharedAudioContext());

  // 1. Check local cache FIRST — instant zero-network playback!
  const cached = await getCachedRoastAudio(voiceName, clean);
  if (abortController.signal.aborted) {
    window.clearTimeout(watchdogId);
    return "failed";
  }
  if (cached) {
    const ok = await playCachedAudioEntry(cached, {
      audioCtx,
      audioRef: opts?.audioRef,
      onStart: opts?.onStart,
      onEnd: safeEnd,
      onError: safeError,
    });
    if (ok) return "cache";
  }

  // 2. Cache miss — fetch TTS in background (not aborted by fast fallback timeout!)
  //    and race against a short 1200ms timer for instant on-device feedback.
  const fastTimeoutMs = opts?.timeoutMs ?? 1200;
  const preset = AURA_VOICE_PRESETS.find((v) => v.id === voiceName) ?? AURA_VOICE_PRESETS[0]!;
  let localLang = "en-IN";
  try {
    const savedLang = window.localStorage.getItem("aura-chat-lang");
    if (savedLang === "hi") localLang = "hi-IN";
  } catch {
    // Default en-IN.
  }

  const fetchPromise = prefetchRoastAudio(voiceName, clean);
  let fallbackFired = false;

  const outcome = await new Promise<"fetched" | "timeout">((resolve) => {
    const timer = window.setTimeout(() => {
      fallbackFired = true;
      resolve("timeout");
    }, fastTimeoutMs);

    void fetchPromise
      .then((buf) => {
        window.clearTimeout(timer);
        if (!fallbackFired) {
          resolve(buf ? "fetched" : "timeout");
        }
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (!fallbackFired) {
          resolve("timeout");
        }
      });
  });

  if (abortController.signal.aborted) {
    window.clearTimeout(watchdogId);
    return "failed";
  }

  if (outcome === "fetched") {
    const freshEntry = await getCachedRoastAudio(voiceName, clean);
    if (freshEntry && !abortController.signal.aborted) {
      const ok = await playCachedAudioEntry(freshEntry, {
        audioCtx,
        audioRef: opts?.audioRef,
        onStart: opts?.onStart,
        onEnd: safeEnd,
        onError: safeError,
      });
      if (ok) return "tts";
    }
  }

  // Fast on-device fallback while background fetch finishes caching for next play.
  opts?.onStart?.();
  const nativeOk = await speakOnDeviceFast(clean, {
    lang: localLang,
    rate: preset.rate,
    pitch: preset.pitch,
    onEnd: safeEnd,
    onError: () => safeError("Could not speak phrase."),
  });
  if (nativeOk) return "native-tts";

  const webOk = speakWithSelectedVoice(clean, voiceName, {
    onEnd: safeEnd,
    onError: () => safeError("Could not speak phrase."),
  });
  if (webOk) return "speech-synthesis";

  safeError("Audio playback unavailable.");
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
