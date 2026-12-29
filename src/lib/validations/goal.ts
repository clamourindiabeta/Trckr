import { diffInDays, isValidCalendarDate, toCalendarDateParts } from "@/lib/dates";
import { PRIORITY_ORDER, type PriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";
import type {
  GoalFormInput,
  GoalHealth,
  GoalProgressMetrics,
  GoalStatus,
  GoalsSummary,
  GoalWithDetails,
  NormalizedGoalWrite,
} from "@/types/goal";

export const GOAL_STATUSES: ReadonlyArray<GoalStatus> = [
  "active",
  "completed",
  "archived",
];

export const GOAL_STATUS_LABELS: Readonly<Record<GoalStatus, string>> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

export const GOAL_HEALTH_LABELS: Readonly<Record<GoalHealth, string>> = {
  done: "Done",
  on_track: "On track",
  behind: "Behind",
};

export interface GoalFieldErrors {
  title?: string;
  description?: string;
  category?: string;
  start_date?: string;
  target_date?: string;
  target_value?: string;
  current_value?: string;
  unit?: string;
  priority?: string;
  status?: string;
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isGoalStatus(value: string): value is GoalStatus {
  return (GOAL_STATUSES as ReadonlyArray<string>).includes(value);
}

function isPriority(value: string): value is PriorityLevel {
  return (PRIORITY_ORDER as ReadonlyArray<string>).includes(value);
}

export function validateGoalInput(input: GoalFormInput): {
  errors: GoalFieldErrors;
  normalized: NormalizedGoalWrite | null;
} {
  const errors: GoalFieldErrors = {};

  const title = input.title.trim();
  if (!title) {
    errors.title = "Enter a goal title.";
  } else if (title.length > 160) {
    errors.title = "Goal title must be 160 characters or fewer.";
  }

  const description = input.description.trim() || null;
  if (description && description.length > 1000) {
    errors.description = "Description must be 1,000 characters or fewer.";
  }

  const category = input.category.trim() || null;
  if (category && category.length > 60) {
    errors.category = "Category must be 60 characters or fewer.";
  }

  const unit = input.unit.trim() || null;
  if (unit && unit.length > 32) {
    errors.unit = "Unit must be 32 characters or fewer.";
  }

  let startDate: CalendarDate | null = null;
  if (input.start_date.trim()) {
    if (!isValidCalendarDate(input.start_date.trim())) {
      errors.start_date = "Choose a valid start date.";
    } else {
      startDate = input.start_date.trim() as CalendarDate;
    }
  }

  let targetDate: CalendarDate | null = null;
  if (input.target_date.trim()) {
    if (!isValidCalendarDate(input.target_date.trim())) {
      errors.target_date = "Choose a valid target date.";
    } else {
      targetDate = input.target_date.trim() as CalendarDate;
    }
  }

  if (startDate && targetDate && targetDate < startDate) {
    errors.target_date = "Target date must be on or after the start date.";
  }

  const rawTarget = Number(input.target_value.trim());
  if (!input.target_value.trim() || !Number.isFinite(rawTarget) || rawTarget <= 0) {
    errors.target_value = "Enter a target value greater than 0.";
  }

  const rawCurrent = input.current_value.trim() === "" ? 0 : Number(input.current_value.trim());
  if (!Number.isFinite(rawCurrent) || rawCurrent < 0) {
    errors.current_value = "Current progress must be 0 or greater.";
  }

  if (!isPriority(input.priority)) {
    errors.priority = "Choose a valid priority.";
  }

  if (!isGoalStatus(input.status)) {
    errors.status = "Choose a valid status.";
  }

  if (Object.keys(errors).length > 0) {
    return { errors, normalized: null };
  }

  return {
    errors,
    normalized: {
      title,
      description,
      category,
      start_date: startDate,
      target_date: targetDate,
      target_value: rawTarget,
      current_value: rawCurrent,
      unit,
      priority: input.priority as PriorityLevel,
      status: input.status as GoalStatus,
    },
  };
}

export function validateMilestoneInput(input: {
  title: string;
  target_date: string;
}): {
  error: string | null;
  normalized: { title: string; target_date: CalendarDate | null } | null;
} {
  const title = input.title.trim();
  if (!title) return { error: "Enter a milestone title.", normalized: null };
  if (title.length > 160) {
    return { error: "Milestone title must be 160 characters or fewer.", normalized: null };
  }

  const rawDate = input.target_date.trim();
  let targetDate: CalendarDate | null = null;
  if (rawDate) {
    if (!isValidCalendarDate(rawDate)) {
      return { error: "Choose a valid target date.", normalized: null };
    }
    targetDate = rawDate as CalendarDate;
  }

  return { error: null, normalized: { title, target_date: targetDate } };
}

/**
 * Exact mirror of `public.goal_progress` view (docs/schema.sql lines 496–508 & spec §9.9):
 * - No start date: begins 1 Jan of target year (or today's year).
 * - No target date: ends 31 Dec of start year (or today's year).
 * - percentage = min(current / target * 100, 100)
 * - expected = clamp((today - s + 1) / (e - s + 1) * 100, 0, 100)
 * - health = done if percentage >= 100 or status == 'completed'; on_track if percentage >= expected; else behind.
 */
export function computeGoalProgress(params: {
  current_value: number;
  target_value: number;
  status: GoalStatus;
  start_date: CalendarDate | null;
  target_date: CalendarDate | null;
  today: CalendarDate;
}): GoalProgressMetrics {
  const safeTarget = params.target_value > 0 ? params.target_value : 1;
  const safeCurrent = Math.max(0, Number.isFinite(params.current_value) ? params.current_value : 0);
  const rawPct = Math.min((safeCurrent / safeTarget) * 100, 100);
  const percentage = roundTwo(rawPct);

  const fallbackYear = toCalendarDateParts(params.today)?.year ?? 2026;
  const startYear = params.target_date
    ? (toCalendarDateParts(params.target_date)?.year ?? fallbackYear)
    : fallbackYear;
  const endYear = params.start_date
    ? (toCalendarDateParts(params.start_date)?.year ?? fallbackYear)
    : fallbackYear;

  const s = (params.start_date ?? `${startYear}-01-01`) as CalendarDate;
  const e = (params.target_date ?? `${endYear}-12-31`) as CalendarDate;

  const totalDays = Math.max((diffInDays(e, s) ?? 0) + 1, 1);
  const elapsedRaw = (diffInDays(params.today, s) ?? 0) + 1;
  const elapsedClamped = Math.max(0, Math.min(elapsedRaw, totalDays));
  const expected = roundTwo((elapsedClamped / totalDays) * 100);

  let health: GoalHealth;
  if (rawPct >= 100 || params.status === "completed") {
    health = "done";
  } else if (rawPct >= expected) {
    health = "on_track";
  } else {
    health = "behind";
  }

  return { percentage, expected, health };
}

export function calculateGoalsSummary(
  items: ReadonlyArray<GoalWithDetails>,
): GoalsSummary {
  let active = 0;
  let completed = 0;
  let archived = 0;
  let onTrack = 0;
  let behind = 0;
  let pctSum = 0;

  for (const item of items) {
    pctSum += item.progress.percentage;
    if (item.goal.status === "completed" || item.progress.health === "done") {
      completed += 1;
    }
    if (item.goal.status === "archived") {
      archived += 1;
    } else if (item.goal.status === "active") {
      active += 1;
      if (item.progress.health === "on_track") onTrack += 1;
      if (item.progress.health === "behind") behind += 1;
    }
  }

  return {
    total: items.length,
    active,
    completed,
    archived,
    onTrack,
    behind,
    averagePercentage:
      items.length === 0 ? 0 : roundTwo(pctSum / items.length),
  };
}

export function mapGoalDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to change this goal.";
  }
  if (normalized.includes("target_value")) {
    return "Target value must be greater than 0.";
  }
  if (normalized.includes("target_date")) {
    return "Target date must be on or after the start date.";
  }
  return "Could not save this goal right now. Please try again.";
}
