import { NextResponse } from "next/server";
import {
  DEFAULT_GEMINI_MODELS,
  GeminiApiError,
  getGeminiApiKey,
  MISSING_GEMINI_KEY_MESSAGE,
  parseJsonFromModelText,
} from "@/lib/ai/gemini";
import { retrieveTrckrContextWithTimeout } from "@/lib/ai/rag";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

interface AudioCommandPayload {
  transcript?: unknown;
  reply?: unknown;
}

function normalizeAudioMime(rawMime: string, fileName: string): string {
  const base = rawMime.split(";")[0]?.trim().toLowerCase() || "";
  if (base.startsWith("audio/")) {
    if (base === "audio/x-m4a") return "audio/mp4";
    return base;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".mp4") || lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
  if (lower.endsWith(".wav")) return "audio/wav";
  return "audio/webm";
}

function getAudioModels(): string[] {
  const envModel = process.env.GEMINI_AUDIO_MODEL?.trim();
  const candidates = [
    ...(envModel ? [envModel] : []),
    "gemini-helium",
    ...DEFAULT_GEMINI_MODELS,
  ];
  return Array.from(new Set(candidates));
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return NextResponse.json({ error: MISSING_GEMINI_KEY_MESSAGE }, { status: 503 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart form data with an audio recording." },
      { status: 400 },
    );
  }

  const audioField = formData.get("audio");
  if (!(audioField instanceof Blob)) {
    return NextResponse.json(
      { error: "No audio recording was received." },
      { status: 400 },
    );
  }

  if (audioField.size === 0) {
    return NextResponse.json(
      { error: "The recording was empty. Please try speaking again." },
      { status: 400 },
    );
  }

  if (audioField.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio clip is too large. Please keep voice commands under 2 minutes." },
      { status: 400 },
    );
  }

  const incognito = formData.get("incognito") === "true";
  const routeContext =
    typeof formData.get("pathname") === "string"
      ? String(formData.get("pathname")).slice(0, 80)
      : "";

  const fileName = audioField instanceof File ? audioField.name : "voice.webm";
  const mimeType = normalizeAudioMime(audioField.type, fileName);
  const base64Audio = Buffer.from(await audioField.arrayBuffer()).toString("base64");

  // Best-effort lightweight workspace context so spoken questions about tasks/habits/finances stay grounded.
  let workspaceContext = "";
  try {
    const rag = await retrieveTrckrContextWithTimeout(
      supabase,
      user.id,
      "my tasks habits streak finances goals today",
      1200,
    );
    workspaceContext = rag.promptContext
      ? `\n\nAURA WORKSPACE CONTEXT (${rag.today}, ${rag.currency}):\n${rag.promptContext.slice(0, 6000)}`
      : "";
  } catch {
    workspaceContext = "";
  }

  const systemPrompt = [
    "You are Aura, a calm, concise, intelligent personal AI assistant.",
    "Listen carefully to the user's audio recording.",
    "1. Accurately transcribe exactly what the user said into `transcript`.",
    "2. Respond helpfully and concisely as Aura in `reply`. Use the Aura workspace context ONLY when the user asks about their personal tasks, habits, streaks, finances, or goals; never invent missing records.",
    "3. If the audio is silent or unintelligible, set `transcript` to \"\" and politely ask them to repeat in `reply`.",
    routeContext ? `Current app page: ${routeContext}` : "",
    "Respond strictly with valid JSON matching: {\"transcript\":\"...\",\"reply\":\"...\"}. No markdown fences.",
    workspaceContext,
  ]
    .filter(Boolean)
    .join("\n");

  const models = getAudioModels();
  let lastError: Error | null = null;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
                {
                  text: "Transcribe this voice command and respond as Aura in strict JSON.",
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 1024,
            responseMimeType: "application/json",
          },
        }),
      });

      clearTimeout(timer);

      if (!res.ok) {
        const rawErr = await res.text();
        console.error(
          `Aura audio upstream error (${model}):`,
          res.status,
          res.statusText,
          rawErr.slice(0, 400),
        );
        if (res.status === 404 || res.status === 429 || res.status >= 500) {
          lastError = new GeminiApiError(
            "Aura voice is briefly busy. Please try again in a moment.",
            res.status,
          );
          continue;
        }
        return NextResponse.json(
          { error: "Aura could not process that audio clip. Please try again." },
          { status: 502 },
        );
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };

      const rawText =
        json.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("")
          .trim() || "";

      if (!rawText) {
        lastError = new GeminiApiError("Aura returned an empty voice response.", 502);
        continue;
      }

      let transcript = "";
      let reply = "";
      try {
        const parsed = parseJsonFromModelText<AudioCommandPayload>(rawText);
        transcript = typeof parsed.transcript === "string" ? parsed.transcript.trim() : "";
        reply = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
      } catch {
        reply = rawText;
      }

      if (!reply) {
        reply = "I heard you—could you say that one more time?";
      }

      if (!incognito) {
        console.info("[ai/audio] success", {
          model,
          mimeType,
          bytes: audioField.size,
        });
      }

      return NextResponse.json({ transcript, reply, ...(incognito ? { incognito: true } : {}) });
    } catch (err) {
      clearTimeout(timer);
      console.error(`Aura audio request failed (${model}):`, err);
      lastError =
        err instanceof Error
          ? err
          : new Error("Network error while processing audio.");
    }
  }

  return NextResponse.json(
    {
      error:
        lastError instanceof GeminiApiError
          ? lastError.message
          : "Aura voice is briefly unavailable. Please try again.",
    },
    { status: 502 },
  );
}
