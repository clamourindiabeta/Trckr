"use server";

import { revalidatePath } from "next/cache";
import { syncLinkedGoals } from "@/lib/data/goalSync";
import { createClient } from "@/lib/data/supabase/server";
import { isValidUuid } from "@/lib/validations/habit";
import {
  mapHealthDbError,
  validateHealthLogInput,
  validateHealthTargets,
  validateWorkoutInput,
  type HealthFieldErrors,
} from "@/lib/validations/health";
import {
  HEALTH_LOG_SELECT_COLUMNS,
  WORKOUT_SELECT_COLUMNS,
  type HealthLog,
  type HealthLogFormInput,
  type HealthTargets,
  type WorkoutLog,
} from "@/types/health";

export type HealthLogActionResult =
  | { ok: true; log: HealthLog }
  | { ok: false; error: string; fieldErrors?: HealthFieldErrors };

export type WorkoutActionResult =
  | { ok: true; workout: WorkoutLog }
  | { ok: false; error: string };

export async function saveHealthLogAction(
  input: HealthLogFormInput,
): Promise<HealthLogActionResult> {
  const { error: validationError, fieldErrors, normalized } =
    validateHealthLogInput(input);
  if (validationError || !normalized) {
    return {
      ok: false,
      error: validationError ?? "Invalid health entry.",
      fieldErrors,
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
    .from("health_logs")
    .upsert(
      {
        user_id: user.id,
        local_date: normalized.local_date,
        water_value: normalized.water_value,
        water_unit: normalized.water_unit,
        sleep_hours: normalized.sleep_hours,
        steps: normalized.steps,
        meal_notes: normalized.meal_notes,
        weight: normalized.weight,
        deleted_at: null,
      },
      { onConflict: "user_id,local_date" },
    )
    .select(HEALTH_LOG_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapHealthDbError(error.message) : "Could not save health log.",
    };
  }

  const row = data as unknown as HealthLog;
  if (normalized.weight !== null) {
    await syncLinkedGoals(supabase, user.id, {
      kind: "weight",
      weight: normalized.weight,
    });
  }
  revalidatePath("/health");
  return {
    ok: true,
    log: {
      ...row,
      water_value: row.water_value !== null ? Number(row.water_value) : null,
      sleep_hours: row.sleep_hours !== null ? Number(row.sleep_hours) : null,
      steps: row.steps !== null ? Number(row.steps) : null,
      weight: row.weight !== null ? Number(row.weight) : null,
    },
  };
}

export async function addWorkoutAction(input: {
  local_date: string;
  workout_type: string;
  duration_minutes: string;
}): Promise<WorkoutActionResult> {
  const { error: validationError, normalized } = validateWorkoutInput(input);
  if (validationError || !normalized) {
    return { ok: false, error: validationError ?? "Invalid workout entry." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("workouts")
    .insert({
      user_id: user.id,
      local_date: normalized.local_date,
      workout_type: normalized.workout_type,
      duration_minutes: normalized.duration_minutes,
    })
    .select(WORKOUT_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapHealthDbError(error.message) : "Could not add workout.",
    };
  }

  const row = data as unknown as WorkoutLog;
  await syncLinkedGoals(supabase, user.id, { kind: "workout" });
  revalidatePath("/health");
  return {
    ok: true,
    workout: { ...row, duration_minutes: Number(row.duration_minutes) },
  };
}

export async function deleteWorkoutAction(
  workoutId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(workoutId)) {
    return { ok: false, error: "Workout not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("workouts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", workoutId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapHealthDbError(error.message) };
  }

  await syncLinkedGoals(supabase, user.id, { kind: "workout" });
  revalidatePath("/health");
  return { ok: true };
}

export async function restoreWorkoutAction(
  workoutId: string,
): Promise<WorkoutActionResult> {
  if (!isValidUuid(workoutId)) {
    return { ok: false, error: "Workout not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("workouts")
    .update({ deleted_at: null })
    .eq("id", workoutId)
    .eq("user_id", user.id)
    .select(WORKOUT_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapHealthDbError(error.message) : "Could not restore workout.",
    };
  }

  const row = data as unknown as WorkoutLog;
  await syncLinkedGoals(supabase, user.id, { kind: "workout" });
  revalidatePath("/health");
  return {
    ok: true,
    workout: { ...row, duration_minutes: Number(row.duration_minutes) },
  };
}

export async function updateHealthTargetsAction(input: {
  water_target: string;
  steps_target: string;
  sleep_target: string;
}): Promise<{ ok: true; targets: HealthTargets } | { ok: false; error: string }> {
  const { error: validationError, normalized } = validateHealthTargets(input);
  if (validationError || !normalized) {
    return { ok: false, error: validationError ?? "Invalid health targets." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      water_target: normalized.water_target,
      steps_target: normalized.steps_target,
      sleep_target: normalized.sleep_target,
    })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapHealthDbError(error.message) };
  }

  revalidatePath("/health");
  return { ok: true, targets: normalized };
}

/**
 * Updates only `profiles.steps_target` so the Steps card "Set" button can
 * save the daily step goal without risking overwrites to water or sleep targets.
 */
export async function updateStepsTargetAction(
  stepsTarget: number,
): Promise<{ ok: true; steps_target: number } | { ok: false; error: string }> {
  if (!Number.isInteger(stepsTarget) || stepsTarget <= 0 || stepsTarget > 100_000) {
    return {
      ok: false,
      error: "Step goal must be a whole number between 1 and 100,000.",
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ steps_target: stepsTarget })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapHealthDbError(error.message) };
  }

  revalidatePath("/health");
  return { ok: true, steps_target: stepsTarget };
}

