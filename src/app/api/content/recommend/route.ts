import { NextResponse } from "next/server";
import {
  generateContentRecommendations,
  getRecommendationTargetDates,
  isContentCategory,
  sanitizeContentTopics,
  type ContentRecommendation,
  type ContentRecommendationContext,
} from "@/lib/content/recommendations";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, isValidCalendarDate } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";

export const runtime = "nodejs";

function extractJsonArray(raw: string): unknown[] | null {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("[");
  const end = candidate.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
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

  let seed = 0;
  let overrideTopics: string[] | null = null;
  try {
    const body = (await request.json()) as {
      seed?: unknown;
      topics?: unknown;
    };
    if (typeof body.seed === "number" && Number.isFinite(body.seed)) {
      seed = Math.max(0, Math.floor(body.seed));
    }
    if (Array.isArray(body.topics)) {
      overrideTopics = sanitizeContentTopics(body.topics);
    }
  } catch {
    // Allow empty POST body cleanly.
  }

  const [rpcTodayRes, profileRes, habitsRes, goalsRes, postsRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("profiles")
      .select("timezone,word_of_year,annual_theme,custom_colours")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("habits")
      .select("name")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
    supabase
      .from("goals")
      .select("title")
      .eq("user_id", user.id)
      .eq("status", "active")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("content_posts")
      .select("title")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  const rawToday = typeof rpcTodayRes.data === "string" ? rpcTodayRes.data : "";
  const timeZone =
    typeof profileRes.data?.timezone === "string"
      ? profileRes.data.timezone
      : "UTC";
  const today: CalendarDate = isValidCalendarDate(rawToday)
    ? (rawToday as CalendarDate)
    : getToday(timeZone);

  const customColours =
    profileRes.data?.custom_colours &&
    typeof profileRes.data.custom_colours === "object" &&
    !Array.isArray(profileRes.data.custom_colours)
      ? (profileRes.data.custom_colours as Record<string, unknown>)
      : {};

  const topics =
    overrideTopics ?? sanitizeContentTopics(customColours.content_topics);
  const habits = ((habitsRes.data as unknown as Array<{ name: string }>) ?? [])
    .map((h) => h.name)
    .filter(Boolean);
  const goals = ((goalsRes.data as unknown as Array<{ title: string }>) ?? [])
    .map((g) => g.title)
    .filter(Boolean);
  const recentTitles = (
    (postsRes.data as unknown as Array<{ title: string }>) ?? []
  )
    .map((p) => p.title)
    .filter(Boolean);

  const context: ContentRecommendationContext = {
    today,
    habits,
    goals,
    wordOfYear:
      typeof profileRes.data?.word_of_year === "string"
        ? profileRes.data.word_of_year
        : null,
    annualTheme:
      typeof profileRes.data?.annual_theme === "string"
        ? profileRes.data.annual_theme
        : null,
    topics,
    recentTitles,
  };

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";

  if (!geminiKey && !openAiKey) {
    return NextResponse.json({
      recommendations: generateContentRecommendations(context, seed),
      provider: "local",
    });
  }

  const targets = getRecommendationTargetDates(today);
  const prompt = [
    "Generate exactly 3 short, calm, practical social content ideas tailored to this creator.",
    "Return ONLY a JSON array of 3 objects with exact keys:",
    '[{"kind":"hook","kindLabel":"Goal Hook","title":"...","platform":"Instagram","platformLabel":"Instagram Reel","category":"Educational","reasonTag":"..."}]',
    "Allowed kind values: hook, progress, bts.",
    "Allowed platform values: Instagram, TikTok, YouTube, Pinterest.",
    "Allowed category values: Educational, Story, Promo, Lifestyle.",
    "Do not include emojis.",
    `Niches: ${topics.join(", ") || "Habits, Design"}`,
    `Active habits: ${habits.join(", ") || "morning routine"}`,
    `Active goals: ${goals.join(", ") || "daily consistency"}`,
    `Word of year: ${context.wordOfYear || "consistency"}`,
    `Avoid repeating these recent post titles: ${recentTitles.join(" | ") || "none"}`,
    `Variation seed: ${seed}`,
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
            temperature: 0.75,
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
          temperature: 0.75,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok) throw new Error(`OpenAI error ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawOutput = json.choices?.[0]?.message?.content ?? "";
    }

    const arr = extractJsonArray(rawOutput);
    if (!arr || arr.length < 3) {
      return NextResponse.json({
        recommendations: generateContentRecommendations(context, seed),
        provider: "local",
      });
    }

    const slots: ReadonlyArray<{
      label: "Monday" | "Friday" | "Next Week";
      date: CalendarDate;
      fallbackKind: "hook" | "progress" | "bts";
      fallbackKindLabel: string;
    }> = [
      { label: "Monday", date: targets.monday, fallbackKind: "hook", fallbackKindLabel: "Goal Hook" },
      { label: "Friday", date: targets.friday, fallbackKind: "progress", fallbackKindLabel: "Progress Story" },
      { label: "Next Week", date: targets.nextWeek, fallbackKind: "bts", fallbackKindLabel: "Behind the Scenes" },
    ];

    const recommendations: ContentRecommendation[] = slots.map((slot, idx) => {
      const item = (arr[idx] ?? {}) as Record<string, unknown>;
      const kind =
        item.kind === "hook" || item.kind === "progress" || item.kind === "bts"
          ? item.kind
          : slot.fallbackKind;
      const platform =
        typeof item.platform === "string" && item.platform.trim()
          ? item.platform.trim().slice(0, 32)
          : "Instagram";
      return {
        id: `ai-rec-${seed}-${idx}`,
        kind,
        kindLabel:
          typeof item.kindLabel === "string" && item.kindLabel.trim()
            ? item.kindLabel.trim().slice(0, 32)
            : slot.fallbackKindLabel,
        title:
          typeof item.title === "string" && item.title.trim()
            ? item.title.trim().slice(0, 140)
            : "Weekly planning note",
        platform,
        platformLabel:
          typeof item.platformLabel === "string" && item.platformLabel.trim()
            ? item.platformLabel.trim().slice(0, 40)
            : platform,
        category: isContentCategory(item.category) ? item.category : "Educational",
        reasonTag:
          typeof item.reasonTag === "string" && item.reasonTag.trim()
            ? item.reasonTag.trim().slice(0, 48)
            : "Personalized pick",
        targetLabel: slot.label,
        targetDate: slot.date,
      };
    });

    return NextResponse.json({
      recommendations,
      provider: geminiKey ? "gemini" : "openai",
    });
  } catch {
    return NextResponse.json({
      recommendations: generateContentRecommendations(context, seed),
      provider: "local",
    });
  }
}
