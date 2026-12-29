import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import {
  parseWorkoutLocally,
  type ParsedWorkoutResult,
  type WorkoutBreakdownItem,
} from "@/lib/health/health-smart";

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

  let body: { text?: unknown; durationMinutes?: unknown; bodyWeightKg?: unknown };
  try {
    body = (await request.json()) as {
      text?: unknown;
      durationMinutes?: unknown;
      bodyWeightKg?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json(
      { error: "Describe your workout first." },
      { status: 400 },
    );
  }
  if (text.length > 500) {
    return NextResponse.json(
      { error: "Workout description must be 500 characters or fewer." },
      { status: 400 },
    );
  }

  const durationMinutes =
    typeof body.durationMinutes === "number" && Number.isFinite(body.durationMinutes)
      ? Math.max(10, Math.min(240, Math.round(body.durationMinutes)))
      : 45;

  let bodyWeightKg =
    typeof body.bodyWeightKg === "number" &&
    Number.isFinite(body.bodyWeightKg) &&
    body.bodyWeightKg > 20
      ? body.bodyWeightKg
      : 0;

  if (!bodyWeightKg) {
    const { data: latestWeight } = await supabase
      .from("health_logs")
      .select("weight")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .not("weight", "is", null)
      .order("local_date", { ascending: false })
      .limit(1)
      .maybeSingle();
    const w = Number(latestWeight?.weight ?? 0);
    bodyWeightKg = w > 20 ? w : 68;
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";

  if (!geminiKey && !openAiKey) {
    const result = parseWorkoutLocally(text, durationMinutes, bodyWeightKg);
    return NextResponse.json({ ...result, provider: "local" });
  }

  const prompt = [
    "You are an exercise physiology estimator for casual gym and cardio logs.",
    `Body weight: ${bodyWeightKg} kg. Default duration if not mentioned in text: ${durationMinutes} min.`,
    "Handle vague/casual splits ('push day', 'pull day', 'leg day', 'bro split', 'arms', 'upper body', 'full body'), shorthand/typos ('bp 3x12', 'lat pulldwn', 'rdl', 'db press', 'incline tm 20m', 'heavy legs', 'light gym'), and mixed cardio+weights.",
    "Use realistic MET * bodyWeightKg * (minutes/60). Infer estimated_minutes if a duration is written in the text.",
    "Return ONLY valid JSON with these exact keys:",
    '{"summary":"Push Day (Chest & Triceps)","estimated_minutes":60,"estimated_kcal":295,"confidence":"medium","breakdown":[{"exercise":"Barbell Bench Press / Chest Work","minutes":30,"kcal":150}]}',
    `Workout log: "${text}"`,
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
        ...parseWorkoutLocally(text, durationMinutes, bodyWeightKg),
        provider: "local",
      });
    }

    const rawBreakdown = Array.isArray(obj.breakdown) ? obj.breakdown : [];
    const breakdown: WorkoutBreakdownItem[] = rawBreakdown
      .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === "object"))
      .map((b) => ({
        exercise:
          typeof b.exercise === "string" && b.exercise.trim()
            ? b.exercise.trim().slice(0, 100)
            : "Exercise",
        minutes: Math.max(1, Math.round(Number(b.minutes) || 10)),
        kcal: Math.max(1, Math.round(Number(b.kcal) || 30)),
      }));

    const parsed: ParsedWorkoutResult = {
      summary:
        typeof obj.summary === "string" && obj.summary.trim()
          ? obj.summary.trim().slice(0, 100)
          : text.slice(0, 60),
      estimated_minutes: Math.max(
        5,
        Math.min(360, Math.round(Number(obj.estimated_minutes) || durationMinutes)),
      ),
      estimated_kcal: Math.max(
        10,
        Math.min(4000, Math.round(Number(obj.estimated_kcal) || 200)),
      ),
      confidence:
        obj.confidence === "high" ||
        obj.confidence === "medium" ||
        obj.confidence === "low"
          ? obj.confidence
          : "medium",
      breakdown:
        breakdown.length > 0
          ? breakdown
          : [{ exercise: text.slice(0, 60), minutes: durationMinutes, kcal: Math.round(Number(obj.estimated_kcal) || 200) }],
    };

    return NextResponse.json({
      ...parsed,
      provider: geminiKey ? "gemini" : "openai",
    });
  } catch {
    return NextResponse.json({
      ...parseWorkoutLocally(text, durationMinutes, bodyWeightKg),
      provider: "local",
    });
  }
}
