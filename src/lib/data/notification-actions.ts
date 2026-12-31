"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import {
  mapNotificationDbError,
  validateReminderInput,
} from "@/lib/notifications";
import { isValidUuid } from "@/lib/validations/habit";
import {
  REMINDER_SELECT_COLUMNS,
  type Reminder,
  type ReminderInput,
} from "@/types/notification";

export type ReminderActionResult =
  | { ok: true; reminder: Reminder }
  | { ok: false; error: string };

/**
 * Creates a reminder safely in `public.reminders` while preventing duplicates
 * for the same `(user_id, item_type, item_id, local_time / offset_minutes)`.
 */
export async function createReminderAction(
  input: ReminderInput,
): Promise<ReminderActionResult> {
  const { error: validationError, payload } = validateReminderInput(input);
  if (validationError || !payload) {
    return { ok: false, error: validationError ?? "Invalid reminder." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Prevent duplicate active reminders for the same item & time/offset.
  if (payload.item_id) {
    let dupQuery = supabase
      .from("reminders")
      .select("id")
      .eq("user_id", user.id)
      .eq("item_type", payload.item_type)
      .eq("item_id", payload.item_id)
      .is("deleted_at", null);

    dupQuery =
      payload.item_type === "habit" && payload.local_time
        ? dupQuery.eq("local_time", payload.local_time)
        : dupQuery.eq("offset_minutes", payload.offset_minutes);

    const { data: existing } = await dupQuery.maybeSingle();
    if (existing) {
      const { data: updated, error: updateErr } = await supabase
        .from("reminders")
        .update({
          enabled: payload.enabled,
          next_fire_at: payload.next_fire_at,
          deleted_at: null,
        })
        .eq("id", existing.id)
        .eq("user_id", user.id)
        .select(REMINDER_SELECT_COLUMNS)
        .single();

      if (updateErr || !updated) {
        return {
          ok: false,
          error: updateErr
            ? mapNotificationDbError(updateErr.message)
            : "Could not update this reminder.",
        };
      }
      revalidatePath("/settings");
      return { ok: true, reminder: updated as unknown as Reminder };
    }
  }

  // Habit reminders leave next_fire_at null: DB trigger `schedule_habit_reminder` computes it automatically.
  const { data, error } = await supabase
    .from("reminders")
    .insert({
      user_id: user.id,
      item_type: payload.item_type,
      item_id: payload.item_id,
      offset_minutes: payload.offset_minutes,
      local_time: payload.local_time,
      next_fire_at: payload.next_fire_at,
      enabled: payload.enabled,
    })
    .select(REMINDER_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapNotificationDbError(error.message)
        : "Could not create this reminder.",
    };
  }

  revalidatePath("/settings");
  return { ok: true, reminder: data as unknown as Reminder };
}

export async function toggleReminderAction(
  reminderId: string,
  enabled: boolean,
): Promise<ReminderActionResult> {
  if (!isValidUuid(reminderId)) {
    return { ok: false, error: "Reminder not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("reminders")
    .update({ enabled })
    .eq("id", reminderId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(REMINDER_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapNotificationDbError(error.message)
        : "Reminder not found.",
    };
  }

  revalidatePath("/settings");
  return { ok: true, reminder: data as unknown as Reminder };
}

export async function deleteReminderAction(
  reminderId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(reminderId)) {
    return { ok: false, error: "Reminder not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("reminders")
    .update({ deleted_at: new Date().toISOString(), enabled: false })
    .eq("id", reminderId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapNotificationDbError(error.message) };
  }

  revalidatePath("/settings");
  return { ok: true };
}

export async function markNotificationReadAction(
  notificationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(notificationId)) {
    return { ok: false, error: "Notification not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("read_at", null);

  if (error) {
    return { ok: false, error: mapNotificationDbError(error.message) };
  }

  revalidatePath("/dashboard");
  return { ok: true };
}

export async function markAllNotificationsReadAction(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("read_at", null);

  if (error) {
    return { ok: false, error: mapNotificationDbError(error.message) };
  }

  revalidatePath("/dashboard");
  return { ok: true };
}
