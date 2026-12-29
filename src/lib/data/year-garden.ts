import {
  calculatePointsFromTotals,
  parseNullableNumber,
} from "@/lib/data/dashboard-stats";
import { getCurrentProfile } from "@/lib/data/profile";
import {
  calculateSuccessRateFromScores,
  parseDailyScoreRows,
} from "@/lib/data/progress-stats";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, getYearRange, parseCalendarDate, toCalendarDateParts } from "@/lib/dates";
import {
  buildYearGardenBeds,
  calculateGardenMilestones,
} from "@/lib/year-garden/helpers";
import type { PointsSnapshot, StreaksSnapshot } from "@/types/dashboard";
import type { CalendarDate } from "@/types/date";
import type { GardenDayItem, YearGardenData } from "@/types/year-garden";

export type YearGardenLoadResult =
  | { ok: true; data: YearGardenData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

export async function getYearGardenData(
  rawYear?: string | null,
): Promise<YearGardenLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const timeZone = profile.timezone || "UTC";
  const supabase = await createClient();
  const { data: rpcToday } = await supabase.rpc("my_today");
  const today =
    typeof rpcToday === "string"
      ? (parseCalendarDate(rpcToday) ?? getToday(timeZone))
      : getToday(timeZone);
  const currentYear = toCalendarDateParts(today)?.year ?? 2026;

  let year = currentYear;
  if (rawYear && /^\d{4}$/.test(rawYear.trim())) {
    const parsed = Number(rawYear.trim());
    // Allow browsing past years cleanly; clamp at currentYear to avoid empty future years.
    if (parsed >= 2000 && parsed <= currentYear) {
      year = parsed;
    }
  }

  const range = getYearRange(year) ?? {
    start: `${year}-01-01` as CalendarDate,
    end: `${year}-12-31` as CalendarDate,
  };

  const errors: string[] = [];

  const [
    scoresRes,
    successRateRes,
    pointsRes,
    streaksRes,
    habitsRes,
    habitLogsRes,
    todosRes,
    goalsRes,
  ] = await Promise.all([
    supabase.rpc("daily_scores", { p_from: range.start, p_to: range.end }),
    supabase.rpc("success_rate", { p_from: range.start, p_to: range.end }),
    supabase.rpc("my_points"),
    supabase.rpc("my_streaks"),
    supabase.from("habits").select("id,name").eq("user_id", userId),
    supabase
      .from("habit_logs")
      .select("habit_id,local_date,done")
      .eq("user_id", userId)
      .eq("done", true)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end)
      .limit(5000),
    supabase
      .from("todos")
      .select("id,title,due_date,status")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("due_date", range.start)
      .lte("due_date", range.end)
      .limit(5000),
    supabase
      .from("goals")
      .select("id,status,completion_date")
      .eq("user_id", userId)
      .is("deleted_at", null),
  ]);

  if (scoresRes.error) {
    errors.push("Could not load yearly daily scores right now.");
  }

  const scores = scoresRes.error
    ? []
    : parseDailyScoreRows(
        scoresRes.data as ReadonlyArray<Record<string, unknown>> | null,
      );

  const yearlyConsistencyPct = !successRateRes.error
    ? parseNullableNumber(successRateRes.data)
    : calculateSuccessRateFromScores(scores, today);

  let overallPoints: PointsSnapshot | null = null;
  if (!pointsRes.error) {
    const row = Array.isArray(pointsRes.data) ? pointsRes.data[0] : pointsRes.data;
    const rawPts = parseNullableNumber((row as { points?: unknown } | null)?.points);
    if (rawPts !== null) overallPoints = calculatePointsFromTotals(rawPts);
  }

  let streaks: StreaksSnapshot | null = null;
  if (!streaksRes.error) {
    const row = Array.isArray(streaksRes.data) ? streaksRes.data[0] : streaksRes.data;
    const cur = parseNullableNumber(
      (row as { current_streak?: unknown } | null)?.current_streak,
    );
    const best = parseNullableNumber(
      (row as { best_streak?: unknown } | null)?.best_streak,
    );
    if (cur !== null && best !== null) {
      streaks = {
        currentStreak: Math.max(0, Math.trunc(cur)),
        bestStreak: Math.max(0, Math.trunc(best)),
      };
    }
  }

  const habitNameById = new Map<string, string>();
  for (const h of ((habitsRes.data as unknown as Array<{ id: string; name: string }>) ?? [])) {
    habitNameById.set(h.id, h.name);
  }

  const habitLogsByDate = new Map<string, GardenDayItem[]>();
  for (const log of ((habitLogsRes.data as unknown as Array<{
    habit_id: string;
    local_date: string;
    done: boolean;
  }>) ?? [])) {
    const list = habitLogsByDate.get(log.local_date) ?? [];
    list.push({
      id: log.habit_id,
      title: habitNameById.get(log.habit_id) ?? "Habit",
      done: Boolean(log.done),
    });
    habitLogsByDate.set(log.local_date, list);
  }

  const tasksByDate = new Map<string, GardenDayItem[]>();
  for (const t of ((todosRes.data as unknown as Array<{
    id: string;
    title: string;
    due_date: string;
    status: string;
  }>) ?? [])) {
    if (t.status === "cancelled") continue;
    const list = tasksByDate.get(t.due_date) ?? [];
    list.push({
      id: t.id,
      title: t.title,
      done: t.status === "done",
    });
    tasksByDate.set(t.due_date, list);
  }

  const goals =
    (goalsRes.data as unknown as Array<{
      id: string;
      status: string;
      completion_date: string | null;
    }>) ?? [];
  const totalCompletedGoals = goals.filter(
    (g) => g.status === "completed" || g.completion_date !== null,
  ).length;
  const completedGoalsInYear = goals.filter(
    (g) => g.completion_date !== null && g.completion_date.startsWith(`${year}-`),
  ).length;

  const built = buildYearGardenBeds({
    year,
    today,
    scores,
    habitLogsByDate,
    tasksByDate,
  });

  const milestones = calculateGardenMilestones({
    flowerDays: built.flowerDays,
    bestStreak: streaks?.bestStreak ?? 0,
    yearPoints: built.yearPoints,
    completedGoalsInYear,
  });

  return {
    ok: true,
    data: {
      year,
      currentYear,
      today,
      totalDaysInYear: built.totalDaysInYear,
      beds: built.beds,
      totalHabitsDone: built.totalHabitsDone,
      totalTasksDone: built.totalTasksDone,
      yearPoints: built.yearPoints,
      overallPoints,
      streaks,
      yearlyConsistencyPct,
      flowerDays: built.flowerDays,
      bestMonth: built.bestMonth,
      completedGoalsInYear,
      totalCompletedGoals,
      milestones,
      errors,
    },
  };
}
