import { compareDates, isValidCalendarDate } from "@/lib/dates";
import { isPriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";
import type {
  HabitFormInput,
  HabitScheduleType,
  NormalizedHabitWrite,
} from "@/types/habit";

export const HABIT_SCHEDULE_TYPES: ReadonlyArray<HabitScheduleType> = [
  "daily",
  "weekdays",
  "interval",
];

/** Weekdays numbered 1 (Monday) to 7 (Sunday) matching docs/schema.sql check constraint. */
export const HABIT_WEEKDAYS: ReadonlyArray<{ value: number; short: string; label: string }> = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 7, short: "Sun", label: "Sunday" },
];

export interface HabitFieldErrors {
  name?: string;
  description?: string;
  category?: string;
  start_date?: string;
  end_date?: string;
  schedule_type?: string;
  weekdays?: string;
  interval_days?: string;
  priority?: string;
  target_count?: string;
  duration_minutes?: string;
}

export function isHabitScheduleType(value: string): value is HabitScheduleType {
  return (HABIT_SCHEDULE_TYPES as ReadonlyArray<string>).includes(value);
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value.trim(),
  );
}

export function validateHabitInput(input: HabitFormInput): {
  errors: HabitFieldErrors;
  normalized: NormalizedHabitWrite | null;
} {
  const errors: HabitFieldErrors = {};

  const name = input.name.trim();
  if (name.length === 0) {
    errors.name = "Enter a habit name.";
  } else if (name.length > 120) {
    errors.name = "Habit name must be 120 characters or fewer.";
  }

  const description = input.description.trim();
  if (description.length > 1000) {
    errors.description = "Description must be 1,000 characters or fewer.";
  }

  const category = input.category.trim();
  if (category.length > 60) {
    errors.category = "Category must be 60 characters or fewer.";
  }

  const startDateRaw = input.start_date.trim();
  const validStart = isValidCalendarDate(startDateRaw);
  if (!validStart) {
    errors.start_date = "Choose a valid start date.";
  }

  const endDateRaw = input.end_date.trim();
  let normalizedEndDate: CalendarDate | null = null;
  if (endDateRaw.length > 0) {
    if (!isValidCalendarDate(endDateRaw)) {
      errors.end_date = "Choose a valid end date.";
    } else if (validStart && compareDates(endDateRaw as CalendarDate, startDateRaw as CalendarDate) < 0) {
      errors.end_date = "End date cannot be earlier than the start date.";
    } else {
      normalizedEndDate = endDateRaw as CalendarDate;
    }
  }

  const scheduleType = input.schedule_type;
  if (!isHabitScheduleType(scheduleType)) {
    errors.schedule_type = "Choose a valid schedule type.";
  }

  const uniqueWeekdays = Array.from(
    new Set(
      input.weekdays.filter(
        (day) => Number.isInteger(day) && day >= 1 && day <= 7,
      ),
    ),
  ).sort((a, b) => a - b);

  let normalizedInterval: number | null = null;
  if (scheduleType === "weekdays") {
    if (uniqueWeekdays.length === 0) {
      errors.weekdays = "Select at least one day of the week.";
    }
  } else if (scheduleType === "interval") {
    const rawInterval = input.interval_days.trim();
    const parsed = Number(rawInterval);
    if (
      rawInterval.length === 0 ||
      !Number.isInteger(parsed) ||
      parsed <= 0 ||
      parsed > 366
    ) {
      errors.interval_days = "Enter a whole number of days between 1 and 366.";
    } else {
      normalizedInterval = parsed;
    }
  }

  if (!isPriorityLevel(input.priority)) {
    errors.priority = "Choose a valid priority.";
  }

  let normalizedTarget: number | null = null;
  const rawTarget = input.target_count.trim();
  if (rawTarget.length > 0) {
    const parsed = Number(rawTarget);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      errors.target_count = "Target count must be greater than 0.";
    } else {
      normalizedTarget = parsed;
    }
  }

  let normalizedDuration: number | null = null;
  const rawDuration = input.duration_minutes.trim();
  if (rawDuration.length > 0) {
    const parsed = Number(rawDuration);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 1440) {
      errors.duration_minutes = "Duration must be a whole number between 1 and 1440 minutes.";
    } else {
      normalizedDuration = parsed;
    }
  }

  if (Object.keys(errors).length > 0 || !validStart || !isHabitScheduleType(scheduleType) || !isPriorityLevel(input.priority)) {
    return { errors, normalized: null };
  }

  return {
    errors,
    normalized: {
      name,
      description: description || null,
      category: category || null,
      start_date: startDateRaw as CalendarDate,
      end_date: normalizedEndDate,
      schedule_type: scheduleType,
      weekdays: scheduleType === "weekdays" ? uniqueWeekdays : [],
      interval_days: scheduleType === "interval" ? normalizedInterval : null,
      priority: input.priority,
      target_count: normalizedTarget,
      duration_minutes: normalizedDuration,
    },
  };
}

export function formatHabitScheduleSummary(habit: {
  schedule_type: HabitScheduleType;
  weekdays: number[];
  interval_days: number | null;
}): string {
  if (habit.schedule_type === "daily") return "Every day";
  if (habit.schedule_type === "interval") {
    const n = habit.interval_days ?? 1;
    return n === 1 ? "Every day" : `Every ${n} days`;
  }
  const labels = HABIT_WEEKDAYS.filter((day) => habit.weekdays.includes(day.value)).map(
    (day) => day.short,
  );
  return labels.length > 0 ? labels.join(", ") : "Selected weekdays";
}

export function mapHabitDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to change this habit.";
  }
  if (normalized.includes("check constraint")) {
    return "Please check the habit fields and try again.";
  }
  return "Could not save this habit right now. Please try again.";
}
