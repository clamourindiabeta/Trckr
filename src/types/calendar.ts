import type { PriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";

/** Exact `calendar_events.kind` check values from docs/schema.sql. */
export type CalendarEventKind = "event" | "reminder" | "review" | "milestone";

/** Exact `calendar_events.status` check values from docs/schema.sql. */
export type CalendarEventStatus = "planned" | "done" | "cancelled" | "archived";

export type CalendarViewMode = "month" | "week" | "day" | "agenda";

/** Exact columns of `public.calendar_events` from docs/schema.sql. */
export interface CalendarEvent {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  location: string | null;
  kind: CalendarEventKind;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  all_day: boolean;
  recurrence_rule: string | null;
  recurrence_until: string | null;
  priority: PriorityLevel;
  status: CalendarEventStatus;
  external_calendar_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface CalendarEventFormInput {
  title: string;
  description: string;
  location: string;
  kind: string;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  all_day: boolean;
  timezone: string;
  priority: string;
  status: string;
}

export interface NormalizedCalendarEventWrite {
  title: string;
  description: string | null;
  location: string | null;
  kind: CalendarEventKind;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  all_day: boolean;
  priority: PriorityLevel;
  status: CalendarEventStatus;
}

export interface CalendarEventDisplayItem {
  event: CalendarEvent;
  localDate: CalendarDate;
  timeLabel: string;
}

export const CALENDAR_EVENT_SELECT_COLUMNS = [
  "id",
  "user_id",
  "title",
  "description",
  "location",
  "kind",
  "starts_at",
  "ends_at",
  "timezone",
  "all_day",
  "recurrence_rule",
  "recurrence_until",
  "priority",
  "status",
  "external_calendar_id",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
