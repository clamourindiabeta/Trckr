import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import {
  recommendFromAvailableItems,
  sanitizeAvoidedFoods,
  type CustomRecommendationRequest,
  type DietPreference,
} from "@/lib/health/nutrition-planner";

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

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const availableText =
    typeof rawBody.available_items_text === "string"
      ? rawBody.available_items_text.trim()
      : "";
  if (!availableText) {
    return NextResponse.json(
      { error: "List what foods you have first." },
      { status: 400 },
    );
  }
  if (availableText.length > 500) {
    return NextResponse.json(
      { error: "Keep your food list under 500 characters." },
      { status: 400 },
    );
  }

  const diet: DietPreference =
    rawBody.diet === "non-vegetarian" ||
    rawBody.diet === "vegan" ||
    rawBody.diet === "vegetarian"
      ? rawBody.diet
      : "vegetarian";

  const req: CustomRecommendationRequest = {
    remaining_kcal: Math.max(0, Math.round(Number(rawBody.remaining_kcal) || 0)),
    remaining_protein_g: Math.max(0, Math.round(Number(rawBody.remaining_protein_g) || 0)),
    remaining_carbs_g: Math.max(0, Math.round(Number(rawBody.remaining_carbs_g) || 0)),
    remaining_fats_g: Math.max(0, Math.round(Number(rawBody.remaining_fats_g) || 0)),
    diet,
    avoided_foods: sanitizeAvoidedFoods(rawBody.avoided_foods),
    available_items_text: availableText,
  };

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";

  if (!geminiKey && !openAiKey) {
    return NextResponse.json(recommendFromAvailableItems(req));
  }

  const prompt = [
    "You are a practical, budget-aware nutrition planner.",
    `User remaining targets: ${req.remaining_kcal} kcal, ${req.remaining_protein_g}g protein, ${req.remaining_carbs_g}g carbs, ${req.remaining_fats_g}g fats.`,
    `Diet: ${req.diet}. Strictly EXCLUDE these avoided foods: ${req.avoided_foods.join(", ") || "none"}.`,
    `Available foods typed by user: "${req.available_items_text}"`,
    "Return ONLY valid JSON with exact keys:",
    '{"mealTitle":"short title","coveredMacros":{"kcal":420,"protein_g":28,"carbs_g":52,"fats_g":8},"portionPlan":["item 1 with portion","item 2"],"budgetAddOns":["optional add-on 1"],"summaryNote":"1 concise sentence"}',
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
            temperature: 0.25,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!res.ok) throw new Error(`Gemini ${res.status}`);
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
          temperature: 0.25,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok) throw new Error(`OpenAI ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawOutput = json.choices?.[0]?.message?.content ?? "";
    }

    const obj = extractJsonObject(rawOutput);
    if (!obj || !obj.coveredMacros || typeof obj.coveredMacros !== "object") {
      return NextResponse.json(recommendFromAvailableItems(req));
    }

    const cm = obj.coveredMacros as Record<string, unknown>;
    return NextResponse.json({
      mealTitle:
        typeof obj.mealTitle === "string" && obj.mealTitle.trim()
          ? obj.mealTitle.trim().slice(0, 120)
          : `Custom meal: ${req.available_items_text.slice(0, 48)}`,
      coveredMacros: {
        kcal: Math.max(0, Math.round(Number(cm.kcal) || 0)),
        protein_g: Math.max(0, Math.round((Number(cm.protein_g) || 0) * 10) / 10),
        carbs_g: Math.max(0, Math.round((Number(cm.carbs_g) || 0) * 10) / 10),
        fats_g: Math.max(0, Math.round((Number(cm.fats_g) || 0) * 10) / 10),
      },
      portionPlan: Array.isArray(obj.portionPlan)
        ? obj.portionPlan.filter((x): x is string => typeof x === "string").slice(0, 6)
        : [],
      budgetAddOns: Array.isArray(obj.budgetAddOns)
        ? obj.budgetAddOns
            .filter((x): x is string => typeof x === "string")
            .filter(
              (line) =>
                !req.avoided_foods.some((bad) =>
                  line.toLowerCase().includes(bad.toLowerCase()),
                ),
            )
            .slice(0, 3)
        : [],
      summaryNote:
        typeof obj.summaryNote === "string" ? obj.summaryNote.trim().slice(0, 220) : "",
      provider: geminiKey ? "gemini" : "openai",
    });
  } catch {
    return NextResponse.json(recommendFromAvailableItems(req));
  }
}
