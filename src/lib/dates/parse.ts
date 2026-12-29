import type { CalendarDate, CalendarDateParts, WeekStart } from "@/types/date";

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year)) return false;
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(year: number): 365 | 366 {
  return isLeapYear(year) ? 366 : 365;
}

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return 0;
  }
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function formatPartsToCalendarDate(
  year: number,
  month: number,
  day: number,
): CalendarDate | null {
  if (
    !Number.isInteger(year) ||
    year < 1 ||
    year > 9999 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > daysInMonth(year, month)
  ) {
    return null;
  }
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}` as CalendarDate;
}

export function toCalendarDateParts(value: string): CalendarDateParts | null {
  if (typeof value !== "string") return null;
  const match = CALENDAR_DATE_PATTERN.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;

  return { year, month, day };
}

export function isValidCalendarDate(value: unknown): value is CalendarDate {
  return typeof value === "string" && toCalendarDateParts(value) !== null;
}

/**
 * Safely parses a `YYYY-MM-DD` string, ISO timestamp (using an explicit timezone when provided),
 * or Date instance into a validated `CalendarDate`. Returns `null` on invalid or missing inputs.
 */
export function parseCalendarDate(
  input: string | Date | null | undefined,
  timeZone?: string,
): CalendarDate | null {
  if (input === null || input === undefined) return null;

  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.length === 0) return null;

    if (CALENDAR_DATE_PATTERN.test(trimmed)) {
      return toCalendarDateParts(trimmed) ? (trimmed as CalendarDate) : null;
    }

    const parsedDate = new Date(trimmed);
    if (Number.isNaN(parsedDate.getTime())) return null;
    return dateInstanceToCalendarDate(parsedDate, timeZone ?? "UTC");
  }

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return dateInstanceToCalendarDate(input, timeZone ?? "UTC");
  }

  return null;
}

/** Converts a `CalendarDate` into a whole UTC epoch day count (DST-safe). */
export function calendarDateToEpochDay(date: CalendarDate): number | null {
  const parts = toCalendarDateParts(date);
  if (!parts) return null;
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY);
}

/** Converts a whole UTC epoch day count back to a `CalendarDate`. */
export function epochDayToCalendarDate(epochDay: number): CalendarDate | null {
  if (!Number.isFinite(epochDay)) return null;
  const whole = Math.trunc(epochDay);
  const utc = new Date(whole * MS_PER_DAY);
  if (Number.isNaN(utc.getTime())) return null;
  return formatPartsToCalendarDate(
    utc.getUTCFullYear(),
    utc.getUTCMonth() + 1,
    utc.getUTCDate(),
  );
}

/** Internal helper: formats an instant `Date` as `YYYY-MM-DD` in the target IANA timezone. */
export function dateInstanceToCalendarDate(
  instant: Date,
  timeZone: string,
): CalendarDate | null {
  if (Number.isNaN(instant.getTime())) return null;
  const safeZone = resolveSafeZone(timeZone);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(instant);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return formatPartsToCalendarDate(year, month, day);
}

function resolveSafeZone(timeZone: string | undefined): string {
  const candidate = timeZone?.trim();
  if (!candidate) return "UTC";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}

/** Returns ISO weekday (`1` = Monday .. `7` = Sunday) matching PostgreSQL `isodow`. */
export function getIsoWeekday(date: CalendarDate): WeekStart | null {
  const parts = toCalendarDateParts(date);
  if (!parts) return null;
  const utcDay = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return (utcDay === 0 ? 7 : utcDay) as WeekStart;
}
