import type { CalendarDate } from "@/types/date";
import {
  calendarDateToEpochDay,
  daysInYear,
  epochDayToCalendarDate,
  formatPartsToCalendarDate,
  toCalendarDateParts,
} from "./parse";

/**
 * Compares two validated `CalendarDate` strings chronologically.
 * Returns `< 0` if `a < b`, `0` if equal, `> 0` if `a > b`.
 */
export function compareDates(a: CalendarDate, b: CalendarDate): number {
  const dayA = calendarDateToEpochDay(a);
  const dayB = calendarDateToEpochDay(b);
  if (dayA === null || dayB === null) {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  return dayA - dayB;
}

export function isSameDay(a: CalendarDate, b: CalendarDate): boolean {
  return calendarDateToEpochDay(a) !== null && a === b;
}

export function isBefore(a: CalendarDate, b: CalendarDate): boolean {
  const dayA = calendarDateToEpochDay(a);
  const dayB = calendarDateToEpochDay(b);
  if (dayA === null || dayB === null) return false;
  return dayA < dayB;
}

export function isAfter(a: CalendarDate, b: CalendarDate): boolean {
  const dayA = calendarDateToEpochDay(a);
  const dayB = calendarDateToEpochDay(b);
  if (dayA === null || dayB === null) return false;
  return dayA > dayB;
}

export function isToday(date: CalendarDate, today: CalendarDate): boolean {
  return isSameDay(date, today);
}

export function isOverdue(dueDate: CalendarDate, today: CalendarDate): boolean {
  return isBefore(dueDate, today);
}

export function isFutureDate(date: CalendarDate, today: CalendarDate): boolean {
  return isAfter(date, today);
}

/**
 * Signed difference in whole calendar days (`later - earlier`).
 * Returns `null` if either date is invalid.
 */
export function diffInDays(later: CalendarDate, earlier: CalendarDate): number | null {
  const dayLater = calendarDateToEpochDay(later);
  const dayEarlier = calendarDateToEpochDay(earlier);
  if (dayLater === null || dayEarlier === null) return null;
  return dayLater - dayEarlier;
}

/** Adds (or subtracts with negative `days`) whole calendar days safely across DST, months, and years. */
export function addDays(date: CalendarDate, days: number): CalendarDate | null {
  if (!Number.isInteger(days)) return null;
  const epochDay = calendarDateToEpochDay(date);
  if (epochDay === null) return null;
  return epochDayToCalendarDate(epochDay + days);
}

export function subtractDays(date: CalendarDate, days: number): CalendarDate | null {
  if (!Number.isInteger(days)) return null;
  return addDays(date, -days);
}

/** Returns 1-based day index within its calendar year (`1..365` or `1..366` in leap years). */
export function dayOfYear(date: CalendarDate): number | null {
  const parts = toCalendarDateParts(date);
  if (!parts) return null;
  const jan1 = formatPartsToCalendarDate(parts.year, 1, 1);
  if (!jan1) return null;
  const diff = diffInDays(date, jan1);
  return diff === null ? null : diff + 1;
}

/** Returns elapsed percentage of the date's calendar year (`0..100`, rounded to 2 decimals). */
export function yearProgress(date: CalendarDate): number | null {
  const parts = toCalendarDateParts(date);
  const index = dayOfYear(date);
  if (!parts || index === null) return null;
  const total = daysInYear(parts.year);
  return Math.round((index / total) * 10000) / 100;
}
