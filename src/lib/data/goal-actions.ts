"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import { getToday } from "@/lib/dates";
import {
  mapGoalDbError,
  validateGoalInput,
  validateMilestoneInput,
  type GoalFieldErrors,
} from "@/lib/validations/goal";
import { isValidUuid } from "@/lib/validations/habit";
import {
  GOAL_MILESTONE_SELECT_COLUMNS,
  GOAL_SELECT_COLUMNS,
  type Goal,
  type GoalFormInput,
  type GoalMilestone,
} from "@/types/goal";

export type GoalActionResult =
  | { ok: true; goal: Goal }
  | { ok: false; error: string; fieldErrors?: GoalFieldErrors };

export type MilestoneActionResult =
  | { ok: true; milestone: GoalMilestone }
  | { ok: false; error: string };

function normalizeGoalRow(raw: unknown): Goal {
  const row = raw as Goal;
  return {
    ...row,
    target_value: Number(row.target_value),
    current_value: Number(row.current_value),
  };
}

export async function createGoalAction(
  input: GoalFormInput,
): Promise<GoalActionResult> {
  const { errors, normalized } = validateGoalInput(input);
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

  // DB triggers `rules` (completion_date) and `history` (goal_progress_logs) run automatically.
  const { data, error } = await supabase
    .from("goals")
    .insert({
      user_id: user.id,
      title: normalized.title,
      description: normalized.description,
      category: normalized.category,
      start_date: normalized.start_date,
      target_date: normalized.target_date,
      target_value: normalized.target_value,
      current_value: normalized.current_value,
      unit: normalized.unit,
      priority: normalized.priority,
      status: normalized.status,
    })
    .select(GOAL_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapGoalDbError(error.message) : "Could not create this goal.",
    };
  }

  revalidatePath("/goals");
  revalidatePath("/dashboard");
  return { ok: true, goal: normalizeGoalRow(data) };
}

export async function updateGoalAction(
  goalId: string,
  input: GoalFormInput,
): Promise<GoalActionResult> {
  if (!isValidUuid(goalId)) {
    return { ok: false, error: "This goal could not be found." };
  }

  const { errors, normalized } = validateGoalInput(input);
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
    .from("goals")
    .update({
      title: normalized.title,
      description: normalized.description,
      category: normalized.category,
      start_date: normalized.start_date,
      target_date: normalized.target_date,
      target_value: normalized.target_value,
      current_value: normalized.current_value,
      unit: normalized.unit,
      priority: normalized.priority,
      status: normalized.status,
    })
    .eq("id", goalId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(GOAL_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: mapGoalDbError(error.message) };
  }
  if (!data) {
    return {
      ok: false,
      error: "This goal no longer exists or you do not have access to edit it.",
    };
  }

  revalidatePath("/goals");
  revalidatePath("/dashboard");
  return { ok: true, goal: normalizeGoalRow(data) };
}

export async function updateGoalValueAction(
  goalId: string,
  currentValue: number,
): Promise<GoalActionResult> {
  if (!isValidUuid(goalId)) {
    return { ok: false, error: "This goal could not be found." };
  }
  if (!Number.isFinite(currentValue) || currentValue < 0) {
    return { ok: false, error: "Progress value must be 0 or greater." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("goals")
    .update({ current_value: currentValue })
    .eq("id", goalId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(GOAL_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapGoalDbError(error.message) : "Could not update goal progress.",
    };
  }

  revalidatePath("/goals");
  revalidatePath("/dashboard");
  return { ok: true, goal: normalizeGoalRow(data) };
}

export async function deleteGoalAction(
  goalId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(goalId)) {
    return { ok: false, error: "This goal could not be found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Soft delete preserves goal history and enables Undo.
  const { error } = await supabase
    .from("goals")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", goalId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapGoalDbError(error.message) };
  }

  revalidatePath("/goals");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function restoreGoalAction(
  goalId: string,
): Promise<GoalActionResult> {
  if (!isValidUuid(goalId)) {
    return { ok: false, error: "This goal could not be found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("goals")
    .update({ deleted_at: null })
    .eq("id", goalId)
    .eq("user_id", user.id)
    .select(GOAL_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapGoalDbError(error.message) : "Could not restore this goal.",
    };
  }

  revalidatePath("/goals");
  revalidatePath("/dashboard");
  return { ok: true, goal: normalizeGoalRow(data) };
}

export async function createMilestoneAction(input: {
  goalId: string;
  title: string;
  target_date: string;
}): Promise<MilestoneActionResult> {
  if (!isValidUuid(input.goalId)) {
    return { ok: false, error: "This goal could not be found." };
  }
  const { error: validationError, normalized } = validateMilestoneInput(input);
  if (validationError || !normalized) {
    return { ok: false, error: validationError ?? "Invalid milestone." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("goal_milestones")
    .insert({
      user_id: user.id,
      goal_id: input.goalId,
      title: normalized.title,
      target_date: normalized.target_date,
    })
    .select(GOAL_MILESTONE_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapGoalDbError(error.message) : "Could not add milestone.",
    };
  }

  revalidatePath("/goals");
  return { ok: true, milestone: data as unknown as GoalMilestone };
}

export async function toggleMilestoneAction(
  milestoneId: string,
  done: boolean,
): Promise<MilestoneActionResult> {
  if (!isValidUuid(milestoneId)) {
    return { ok: false, error: "Milestone not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("goal_milestones")
    .update({ done })
    .eq("id", milestoneId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(GOAL_MILESTONE_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapGoalDbError(error.message) : "Could not update milestone.",
    };
  }

  revalidatePath("/goals");
  return { ok: true, milestone: data as unknown as GoalMilestone };
}

export async function deleteMilestoneAction(
  milestoneId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(milestoneId)) {
    return { ok: false, error: "Milestone not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("goal_milestones")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", milestoneId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapGoalDbError(error.message) };
  }

  revalidatePath("/goals");
  return { ok: true };
}

export async function createStarterGoalsAction(): Promise<
  { ok: true; count: number } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: rpcToday } = await supabase.rpc("my_today");
  const startDate =
    typeof rpcToday === "string" ? rpcToday : getToday("UTC");
  const targetYear = startDate.slice(0, 4);
  const targetDate = `${targetYear}-12-31`;

  const starters = [
    {
      user_id: user.id,
      title: "Emergency Fund",
      description: "Build a calm financial cushion automatically from your savings jar.",
      category: "finance",
      start_date: startDate,
      target_date: targetDate,
      target_value: 50000,
      current_value: 0,
      unit: "INR",
      priority: "high",
      status: "active",
    },
    {
      user_id: user.id,
      title: "Weekly Workouts",
      description: "Stay consistent with movement — synced automatically from Health.",
      category: "health",
      start_date: startDate,
      target_date: targetDate,
      target_value: 100,
      current_value: 0,
      unit: "workouts",
      priority: "normal",
      status: "active",
    },
    {
      user_id: user.id,
      title: "Read 12 Books",
      description: "One thoughtful book every month.",
      category: "learning",
      start_date: startDate,
      target_date: targetDate,
      target_value: 12,
      current_value: 0,
      unit: "books",
      priority: "normal",
      status: "active",
    },
  ];

  const { error } = await supabase.from("goals").insert(starters);
  if (error) {
    return { ok: false, error: mapGoalDbError(error.message) };
  }

  revalidatePath("/goals");
  revalidatePath("/dashboard");
  return { ok: true, count: starters.length };
}
