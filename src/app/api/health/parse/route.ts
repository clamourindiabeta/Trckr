import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import { parseMealLocally, type MealEntry } from "@/lib/health/health-smart";

export const runtime = "nodejs";

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { text?: unknown };
  try {
    body = (await request.json()) as { text?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json(
      { error: "Describe what you ate first." },
      { status: 400 },
    );
  }
  if (text.length > 500) {
    return NextResponse.json(
      { error: "Meal description must be 500 characters or fewer." },
      { status: 400 },
    );
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";

  if (!geminiKey && !openAiKey) {
    const meal = parseMealLocally(text);
    return NextResponse.json({ meal, provider: "local" });
  }

  const prompt = [
    "Estimate nutrition macros for the meal description below (Indian/vegetarian-aware).",
    "Return ONLY a JSON object with exact keys:",
    '{"label":"clean meal summary","kcal":450,"protein_g":28,"carbs_g":58,"fats_g":10}',
    `Meal: "${text}"`,
  ].join("\n");

  try {
    let rawOutput = "";
    if (geminiKey) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!res.ok) throw new Error(`Gemini error ${res.status}`);
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawOutput = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } else {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.1,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok) throw new Error(`OpenAI error ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawOutput = json.choices?.[0]?.message?.content ?? "";
    }

    const obj = extractJsonObject(rawOutput);
    if (!obj) {
      return NextResponse.json({
        meal: parseMealLocally(text),
        provider: "local",
      });
    }

    const meal: MealEntry = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label:
        typeof obj.label === "string" && obj.label.trim()
          ? obj.label.trim().slice(0, 140)
          : text.slice(0, 140),
      kcal: Math.max(0, Math.round(Number(obj.kcal) || 0)),
      protein_g: Math.max(0, Math.round((Number(obj.protein_g) || 0) * 10) / 10),
      carbs_g: Math.max(0, Math.round((Number(obj.carbs_g) || 0) * 10) / 10),
      fats_g: Math.max(0, Math.round((Number(obj.fats_g) || 0) * 10) / 10),
      source: "ai",
    };

    return NextResponse.json({
      meal,
      provider: geminiKey ? "gemini" : "openai",
    });
  } catch {
    return NextResponse.json({
      meal: parseMealLocally(text),
      provider: "local",
    });
  }
}
