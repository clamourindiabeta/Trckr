import type { CalendarDate } from "@/types/date";
import type { PriorityLevel } from "@/lib/priority";

export type HabitScheduleType = "daily" | "weekdays" | "interval";
export type HabitStatus = "active" | "paused" | "archived";

/** Exact columns of `public.habits` from docs/schema.sql. */
export interface Habit {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  category: string | null;
  start_date: CalendarDate;
  end_date: CalendarDate | null;
  schedule_type: HabitScheduleType;
  weekdays: number[];
  interval_days: number | null;
  priority: PriorityLevel;
  status: HabitStatus;
  target_count: number | null;
  duration_minutes: number | null;
  goal_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface HabitFormInput {
  name: string;
  description: string;
  category: string;
  start_date: string;
  end_date: string;
  schedule_type: string;
  weekdays: number[];
  interval_days: string;
  priority: string;
  target_count: string;
  duration_minutes: string;
  goal_id?: string | null;
}

export interface NormalizedHabitWrite {
  name: string;
  description: string | null;
  category: string | null;
  start_date: CalendarDate;
  end_date: CalendarDate | null;
  schedule_type: HabitScheduleType;
  weekdays: number[];
  interval_days: number | null;
  priority: PriorityLevel;
  target_count: number | null;
  duration_minutes: number | null;
}

export const HABIT_SELECT_COLUMNS = [
  "id",
  "user_id",
  "name",
  "description",
  "category",
  "start_date",
  "end_date",
  "schedule_type",
  "weekdays",
  "interval_days",
  "priority",
  "status",
  "target_count",
  "duration_minutes",
  "goal_id",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
