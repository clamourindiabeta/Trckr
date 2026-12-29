import { NextResponse } from "next/server";
import { generateJson } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";

export const runtime = "nodejs";

export interface DailyBriefResult {
  brief: string;
  nextAction: string;
  reason: string;
  model: string;
  source: "ai" | "local";
}

function buildLocalDailyBrief(params: {
  taskCount: number;
  habitCount: number;
  topTaskTitle: string | null;
  topHabitName: string | null;
  water: number;
  waterTarget: number;
}): DailyBriefResult {
  const { taskCount, habitCount, topTaskTitle, topHabitName, water, waterTarget } = params;
  const taskLabel = `${taskCount} ${taskCount === 1 ? "task" : "tasks"}`;
  const habitLabel = `${habitCount} ${habitCount === 1 ? "habit" : "habits"}`;

  let nextAction = "Review your top priority";
  let reason = "Starts your day with calm momentum.";
  if (topTaskTitle) {
    nextAction = topTaskTitle.slice(0, 80);
    reason = "Your highest-priority pending task today.";
  } else if (topHabitName) {
    nextAction = topHabitName.slice(0, 80);
    reason = "Keeps your daily routine streak alive.";
  } else if (water < waterTarget) {
    nextAction = "Drink a glass of water";
    reason = `Currently ${water}/${waterTarget} glasses logged today.`;
  }

  return {
    brief: `You have ${taskLabel} and ${habitLabel} pending today — start with your highest-priority item.`,
    nextAction,
    reason,
    model: "local",
    source: "local",
  };
}

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const [todayRes, profileRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("profiles")
      .select("display_name,timezone,water_target")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const timeZone = profileRes.data?.timezone || "UTC";
  const today =
    !todayRes.error && typeof todayRes.data === "string"
      ? (parseCalendarDate(todayRes.data) ?? getToday(timeZone))
      : getToday(timeZone);

  const [todosRes, habitsRes, logsRes, healthRes] = await Promise.all([
    supabase
      .from("todos")
      .select("title,priority,status,due_date,start_time")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .in("status", ["not_started", "in_progress"])
      .lte("due_date", today)
      .order("due_date", { ascending: true })
      .limit(12),
    supabase
      .from("habits_due")
      .select("habit_id,name")
      .eq("local_date", today)
      .limit(12),
    supabase
      .from("habit_logs")
      .select("habit_id")
      .eq("user_id", user.id)
      .eq("local_date", today)
      .is("deleted_at", null),
    supabase
      .from("health_logs")
      .select("water_value,steps,sleep_hours")
      .eq("user_id", user.id)
      .eq("local_date", today)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  const doneIds = new Set((logsRes.data ?? []).map((r) => r.habit_id));
  const pendingHabits = (habitsRes.data ?? [])
    .filter((h) => !doneIds.has(h.habit_id))
    .map((h) => h.name);

  const pendingTasks = (todosRes.data ?? []).map(
    (t) => `${t.title} (${t.priority}${t.due_date < today ? ", overdue" : ""}${t.start_time ? ` at ${String(t.start_time).slice(0, 5)}` : ""})`,
  );

  const water = Number(healthRes.data?.water_value ?? 0);
  const waterTarget = Number(profileRes.data?.water_target ?? 8);
  const steps = Number(healthRes.data?.steps ?? 0);

  const prompt = [
    `You are a calm, sharp personal productivity assistant giving ${profileRes.data?.display_name || "the user"} a Daily Brief for ${today}.`,
    `Pending tasks due today or overdue: ${pendingTasks.join("; ") || "none"}.`,
    `Pending habits today: ${pendingHabits.join(", ") || "all done"}.`,
    `Vitals so far: water ${water}/${waterTarget} glasses, steps ${steps}.`,
    "Suggest the SINGLE best next action to take right now. Keep the tone warm, calm, crisp, and zero-fluff. No emojis.",
  ].join("\n");

  const topTaskRow = todosRes.data?.[0] ?? null;
  const pendingHabitsRaw = (habitsRes.data ?? []).filter((h) => !doneIds.has(h.habit_id));

  try {
    const res = await generateJson<{
      brief?: string;
      nextAction?: string;
      reason?: string;
    }>(
      prompt,
      '{"brief":"One crisp sentence summarizing today.","nextAction":"Single clear action under 10 words","reason":"Brief why in under 14 words"}',
      { temperature: 0.35, maxOutputTokens: 200 },
    );

    return NextResponse.json({
      brief:
        typeof res.data?.brief === "string" && res.data.brief.trim()
          ? res.data.brief.trim().slice(0, 180)
          : "Focus on one meaningful step at a time today.",
      nextAction:
        typeof res.data?.nextAction === "string" && res.data.nextAction.trim()
          ? res.data.nextAction.trim().slice(0, 100)
          : pendingTasks[0] || pendingHabits[0] || "Drink a glass of water",
      reason:
        typeof res.data?.reason === "string" && res.data.reason.trim()
          ? res.data.reason.trim().slice(0, 140)
          : "Builds immediate momentum for the rest of your day.",
      model: res.model,
      source: "ai",
    } satisfies DailyBriefResult);
  } catch (err) {
    console.error("TRCKR AI upstream error (daily-brief):", err);
    return NextResponse.json(
      buildLocalDailyBrief({
        taskCount: todosRes.data?.length ?? 0,
        habitCount: pendingHabitsRaw.length,
        topTaskTitle: topTaskRow?.title ?? null,
        topHabitName: pendingHabitsRaw[0]?.name ?? null,
        water,
        waterTarget,
      }),
    );
  }
}
