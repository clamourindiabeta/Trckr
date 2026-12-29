import type { ThemeMode } from "@/config/tokens";
import { isThemeMode } from "@/lib/utils/theme";

export const WEEK_START_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

export const MAX_DISPLAY_NAME_LENGTH = 80;
export const MAX_WORD_LENGTH = 60;

export function validateDisplayName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "Enter your name.";
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    return `Name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`;
  }
  return null;
}

export function validateTimezone(raw: string): string | null {
  const tz = raw.trim();
  if (tz.length === 0) return "Choose a time zone.";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return null;
  } catch {
    return "Enter a valid IANA time zone (for example, Asia/Kolkata or UTC).";
  }
}

export function validateWeekStart(value: number): string | null {
  if (!Number.isInteger(value) || value < 1 || value > 7) {
    return "Choose a valid week start day.";
  }
  return null;
}

export function validateWordOfYear(raw: string): string | null {
  if (raw.trim().length > MAX_WORD_LENGTH) {
    return `Keep your word or phrase under ${MAX_WORD_LENGTH} characters.`;
  }
  return null;
}

export function validateTheme(value: string): value is ThemeMode {
  return isThemeMode(value);
}

export function mapProfileDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("unknown time zone")) {
    return "That time zone is not recognized by the database. Pick one from the list.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your changes were not saved — please try again.";
  }
  return "Could not save your profile right now. Please try again.";
}
