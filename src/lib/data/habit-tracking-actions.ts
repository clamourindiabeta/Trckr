"use server";

import { revalidatePath } from "next/cache";
import { syncLinkedGoals } from "@/lib/data/goalSync";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, isFutureDate, isValidCalendarDate } from "@/lib/dates";
import { mapHabitLogDbError } from "@/lib/habits/schedule";
import { isValidUuid } from "@/lib/validations/habit";
import type { CalendarDate } from "@/types/date";

export type HabitToggleResult =
  | { ok: true; done: boolean; completedAt: string | null }
  | { ok: false; error: string };

export async function setHabitCompletionAction(input: {
  habitId: string;
  localDate: string;
  done: boolean;
}): Promise<HabitToggleResult> {
  if (!isValidUuid(input.habitId)) {
    return { ok: false, error: "This habit could not be found." };
  }

  if (!isValidCalendarDate(input.localDate)) {
    return { ok: false, error: "Select a valid date." };
  }

  const localDate = input.localDate as CalendarDate;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const today = getToday(profile?.timezone);
  if (input.done && isFutureDate(localDate, today)) {
    return {
      ok: false,
      error: "Future dates are locked. You can only tick habits up to today.",
    };
  }

  // Upsert on the DB unique constraint (habit_id, local_date) so repeated/concurrent clicks never duplicate rows.
  // Restoring deleted_at = null matches docs/plan.txt Phase 3.
  const { data, error } = await supabase
    .from("habit_logs")
    .upsert(
      {
        user_id: user.id,
        habit_id: input.habitId,
        local_date: localDate,
        done: input.done,
        deleted_at: null,
      },
      { onConflict: "habit_id,local_date" },
    )
    .select("done,completed_at")
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapHabitLogDbError(error.message)
        : "Could not update this habit right now.",
    };
  }

  await syncLinkedGoals(supabase, user.id, {
    kind: "habit",
    habitId: input.habitId,
  });

  revalidatePath("/habits");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return {
    ok: true,
    done: Boolean(data.done),
    completedAt: data.completed_at ?? null,
  };
}
