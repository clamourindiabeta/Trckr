import { NextResponse } from "next/server";
import { getGeminiApiKey, MISSING_GEMINI_KEY_MESSAGE } from "@/lib/ai/gemini";
import {
  AURA_LIVE_FUNCTION_DECLARATIONS,
  buildLiveSystemInstruction,
} from "@/lib/ai/live-tools";
import { createClient } from "@/lib/data/supabase/server";
import {
  isValidGeminiLiveVoice,
  normalizeVoiceSettings,
  resolveGeminiLivePrebuiltVoice,
} from "@/lib/voice-settings";

export const runtime = "nodejs";

const DEFAULT_LIVE_MODEL = "models/gemini-live-1";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let requestedVoice: unknown;
  try {
    const body = (await request.json().catch(() => ({}))) as { voiceName?: unknown };
    requestedVoice = body?.voiceName;
  } catch {
    requestedVoice = undefined;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const customColours =
    profile?.custom_colours &&
    typeof profile.custom_colours === "object" &&
    !Array.isArray(profile.custom_colours)
      ? (profile.custom_colours as Record<string, unknown>)
      : {};
  const savedVoiceSettings = normalizeVoiceSettings(customColours.voice_settings);
  const selectedVoice = isValidGeminiLiveVoice(requestedVoice)
    ? requestedVoice
    : savedVoiceSettings.voiceName;
  const voiceName = resolveGeminiLivePrebuiltVoice(selectedVoice);

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return NextResponse.json({ error: MISSING_GEMINI_KEY_MESSAGE }, { status: 503 });
  }

  const rawModel = process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL;
  const model = rawModel.startsWith("models/") ? rawModel : `models/${rawModel}`;

  const systemInstructionText = buildLiveSystemInstruction();

  const now = Date.now();
  const expireTime = new Date(now + 10 * 60 * 1000).toISOString(); // 10 min session cap
  const newSessionExpireTime = new Date(now + 90 * 1000).toISOString(); // 90s handshake window

  const tokenPayload = {
    uses: 1,
    expireTime,
    newSessionExpireTime,
    bidiGenerateContentSetup: {
      model,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
      systemInstruction: {
        parts: [{ text: systemInstructionText }],
      },
      tools: [{ functionDeclarations: AURA_LIVE_FUNCTION_DECLARATIONS }],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    },
  };

  // Try v1beta first, falling back to v1alpha if the account/region serves auth_tokens there.
  const versions = ["v1beta", "v1alpha"] as const;
  let lastStatus = 502;
  let lastBody = "";

  for (const apiVersion of versions) {
    const endpoint = `https://generativelanguage.googleapis.com/${apiVersion}/auth_tokens`;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(tokenPayload),
      });

      if (!res.ok) {
        lastStatus = res.status;
        lastBody = await res.text();
        console.error(
          `Aura live-token error (${apiVersion}):`,
          res.status,
          res.statusText,
          lastBody.slice(0, 400),
        );
        if (res.status === 404) continue;
        break;
      }

      const data = (await res.json()) as { name?: string };
      const tokenName = data.name?.trim();
      if (!tokenName) {
        console.error(`Aura live-token missing name (${apiVersion}):`, data);
        continue;
      }

      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenName)}`;

      return NextResponse.json({
        token: tokenName,
        wsUrl,
        model,
        voiceName,
        apiVersion,
        expiresAt: expireTime,
        systemInstruction: systemInstructionText,
      });
    } catch (err) {
      console.error(`Aura live-token network failure (${apiVersion}):`, err);
    }
  }

  console.error("Aura live-token failed across versions:", lastStatus, lastBody.slice(0, 300));
  return NextResponse.json(
    {
      error:
        "Live Voice is temporarily unavailable right now. You can use the Push-to-Talk mic instead.",
    },
    { status: lastStatus === 401 || lastStatus === 403 ? 502 : 503 },
  );
}
