import type { CalendarDate, DateRange, WeekStart } from "@/types/date";
import { addDays, compareDates, diffInDays } from "./compare";
import {
  daysInMonth,
  formatPartsToCalendarDate,
  getIsoWeekday,
  isValidCalendarDate,
  toCalendarDateParts,
} from "./parse";

export function createDateRange(
  start: CalendarDate,
  end: CalendarDate,
): DateRange | null {
  if (!isValidCalendarDate(start) || !isValidCalendarDate(end)) return null;
  if (compareDates(start, end) > 0) return null;
  return { start, end };
}

export function isWithinRange(date: CalendarDate, range: DateRange): boolean {
  if (
    !isValidCalendarDate(date) ||
    !isValidCalendarDate(range.start) ||
    !isValidCalendarDate(range.end)
  ) {
    return false;
  }
  return compareDates(date, range.start) >= 0 && compareDates(date, range.end) <= 0;
}

/**
 * Generates every `CalendarDate` from `range.start` through `range.end` (inclusive).
 * Returns an empty array if the range is invalid or inverted.
 */
export function eachDayInRange(range: DateRange): CalendarDate[] {
  const count = diffInDays(range.end, range.start);
  if (count === null || count < 0) return [];

  const days: CalendarDate[] = [];
  for (let offset = 0; offset <= count; offset += 1) {
    const next = addDays(range.start, offset);
    if (next) days.push(next);
  }
  return days;
}

/** Returns the 7-day range containing `date`, starting on `weekStart` (default Monday = `1`). */
export function getWeekRange(
  date: CalendarDate,
  weekStart: WeekStart = 1,
): DateRange | null {
  const weekday = getIsoWeekday(date);
  if (weekday === null) return null;
  const offsetFromStart = (weekday - weekStart + 7) % 7;
  const start = addDays(date, -offsetFromStart);
  if (!start) return null;
  const end = addDays(start, 6);
  if (!end) return null;
  return { start, end };
}

/** Returns the first through last calendar day of `(year, month)`. */
export function getMonthRange(year: number, month: number): DateRange | null {
  const total = daysInMonth(year, month);
  if (total === 0) return null;
  const start = formatPartsToCalendarDate(year, month, 1);
  const end = formatPartsToCalendarDate(year, month, total);
  if (!start || !end) return null;
  return { start, end };
}

/** Returns `YYYY-01-01` through `YYYY-12-31` for any valid calendar year. */
export function getYearRange(year: number): DateRange | null {
  const start = formatPartsToCalendarDate(year, 1, 1);
  const end = formatPartsToCalendarDate(year, 12, 31);
  if (!start || !end) return null;
  return { start, end };
}

export function getMonthRangeForDate(date: CalendarDate): DateRange | null {
  const parts = toCalendarDateParts(date);
  if (!parts) return null;
  return getMonthRange(parts.year, parts.month);
}
