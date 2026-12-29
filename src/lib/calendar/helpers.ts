import {
  addDays,
  daysInMonth,
  formatPartsToCalendarDate,
  getIsoWeekday,
  getMonthRangeForDate,
  getWeekRange,
  parseCalendarDate,
  resolveSafeTimeZone,
  toCalendarDateParts,
} from "@/lib/dates";
import type {
  CalendarEvent,
  CalendarViewMode,
} from "@/types/calendar";
import type { CalendarDate, DateRange, WeekStart } from "@/types/date";

export const CALENDAR_VIEW_MODES: ReadonlyArray<CalendarViewMode> = [
  "month",
  "week",
  "day",
  "agenda",
];

const WEEKDAY_SHORT_MON_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function isCalendarViewMode(value: unknown): value is CalendarViewMode {
  return (
    typeof value === "string" &&
    (CALENDAR_VIEW_MODES as ReadonlyArray<string>).includes(value)
  );
}

/** Returns 7 short weekday labels rotated to match `weekStart` (1 = Mon .. 7 = Sun). */
export function getOrderedWeekdayLabels(weekStart: WeekStart = 1): string[] {
  const offset = (weekStart - 1 + 7) % 7;
  return [
    ...WEEKDAY_SHORT_MON_FIRST.slice(offset),
    ...WEEKDAY_SHORT_MON_FIRST.slice(0, offset),
  ];
}

/**
 * Builds the full 7-column month grid (35 or 42 cells) containing `(year, month)`,
 * aligned to the user's `weekStart` preference. Leap-year safe (e.g. Feb 2028 = 29 days).
 */
export function buildMonthGridDays(
  year: number,
  month: number,
  weekStart: WeekStart = 1,
): CalendarDate[] {
  const totalInMonth = daysInMonth(year, month);
  if (totalInMonth === 0) return [];

  const first = formatPartsToCalendarDate(year, month, 1);
  if (!first) return [];

  const firstWeekday = getIsoWeekday(first);
  if (firstWeekday === null) return [];

  const leading = (firstWeekday - weekStart + 7) % 7;
  const totalCells = Math.ceil((leading + totalInMonth) / 7) * 7;
  const startCell = addDays(first, -leading);
  if (!startCell) return [];

  const cells: CalendarDate[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const cell = addDays(startCell, i);
    if (cell) cells.push(cell);
  }
  return cells;
}

/** Computes the visible fetch range for a calendar view, padded gently for month grids. */
export function getCalendarFetchRange(
  anchorDate: CalendarDate,
  view: CalendarViewMode,
  weekStart: WeekStart = 1,
): DateRange {
  if (view === "week") {
    return (
      getWeekRange(anchorDate, weekStart) ?? { start: anchorDate, end: anchorDate }
    );
  }
  if (view === "day") {
    return { start: anchorDate, end: anchorDate };
  }
  if (view === "agenda") {
    const end = addDays(anchorDate, 30) ?? anchorDate;
    return { start: anchorDate, end };
  }
  const monthRange = getMonthRangeForDate(anchorDate);
  if (!monthRange) return { start: anchorDate, end: anchorDate };
  const parts = toCalendarDateParts(anchorDate);
  if (!parts) return monthRange;
  const grid = buildMonthGridDays(parts.year, parts.month, weekStart);
  if (grid.length === 0) return monthRange;
  return { start: grid[0], end: grid[grid.length - 1] };
}

/**
 * Steps `anchorDate` backward/forward by one month, week, or day.
 * Clamps month-end dates safely (e.g. Jan 31 + 1 month -> Feb 28 or Feb 29 in leap years).
 */
export function stepCalendarDate(
  anchorDate: CalendarDate,
  view: CalendarViewMode,
  direction: -1 | 1,
): CalendarDate {
  if (view === "week") {
    return addDays(anchorDate, direction * 7) ?? anchorDate;
  }
  if (view === "day") {
    return addDays(anchorDate, direction) ?? anchorDate;
  }
  const parts = toCalendarDateParts(anchorDate);
  if (!parts) return anchorDate;

  let nextMonth = parts.month + direction;
  let nextYear = parts.year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  } else if (nextMonth < 1) {
    nextMonth = 12;
    nextYear -= 1;
  }
  const maxDay = daysInMonth(nextYear, nextMonth);
  const clampedDay = Math.min(parts.day, maxDay);
  return formatPartsToCalendarDate(nextYear, nextMonth, clampedDay) ?? anchorDate;
}

/**
 * Resolves an event's display local date matching `calendar_items` view SQL:
 * - All-day events keep their own `event.timezone`.
 * - Timed events display in the user's current `userTimeZone`.
 */
export function eventToLocalDate(
  event: Pick<CalendarEvent, "starts_at" | "all_day" | "timezone">,
  userTimeZone: string,
): CalendarDate | null {
  const zone = event.all_day ? event.timezone : userTimeZone;
  return parseCalendarDate(event.starts_at, resolveSafeTimeZone(zone));
}

export function formatInstantTime(
  isoString: string,
  timeZone: string,
): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: resolveSafeTimeZone(timeZone),
    }).format(parsed);
  } catch {
    return "";
  }
}

export function formatEventTimeLabel(
  event: Pick<CalendarEvent, "starts_at" | "ends_at" | "all_day" | "timezone">,
  userTimeZone: string,
): string {
  if (event.all_day) return "All day";
  const zone = resolveSafeTimeZone(userTimeZone);
  const start = formatInstantTime(event.starts_at, zone);
  if (!event.ends_at) return start || "Scheduled";
  const end = formatInstantTime(event.ends_at, zone);
  return end ? `${start} – ${end}` : start;
}

export function formatMonthName(year: number, month: number): string {
  const utc = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    timeZone: "UTC",
  }).format(utc);
}

export function formatMonthYearTitle(year: number, month: number): string {
  const utc = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(utc);
}
