import { isValidCalendarDate, resolveSafeTimeZone, toCalendarDateParts } from "@/lib/dates";
import { isValidUuid } from "@/lib/validations/habit";
import type { CalendarDate } from "@/types/date";
import type {
  BrowserNotificationCapability,
  NotificationPermissionState,
  ReminderInput,
  ReminderItemType,
  ResolvedNotificationPreferences,
} from "@/types/notification";

export const REMINDER_ITEM_TYPES: ReadonlyArray<ReminderItemType> = [
  "todo",
  "habit",
  "event",
  "review",
  "custom",
];

/** Default reminder time for untimed tasks from docs/spec.txt v1.0 §9.2. */
export const DEFAULT_UNTIMED_TASK_REMINDER_TIME = "09:00";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export function isReminderItemType(value: string): value is ReminderItemType {
  return (REMINDER_ITEM_TYPES as ReadonlyArray<string>).includes(value);
}

export const DEFAULT_MOTIVATION_TIMES: ReadonlyArray<string> = [
  "09:00",
  "14:30",
  "20:00",
];

function normalizeMotivationTimes(raw: unknown, frequency: 2 | 3): string[] {
  const arr = Array.isArray(raw) ? raw : [];
  const valid = arr
    .map((v) => (typeof v === "string" ? v.trim().slice(0, 5) : ""))
    .filter((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v));

  const defaults =
    frequency === 2
      ? ["09:00", "20:00"]
      : [...DEFAULT_MOTIVATION_TIMES];

  const merged: string[] = [];
  for (let i = 0; i < frequency; i += 1) {
    merged.push(valid[i] ?? defaults[i] ?? "09:00");
  }
  return merged;
}

export function normalizeNotificationPreferences(
  raw: unknown,
): ResolvedNotificationPreferences {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const motivationFrequency: 2 | 3 =
    obj.motivation_frequency === 2 ? 2 : 3;

  return {
    push: obj.push === true,
    detailed_preview: obj.detailed_preview === true,
    habit_reminders: obj.habit_reminders !== false,
    task_reminders: obj.task_reminders !== false,
    tracking_reminders: obj.tracking_reminders !== false,
    stopped_task_alerts: obj.stopped_task_alerts !== false,
    motivation_enabled: obj.motivation_enabled !== false,
    motivation_frequency: motivationFrequency,
    motivation_times: normalizeMotivationTimes(
      obj.motivation_times,
      motivationFrequency,
    ),
  };
}

function parseMinutesOfDay(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!TIME_PATTERN.test(trimmed)) return null;
  const [hh, mm] = trimmed.split(":");
  return Number(hh) * 60 + Number(mm);
}

/**
 * Pure mirror of the quiet-hours check in `public.claim_due_reminders()` (docs/schema.sql):
 * - Same-day window (start < end): held when start <= current < end
 * - Overnight window (start > end): held when current >= start OR current < end
 * - Null or equal bounds: disabled (returns false)
 */
export function isTimeWithinQuietHours(
  currentTime: string,
  quietStart: string | null | undefined,
  quietEnd: string | null | undefined,
): boolean {
  const current = parseMinutesOfDay(currentTime);
  const start = parseMinutesOfDay(quietStart);
  const end = parseMinutesOfDay(quietEnd);
  if (current === null || start === null || end === null || start === end) {
    return false;
  }
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

/**
 * Exact dedup key format used in `public.claim_due_reminders()` (`<reminder_id>:<scheduled_at>`).
 */
export function buildNotificationDedupKey(
  reminderId: string,
  scheduledAtIso: string,
): string {
  return `${reminderId.trim()}:${scheduledAtIso.trim()}`;
}

/** Returns offset in milliseconds (`localWallClock - UTC`) for an instant in an IANA timezone. */
function getTimeZoneOffsetMs(instant: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(instant);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const day = Number(parts.find((p) => p.type === "day")?.value);
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  const second = Number(parts.find((p) => p.type === "second")?.value);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return asUtc - instant.getTime();
}

/**
 * Converts a local `(CalendarDate, HH:MM)` inside an IANA timezone into a UTC ISO string,
 * then subtracts `offsetMinutes` (e.g. 60 = 1 hour before).
 * Untimed tasks default to `09:00` per docs/spec.txt v1.0 §9.2.
 */
export function computeTaskNextFireAt(params: {
  dueDate: CalendarDate;
  startTime?: string | null;
  offsetMinutes?: number;
  timeZone?: string | null;
}): string | null {
  if (!isValidCalendarDate(params.dueDate)) return null;
  const dateParts = toCalendarDateParts(params.dueDate);
  if (!dateParts) return null;

  const rawTime =
    params.startTime && params.startTime.trim().length > 0
      ? params.startTime.trim()
      : DEFAULT_UNTIMED_TASK_REMINDER_TIME;
  const minutesOfDay = parseMinutesOfDay(rawTime);
  if (minutesOfDay === null) return null;

  const hour = Math.floor(minutesOfDay / 60);
  const minute = minutesOfDay % 60;
  const safeZone = resolveSafeTimeZone(params.timeZone);
  const offsetMinutes = Number.isFinite(params.offsetMinutes)
    ? Math.trunc(params.offsetMinutes ?? 0)
    : 0;

  const approxUtc = new Date(
    Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day, hour, minute, 0),
  );
  // Two-pass offset lookup resolves DST transitions cleanly.
  const firstOffset = getTimeZoneOffsetMs(approxUtc, safeZone);
  const firstPass = new Date(approxUtc.getTime() - firstOffset);
  const secondOffset = getTimeZoneOffsetMs(firstPass, safeZone);
  const exactUtcMs = approxUtc.getTime() - secondOffset - offsetMinutes * 60_000;

  return new Date(exactUtcMs).toISOString();
}

