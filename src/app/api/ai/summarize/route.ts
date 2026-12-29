import { NextResponse } from "next/server";
import { GeminiApiError, generateJson } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { title?: unknown; text?: unknown; kind?: unknown };
  try {
    body = (await request.json()) as {
      title?: unknown;
      text?: unknown;
      kind?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 6000) : "";
  const kind =
    body.kind === "resource" || body.kind === "content" || body.kind === "note"
      ? body.kind
      : "note";

  if (!title && !text) {
    return NextResponse.json(
      { error: "Provide a title or note to summarize." },
      { status: 400 },
    );
  }

  const prompt = [
    `Summarize this ${kind} into EXACTLY 3 crisp, actionable takeaway bullets.`,
    "Each bullet should be concise (under 18 words), calm, practical, and free of fluff or emojis.",
    `Title: "${title || "Untitled"}"`,
    text ? `Content / notes:\n${text}` : "No body text provided — infer 3 useful key points or next questions from the title alone.",
  ].join("\n\n");

  try {
    const res = await generateJson<{ bullets?: string[] }>(
      prompt,
      '{"bullets":["Takeaway 1","Takeaway 2","Takeaway 3"]}',
      { temperature: 0.25, maxOutputTokens: 240 },
    );

    const bullets = Array.isArray(res.data?.bullets)
      ? res.data.bullets
          .filter((b): b is string => typeof b === "string" && b.trim().length > 0)
          .map((b) => b.replace(/^[-•*]\s*/, "").trim().slice(0, 160))
          .slice(0, 3)
      : [];

    if (bullets.length === 0) {
      return NextResponse.json(
        { error: "TRCKR AI returned no summary bullets." },
        { status: 502 },
      );
    }

    return NextResponse.json({ bullets, model: res.model });
  } catch (err) {
    console.error("[ai/summarize]", err);
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Could not summarize right now." },
      { status: 502 },
    );
  }
}
