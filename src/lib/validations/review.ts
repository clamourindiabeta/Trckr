import {
  getMonthRangeForDate,
  isValidCalendarDate,
  toCalendarDateParts,
} from "@/lib/dates";
import type { CalendarDate, DateRange } from "@/types/date";
import type { MonthlyResetFormInput } from "@/types/review";

const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export interface NormalizedMonthlyReset {
  period_start: CalendarDate;
  went_well: string | null;
  difficult: string | null;
  next_changes: string | null;
  notes: string | null;
}

export function stepMonthStart(
  monthStart: CalendarDate,
  deltaMonths: number,
): CalendarDate {
  const parts = toCalendarDateParts(monthStart);
  if (!parts) return monthStart;
  const total = parts.year * 12 + (parts.month - 1) + Math.trunc(deltaMonths);
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01` as CalendarDate;
}

/** Returns the first day of the previous calendar month relative to `today`. */
export function getPreviousMonthStart(today: CalendarDate): CalendarDate {
  return stepMonthStart(today, -1);
}

/** Accepts `YYYY-MM` or `YYYY-MM-DD` and returns canonical `YYYY-MM-01`, or `null`. */
export function normalizeMonthStart(raw: string | undefined | null): CalendarDate | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const monthMatch = MONTH_KEY_PATTERN.exec(trimmed);
  if (monthMatch) {
    return `${monthMatch[1]}-${monthMatch[2]}-01` as CalendarDate;
  }
  if (!isValidCalendarDate(trimmed)) return null;
  const parts = toCalendarDateParts(trimmed);
  if (!parts) return null;
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-01` as CalendarDate;
}

export function getReviewMonthRange(monthStart: CalendarDate): DateRange {
  return getMonthRangeForDate(monthStart) ?? { start: monthStart, end: monthStart };
}

export function formatMonthYearLabel(monthStart: CalendarDate): string {
  const parts = toCalendarDateParts(monthStart);
  if (!parts) return monthStart;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(parts.year, parts.month - 1, 1)));
}

export function toMonthQueryParam(monthStart: CalendarDate): string {
  return monthStart.slice(0, 7);
}

export function validateMonthlyResetInput(input: MonthlyResetFormInput): {
  error: string | null;
  normalized: NormalizedMonthlyReset | null;
} {
  const periodStart = normalizeMonthStart(input.period_start);
  if (!periodStart) {
    return { error: "Select a valid month to review.", normalized: null };
  }

  const maxLen = 10_000;
  const fields: ReadonlyArray<[string, string]> = [
    ["What went well", input.went_well],
    ["What was difficult", input.difficult],
    ["What changes", input.next_changes],
    ["What carries forward", input.notes],
  ];

  for (const [label, value] of fields) {
    if (value.trim().length > maxLen) {
      return {
        error: `${label} must be ${maxLen.toLocaleString()} characters or fewer.`,
        normalized: null,
      };
    }
  }

  return {
    error: null,
    normalized: {
      period_start: periodStart,
      went_well: input.went_well.trim() || null,
      difficult: input.difficult.trim() || null,
      next_changes: input.next_changes.trim() || null,
      notes: input.notes.trim() || null,
    },
  };
}

export function mapReviewDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to update this monthly reset.";
  }
  return "Could not save this monthly reset right now. Please try again.";
}