/**
 * Computes `starts_at - offsetMinutes` as a UTC ISO timestamp for event reminders.
 */
export function computeEventNextFireAt(
  startsAtIso: string,
  offsetMinutes = 0,
): string | null {
  const parsed = new Date(startsAtIso);
  if (Number.isNaN(parsed.getTime())) return null;
  const safeOffset = Number.isFinite(offsetMinutes)
    ? Math.trunc(offsetMinutes)
    : 0;
  return new Date(parsed.getTime() - safeOffset * 60_000).toISOString();
}

export interface ValidatedReminderPayload {
  item_type: ReminderItemType;
  item_id: string | null;
  offset_minutes: number;
  local_time: string | null;
  next_fire_at: string | null;
  enabled: boolean;
}

export function validateReminderInput(input: ReminderInput): {
  error: string | null;
  payload: ValidatedReminderPayload | null;
} {
  if (!isReminderItemType(input.item_type)) {
    return { error: "Choose a valid reminder type.", payload: null };
  }

  if (input.item_type !== "custom") {
    if (!input.item_id || !isValidUuid(input.item_id)) {
      return { error: "A valid item reference is required.", payload: null };
    }
  } else if (input.item_id !== null && !isValidUuid(input.item_id)) {
    return { error: "Invalid item reference.", payload: null };
  }

  const offset = input.offset_minutes ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > 43_200) {
    return {
      error: "Reminder offset must be between 0 and 43,200 minutes.",
      payload: null,
    };
  }

  let normalizedLocalTime: string | null = null;
  if (input.item_type === "habit") {
    if (!input.local_time || !TIME_PATTERN.test(input.local_time.trim())) {
      return {
        error: "Habit reminders require a valid HH:MM time.",
        payload: null,
      };
    }
    normalizedLocalTime = input.local_time.trim().slice(0, 5);
  } else if (input.local_time && input.local_time.trim().length > 0) {
    if (!TIME_PATTERN.test(input.local_time.trim())) {
      return { error: "Use 24-hour HH:MM format.", payload: null };
    }
    normalizedLocalTime = input.local_time.trim().slice(0, 5);
  }

  let normalizedFireAt: string | null = null;
  if (input.next_fire_at && input.next_fire_at.trim().length > 0) {
    const parsed = new Date(input.next_fire_at);
    if (Number.isNaN(parsed.getTime())) {
      return { error: "Invalid reminder fire time.", payload: null };
    }
    normalizedFireAt = parsed.toISOString();
  }

  if (input.item_type !== "habit" && normalizedFireAt === null) {
    return {
      error: "A scheduled reminder time is required.",
      payload: null,
    };
  }

  return {
    error: null,
    payload: {
      item_type: input.item_type,
      item_id: input.item_id,
      offset_minutes: offset,
      local_time: normalizedLocalTime,
      next_fire_at: input.item_type === "habit" ? null : normalizedFireAt,
      enabled: input.enabled ?? true,
    },
  };
}

export interface BrowserEnvLike {
  Notification?: { permission?: string };
  navigator?: { serviceWorker?: unknown; standalone?: boolean };
  PushManager?: unknown;
  matchMedia?: (query: string) => { matches: boolean };
}

/**
 * Safely detects browser notification & Web Push support without throwing on SSR
 * or restricted mobile browsers.
 */
export function detectBrowserNotificationCapability(
  env?: BrowserEnvLike,
): BrowserNotificationCapability {
  const source: BrowserEnvLike | undefined =
    env ??
    (typeof window !== "undefined"
      ? {
          Notification:
            "Notification" in window
              ? (window as unknown as { Notification: { permission?: string } })
                  .Notification
              : undefined,
          navigator:
            typeof navigator !== "undefined"
              ? {
                  serviceWorker:
                    "serviceWorker" in navigator
                      ? navigator.serviceWorker
                      : undefined,
                  standalone: Boolean(
                    (navigator as unknown as { standalone?: boolean }).standalone,
                  ),
                }
              : undefined,
          PushManager:
            "PushManager" in window
              ? (window as unknown as { PushManager: unknown }).PushManager
              : undefined,
          matchMedia:
            typeof window.matchMedia === "function"
              ? (q) => window.matchMedia(q)
              : undefined,
        }
      : undefined);

  if (!source) {
    return {
      supported: false,
      hasNotificationApi: false,
      hasServiceWorker: false,
      hasPushManager: false,
      permission: "unsupported",
      isStandalonePwa: false,
    };
  }

  const hasNotificationApi = Boolean(source.Notification);
  const hasServiceWorker = Boolean(source.navigator?.serviceWorker);
  const hasPushManager = Boolean(source.PushManager);
  const rawPermission = source.Notification?.permission;

  const permission: NotificationPermissionState =
    !hasNotificationApi
      ? "unsupported"
      : rawPermission === "granted" ||
          rawPermission === "denied" ||
          rawPermission === "default"
        ? rawPermission
        : "unsupported";

  const isStandalonePwa =
    Boolean(source.navigator?.standalone) ||
    Boolean(source.matchMedia?.("(display-mode: standalone)").matches);

  return {
    supported: hasNotificationApi && hasServiceWorker && hasPushManager,
    hasNotificationApi,
    hasServiceWorker,
    hasPushManager,
    permission,
    isStandalonePwa,
  };
}

export function mapNotificationDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to change this reminder.";
  }
  if (normalized.includes("duplicate") || normalized.includes("unique")) {
    return "That reminder is already scheduled.";
  }
  return "Could not update reminders right now. Please try again.";
}
