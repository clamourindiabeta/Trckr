import { addDays, isAfter, isOverdue, isToday } from "@/lib/dates";
import { sortTodos } from "@/lib/validations/task";
import type {
  DailyScoreSnapshot,
  HabitCardMeta,
  HabitStats,
  PointsSnapshot,
  TaskStats,
} from "@/types/dashboard";
import type { CalendarDate } from "@/types/date";
import type { DailyHabitItem } from "@/types/habit-log";
import type { Todo } from "@/types/task";

/** Exact level step from docs/spec.txt v1.0 §9.4 and public.my_points(). */
export const POINTS_PER_LEVEL = 500;
export const POINTS_PER_HABIT_TICK = 10;
export const POINTS_PER_COMPLETED_TASK = 5;

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Pure daily habit counts & percentage (`null` when 0 habits are due). */
export function calculateHabitStats(
  items: ReadonlyArray<DailyHabitItem>,
): HabitStats {
  const total = items.length;
  const done = items.filter((item) => item.done).length;
  const remaining = total - done;
  const percentage = total === 0 ? null : roundTwoDecimals((done / total) * 100);

  return { total, done, remaining, percentage };
}

/**
 * Pure task counts matching docs/spec.txt v1.0 §9.3 & public.daily_scores():
 * - Cancelled and soft-deleted tasks do not count toward planned totals or overdue counts.
 * - Priority summary counts open (non-done, non-cancelled) overdue + due-today tasks.
 */
export function calculateTaskStats(
  todos: ReadonlyArray<Todo>,
  today: CalendarDate,
): TaskStats {
  let dueTodayTotal = 0;
  let dueTodayDone = 0;
  let overdueCount = 0;
  let upcomingCount = 0;

  const byPriority = {
    critical: 0,
    high: 0,
    normal: 0,
    low: 0,
  };

  for (const todo of todos) {
    if (todo.deleted_at !== null || todo.status === "cancelled") {
      continue;
    }

    if (isToday(todo.due_date, today)) {
      dueTodayTotal += 1;
      if (todo.status === "done") {
        dueTodayDone += 1;
      } else {
        byPriority[todo.priority] += 1;
      }
    } else if (isOverdue(todo.due_date, today)) {
      if (todo.status !== "done") {
        overdueCount += 1;
        byPriority[todo.priority] += 1;
      }
    } else if (isAfter(todo.due_date, today) && todo.status !== "done") {
      upcomingCount += 1;
    }
  }

  return {
    dueTodayTotal,
    dueTodayDone,
    dueTodayPending: dueTodayTotal - dueTodayDone,
    overdueCount,
    upcomingCount,
    byPriority,
  };
}

/** Pure daily completion score mirroring public.daily_scores() (spec §9.3). */
export function calculateDailyScore(params: {
  localDate: CalendarDate;
  habitsPlanned: number;
  habitsDone: number;
  tasksPlanned: number;
  tasksDone: number;
}): DailyScoreSnapshot {
  const planned = Math.max(0, params.habitsPlanned) + Math.max(0, params.tasksPlanned);
  const done = Math.max(0, params.habitsDone) + Math.max(0, params.tasksDone);
  const percentage = planned === 0 ? null : roundTwoDecimals((done / planned) * 100);

  return {
    localDate: params.localDate,
    planned,
    done,
    percentage,
  };
}

/** Pure points/level helper mirroring public.my_points() (spec §9.4). */
export function calculatePointsFromTotals(totalPoints: number): PointsSnapshot {
  const points = Math.max(0, Math.trunc(Number.isFinite(totalPoints) ? totalPoints : 0));
  const level = 1 + Math.floor(points / POINTS_PER_LEVEL);
  const remainder = points % POINTS_PER_LEVEL;
  const toNext = POINTS_PER_LEVEL - remainder;
  const levelProgressPct = roundTwoDecimals((remainder / POINTS_PER_LEVEL) * 100);

  return { points, level, toNext, levelProgressPct };
}

export function calculatePointsFromCounts(
  habitTicks: number,
  completedTasks: number,
): PointsSnapshot {
  const safeHabits = Math.max(0, Math.trunc(habitTicks));
  const safeTasks = Math.max(0, Math.trunc(completedTasks));
  return calculatePointsFromTotals(
    safeHabits * POINTS_PER_HABIT_TICK + safeTasks * POINTS_PER_COMPLETED_TASK,
  );
}

/** Partitions non-deleted tasks into sorted today/overdue list and upcoming list. */
export function partitionDashboardTasks(
  todos: ReadonlyArray<Todo>,
  today: CalendarDate,
): { todayAndOverdue: Todo[]; upcoming: Todo[] } {
  const active = todos.filter((todo) => todo.deleted_at === null);

  const todayAndOverdueRaw = active.filter((todo) => {
    if (isToday(todo.due_date, today)) return true;
    return isOverdue(todo.due_date, today) && todo.status !== "done" && todo.status !== "cancelled";
  });

  const upcomingRaw = active.filter(
    (todo) =>
      isAfter(todo.due_date, today) &&
      todo.status !== "done" &&
      todo.status !== "cancelled",
  );

  return {
    todayAndOverdue: sortTodos(todayAndOverdueRaw, today),
    upcoming: [...upcomingRaw].sort((a, b) =>
      a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0,
    ),
  };
}

/** Safely parses a numeric RPC column (Postgres `numeric` may serialize as string). */
export function parseNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Computes each habit's real 7-day completion dots (oldest -> today) and
 * consecutive completed day streak from real `habit_logs` rows.
 */
export function buildHabitCardHistory(
  habitIds: ReadonlyArray<string>,
  completedLogs: ReadonlyArray<{ habit_id: string; local_date: CalendarDate }>,
  today: CalendarDate,
): Record<string, HabitCardMeta> {
  const datesByHabit = new Map<string, Set<CalendarDate>>();
  for (const row of completedLogs) {
    let set = datesByHabit.get(row.habit_id);
    if (!set) {
      set = new Set();
      datesByHabit.set(row.habit_id, set);
    }
    set.add(row.local_date);
  }

  const windowDates: CalendarDate[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const d = addDays(today, offset);
    if (d) windowDates.push(d);
  }

  const result: Record<string, HabitCardMeta> = {};

  for (const habitId of habitIds) {
    const doneDates = datesByHabit.get(habitId);
    const last7Days = windowDates.map((d) => doneDates?.has(d) ?? false);

    let streakDays = 0;
    if (doneDates && doneDates.size > 0) {
      let cursor: CalendarDate | null = doneDates.has(today)
        ? today
        : addDays(today, -1);

      while (cursor && doneDates.has(cursor)) {
        streakDays += 1;
        cursor = addDays(cursor, -1);
      }
    }

    result[habitId] = { last7Days, streakDays };
  }

  return result;
}
