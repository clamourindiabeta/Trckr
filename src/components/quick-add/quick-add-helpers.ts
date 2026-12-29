import type { PriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";
import type { HabitFormInput, HabitScheduleType } from "@/types/habit";
import type { TodoFormInput } from "@/types/task";

export type QuickAddMode = "task" | "habit";

export function buildQuickTaskInput(params: {
  title: string;
  dueDate: string;
  priority: PriorityLevel;
  startTime?: string;
  durationMinutes?: string;
}): TodoFormInput {
  return {
    title: params.title,
    notes: "",
    category: "",
    due_date: params.dueDate,
    start_time: params.startTime ?? "",
    duration_minutes: params.durationMinutes ?? "",
    priority: params.priority,
    status: "not_started",
  };
}

export function buildQuickHabitInput(params: {
  name: string;
  startDate: CalendarDate;
  scheduleType: HabitScheduleType;
  weekdays: number[];
  intervalDays: string;
  priority: PriorityLevel;
}): HabitFormInput {
  return {
    name: params.name,
    description: "",
    category: "",
    start_date: params.startDate,
    end_date: "",
    schedule_type: params.scheduleType,
    weekdays: params.scheduleType === "weekdays" ? params.weekdays : [],
    interval_days: params.scheduleType === "interval" ? params.intervalDays : "",
    priority: params.priority,
    target_count: "",
    duration_minutes: "",
  };
}

export function shouldIgnoreQuickAddShortcut(target: {
  tagName?: string;
  isContentEditable?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}): boolean {
  if (target.metaKey || target.ctrlKey || target.altKey) return true;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
