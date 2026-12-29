import type { CalendarDate } from "@/types/date";
import { dateInstanceToCalendarDate } from "./parse";

export function resolveSafeTimeZone(timeZone?: string | null): string {
  const candidate = timeZone?.trim();
  if (!candidate) return "UTC";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in the user's chosen IANA timezone.
 * Falls back safely to `UTC` if the timezone is omitted or invalid.
 */
export function getToday(
  timeZone?: string | null,
  now: Date = new Date(),
): CalendarDate {
  const safeZone = resolveSafeTimeZone(timeZone);
  const resolved = dateInstanceToCalendarDate(now, safeZone);
  if (resolved) return resolved;

  const fallback = dateInstanceToCalendarDate(new Date(), "UTC");
  return fallback ?? ("1970-01-01" as CalendarDate);
}

/** Returns the current hour (`0..23`) in the given IANA timezone with safe UTC fallback. */
export function getHourInTimeZone(
  timeZone: string | null | undefined,
  now: Date = new Date(),
): number {
  const safeZone = resolveSafeTimeZone(timeZone);
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: safeZone,
      hour: "numeric",
      hour12: false,
    }).format(now);
    const parsed = Number(formatted);
    if (Number.isFinite(parsed)) {
      return parsed === 24 ? 0 : parsed;
    }
  } catch {
    // Fallback to UTC hour below.
  }
  return now.getUTCHours();
}

/** Formats an uppercase date and 24-hour clock string (e.g. `TUESDAY 29 DECEMBER | 02:25`). */
export function formatUpperDateTime(
  timeZone: string | null | undefined,
  now: Date,
): string {
  const safeZone = resolveSafeTimeZone(timeZone);
  try {
    const weekday = new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      timeZone: safeZone,
    }).format(now);
    const day = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      timeZone: safeZone,
    }).format(now);
    const month = new Intl.DateTimeFormat("en-GB", {
      month: "long",
      timeZone: safeZone,
    }).format(now);
    const time = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: safeZone,
    }).format(now);
    return `${weekday} ${day} ${month} | ${time}`.toUpperCase();
  } catch {
    return "";
  }
}