/**
 * Optimistic quick-tap updater for the interactive Water Glass card.
 * Always writes `water_unit = 'glass'` and `deleted_at = null` on `(user_id, local_date)`
 * while preserving any existing sleep, steps, meal notes, or weight on that day's row.
 */
export async function setWaterGlassesAction(input: {
  local_date: string;
  count: number;
}): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const count = Math.trunc(input.count);
  if (!Number.isFinite(count) || count < 0 || count > 50) {
    return { ok: false, error: "Water count must be between 0 and 50 glasses." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Use rpc('my_today') when local_date is omitted; otherwise validate YYYY-MM-DD directly.
  let targetDate = input.local_date.trim();
  if (!targetDate) {
    const { data: rpcToday } = await supabase.rpc("my_today");
    if (typeof rpcToday !== "string") {
      return { ok: false, error: "Could not determine your local date." };
    }
    targetDate = rpcToday;
  }

  const { data: existing } = await supabase
    .from("health_logs")
    .select("sleep_hours,steps,meal_notes,weight")
    .eq("user_id", user.id)
    .eq("local_date", targetDate)
    .maybeSingle();

  const { data, error } = await supabase
    .from("health_logs")
    .upsert(
      {
        user_id: user.id,
        local_date: targetDate,
        water_value: count,
        water_unit: "glass",
        sleep_hours: existing?.sleep_hours ?? null,
        steps: existing?.steps ?? null,
        meal_notes: existing?.meal_notes ?? null,
        weight: existing?.weight ?? null,
        deleted_at: null,
      },
      { onConflict: "user_id,local_date" },
    )
    .select("water_value")
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapHealthDbError(error.message) : "Could not update water count.",
    };
  }

  revalidatePath("/health");
  return { ok: true, count: Math.max(0, Math.trunc(Number(data.water_value ?? count))) };
}

/**
 * Partial safe updater for `public.health_logs` so Water (glass/ml), Sleep (arc dial),
 * Steps (+1,000/Reset), and structured Meal JSON never overwrite each other.
 */
export async function upsertHealthFieldAction(input: {
  local_date: string;
  water_value?: number | null;
  water_unit?: "glass" | "ml";
  sleep_hours?: number | null;
  steps?: number | null;
  meal_notes?: string | null;
  weight?: number | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const dateStr = input.local_date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { ok: false, error: "Select a valid date." };
  }
  if (
    input.sleep_hours !== undefined &&
    input.sleep_hours !== null &&
    (!Number.isFinite(input.sleep_hours) || input.sleep_hours < 0 || input.sleep_hours > 24)
  ) {
    return { ok: false, error: "Sleep must be between 0 and 24 hours." };
  }
  if (
    input.steps !== undefined &&
    input.steps !== null &&
    (!Number.isFinite(input.steps) || input.steps < 0 || input.steps > 250_000)
  ) {
    return { ok: false, error: "Steps must be 0 or higher." };
  }
  if (
    input.water_value !== undefined &&
    input.water_value !== null &&
    (!Number.isFinite(input.water_value) || input.water_value < 0 || input.water_value > 20_000)
  ) {
    return { ok: false, error: "Water amount must be 0 or higher." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("health_logs")
    .select("water_value,water_unit,sleep_hours,steps,meal_notes,weight")
    .eq("user_id", user.id)
    .eq("local_date", dateStr)
    .maybeSingle();

  const { error } = await supabase.from("health_logs").upsert(
    {
      user_id: user.id,
      local_date: dateStr,
      water_value:
        input.water_value !== undefined
          ? input.water_value
          : existing?.water_value ?? null,
      water_unit:
        input.water_unit !== undefined
          ? input.water_unit
          : existing?.water_unit ?? "glass",
      sleep_hours:
        input.sleep_hours !== undefined
          ? input.sleep_hours
          : existing?.sleep_hours ?? null,
      steps:
        input.steps !== undefined
          ? input.steps !== null
            ? Math.round(input.steps)
            : null
          : existing?.steps ?? null,
      meal_notes:
        input.meal_notes !== undefined
          ? input.meal_notes
          : existing?.meal_notes ?? null,
      weight:
        input.weight !== undefined ? input.weight : existing?.weight ?? null,
      deleted_at: null,
    },
    { onConflict: "user_id,local_date" },
  );

  if (error) {
    return { ok: false, error: mapHealthDbError(error.message) };
  }

  if (typeof input.weight === "number" && Number.isFinite(input.weight) && input.weight > 0) {
    await syncLinkedGoals(supabase, user.id, {
      kind: "weight",
      weight: input.weight,
    });
  }
  revalidatePath("/health");
  return { ok: true };
}

export async function saveBodyStatsAction(
  stats: import("@/lib/health/nutrition-planner").BodyStatsProfile,
): Promise<{ ok: true; stats: import("@/lib/health/nutrition-planner").BodyStatsProfile } | { ok: false; error: string }> {
  const { parseStoredBodyStats } = await import("@/lib/health/nutrition-planner");
  const normalized = parseStoredBodyStats(stats, stats.weightKg);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const baseColours =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const { error } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...baseColours,
        nutrition_body_stats: normalized,
      },
    })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapHealthDbError(error.message) };
  }

  revalidatePath("/health");
  return { ok: true, stats: normalized };
}
