import { NextResponse } from "next/server";
import { getGeminiApiKey } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";
import {
  AURA_VOICE_PRESETS,
  isValidGeminiLiveVoice,
  resolveGeminiLivePrebuiltVoice,
  type GeminiLiveVoiceName,
} from "@/lib/voice-settings";

export const runtime = "nodejs";

const TTS_MODELS = [
  "gemini-2.5-flash-preview-tts",
  "gemini-2.5-pro-preview-tts",
] as const;

// In-memory preview cache keyed by voice name (or voice::text for custom phrases).
const previewWavCache = new Map<string, Uint8Array>();
const MAX_CACHE_ENTRIES = 40;

function setCachedWav(key: string, wav: Uint8Array): void {
  if (previewWavCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = previewWavCache.keys().next().value;
    if (oldestKey !== undefined) {
      previewWavCache.delete(oldestKey);
    }
  }
  previewWavCache.set(key, wav);
}

function parseSampleRate(mimeType?: string): number {
  if (!mimeType) return 24000;
  const m = /rate=(\d+)/i.exec(mimeType);
  const parsed = m ? Number(m[1]) : NaN;
  return Number.isFinite(parsed) && parsed >= 8000 ? parsed : 24000;
}

/**
 * Wraps raw 16-bit signed linear mono PCM into a standard RIFF/WAV buffer so
 * `<audio playsInline>` plays it natively on Chrome, Safari, and Android WebView.
 */
function pcm16ToWav(pcmBytes: Uint8Array, sampleRate: number): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const headerSize = 44;
  const wav = new Uint8Array(headerSize + pcmBytes.byteLength);
  const view = new DataView(wav.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + pcmBytes.byteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, pcmBytes.byteLength, true);
  wav.set(pcmBytes, headerSize);
  return wav;
}

async function synthesizeVoiceWav(
  voiceName: GeminiLiveVoiceName,
  spokenText: string,
  cacheKey: string,
  stylePrompt: string,
): Promise<Response> {
  const cached = previewWavCache.get(cacheKey);
  if (cached) {
    return new Response(Buffer.from(cached), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, max-age=86400",
        "Accept-Ranges": "bytes",
      },
    });
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Voice preview API key is not configured on the server." },
      { status: 503 },
    );
  }

  let lastError = "Could not synthesize voice audio.";
  let lastStatus = 502;

  for (const model of TTS_MODELS) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: `${stylePrompt}: ${spokenText}` }],
            },
          ],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: resolveGeminiLivePrebuiltVoice(voiceName),
                },
              },
            },
          },
        }),
      });

      if (!res.ok) {
        lastStatus = res.status;
        const bodyText = await res.text().catch(() => "");
        lastError = bodyText.slice(0, 200) || `HTTP ${res.status}`;
        console.error("[voice-preview] TTS error:", model, res.status, lastError);
        continue;
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
            }>;
          };
        }>;
      };

      const inline = json.candidates?.[0]?.content?.parts?.find(
        (p) => p.inlineData?.data,
      )?.inlineData;

      if (!inline?.data) {
        lastError = "No audio data returned by TTS model.";
        continue;
      }

      const mime = inline.mimeType || "audio/pcm;rate=24000";
      const rawBytes = Uint8Array.from(Buffer.from(inline.data, "base64"));
      const wavBytes = mime.toLowerCase().includes("wav")
        ? rawBytes
        : pcm16ToWav(rawBytes, parseSampleRate(mime));

      setCachedWav(cacheKey, wavBytes);

      return new Response(Buffer.from(wavBytes), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "private, max-age=86400",
          "Accept-Ranges": "bytes",
        },
      });
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Network error";
      console.error("[voice-preview] exception:", model, err);
    }
  }

  return NextResponse.json({ error: lastError }, { status: lastStatus === 429 ? 429 : 502 });
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const reqUrl = new URL(request.url);
  const rawVoice = reqUrl.searchParams.get("voice") ?? "Aoede";
  const voiceName: GeminiLiveVoiceName = isValidGeminiLiveVoice(rawVoice)
    ? rawVoice
    : "Aoede";

  const preset =
    AURA_VOICE_PRESETS.find((p) => p.id === voiceName) ?? AURA_VOICE_PRESETS[0]!;

  return synthesizeVoiceWav(
    voiceName,
    preset.sampleLine,
    `preset::${voiceName}`,
    "Say warmly and clearly",
  );
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { voice?: unknown; text?: unknown } = {};
  try {
    body = (await request.json()) as { voice?: unknown; text?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rawVoice = typeof body.voice === "string" ? body.voice : "Aoede";
  const voiceName: GeminiLiveVoiceName = isValidGeminiLiveVoice(rawVoice)
    ? rawVoice
    : "Aoede";

  const spokenText =
    typeof body.text === "string" ? body.text.trim().slice(0, 240) : "";

  if (!spokenText) {
    return NextResponse.json({ error: "Text is required." }, { status: 400 });
  }

  return synthesizeVoiceWav(
    voiceName,
    spokenText,
    `custom::${voiceName}::${spokenText.toLowerCase()}`,
    "Read this exact line aloud clearly",
  );
}
