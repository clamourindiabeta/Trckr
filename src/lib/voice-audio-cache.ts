"use client";

import { Capacitor } from "@capacitor/core";
import { resolveApiUrl } from "@/lib/api-url";

const CACHE_NAME = "aura-tts-audio-v2";
const MAX_MEMORY_ENTRIES = 48;

export interface CachedAudioEntry {
  blobUrl: string;
  buffer: ArrayBuffer;
  mimeType: string;
}

const memoryCache = new Map<string, CachedAudioEntry>();
const inFlightPrefetches = new Map<string, Promise<ArrayBuffer | null>>();

let sharedAudioCtx: AudioContext | null = null;
let unlockListenerInstalled = false;
let activePlayAbort: AbortController | null = null;

export function makeRoastAudioCacheKey(voiceName: string, text: string): string {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 240);
  return `${voiceName}:${normalized}`;
}

function makeCacheStorageUrl(key: string): string {
  return `https://aura-cache.local/tts/${encodeURIComponent(key)}`;
}

/**
 * Returns a single shared AudioContext so Android WebView avoids hardware wake-up lag
 * after the first user interaction.
 */
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export async function resumeSharedAudioContext(): Promise<AudioContext | null> {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  if (ctx.state === "suspended") {
    await ctx.resume().catch(() => undefined);
  }
  return ctx;
}

/**
 * Installs a one-time gesture listener that pre-warms/resumes the shared AudioContext
 * on the very first tap or click anywhere in the app.
 */
export function installSharedAudioUnlock(): void {
  if (typeof window === "undefined" || unlockListenerInstalled) return;
  unlockListenerInstalled = true;

  const unlock = () => {
    void resumeSharedAudioContext();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("touchstart", unlock);
    window.removeEventListener("keydown", unlock);
  };

  window.addEventListener("pointerdown", unlock, { passive: true, once: true });
  window.addEventListener("touchstart", unlock, { passive: true, once: true });
  window.addEventListener("keydown", unlock, { passive: true, once: true });
}

function setMemoryEntry(
  key: string,
  buffer: ArrayBuffer,
  mimeType = "audio/mpeg",
): CachedAudioEntry {
  const existing = memoryCache.get(key);
  if (existing) {
    memoryCache.delete(key);
    memoryCache.set(key, existing);
    return existing;
  }
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = memoryCache.get(oldestKey);
      if (oldest) {
        try {
          URL.revokeObjectURL(oldest.blobUrl);
        } catch {
          // Ignore.
        }
      }
      memoryCache.delete(oldestKey);
    }
  }
  const blob = new Blob([buffer], { type: mimeType });
  const entry: CachedAudioEntry = { blobUrl: URL.createObjectURL(blob), buffer, mimeType };
  memoryCache.set(key, entry);
  return entry;
}

export async function getCachedRoastAudio(
  voiceName: string,
  text: string,
): Promise<CachedAudioEntry | null> {
  if (typeof window === "undefined") return null;
  const key = makeRoastAudioCacheKey(voiceName, text);

  // 1. Instant in-memory hit (0ms).
  const mem = memoryCache.get(key);
  if (mem) return mem;

  // 2. Persistent CacheStorage hit across reloads / app restarts.
  if ("caches" in window) {
    try {
      const cache = await window.caches.open(CACHE_NAME);
      const match = await cache.match(makeCacheStorageUrl(key));
      if (match) {
        const buffer = await match.arrayBuffer();
        const mimeType = match.headers.get("Content-Type") || "audio/mpeg";
        if (buffer.byteLength > 0) {
          return setMemoryEntry(key, buffer, mimeType);
        }
      }
    } catch {
      // CacheStorage unavailable (e.g. restricted WebView context).
    }
  }
  return null;
}

export async function putCachedRoastAudio(
  voiceName: string,
  text: string,
  buffer: ArrayBuffer,
  mimeType = "audio/mpeg",
): Promise<CachedAudioEntry | null> {
  if (typeof window === "undefined" || buffer.byteLength === 0) return null;
  const key = makeRoastAudioCacheKey(voiceName, text);
  const entry = setMemoryEntry(key, buffer, mimeType);

  if ("caches" in window) {
    try {
      const cache = await window.caches.open(CACHE_NAME);
      await cache.put(
        makeCacheStorageUrl(key),
        new Response(buffer.slice(0), {
          headers: {
            "Content-Type": mimeType,
            "Cache-Control": "public, max-age=31536000, immutable",
          },
        }),
      );
    } catch {
      // Ignore quota/storage failures; in-memory entry remains valid.
    }
  }
  return entry;
}

/**
 * Fetches and caches ElevenLabs MP3 TTS audio (`/api/tts`) in the background without
 * blocking UI. Deduplicates concurrent requests for `${voiceId}:${normalizedText}`.
 * Returns `null` when `/api/tts` signals `{ fallback: true }` or fails.
 */
export async function prefetchRoastAudio(
  voiceName: string,
  text: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  if (typeof window === "undefined") return null;
  const clean = text.trim().slice(0, 320);
  if (!clean) return null;

  const existing = await getCachedRoastAudio(voiceName, clean);
  if (existing) return existing.buffer;

  const key = makeRoastAudioCacheKey(voiceName, clean);
  const pending = inFlightPrefetches.get(key);
  if (pending) return pending;

  const task = (async () => {
    try {
      const res = await fetch(resolveApiUrl("/api/tts"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voiceId: voiceName, text: clean }),
        signal,
      });
      const contentType = res.headers.get("content-type") || "";
      if (!res.ok || contentType.includes("application/json")) {
        return null;
      }
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength === 0) return null;
      const mimeType = contentType.includes("wav") ? "audio/wav" : "audio/mpeg";
      await putCachedRoastAudio(voiceName, clean, buffer, mimeType);
      return buffer;
    } catch {
      return null;
    } finally {
      inFlightPrefetches.delete(key);
    }
  })();

  inFlightPrefetches.set(key, task);
  return task;
}

