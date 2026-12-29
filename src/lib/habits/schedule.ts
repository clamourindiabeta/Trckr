import {
  diffInDays,
  getIsoWeekday,
  parseCalendarDate,
} from "@/lib/dates";
import type { CalendarDate } from "@/types/date";
import type { Habit } from "@/types/habit";
import type {
  DailyHabitItem,
  HabitLog,
  HabitPauseRecord,
  HabitScheduleRecord,
} from "@/types/habit-log";

/**
 * Pure TypeScript mirror of `public.habit_due(h habits, d date)` from docs/schema.sql.
 * Used as a read-only fallback only when `public.habits_due(date)` RPC is not yet installed (PGRST202).
 */
export function isHabitDueOnDate(
  habit: Pick<Habit, "id" | "start_date" | "end_date" | "deleted_at">,
  date: CalendarDate,
  schedules: ReadonlyArray<HabitScheduleRecord>,
  pauses: ReadonlyArray<HabitPauseRecord>,
  timeZone: string,
): boolean {
  if (date < habit.start_date) return false;
  if (habit.end_date !== null && date > habit.end_date) return false;

  if (habit.deleted_at !== null) {
    const deletedLocalDate = parseCalendarDate(habit.deleted_at, timeZone);
    if (deletedLocalDate !== null && date >= deletedLocalDate) {
      return false;
    }
  }

  const applicableSchedules = schedules.filter((s) => s.habit_id === habit.id);
  if (applicableSchedules.length === 0) return false;

  // Match PostgreSQL ordering in habit_due():
  // ORDER BY (effective_from <= d) DESC, CASE WHEN effective_from <= d THEN effective_from END DESC, effective_from ASC LIMIT 1
  const chosen = [...applicableSchedules].sort((a, b) => {
    const aPast = a.effective_from <= date ? 1 : 0;
    const bPast = b.effective_from <= date ? 1 : 0;
    if (aPast !== bPast) return bPast - aPast;
    if (aPast === 1) {
      return a.effective_from > b.effective_from
        ? -1
        : a.effective_from < b.effective_from
          ? 1
          : 0;
    }
    return a.effective_from < b.effective_from
      ? -1
      : a.effective_from > b.effective_from
        ? 1
        : 0;
  })[0];

  let matchesSchedule = false;
  if (chosen.schedule_type === "daily") {
    matchesSchedule = true;
  } else if (chosen.schedule_type === "weekdays") {
    const weekday = getIsoWeekday(date);
    matchesSchedule = weekday !== null && chosen.weekdays.includes(weekday);
  } else if (chosen.schedule_type === "interval" && chosen.interval_days && chosen.interval_days > 0) {
    const delta = diffInDays(date, chosen.anchor_date);
    matchesSchedule = delta !== null && ((delta % chosen.interval_days) + chosen.interval_days) % chosen.interval_days === 0;
  }

  if (!matchesSchedule) return false;

  const isPaused = pauses.some(
    (p) =>
      p.habit_id === habit.id &&
      p.deleted_at === null &&
      date >= p.start_date &&
      (p.end_date === null || date <= p.end_date),
  );

  return !isPaused;
}

/**
 * Merges due habits with their completion logs for a single date, deduplicating by `habit_id`
 * and keeping the most recently updated non-deleted log entry.
 */
export function buildDailyHabitItems(
  dueHabits: ReadonlyArray<Habit>,
  logs: ReadonlyArray<HabitLog>,
): DailyHabitItem[] {
  const logByHabit = new Map<string, HabitLog>();

  for (const log of logs) {
    if (log.deleted_at !== null) continue;
    const existing = logByHabit.get(log.habit_id);
    if (!existing || log.updated_at >= existing.updated_at) {
      logByHabit.set(log.habit_id, log);
    }
  }

  return dueHabits.map((habit) => {
    const log = logByHabit.get(habit.id);
    return {
      habit,
      done: Boolean(log?.done),
      completedAt: log?.done ? log.completed_at : null,
      logId: log?.id ?? null,
    };
  });
}

export function mapHabitLogDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("future habits cannot be completed")) {
    return "Future dates are locked. You can only tick habits up to today.";
  }
  if (normalized.includes("habit is not scheduled on this date")) {
    return "This habit is not scheduled on the selected date.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your change was not saved — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to update this habit.";
  }
  return "Could not update this habit right now. Please try again.";
}
