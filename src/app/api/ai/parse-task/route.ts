import { NextResponse } from "next/server";
import { GeminiApiError, generateJson } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import type { PriorityLevel } from "@/lib/priority";

export const runtime = "nodejs";

export interface ParsedNaturalTask {
  title: string;
  due_date: string;
  start_time: string;
  priority: PriorityLevel;
  notes: string;
}

const VALID_PRIORITIES = new Set<PriorityLevel>(["critical", "high", "normal", "low"]);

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
      { error: "Type a task phrase to parse first." },
      { status: 400 },
    );
  }
  if (text.length > 300) {
    return NextResponse.json(
      { error: "Keep the task phrase under 300 characters." },
      { status: 400 },
    );
  }

  const [todayRes, profileRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase.from("profiles").select("timezone").eq("user_id", user.id).maybeSingle(),
  ]);

  const timeZone = profileRes.data?.timezone || "UTC";
  const today =
    !todayRes.error && typeof todayRes.data === "string"
      ? (parseCalendarDate(todayRes.data) ?? getToday(timeZone))
      : getToday(timeZone);

  const prompt = [
    "Parse this natural-language task request into structured task fields.",
    `Today's local date is ${today}. Resolve words like "today", "tomorrow", "next monday", "tonight", or "5pm" relative to ${today}.`,
    "Priority must be one of: critical, high, normal, low (default: normal).",
    "start_time must be 24-hour HH:MM or empty string if no time is mentioned.",
    "Clean the title so date/time/priority words are stripped nicely (e.g. 'Submit lab report tomorrow 5pm high priority' -> title: 'Submit lab report').",
    `Input: "${text}"`,
  ].join("\n");

  try {
    const res = await generateJson<Partial<ParsedNaturalTask>>(
      prompt,
      '{"title":"Submit lab report","due_date":"YYYY-MM-DD","start_time":"17:00","priority":"high","notes":""}',
      { temperature: 0.1, maxOutputTokens: 180 },
    );

    const parsedDate =
      typeof res.data?.due_date === "string"
        ? (parseCalendarDate(res.data.due_date) ?? today)
        : today;

    const rawTime =
      typeof res.data?.start_time === "string" ? res.data.start_time.trim() : "";
    const start_time = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : "";

    const rawPriority =
      typeof res.data?.priority === "string"
        ? (res.data.priority.trim().toLowerCase() as PriorityLevel)
        : "normal";
    const priority: PriorityLevel = VALID_PRIORITIES.has(rawPriority)
      ? rawPriority
      : "normal";

    const title =
      typeof res.data?.title === "string" && res.data.title.trim()
        ? res.data.title.trim().slice(0, 140)
        : text.slice(0, 140);

    const notes =
      typeof res.data?.notes === "string" ? res.data.notes.trim().slice(0, 400) : "";

    return NextResponse.json({
      task: { title, due_date: parsedDate, start_time, priority, notes } satisfies ParsedNaturalTask,
      model: res.model,
    });
  } catch (err) {
    console.error("[ai/parse-task]", err);
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Could not parse task right now." },
      { status: 502 },
    );
  }
}
