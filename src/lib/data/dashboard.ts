import {
  buildHabitCardHistory,
  calculateDailyScore,
  calculateHabitStats,
  calculatePointsFromTotals,
  calculateTaskStats,
  parseNullableNumber,
  partitionDashboardTasks,
} from "@/lib/data/dashboard-stats";
import { getDailyHabits } from "@/lib/data/habit-tracking";
import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import { addDays, getToday } from "@/lib/dates";
import type {
  DailyScoreSnapshot,
  DashboardData,
  PointsSnapshot,
  StreaksSnapshot,
} from "@/types/dashboard";
import type { CalendarDate } from "@/types/date";
import { TODO_SELECT_COLUMNS, type Todo } from "@/types/task";

export type DashboardLoadResult =
  | { ok: true; data: DashboardData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

/**
 * Single server-side entry point for loading all authenticated dashboard data and stats.
 * Runs independent RLS-scoped queries in parallel and never invents fake zero values on failure.
 */
export async function getDashboardData(): Promise<DashboardLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) {
    return { ok: false, reason: "unauthenticated" };
  }

  if (profileError) {
    return { ok: false, reason: "error", error: profileError };
  }

  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const timeZone = profile.timezone || "UTC";
  const today = getToday(timeZone);
  const upcomingEnd = addDays(today, 7) ?? today;
  const supabase = await createClient();
  const errors: string[] = [];

  const [habitsRes, todosRes, pointsRes, streaksRes, scoreRes, historyLogsRes] =
    await Promise.all([
      getDailyHabits(today, timeZone),
      // Filtered query: today, overdue open tasks, and upcoming 7 days (never fetches entire table).
      supabase
        .from("todos")
        .select(TODO_SELECT_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .lte("due_date", upcomingEnd),
      supabase.rpc("my_points"),
      supabase.rpc("my_streaks"),
      supabase.rpc("daily_scores", { p_from: today, p_to: today }),
      // Lightweight completed-log lookup for the 7-day dot tracker & per-habit streaks.
      supabase
        .from("habit_logs")
        .select("habit_id,local_date")
        .eq("user_id", userId)
        .eq("done", true)
        .is("deleted_at", null)
        .lte("local_date", today)
        .order("local_date", { ascending: false })
        .limit(1000),
    ]);

  if (habitsRes.error) {
    errors.push(habitsRes.error);
  }

  let todos: Todo[] = [];
  if (todosRes.error) {
    errors.push("Could not load tasks right now.");
  } else {
    todos = (todosRes.data as unknown as Todo[]) ?? [];
  }

  const habitStats = calculateHabitStats(habitsRes.items);
  const completedHistoryLogs = historyLogsRes.error
    ? []
    : ((historyLogsRes.data as unknown as Array<{
        habit_id: string;
        local_date: CalendarDate;
      }>) ?? []);
  const habitMetaById = buildHabitCardHistory(
    habitsRes.items.map((item) => item.habit.id),
    completedHistoryLogs,
    today,
  );
  const taskStats = calculateTaskStats(todos, today);
  const { todayAndOverdue, upcoming } = partitionDashboardTasks(todos, today);

  let points: PointsSnapshot | null = null;
  if (pointsRes.error) {
    errors.push("Could not load points right now.");
  } else {
    const row = Array.isArray(pointsRes.data) ? pointsRes.data[0] : pointsRes.data;
    const rawPts = parseNullableNumber(
      (row as { points?: unknown } | null)?.points,
    );
    if (rawPts !== null) {
      points = calculatePointsFromTotals(rawPts);
    }
  }

  let streaks: StreaksSnapshot | null = null;
  if (streaksRes.error) {
    errors.push("Could not load streaks right now.");
  } else {
    const row = Array.isArray(streaksRes.data) ? streaksRes.data[0] : streaksRes.data;
    const current = parseNullableNumber(
      (row as { current_streak?: unknown } | null)?.current_streak,
    );
    const best = parseNullableNumber(
      (row as { best_streak?: unknown } | null)?.best_streak,
    );
    if (current !== null && best !== null) {
      streaks = {
        currentStreak: Math.max(0, Math.trunc(current)),
        bestStreak: Math.max(0, Math.trunc(best)),
      };
    }
  }

  let todayScore: DailyScoreSnapshot | null = null;
  if (scoreRes.error) {
    // Only fall back to pure calculation if we didn't hit habit/task fetch errors.
    if (!habitsRes.error && !todosRes.error) {
      todayScore = calculateDailyScore({
        localDate: today,
        habitsPlanned: habitStats.total,
        habitsDone: habitStats.done,
        tasksPlanned: taskStats.dueTodayTotal,
        tasksDone: taskStats.dueTodayDone,
      });
    } else {
      errors.push("Could not load today's score right now.");
    }
  } else {
    const row = Array.isArray(scoreRes.data) ? scoreRes.data[0] : scoreRes.data;
    if (row) {
      const planned = parseNullableNumber((row as { planned?: unknown }).planned) ?? 0;
      const done = parseNullableNumber((row as { done?: unknown }).done) ?? 0;
      const pct = parseNullableNumber((row as { percentage?: unknown }).percentage);
      todayScore = {
        localDate: today,
        planned: Math.max(0, Math.trunc(planned)),
        done: Math.max(0, Math.trunc(done)),
        percentage: planned === 0 ? null : pct,
      };
    } else {
      todayScore = calculateDailyScore({
        localDate: today,
        habitsPlanned: habitStats.total,
        habitsDone: habitStats.done,
        tasksPlanned: taskStats.dueTodayTotal,
        tasksDone: taskStats.dueTodayDone,
      });
    }
  }

  return {
    ok: true,
    data: {
      today,
      profile,
      habitsToday: habitsRes.items,
      habitMetaById,
      habitStats,
      tasksTodayAndOverdue: todayAndOverdue,
      upcomingTasks: upcoming,
      taskStats,
      todayScore,
      points,
      streaks,
      habitsDueFallback: habitsRes.usingFallback,
      errors,
    },
  };
}
