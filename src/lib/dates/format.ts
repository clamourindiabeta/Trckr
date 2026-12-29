import type {
  CalendarDate,
  DateDisplayStyle,
  SupportedDateFormat,
} from "@/types/date";
import { diffInDays } from "./compare";
import { toCalendarDateParts } from "./parse";

/** Formats a validated `CalendarDate` into a numeric profile pattern without timezone drift. */
export function formatDateByPattern(
  date: CalendarDate,
  pattern: SupportedDateFormat = "DD/MM/YYYY",
): string {
  const parts = toCalendarDateParts(date);
  if (!parts) return "";
  const dd = String(parts.day).padStart(2, "0");
  const mm = String(parts.month).padStart(2, "0");
  const yyyy = String(parts.year).padStart(4, "0");

  switch (pattern) {
    case "MM/DD/YYYY":
      return `${mm}/${dd}/${yyyy}`;
    case "YYYY-MM-DD":
      return `${yyyy}-${mm}-${dd}`;
    case "DD/MM/YYYY":
    default:
      return `${dd}/${mm}/${yyyy}`;
  }
}

/**
 * Formats a `CalendarDate` for human display using UTC so local offsets never shift the day.
 */
export function formatDateDisplay(
  date: CalendarDate,
  style: DateDisplayStyle = "medium",
  locale = "en-US",
): string {
  const parts = toCalendarDateParts(date);
  if (!parts) return "";

  const utcDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const options: Intl.DateTimeFormatOptions = (() => {
    switch (style) {
      case "short":
        return { month: "short", day: "numeric", timeZone: "UTC" };
      case "medium":
        return { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
      case "long":
        return {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        };
      case "weekday":
        return { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" };
      case "monthYear":
        return { month: "long", year: "numeric", timeZone: "UTC" };
    }
  })();

  return new Intl.DateTimeFormat(locale, options).format(utcDate);
}

/** Formats relative labels (`Today`, `Yesterday`, `Tomorrow`) or falls back to display format. */
export function formatRelativeDayLabel(
  date: CalendarDate,
  today: CalendarDate,
  locale = "en-US",
): string {
  const delta = diffInDays(date, today);
  if (delta === null) return "";
  if (delta === 0) return "Today";
  if (delta === -1) return "Yesterday";
  if (delta === 1) return "Tomorrow";
  return formatDateDisplay(date, "short", locale);
}
