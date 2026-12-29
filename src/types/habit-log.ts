import type { CalendarDate } from "@/types/date";
import type { Habit } from "@/types/habit";

/** Exact columns of `public.habit_logs` from docs/schema.sql. */
export interface HabitLog {
  id: string;
  user_id: string;
  habit_id: string;
  local_date: CalendarDate;
  done: boolean;
  completed_at: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Exact columns of `public.habit_schedules` from docs/schema.sql. */
export interface HabitScheduleRecord {
  id: string;
  habit_id: string;
  effective_from: CalendarDate;
  anchor_date: CalendarDate;
  schedule_type: "daily" | "weekdays" | "interval";
  weekdays: number[];
  interval_days: number | null;
}

/** Exact columns of `public.habit_pauses` from docs/schema.sql. */
export interface HabitPauseRecord {
  id: string;
  habit_id: string;
  start_date: CalendarDate;
  end_date: CalendarDate | null;
  deleted_at: string | null;
}

export interface DailyHabitItem {
  habit: Habit;
  done: boolean;
  completedAt: string | null;
  logId: string | null;
}

export const HABIT_LOG_SELECT_COLUMNS = [
  "id",
  "user_id",
  "habit_id",
  "local_date",
  "done",
  "completed_at",
  "note",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
