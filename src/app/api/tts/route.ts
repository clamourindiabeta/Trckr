import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const DEFAULT_ELEVENLABS_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb"; // George
const ELEVENLABS_MODEL_ID = "eleven_v4_turbo";
const MAX_TTS_CHARS = 320;

const AURA_TO_ELEVENLABS_VOICE_MAP: Readonly<Record<string, string>> = {
  aoede: "EXAVITQu4vr4xnSDxMaL", // Maya (Sarah) — warm, calm female
  maya: "EXAVITQu4vr4xnSDxMaL",
  ash: "EXAVITQu4vr4xnSDxMaL", // Ash (Sarah) — soft, graceful female
  puck: "TX3LPaxmHKxFdv7VOQHJ", // Leo (Liam) — upbeat, lively male
  leo: "TX3LPaxmHKxFdv7VOQHJ",
  charon: "JBFqnCBsd6RMkjVDRZzb", // Orion (George) — deep, steady male
  orion: "JBFqnCBsd6RMkjVDRZzb",
  kore: "cgSgspJ2msm6clMCkdW9", // Clara (Jessica) — crisp, composed female
  clara: "cgSgspJ2msm6clMCkdW9",
  fenrir: "nPczCjzI2devNBz1zQrb", // Rex (Brian) — bold, energetic male
  rex: "nPczCjzI2devNBz1zQrb",
};

// Server-side in-memory MP3 cache to avoid re-billing identical presets/phrases.
const serverMp3Cache = new Map<string, Uint8Array>();
const MAX_SERVER_CACHE_ENTRIES = 60;

function setServerCache(key: string, data: Uint8Array): void {
  if (serverMp3Cache.size >= MAX_SERVER_CACHE_ENTRIES) {
    const oldest = serverMp3Cache.keys().next().value;
    if (oldest !== undefined) serverMp3Cache.delete(oldest);
  }
  serverMp3Cache.set(key, data);
}

function mapVoiceId(rawVoiceId: unknown): string {
  if (typeof rawVoiceId !== "string") return DEFAULT_ELEVENLABS_VOICE_ID;
  const trimmed = rawVoiceId.trim();
  if (!trimmed) return DEFAULT_ELEVENLABS_VOICE_ID;

  const mapped = AURA_TO_ELEVENLABS_VOICE_MAP[trimmed.toLowerCase()];
  if (mapped) return mapped;

  // Allow direct ElevenLabs voice IDs (alphanumeric, 15–32 chars).
  if (/^[A-Za-z0-9]{15,32}$/.test(trimmed)) return trimmed;

  return DEFAULT_ELEVENLABS_VOICE_ID;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { fallback: true, error: "Please sign in first." },
      { status: 401 },
    );
  }

  let body: { text?: unknown; voiceId?: unknown } = {};
  try {
    body = (await request.json()) as { text?: unknown; voiceId?: unknown };
  } catch {
    return NextResponse.json(
      { fallback: true, error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const text =
    typeof body.text === "string"
      ? body.text.trim().replace(/\s+/g, " ").slice(0, MAX_TTS_CHARS)
      : "";

  if (!text) {
    return NextResponse.json(
      { fallback: true, error: "Text is required." },
      { status: 400 },
    );
  }

  const mappedVoiceId = mapVoiceId(body.voiceId);
  const cacheKey = `${mappedVoiceId}:${text.toLowerCase()}`;

  const cached = serverMp3Cache.get(cacheKey);
  if (cached) {
    return new Response(Buffer.from(cached), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Accept-Ranges": "bytes",
      },
    });
  }

  const apiKey = process.env.ELEVENLABS_API_KEY?.trim() || "";
  if (!apiKey) {
    return NextResponse.json(
      {
        fallback: true,
        error: "ELEVENLABS_API_KEY is not configured on the server.",
      },
      { status: 401 },
    );
  }

  try {
    const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(mappedVoiceId)}?output_format=mp3_44100_128`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: ELEVENLABS_MODEL_ID,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error("[api/tts] ElevenLabs error:", res.status, errBody.slice(0, 240));
      if (res.status === 401 || res.status === 402 || res.status === 429) {
        return NextResponse.json(
          {
            fallback: true,
            error:
              res.status === 401
                ? "ElevenLabs API key rejected (401)."
                : res.status === 402
                  ? "ElevenLabs quota/billing limit reached (402)."
                  : "ElevenLabs rate limit reached (429).",
          },
          { status: res.status },
        );
      }
      return NextResponse.json(
        {
          fallback: true,
          error: `ElevenLabs returned HTTP ${res.status}.`,
        },
        { status: res.status >= 400 && res.status < 600 ? res.status : 502 },
      );
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      return NextResponse.json(
        { fallback: true, error: "ElevenLabs returned empty audio." },
        { status: 502 },
      );
    }

    const mp3Bytes = new Uint8Array(arrayBuffer);
    setServerCache(cacheKey, mp3Bytes);

    return new Response(Buffer.from(mp3Bytes), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Accept-Ranges": "bytes",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    console.error("[api/tts] exception:", msg);
    return NextResponse.json(
      { fallback: true, error: msg },
      { status: 502 },
    );
  }
}
