import { isValidCalendarDate } from "@/lib/dates";
import { computeTaskNextFireAt } from "@/lib/notifications";
import { isPriorityLevel } from "@/lib/priority";
import { validateTimezone } from "@/lib/validations/onboarding";
import type { CalendarDate } from "@/types/date";
import type {
  CalendarEventFormInput,
  CalendarEventKind,
  CalendarEventStatus,
  NormalizedCalendarEventWrite,
} from "@/types/calendar";

export const CALENDAR_EVENT_KINDS: ReadonlyArray<CalendarEventKind> = [
  "event",
  "reminder",
  "review",
  "milestone",
];

export const CALENDAR_EVENT_STATUSES: ReadonlyArray<CalendarEventStatus> = [
  "planned",
  "done",
  "cancelled",
  "archived",
];

export const CALENDAR_KIND_LABELS: Readonly<Record<CalendarEventKind, string>> = {
  event: "Event",
  reminder: "Reminder",
  review: "Review",
  milestone: "Milestone",
};

export interface CalendarEventFieldErrors {
  title?: string;
  description?: string;
  location?: string;
  kind?: string;
  start_date?: string;
  start_time?: string;
  end_date?: string;
  end_time?: string;
  timezone?: string;
  priority?: string;
  status?: string;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isCalendarEventKind(value: string): value is CalendarEventKind {
  return (CALENDAR_EVENT_KINDS as ReadonlyArray<string>).includes(value);
}

export function isCalendarEventStatus(value: string): value is CalendarEventStatus {
  return (CALENDAR_EVENT_STATUSES as ReadonlyArray<string>).includes(value);
}

/**
 * Validates and normalizes a one-time `public.calendar_events` write matching all
 * PostgreSQL CHECK constraints in docs/schema.sql.
 */
export function validateCalendarEventInput(input: CalendarEventFormInput): {
  errors: CalendarEventFieldErrors;
  normalized: NormalizedCalendarEventWrite | null;
} {
  const errors: CalendarEventFieldErrors = {};

  const title = input.title.trim();
  if (title.length === 0) {
    errors.title = "Enter an event title.";
  } else if (title.length > 200) {
    errors.title = "Title must be 200 characters or fewer.";
  }

  const description = input.description.trim();
  if (description.length > 5000) {
    errors.description = "Description must be 5,000 characters or fewer.";
  }

  const location = input.location.trim();
  if (location.length > 200) {
    errors.location = "Location must be 200 characters or fewer.";
  }

  if (!isCalendarEventKind(input.kind)) {
    errors.kind = "Choose a valid event type.";
  }

  const tzError = validateTimezone(input.timezone);
  if (tzError) {
    errors.timezone = tzError;
  }

  if (!isPriorityLevel(input.priority)) {
    errors.priority = "Choose a valid priority.";
  }

  if (!isCalendarEventStatus(input.status)) {
    errors.status = "Choose a valid status.";
  }

  const startDateRaw = input.start_date.trim();
  const validStartDate = isValidCalendarDate(startDateRaw);
  if (!validStartDate) {
    errors.start_date = "Choose a valid start date.";
  }

  const allDay = Boolean(input.all_day);
  const startTimeRaw = input.start_time.trim();
  const endDateRaw = input.end_date.trim() || startDateRaw;
  const endTimeRaw = input.end_time.trim();

  if (!allDay && !TIME_PATTERN.test(startTimeRaw)) {
    errors.start_time = "Choose a valid start time (HH:MM).";
  }

  const needsEnd = !allDay && input.kind === "event";
  if (needsEnd && !TIME_PATTERN.test(endTimeRaw)) {
    errors.end_time = "Timed events require an end time.";
  } else if (!allDay && endTimeRaw.length > 0 && !TIME_PATTERN.test(endTimeRaw)) {
    errors.end_time = "Use 24-hour HH:MM format.";
  }

  if (endDateRaw.length > 0 && !isValidCalendarDate(endDateRaw)) {
    errors.end_date = "Choose a valid end date.";
  }

  let startsAtIso: string | null = null;
  let endsAtIso: string | null = null;

  if (validStartDate && !tzError) {
    startsAtIso = computeTaskNextFireAt({
      dueDate: startDateRaw as CalendarDate,
      startTime: allDay ? "00:00" : startTimeRaw,
      offsetMinutes: 0,
      timeZone: input.timezone.trim(),
    });
    if (!startsAtIso) {
      errors.start_date = "Could not compute start date and time.";
    }
  }

  if (isValidCalendarDate(endDateRaw) && !tzError) {
    if (allDay) {
      if (endDateRaw < startDateRaw) {
        errors.end_date = "End date cannot be earlier than start date.";
      } else {
        endsAtIso = computeTaskNextFireAt({
          dueDate: endDateRaw as CalendarDate,
          startTime: "00:00",
          offsetMinutes: 0,
          timeZone: input.timezone.trim(),
        });
      }
    } else if (TIME_PATTERN.test(endTimeRaw)) {
      endsAtIso = computeTaskNextFireAt({
        dueDate: endDateRaw as CalendarDate,
        startTime: endTimeRaw,
        offsetMinutes: 0,
        timeZone: input.timezone.trim(),
      });
      if (startsAtIso && endsAtIso && new Date(endsAtIso) <= new Date(startsAtIso)) {
        errors.end_time = "End time must be after start time.";
      }
    }
  }

  if (
    Object.keys(errors).length > 0 ||
    !startsAtIso ||
    !isCalendarEventKind(input.kind) ||
    !isPriorityLevel(input.priority) ||
    !isCalendarEventStatus(input.status)
  ) {
    return { errors, normalized: null };
  }

  return {
    errors,
    normalized: {
      title,
      description: description || null,
      location: location || null,
      kind: input.kind,
      starts_at: startsAtIso,
      ends_at: endsAtIso,
      timezone: input.timezone.trim(),
      all_day: allDay,
      priority: input.priority,
      status: input.status,
    },
  };
}

export function mapCalendarDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("unknown time zone")) {
    return "That time zone is not recognized by the database.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to change this event.";
  }
  if (normalized.includes("check constraint")) {
    return "Timed events must have an end time after their start time.";
  }
  return "Could not save this event right now. Please try again.";
}
