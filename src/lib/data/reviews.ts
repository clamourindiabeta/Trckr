import {
  calculatePointsFromTotals,
  parseNullableNumber,
} from "@/lib/data/dashboard-stats";
import { getCurrentProfile } from "@/lib/data/profile";
import {
  calculateHabitConsistency,
  calculatePeriodTotals,
  calculateProgressTaskSummary,
  calculateSuccessRateFromScores,
  parseDailyScoreRows,
} from "@/lib/data/progress-stats";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import { getDefaultBudgets, mapToBudgetBucket } from "@/lib/finances/helpers";
import { waterToMl } from "@/lib/health/health-smart";
import { computeGoalProgress } from "@/lib/validations/goal";
import {
  getReviewMonthRange,
  mapReviewDbError,
  normalizeMonthStart,
  stepMonthStart,
} from "@/lib/validations/review";
import type { PointsSnapshot, StreaksSnapshot } from "@/types/dashboard";
import type { CalendarDate } from "@/types/date";
import { GOAL_SELECT_COLUMNS, type Goal } from "@/types/goal";
import { HABIT_SELECT_COLUMNS, type Habit } from "@/types/habit";
import type { HabitPauseRecord, HabitScheduleRecord } from "@/types/habit-log";
import {
  REVIEW_SELECT_COLUMNS,
  type MonthlyFinanceSummary,
  type MonthlyGoalSnapshot,
  type MonthlyHealthSummary,
  type MonthlyResetData,
  type ReviewRecord,
} from "@/types/review";
import { TODO_SELECT_COLUMNS, type Todo } from "@/types/task";