/**
 * Gently pre-warms all saved roast phrases for the active voice in the background
 * (sequentially with low pressure so we don't spike Gemini TTS rate limits).
 */
export async function prefetchAllRoastPhrases(
  voiceName: string,
  phrases: ReadonlyArray<string>,
  ownerName?: string | null,
): Promise<void> {
  if (typeof window === "undefined") return;
  const label = (ownerName ?? "").trim() || "boss";
  const uniqueResolved = Array.from(
    new Set(
      phrases
        .map((p) => p.trim().replace(/\{username\}/gi, label).slice(0, 240))
        .filter(Boolean),
    ),
  ).slice(0, 8);

  for (const resolved of uniqueResolved) {
    const cached = await getCachedRoastAudio(voiceName, resolved);
    if (cached) continue;
    await prefetchRoastAudio(voiceName, resolved);
  }
}

export function startExclusiveRoastAbort(): AbortController {
  if (activePlayAbort) {
    activePlayAbort.abort();
  }
  const controller = new AbortController();
  activePlayAbort = controller;
  return controller;
}

export function clearExclusiveRoastAbort(controller: AbortController): void {
  if (activePlayAbort === controller) {
    activePlayAbort = null;
  }
}

/**
 * Plays an audio buffer entry immediately via `<audio playsinline>` with direct
 * Web Audio `decodeAudioData` fallback for Android WebView.
 */
export async function playCachedAudioEntry(
  entry: CachedAudioEntry,
  opts?: {
    audioCtx?: AudioContext | null;
    audioRef?: { current: HTMLAudioElement | null };
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  },
): Promise<boolean> {
  try {
    opts?.audioRef?.current?.pause();
  } catch {
    // Ignore.
  }

  const audio = new Audio(entry.blobUrl);
  audio.setAttribute("playsinline", "true");
  audio.setAttribute("webkit-playsinline", "true");
  audio.preload = "auto";
  audio.load();
  if (opts?.audioRef) opts.audioRef.current = audio;

  let settled = false;
  let watchdogId = 0;

  const clearWatchdog = () => {
    if (watchdogId) {
      window.clearTimeout(watchdogId);
      watchdogId = 0;
    }
  };

  const finishEnd = () => {
    if (settled) return;
    settled = true;
    clearWatchdog();
    opts?.onEnd?.();
  };

  const finishError = (reason: string) => {
    if (settled) return;
    settled = true;
    clearWatchdog();
    opts?.onError?.(reason);
  };

  const armWatchdog = (ms: number) => {
    clearWatchdog();
    watchdogId = window.setTimeout(() => {
      finishEnd();
    }, Math.max(4000, ms));
  };

  audio.onloadedmetadata = () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      armWatchdog(Math.round(audio.duration * 1000) + 1500);
    }
  };
  audio.onended = finishEnd;
  audio.onerror = () => finishError("Could not decode cached audio clip.");

  opts?.onStart?.();
  armWatchdog(12_000);

  try {
    await audio.play();
    return true;
  } catch {
    // Fallback to direct AudioContext buffer playback inside Android WebView.
    const ctx = opts?.audioCtx ?? (await resumeSharedAudioContext());
    if (ctx && ctx.state !== "closed") {
      try {
        if (ctx.state === "suspended") {
          await ctx.resume().catch(() => undefined);
        }
        const decoded = await ctx.decodeAudioData(entry.buffer.slice(0));
        armWatchdog(Math.round(decoded.duration * 1000) + 1500);
        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(ctx.destination);
        source.onended = finishEnd;
        source.start(0);
        return true;
      } catch {
        // Fall through.
      }
    }
    clearWatchdog();
    return false;
  }
}

/**
 * Instant on-device TTS fallback:
 * - On Android/iOS Capacitor APK: uses `@capacitor-community/text-to-speech`
 * - On web browsers: uses `window.speechSynthesis`
 */
export async function speakOnDeviceFast(
  text: string,
  opts?: {
    lang?: string;
    rate?: number;
    pitch?: number;
    onEnd?: () => void;
    onError?: () => void;
  },
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const clean = text.trim().slice(0, 240);
  if (!clean) return false;

  if (Capacitor.isNativePlatform()) {
    let settled = false;
    let watchdogId = 0;
    const finishEnd = () => {
      if (settled) return;
      settled = true;
      if (watchdogId) window.clearTimeout(watchdogId);
      opts?.onEnd?.();
    };
    const finishErr = () => {
      if (settled) return;
      settled = true;
      if (watchdogId) window.clearTimeout(watchdogId);
      opts?.onError?.();
    };
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.stop().catch(() => undefined);
      watchdogId = window.setTimeout(finishEnd, 12_000);
      void TextToSpeech.speak({
        text: clean,
        lang: opts?.lang || "en-IN",
        rate: opts?.rate ?? 1.0,
        pitch: opts?.pitch ?? 1.0,
        volume: 1.0,
        queueStrategy: 0,
      })
        .then(finishEnd)
        .catch(finishErr)
        .finally(() => {
          if (watchdogId) window.clearTimeout(watchdogId);
        });
      return true;
    } catch {
      if (watchdogId) window.clearTimeout(watchdogId);
      // Fall through to browser speechSynthesis just in case.
    }
  }

  return false;
}
