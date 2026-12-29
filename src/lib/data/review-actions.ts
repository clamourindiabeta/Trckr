"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import {
  mapReviewDbError,
  normalizeMonthStart,
  validateMonthlyResetInput,
} from "@/lib/validations/review";
import {
  REVIEW_SELECT_COLUMNS,
  type MonthlyResetFormInput,
  type ReviewRecord,
} from "@/types/review";

export type ReviewActionResult =
  | { ok: true; review: ReviewRecord }
  | { ok: false; error: string };

/**
 * Saves or completes a monthly reset in `public.reviews` using the exact unique
 * constraint `(user_id, period_type, period_start)` from docs/schema.sql.
 */
export async function saveMonthlyResetAction(
  input: MonthlyResetFormInput,
  options: { complete?: boolean } = {},
): Promise<ReviewActionResult> {
  const { error: validationError, normalized } = validateMonthlyResetInput(input);
  if (validationError || !normalized) {
    return { ok: false, error: validationError ?? "Invalid monthly reset input." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("reviews")
    .select("completed_at")
    .eq("user_id", user.id)
    .eq("period_type", "month")
    .eq("period_start", normalized.period_start)
    .maybeSingle();

  const completedAt = options.complete
    ? existing?.completed_at ?? new Date().toISOString()
    : existing?.completed_at ?? null;

  const { data, error } = await supabase
    .from("reviews")
    .upsert(
      {
        user_id: user.id,
        period_type: "month",
        period_start: normalized.period_start,
        went_well: normalized.went_well,
        difficult: normalized.difficult,
        next_changes: normalized.next_changes,
        notes: normalized.notes,
        completed_at: completedAt,
        deleted_at: null,
      },
      { onConflict: "user_id,period_type,period_start" },
    )
    .select(REVIEW_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapReviewDbError(error.message)
        : "Could not save this monthly reset.",
    };
  }

  revalidatePath("/monthly-reset");
  revalidatePath("/reviews");
  return { ok: true, review: data as unknown as ReviewRecord };
}

export async function reopenMonthlyResetAction(
  periodStart: string,
): Promise<ReviewActionResult> {
  const normalizedMonth = normalizeMonthStart(periodStart);
  if (!normalizedMonth) {
    return { ok: false, error: "Invalid month selected." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("reviews")
    .update({ completed_at: null })
    .eq("user_id", user.id)
    .eq("period_type", "month")
    .eq("period_start", normalizedMonth)
    .is("deleted_at", null)
    .select(REVIEW_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapReviewDbError(error.message) : "Reset record not found.",
    };
  }

  revalidatePath("/monthly-reset");
  revalidatePath("/reviews");
  return { ok: true, review: data as unknown as ReviewRecord };
}
