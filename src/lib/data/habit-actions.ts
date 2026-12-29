"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import { getToday } from "@/lib/dates";
import { STARTER_HABITS } from "@/lib/habits/visuals";
import {
  isValidUuid,
  mapHabitDbError,
  validateHabitInput,
  type HabitFieldErrors,
} from "@/lib/validations/habit";
import { HABIT_SELECT_COLUMNS, type Habit, type HabitFormInput } from "@/types/habit";

export type HabitActionResult =
  | { ok: true; habit: Habit }
  | { ok: false; error: string; fieldErrors?: HabitFieldErrors };

export async function createHabitAction(
  input: HabitFormInput,
): Promise<HabitActionResult> {
  const { errors, normalized } = validateHabitInput(input);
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

  const cleanGoalId =
    input.goal_id && isValidUuid(input.goal_id) ? input.goal_id : null;

  const { data, error } = await supabase
    .from("habits")
    .insert({
      user_id: user.id,
      name: normalized.name,
      description: normalized.description,
      category: normalized.category,
      start_date: normalized.start_date,
      end_date: normalized.end_date,
      schedule_type: normalized.schedule_type,
      weekdays: normalized.weekdays,
      interval_days: normalized.interval_days,
      priority: normalized.priority,
      target_count: normalized.target_count,
      duration_minutes: normalized.duration_minutes,
      goal_id: cleanGoalId,
    })
    .select(HABIT_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapHabitDbError(error.message) : "Could not create this habit.",
    };
  }

  revalidatePath("/habits");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, habit: data as unknown as Habit };
}

export async function updateHabitAction(
  habitId: string,
  input: HabitFormInput,
): Promise<HabitActionResult> {
  if (!isValidUuid(habitId)) {
    return { ok: false, error: "This habit could not be found." };
  }

  const { errors, normalized } = validateHabitInput(input);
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

  const goalUpdatePatch =
    input.goal_id !== undefined
      ? {
          goal_id:
            input.goal_id && isValidUuid(input.goal_id) ? input.goal_id : null,
        }
      : {};

  // Update only editable habit fields; preserve tracking history, status, and deleted_at.
  // The DB `schedule_history` trigger automatically records schedule changes without rewriting past scores.
  const { data, error } = await supabase
    .from("habits")
    .update({
      name: normalized.name,
      description: normalized.description,
      category: normalized.category,
      start_date: normalized.start_date,
      end_date: normalized.end_date,
      schedule_type: normalized.schedule_type,
      weekdays: normalized.weekdays,
      interval_days: normalized.interval_days,
      priority: normalized.priority,
      target_count: normalized.target_count,
      duration_minutes: normalized.duration_minutes,
      ...goalUpdatePatch,
    })
    .eq("id", habitId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(HABIT_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: mapHabitDbError(error.message) };
  }

  if (!data) {
    return {
      ok: false,
      error: "This habit no longer exists or you do not have access to edit it.",
    };
  }

  revalidatePath("/habits");
  revalidatePath(`/habits/${habitId}/edit`);
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, habit: data as unknown as Habit };
}

/**
 * Safely seeds 8 starter habits for an empty account without creating duplicates.
 */
export async function createStarterHabitsAction(): Promise<
  { ok: true; count: number } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const [{ data: rpcToday }, { data: existingRows }] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("habits")
      .select("name")
      .eq("user_id", user.id)
      .is("deleted_at", null),
  ]);

  const startDate =
    typeof rpcToday === "string" ? rpcToday : getToday("UTC");
  const existingNames = new Set(
    ((existingRows as unknown as Array<{ name: string }>) ?? []).map((r) =>
      r.name.trim().toLowerCase(),
    ),
  );

  const toInsert = STARTER_HABITS.filter(
    (s) => !existingNames.has(s.name.trim().toLowerCase()),
  ).map((s) => ({
    user_id: user.id,
    name: s.name,
    description: s.description,
    category: s.category,
    start_date: startDate,
    schedule_type: "daily" as const,
    weekdays: [] as number[],
    interval_days: null,
    priority: s.priority,
    duration_minutes: s.duration_minutes,
  }));

  if (toInsert.length === 0) {
    return { ok: true, count: 0 };
  }

  const { error } = await supabase.from("habits").insert(toInsert);
  if (error) {
    return { ok: false, error: mapHabitDbError(error.message) };
  }

  revalidatePath("/habits");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, count: toInsert.length };
}

export type DeleteHabitResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

/**
 * Permanently deletes a habit owned by the signed-in user.
 * Foreign keys on `habit_logs`, `habit_schedules`, and `habit_pauses` use ON DELETE CASCADE.
 */
export async function deleteHabitAction(
  habitId: string,
): Promise<DeleteHabitResult> {
  if (!isValidUuid(habitId)) {
    return { ok: false, error: "This habit could not be found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("habits")
    .delete()
    .eq("id", habitId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return { ok: false, error: mapHabitDbError(error.message) };
  }

  if (!data) {
    return {
      ok: false,
      error: "This habit no longer exists or you do not have access to delete it.",
    };
  }

  revalidatePath("/habits");
  revalidatePath(`/habits/${habitId}/edit`);
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, id: habitId };
}
