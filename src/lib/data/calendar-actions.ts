"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import { computeEventNextFireAt } from "@/lib/notifications";
import {
  mapCalendarDbError,
  validateCalendarEventInput,
  type CalendarEventFieldErrors,
} from "@/lib/validations/calendar";
import { isValidUuid } from "@/lib/validations/habit";
import {
  CALENDAR_EVENT_SELECT_COLUMNS,
  type CalendarEvent,
  type CalendarEventFormInput,
} from "@/types/calendar";

export type CalendarEventActionResult =
  | { ok: true; event: CalendarEvent }
  | { ok: false; error: string; fieldErrors?: CalendarEventFieldErrors };

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

async function syncEventReminders(
  supabase: ServerSupabase,
  userId: string,
  event: CalendarEvent,
  options: { disableOnly?: boolean } = {},
): Promise<void> {
  const { data: reminders } = await supabase
    .from("reminders")
    .select("id,offset_minutes")
    .eq("user_id", userId)
    .eq("item_type", "event")
    .eq("item_id", event.id)
    .is("deleted_at", null);

  if (!reminders || reminders.length === 0) return;

  if (options.disableOnly || event.status === "cancelled") {
    await supabase
      .from("reminders")
      .update({ enabled: false })
      .eq("user_id", userId)
      .eq("item_type", "event")
      .eq("item_id", event.id)
      .is("deleted_at", null);
    return;
  }

  for (const r of reminders) {
    const nextFireAt = computeEventNextFireAt(event.starts_at, r.offset_minutes ?? 0);
    if (!nextFireAt) continue;
    await supabase
      .from("reminders")
      .update({ next_fire_at: nextFireAt })
      .eq("id", r.id)
      .eq("user_id", userId);
  }
}

export async function createCalendarEventAction(
  input: CalendarEventFormInput,
): Promise<CalendarEventActionResult> {
  const { errors, normalized } = validateCalendarEventInput(input);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("calendar_events")
    .insert({
      user_id: user.id,
      title: normalized.title,
      description: normalized.description,
      location: normalized.location,
      kind: normalized.kind,
      starts_at: normalized.starts_at,
      ends_at: normalized.ends_at,
      timezone: normalized.timezone,
      all_day: normalized.all_day,
      priority: normalized.priority,
      status: normalized.status,
    })
    .select(CALENDAR_EVENT_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapCalendarDbError(error.message)
        : "Could not create this event.",
    };
  }

  revalidatePath("/calendar");
  return { ok: true, event: data as unknown as CalendarEvent };
}

export async function updateCalendarEventAction(
  eventId: string,
  input: CalendarEventFormInput,
): Promise<CalendarEventActionResult> {
  if (!isValidUuid(eventId)) {
    return { ok: false, error: "Event not found." };
  }

  const { errors, normalized } = validateCalendarEventInput(input);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("calendar_events")
    .update({
      title: normalized.title,
      description: normalized.description,
      location: normalized.location,
      kind: normalized.kind,
      starts_at: normalized.starts_at,
      ends_at: normalized.ends_at,
      timezone: normalized.timezone,
      all_day: normalized.all_day,
      priority: normalized.priority,
      status: normalized.status,
    })
    .eq("id", eventId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(CALENDAR_EVENT_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: mapCalendarDbError(error.message) };
  }
  if (!data) {
    return { ok: false, error: "Event not found or you do not have access." };
  }

  const updatedEvent = data as unknown as CalendarEvent;
  await syncEventReminders(supabase, user.id, updatedEvent);

  revalidatePath("/calendar");
  return { ok: true, event: updatedEvent };
}

export async function deleteCalendarEventAction(
  eventId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(eventId)) {
    return { ok: false, error: "Event not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("calendar_events")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", eventId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapCalendarDbError(error.message) };
  }

  await supabase
    .from("reminders")
    .update({ enabled: false })
    .eq("user_id", user.id)
    .eq("item_type", "event")
    .eq("item_id", eventId)
    .is("deleted_at", null);

  revalidatePath("/calendar");
  return { ok: true };
}

export async function restoreCalendarEventAction(
  eventId: string,
): Promise<CalendarEventActionResult> {
  if (!isValidUuid(eventId)) {
    return { ok: false, error: "Event not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("calendar_events")
    .update({ deleted_at: null })
    .eq("id", eventId)
    .eq("user_id", user.id)
    .select(CALENDAR_EVENT_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapCalendarDbError(error.message)
        : "Could not restore this event.",
    };
  }

  revalidatePath("/calendar");
  return { ok: true, event: data as unknown as CalendarEvent };
}