export type MonthlyResetLoadResult =
  | { ok: true; data: MonthlyResetData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

export async function getMonthlyResetData(
  rawMonth?: string | null,
): Promise<MonthlyResetLoadResult> {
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

  const currentMonthStart = normalizeMonthStart(today) ?? today;
  // Default to the current active month so live data appears immediately.
  const monthStart = normalizeMonthStart(rawMonth) ?? currentMonthStart;
  const range = getReviewMonthRange(monthStart);
  const previousMonthStart = stepMonthStart(monthStart, -1);
  const nextMonthStart = stepMonthStart(monthStart, 1);

  // Dropdown choices: next month + current month + past 11 months.
  const availableMonths: CalendarDate[] = [];
  for (let delta = 1; delta >= -11; delta--) {
    availableMonths.push(stepMonthStart(currentMonthStart, delta));
  }
  if (!availableMonths.includes(monthStart)) {
    availableMonths.push(monthStart);
    availableMonths.sort((a, b) => b.localeCompare(a));
  }

  const errors: string[] = [];

  const [
    profileMetaRes,
    reviewRes,
    scoresRes,
    successRateRes,
    pointsRes,
    streaksRes,
    habitsRes,
    schedulesRes,
    pausesRes,
    habitLogsRes,
    todosRes,
    goalsRes,
    goalProgressRes,
    healthLogsRes,
    workoutsRes,
    moneyTxRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("sleep_target,steps_target,water_target,currency,custom_colours")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("reviews")
      .select(REVIEW_SELECT_COLUMNS)
      .eq("user_id", userId)
      .eq("period_type", "month")
      .eq("period_start", monthStart)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase.rpc("daily_scores", { p_from: range.start, p_to: range.end }),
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
      .lte("due_date", range.end)
      .order("due_date", { ascending: true }),
    supabase
      .from("goals")
      .select(GOAL_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("goal_progress")
      .select("id,percentage,health")
      .eq("user_id", userId),
    supabase
      .from("health_logs")
      .select("local_date,water_value,water_unit,sleep_hours,steps")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
    supabase
      .from("workouts")
      .select("id,local_date")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
    supabase
      .from("money_transactions")
      .select("amount,currency,type,category")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", range.start)
      .lte("local_date", range.end),
  ]);

  if (reviewRes.error) {
    errors.push(mapReviewDbError(reviewRes.error.message));
  }
  if (scoresRes.error) {
    errors.push("Could not load monthly completion scores right now.");
  }

  const scores = scoresRes.error
    ? []
    : parseDailyScoreRows(
        scoresRes.data as ReadonlyArray<Record<string, unknown>> | null,
      );
  const periodTotals = calculatePeriodTotals(scores);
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
  const unfinishedTasks = todos.filter(
    (t) => t.status === "not_started" || t.status === "in_progress",
  );

  const progressMap = new Map<
    string,
    { percentage: number; health: "done" | "on_track" | "behind" }
  >();
  if (!goalProgressRes.error && goalProgressRes.data) {
    for (const row of goalProgressRes.data as unknown as Array<{
      id: string;
      percentage: number | string;
      health: "done" | "on_track" | "behind";
    }>) {
      progressMap.set(row.id, {
        percentage: Number(row.percentage),
        health: row.health,
      });
    }
  }

  const goals: MonthlyGoalSnapshot[] = ((goalsRes.data as unknown as Goal[]) ?? [])
    .filter((g) => g.status !== "archived")
    .slice(0, 8)
    .map((g) => {
      const currentValue = Number(g.current_value);
      const targetValue = Math.max(1, Number(g.target_value));
      const p =
        progressMap.get(g.id) ??
        computeGoalProgress({
          current_value: currentValue,
          target_value: targetValue,
          status: g.status,
          start_date: g.start_date,
          target_date: g.target_date,
          today,
        });
      return {
        id: g.id,
        title: g.title,
        status: g.status,
        currentValue,
        targetValue,
        unit: g.unit,
        percentage: p.percentage,
        health: p.health,
      };
    });

  // Real Health monthly aggregation
  const sleepTargetHours =
    profileMetaRes.data?.sleep_target !== null &&
    profileMetaRes.data?.sleep_target !== undefined
      ? Number(profileMetaRes.data.sleep_target)
      : 8;
  const stepsTargetDaily =
    profileMetaRes.data?.steps_target && profileMetaRes.data.steps_target > 0
      ? Number(profileMetaRes.data.steps_target)
      : 8000;
  const waterTargetGlasses =
    profileMetaRes.data?.water_target && profileMetaRes.data.water_target > 0
      ? Number(profileMetaRes.data.water_target)
      : 8;
  const waterGoalMl = waterTargetGlasses * 250;

  let sleepSum = 0;
  let sleepDaysLogged = 0;
  let weekendSleepSum = 0;
  let weekendSleepCount = 0;
  let weekdaySleepSum = 0;
  let weekdaySleepCount = 0;
  let totalSteps = 0;
  let stepsDaysLogged = 0;
  let waterTargetDaysHit = 0;

  for (const row of (healthLogsRes.data as unknown as Array<{
    local_date: string;
    water_value: number | string | null;
    water_unit: "glass" | "ml";
    sleep_hours: number | string | null;
    steps: number | string | null;
  }>) ?? []) {
    if (row.sleep_hours !== null && row.sleep_hours !== undefined) {
      const h = Number(row.sleep_hours);
      if (Number.isFinite(h) && h > 0) {
        sleepSum += h;
        sleepDaysLogged += 1;
        const dow = new Date(`${row.local_date}T12:00:00Z`).getUTCDay();
        if (dow === 0 || dow === 5 || dow === 6) {
          weekendSleepSum += h;
          weekendSleepCount += 1;
        } else {
          weekdaySleepSum += h;
          weekdaySleepCount += 1;
        }
      }
    }
    if (row.steps !== null && row.steps !== undefined) {
      const s = Number(row.steps);
      if (Number.isFinite(s) && s > 0) {
        totalSteps += s;
        stepsDaysLogged += 1;
      }
    }
    if (row.water_value !== null && row.water_value !== undefined) {
      const ml = waterToMl(Number(row.water_value), row.water_unit ?? "glass");
      if (ml >= waterGoalMl) waterTargetDaysHit += 1;
    }
  }

  const healthSummary: MonthlyHealthSummary = {
    avgSleepHours:
      sleepDaysLogged > 0
        ? Math.round((sleepSum / sleepDaysLogged) * 10) / 10
        : null,
    sleepTargetHours,
    sleepDaysLogged,
    weekendAvgSleep:
      weekendSleepCount > 0
        ? Math.round((weekendSleepSum / weekendSleepCount) * 10) / 10
        : null,
    weekdayAvgSleep:
      weekdaySleepCount > 0
        ? Math.round((weekdaySleepSum / weekdaySleepCount) * 10) / 10
        : null,
    totalSteps: Math.round(totalSteps),
    stepsTargetMonthly: stepsTargetDaily * 20, // realistic 20 active days/month target
    stepsDaysLogged,
    workoutsCount: Array.isArray(workoutsRes.data) ? workoutsRes.data.length : 0,
    workoutsGoalMonthly: 12, // 3 sessions/week default monthly goal
    waterTargetDaysHit,
    waterTargetGlasses,
  };

  // Real Finance monthly aggregation (default currency isolated)
  const currency = (profileMetaRes.data?.currency ?? "INR").trim().toUpperCase();
  const customColours =
    profileMetaRes.data?.custom_colours &&
    typeof profileMetaRes.data.custom_colours === "object" &&
    !Array.isArray(profileMetaRes.data.custom_colours)
      ? (profileMetaRes.data.custom_colours as Record<string, unknown>)
      : {};
  const rawBudgets =
    customColours.finance_budgets &&
    typeof customColours.finance_budgets === "object" &&
    !Array.isArray(customColours.finance_budgets)
      ? (customColours.finance_budgets as Record<string, unknown>)
      : {};
  const defaultBudgets = getDefaultBudgets(currency);
  const foodBudget =
    Number(rawBudgets.Food) > 0
      ? Math.round(Number(rawBudgets.Food))
      : defaultBudgets.Food ?? 3000;

  let income = 0;
  let expense = 0;
  let foodSpend = 0;
  for (const tx of (moneyTxRes.data as unknown as Array<{
    amount: number | string;
    currency: string;
    type: "income" | "expense";
    category: string | null;
  }>) ?? []) {
    if ((tx.currency || currency).trim().toUpperCase() !== currency) continue;
    const amt = Number(tx.amount ?? 0);
    if (tx.type === "income") {
      income += amt;
    } else {
      expense += amt;
      if (mapToBudgetBucket(tx.category) === "Food") foodSpend += amt;
    }
  }

  const financeSummary: MonthlyFinanceSummary = {
    currency,
    income: Math.round(income * 100) / 100,
    expense: Math.round(expense * 100) / 100,
    netSavings: Math.round((income - expense) * 100) / 100,
    foodSpend: Math.round(foodSpend * 100) / 100,
    foodBudget,
  };

  return {
    ok: true,
    data: {
      today,
      monthStart,
      range,
      previousMonthStart,
      nextMonthStart,
      isCurrentOrFutureMonth: monthStart >= currentMonthStart,
      availableMonths,
      review: (reviewRes.data as unknown as ReviewRecord | null) ?? null,
      plannedItems: periodTotals.planned,
      completedItems: periodTotals.done,
      averagePct: periodTotals.averagePct,
      successRate,
      points,
      streaks,
      habitRows: habitConsistency.rows,
      strongestHabit: habitConsistency.strongest,
      weakestHabit: habitConsistency.weakest,
      taskSummary,
      unfinishedTasks,
      goals,
      healthSummary,
      financeSummary,
      errors,
    },
  };
}
