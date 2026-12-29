import type { CalendarDate } from "@/types/date";
import type { PriorityLevel } from "@/lib/priority";

/** Exact `todo_status` enum from docs/schema.sql. */
export type TodoStatus = "not_started" | "in_progress" | "done" | "cancelled";

/** Exact columns of `public.todos` from docs/schema.sql. */
export interface Todo {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  category: string | null;
  due_date: CalendarDate;
  original_due_date: CalendarDate | null;
  start_time: string | null; // "HH:MM:SS" or "HH:MM"
  duration_minutes: number | null;
  priority: PriorityLevel;
  status: TodoStatus;
  completed_at: string | null;
  goal_id: string | null;
  recurrence_rule: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface TodoFormInput {
  title: string;
  notes: string;
  category: string;
  due_date: string;
  start_time: string;
  duration_minutes: string;
  priority: string;
  status: string;
  goal_id?: string | null;
}

export interface NormalizedTodoWrite {
  title: string;
  notes: string | null;
  category: string | null;
  due_date: CalendarDate;
  start_time: string | null;
  duration_minutes: number | null;
  priority: PriorityLevel;
  status: TodoStatus;
}

export const TODO_SELECT_COLUMNS = [
  "id",
  "user_id",
  "title",
  "notes",
  "category",
  "due_date",
  "original_due_date",
  "start_time",
  "duration_minutes",
  "priority",
  "status",
  "completed_at",
  "goal_id",
  "recurrence_rule",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
