import {
  calculatePointsFromTotals,
  parseNullableNumber,
} from "@/lib/data/dashboard-stats";
import {
  aggregateMonthlyScores,
  buildProgressSummarySentence,
  calculateDeltaPoints,
  calculateHabitConsistency,
  calculatePeriodTotals,
  calculateProgressTaskSummary,
  calculateSuccessRateFromScores,
  getProgressRange,
  parseDailyScoreRows,
  stepProgressAnchor,
} from "@/lib/data/progress-stats";
import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import { waterToMl } from "@/lib/health/health-smart";
import {
  buildHolisticCategories,
  buildProgressInsights,
  buildProgressMilestones,
  buildTrajectorySeries,
  computeAscentStats,
  computeMomentumScore,
} from "@/lib/progress/analytics";
import type { PointsSnapshot, StreaksSnapshot } from "@/types/dashboard";
import type { CalendarDate, WeekStart } from "@/types/date";
import { HABIT_SELECT_COLUMNS, type Habit } from "@/types/habit";
import type { HabitPauseRecord, HabitScheduleRecord } from "@/types/habit-log";
import type { ProgressData, ProgressPeriod } from "@/types/progress";
import { TODO_SELECT_COLUMNS, type Todo } from "@/types/task";

export type ProgressLoadResult =
  | { ok: true; data: ProgressData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

export async function getProgressData(
  period: ProgressPeriod,
  rawAnchorDate?: CalendarDate,
): Promise<ProgressLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const timeZone = profile.timezone || "UTC";
  const weekStart = (
    profile.week_start >= 1 && profile.week_start <= 7 ? profile.week_start : 1
  ) as WeekStart;
  const supabase = await createClient();

  const { data: rpcToday } = await supabase.rpc("my_today");
  const today =
    typeof rpcToday === "string"
      ? (parseCalendarDate(rpcToday) ?? getToday(timeZone))
      : getToday(timeZone);
  const anchorDate = rawAnchorDate ?? today;

  const range = getProgressRange(anchorDate, period, weekStart);
  const prevAnchor = stepProgressAnchor(anchorDate, period, -1);
  const prevRange = getProgressRange(prevAnchor, period, weekStart);

  const errors: string[] = [];

  const [
    profileMetaRes,
    scoresRes,
    prevScoresRes,
    successRateRes,
    pointsRes,
    streaksRes,
    habitsRes,
    schedulesRes,
    pausesRes,
    habitLogsRes,
    todosRes,
    healthLogsRes,
    workoutsRes,
    moneyTxRes,
    goalsRes,
    contentRes,
    visionRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("sleep_target,steps_target,water_target,currency")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.rpc("daily_scores", { p_from: range.start, p_to: range.end }),
    supabase.rpc("daily_scores", { p_from: prevRange.start, p_to: prevRange.end }),
    supabase.rpc("success_rate", { p_from: range.start, p_to: range.end }),
    supabase.rpc("my_points"),
    supabase.rpc("my_streaks"),
    supabase.from("habits").select(HABIT_SELECT_COLUMNS).eq("user_id", userId),
    supabase
      .from("habit_schedules")
      .select("id,habit_id,effective_from,anchor_date,schedule_type,weekdays,interval_days")
      .eq("user_id", userId),
    supabase
      .from("habit_pauses")
      .select("id,habit_id,start_date,end_date,deleted_at")
      .eq("user_id", userId)
      .is("deleted_at", null),
    supabase
      .from("habit_logs")
      .select("habit_id,local_date")
      .eq("user_id", userId)
      .eq("done", true)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
    supabase
      .from("todos")
      .select(TODO_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("due_date", range.start)
      .lte("due_date", range.end),
    supabase
      .from("health_logs")
      .select("local_date,water_value,water_unit,sleep_hours,steps")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
    supabase
      .from("workouts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
    supabase
      .from("money_transactions")
      .select("amount,currency,type")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
    supabase
      .from("goals")
      .select("id,status,current_value,target_value")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .neq("status", "archived"),
    supabase
      .from("content_posts")
      .select("id,status")
      .eq("user_id", userId)
      .is("deleted_at", null),
    supabase
      .from("vision_board_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("deleted_at", null),
  ]);

  if (scoresRes.error) {
    errors.push("Could not load daily scores right now.");
  }

  const scores = parseDailyScoreRows(
    scoresRes.data as ReadonlyArray<Record<string, unknown>> | null,
  );
  const prevScores = prevScoresRes.error
    ? []
    : parseDailyScoreRows(
        prevScoresRes.data as ReadonlyArray<Record<string, unknown>> | null,
      );

  const periodTotals = calculatePeriodTotals(scores);
  const prevTotals = calculatePeriodTotals(prevScores);
  const deltaPoints = calculateDeltaPoints(
    periodTotals.averagePct,
    prevTotals.averagePct,
  );
  const monthlyBuckets = aggregateMonthlyScores(scores);

  const successRate = !successRateRes.error
    ? parseNullableNumber(successRateRes.data)
    : calculateSuccessRateFromScores(scores, today);

  let points: PointsSnapshot | null = null;
  if (!pointsRes.error) {
    const row = Array.isArray(pointsRes.data) ? pointsRes.data[0] : pointsRes.data;
    const rawPts = parseNullableNumber((row as { points?: unknown } | null)?.points);
    if (rawPts !== null) points = calculatePointsFromTotals(rawPts);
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

  const habits = (habitsRes.data as unknown as Habit[]) ?? [];
  const schedules = (schedulesRes.data as unknown as HabitScheduleRecord[]) ?? [];
  const pauses = (pausesRes.data as unknown as HabitPauseRecord[]) ?? [];
  const completedLogs =
    (habitLogsRes.data as unknown as Array<{
      habit_id: string;
      local_date: CalendarDate;
    }>) ?? [];

  const habitConsistency = calculateHabitConsistency({
    habits,
    schedules,
    pauses,
    completedLogs,
    range,
    today,
    timeZone,
  });

  const todos = todosRes.error ? [] : ((todosRes.data as unknown as Todo[]) ?? []);
  const taskSummary = calculateProgressTaskSummary(todos, today);

  const summarySentence = buildProgressSummarySentence({
    period,
    planned: periodTotals.planned,
    done: periodTotals.done,
    averagePct: periodTotals.averagePct,
    deltaPoints,
    strongestHabit: habitConsistency.strongest,
  });

  // Holistic analytics aggregation
  const sleepTargetHours =
    profileMetaRes.data?.sleep_target !== null &&
    profileMetaRes.data?.sleep_target !== undefined
      ? Number(profileMetaRes.data.sleep_target)
      : 8;
  const stepsTargetDaily =
    profileMetaRes.data?.steps_target && profileMetaRes.data.steps_target > 0
      ? Number(profileMetaRes.data.steps_target)
      : 8000;
  const waterGoalMl =
    (profileMetaRes.data?.water_target && profileMetaRes.data.water_target > 0
      ? Number(profileMetaRes.data.water_target)
      : 8) * 250;
  const currency = (profileMetaRes.data?.currency ?? "INR").trim().toUpperCase();

  let sleepSum = 0;
  let sleepCount = 0;
  let wkndSum = 0;
  let wkndCount = 0;
  let wkdySum = 0;
  let wkdyCount = 0;
  let totalSteps = 0;
  let daysOverStepsTarget = 0;
  const healthPctByDate = new Map<string, number>();

  for (const row of (healthLogsRes.data as unknown as Array<{
    local_date: string;
    water_value: number | string | null;
    water_unit: "glass" | "ml";
    sleep_hours: number | string | null;
    steps: number | string | null;
  }>) ?? []) {
    const parts: number[] = [];
    if (row.sleep_hours !== null && row.sleep_hours !== undefined) {
      const h = Number(row.sleep_hours);
      if (Number.isFinite(h) && h > 0) {
        sleepSum += h;
        sleepCount += 1;
        parts.push(Math.min(100, (h / Math.max(1, sleepTargetHours)) * 100));
        const dow = new Date(`${row.local_date}T12:00:00Z`).getUTCDay();
        if (dow === 0 || dow === 5 || dow === 6) {
          wkndSum += h;
          wkndCount += 1;
        } else {
          wkdySum += h;
          wkdyCount += 1;
        }
      }
    }
    if (row.steps !== null && row.steps !== undefined) {
      const s = Number(row.steps);
      if (Number.isFinite(s) && s >= 0) {
        totalSteps += s;
        if (s >= stepsTargetDaily) daysOverStepsTarget += 1;
        parts.push(Math.min(100, (s / Math.max(1, stepsTargetDaily)) * 100));
      }
    }
    if (row.water_value !== null && row.water_value !== undefined) {
      const ml = waterToMl(Number(row.water_value), row.water_unit ?? "glass");
      parts.push(Math.min(100, (ml / waterGoalMl) * 100));
    }
    if (parts.length > 0) {
      healthPctByDate.set(
        row.local_date,
        Math.round(parts.reduce((a, b) => a + b, 0) / parts.length),
      );
    }
  }

  const avgSleepHours =
    sleepCount > 0 ? Math.round((sleepSum / sleepCount) * 10) / 10 : null;
  const weekendSleepDrop =
    wkndCount > 0 && wkdyCount > 0
      ? Math.round((wkdySum / wkdyCount - wkndSum / wkndCount) * 10) / 10
      : null;

  const healthPct =
    healthPctByDate.size > 0
      ? Math.round(
          [...healthPctByDate.values()].reduce((a, b) => a + b, 0) /
            healthPctByDate.size,
        )
      : null;

  // Finances
  let income = 0;
  let expense = 0;
  for (const tx of (moneyTxRes.data as unknown as Array<{
    amount: number | string;
    currency: string;
    type: "income" | "expense";
  }>) ?? []) {
    if ((tx.currency || currency).trim().toUpperCase() !== currency) continue;
    const amt = Number(tx.amount ?? 0);
    if (tx.type === "income") income += amt;
    else expense += amt;
  }
  const financesPct =
    income > 0
      ? Math.max(0, Math.min(100, Math.round(((income - expense) / income) * 100)))
      : null;

  // Tasks by date
  const tasksDoneByDate = new Map<string, number>();
  const tasksTotalByDate = new Map<string, number>();
  for (const t of todos) {
    if (t.status === "cancelled") continue;
    tasksTotalByDate.set(t.due_date, (tasksTotalByDate.get(t.due_date) ?? 0) + 1);
    if (t.status === "done") {
      tasksDoneByDate.set(t.due_date, (tasksDoneByDate.get(t.due_date) ?? 0) + 1);
    }
  }
  const tasksPct =
    taskSummary.total > 0
      ? Math.round((taskSummary.done / taskSummary.total) * 100)
      : null;

  // Goals
  const goalsRows =
    (goalsRes.data as unknown as Array<{
      id: string;
      status: string;
      current_value: number | string;
      target_value: number | string;
    }>) ?? [];
  const goalsDone = goalsRows.filter(
    (g) =>
      g.status === "completed" ||
      Number(g.current_value) >= Math.max(1, Number(g.target_value)),
  ).length;

  // Content & Vision
  const contentRows = (contentRes.data as unknown as Array<{ status: string }>) ?? [];
  const contentPublished = contentRows.filter((c) => c.status === "published").length;
  const visionItemsCount = visionRes.count ?? 0;
  const contentPct =
    contentRows.length > 0
      ? Math.round((contentPublished / contentRows.length) * 100)
      : visionItemsCount > 0
        ? Math.min(100, visionItemsCount * 15)
        : null;

  const momentumScore = computeMomentumScore({
    habitsPct: periodTotals.averagePct,
    healthPct,
    tasksPct,
    financesPct,
  });
  const ascent = computeAscentStats(momentumScore, 5000);
  const categoryBundle = buildHolisticCategories({
    habitsPct: periodTotals.averagePct,
    healthPct,
    tasksPct,
    financesPct,
    contentPct,
  });
  const milestones = buildProgressMilestones({
    bestStreak: streaks?.bestStreak ?? 0,
    level: points?.level ?? 1,
    points: points?.points ?? 0,
    daysOverStepsTarget,
    goalsDone,
    goalsTotal: goalsRows.length,
  });
  const insights = buildProgressInsights({
    scores,
    strongestHabit: habitConsistency.strongest,
    avgSleepHours,
    sleepTargetHours,
    weekendSleepDrop,
    taskSummary,
  });
  const trajectory = buildTrajectorySeries({
    scores,
    healthPctByDate,
    tasksDoneByDate,
    tasksTotalByDate,
  });

  return {
    ok: true,
    data: {
      period,
      anchorDate,
      today,
      range,
      scores,
      monthlyBuckets,
      periodPlanned: periodTotals.planned,
      periodDone: periodTotals.done,
      periodAveragePct: periodTotals.averagePct,
      previousAveragePct: prevTotals.averagePct,
      deltaPoints,
      successRate,
      points,
      streaks,
      habitRows: habitConsistency.rows,
      strongestHabit: habitConsistency.strongest,
      weakestHabit: habitConsistency.weakest,
      taskSummary,
      summarySentence,
      analytics: {
        momentumScore,
        ascentMeters: ascent.ascentMeters,
        ascentPeakMeters: ascent.ascentPeakMeters,
        ascentPct: ascent.ascentPct,
        avgSleepHours,
        sleepTargetHours,
        weekendSleepDrop,
        totalSteps: Math.round(totalSteps),
        stepsTargetDaily,
        daysOverStepsTarget,
        workoutsCount: workoutsRes.count ?? 0,
        netSavings: Math.round((income - expense) * 100) / 100,
        income: Math.round(income * 100) / 100,
        expense: Math.round(expense * 100) / 100,
        currency,
        goalsDone,
        goalsTotal: goalsRows.length,
        contentPublished,
        contentTotal: contentRows.length,
        visionItemsCount,
        trajectory,
        categories: categoryBundle.categories,
        strongestCategory: categoryBundle.strongestCategory,
        focusCategory: categoryBundle.focusCategory,
        milestones,
        insights,
      },
      errors,
    },
  };
}
