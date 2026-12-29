import { revalidatePath } from "next/cache";
import type { createClient } from "@/lib/data/supabase/server";
import { addDays, parseCalendarDate } from "@/lib/dates";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

export type GoalSyncTrigger =
  | { kind: "savings"; savingsId?: string | null }
  | { kind: "money" }
  | { kind: "weight"; weight: number }
  | { kind: "workout" }
  | { kind: "habit"; habitId: string }
  | { kind: "task"; todoId: string };

export interface GoalSyncUpdate {
  goalId: string;
  title: string;
  currentValue: number;
  targetValue: number;
  percentage: number;
}

interface ActiveGoalRow {
  id: string;
  title: string;
  category: string | null;
  current_value: number | string;
  target_value: number | string;
  unit: string | null;
}

const WEIGHT_TITLE_RE = /\b(weight|bulk|cut|lean|kg|lbs?|pound|mass|gain|lose)\b/i;
const WORKOUT_TITLE_RE = /\b(workout|workouts|gym|run|exercise|fitness|train|training|sessions?)\b/i;
const SAVINGS_TITLE_RE = /\b(save|saving|savings|jar|fund|emergency|corpus|deposit)\b/i;
const NET_BALANCE_TITLE_RE = /\b(balance|income|net|revenue|profit|earn|earnings|money)\b/i;

function computePercentage(current: number, target: number): number {
  return Math.max(0, Math.min(100, Math.round((current / Math.max(1, target)) * 100)));
}

async function applyGoalValueUpdate(
  supabase: ServerSupabase,
  userId: string,
  goal: ActiveGoalRow,
  rawNext: number,
): Promise<GoalSyncUpdate | null> {
  const prevValue = Number(goal.current_value ?? 0);
  const targetValue = Math.max(1, Number(goal.target_value ?? 1));
  const nextValue = Math.max(0, Math.round(rawNext * 100) / 100);
  if (!Number.isFinite(nextValue) || Math.abs(nextValue - prevValue) < 0.001) {
    return null;
  }

  // DB triggers automatically write `goal_progress_logs` and stamp `completion_date` at 100%.
  const { error } = await supabase
    .from("goals")
    .update({ current_value: nextValue })
    .eq("id", goal.id)
    .eq("user_id", userId)
    .is("deleted_at", null);

  if (error) return null;

  return {
    goalId: goal.id,
    title: goal.title,
    currentValue: nextValue,
    targetValue,
    percentage: computePercentage(nextValue, targetValue),
  };
}

/**
 * Formats a concise toast string when one or more linked goals auto-update.
 */
export function formatGoalSyncToast(updates: ReadonlyArray<GoalSyncUpdate>): string | null {
  if (updates.length === 0) return null;
  const first = updates[0];
  if (!first) return null;
  if (updates.length === 1) {
    return `Goal updated: "${first.title}" is now ${first.percentage}%`;
  }
  return `Updated ${updates.length} goals — "${first.title}" is now ${first.percentage}%`;
}

/**
 * Pure helper classifying whether an active goal tracks weight.
 */
export function isWeightGoal(goal: { title: string; unit: string | null; category: string | null }): boolean {
  const unit = (goal.unit ?? "").trim().toLowerCase();
  if (unit === "kg" || unit === "kgs" || unit === "lb" || unit === "lbs") return true;
  return WEIGHT_TITLE_RE.test(goal.title);
}

/**
 * Pure helper classifying whether an active goal tracks workouts.
 */
export function isWorkoutGoal(goal: { title: string; category: string | null; unit: string | null }): boolean {
  const cat = (goal.category ?? "").trim().toLowerCase();
  const unit = (goal.unit ?? "").trim().toLowerCase();
  if (cat === "fitness" && unit.includes("workout")) return true;
  return (cat === "health" || cat === "fitness" || cat === "") && WORKOUT_TITLE_RE.test(goal.title);
}

/**
 * Unified automatic cross-page goal synchronization.
 * Recalculates exact authoritative values from Postgres views/tables — never invents schema objects.
 */
export async function syncLinkedGoals(
  supabase: ServerSupabase,
  userId: string,
  trigger: GoalSyncTrigger,
): Promise<GoalSyncUpdate[]> {
  const updates: GoalSyncUpdate[] = [];

  try {
    const { data: goalsData } = await supabase
      .from("goals")
      .select("id,title,category,current_value,target_value,unit")
      .eq("user_id", userId)
      .eq("status", "active")
      .is("deleted_at", null)
      .order("created_at", { ascending: true });

    const activeGoals = (goalsData as unknown as ActiveGoalRow[] | null) ?? [];
    if (activeGoals.length === 0) return [];

    if (trigger.kind === "savings") {
      const [{ data: progRows }, { data: prof }] = await Promise.all([
        supabase
          .from("savings_progress")
          .select("id,saved")
          .eq("user_id", userId),
        supabase
          .from("profiles")
          .select("custom_colours")
          .eq("user_id", userId)
          .maybeSingle(),
      ]);

      const savedByJar = new Map<string, number>();
      let totalSaved = 0;
      for (const r of (progRows as unknown as Array<{ id: string; saved: number | string }>) ?? []) {
        const val = Number(r.saved ?? 0);
        savedByJar.set(r.id, val);
        totalSaved += val;
      }

      const customColours =
        prof?.custom_colours &&
        typeof prof.custom_colours === "object" &&
        !Array.isArray(prof.custom_colours)
          ? (prof.custom_colours as Record<string, unknown>)
          : {};
      const links =
        customColours.savings_goal_links &&
        typeof customColours.savings_goal_links === "object" &&
        !Array.isArray(customColours.savings_goal_links)
          ? (customColours.savings_goal_links as Record<string, unknown>)
          : {};

      const explicitGoalId =
        trigger.savingsId && typeof links[trigger.savingsId] === "string"
          ? (links[trigger.savingsId] as string)
          : null;

      if (explicitGoalId && trigger.savingsId) {
        const goal = activeGoals.find((g) => g.id === explicitGoalId);
        const jarSaved = savedByJar.get(trigger.savingsId);
        if (goal && jarSaved !== undefined) {
          const upd = await applyGoalValueUpdate(supabase, userId, goal, jarSaved);
          if (upd) updates.push(upd);
        }
      } else {
        // Fallback: update active finance/savings goal matched by category or title keywords.
        const candidate = activeGoals.find((g) => {
          const cat = (g.category ?? "").trim().toLowerCase();
          return cat === "savings" || cat === "finance" || SAVINGS_TITLE_RE.test(g.title);
        });
        if (candidate) {
          const upd = await applyGoalValueUpdate(supabase, userId, candidate, totalSaved);
          if (upd) updates.push(upd);
        }
      }
    } else if (trigger.kind === "money") {
      const { data: balRows } = await supabase
        .from("money_balance")
        .select("currency,balance")
        .eq("user_id", userId);
      const { data: prof } = await supabase
        .from("profiles")
        .select("currency")
        .eq("user_id", userId)
        .maybeSingle();

      const defaultCurrency = (prof?.currency ?? "INR").trim().toUpperCase();
      const row = ((balRows as unknown as Array<{ currency: string; balance: number | string }>) ?? []).find(
        (b) => b.currency.trim().toUpperCase() === defaultCurrency,
      );
      if (row) {
        const netBalance = Math.max(0, Number(row.balance ?? 0));
        const candidate = activeGoals.find(
          (g) =>
            !SAVINGS_TITLE_RE.test(g.title) &&
            ((g.category ?? "").trim().toLowerCase() === "finance" ||
              NET_BALANCE_TITLE_RE.test(g.title)),
        );
        if (candidate) {
          const upd = await applyGoalValueUpdate(supabase, userId, candidate, netBalance);
          if (upd) updates.push(upd);
        }
      }
    } else if (trigger.kind === "weight") {
      for (const goal of activeGoals) {
        if (!isWeightGoal(goal)) continue;
        const upd = await applyGoalValueUpdate(supabase, userId, goal, trigger.weight);
        if (upd) updates.push(upd);
      }
    } else if (trigger.kind === "workout") {
      const workoutGoals = activeGoals.filter((g) => isWorkoutGoal(g));
      if (workoutGoals.length > 0) {
        const { count: totalWorkouts } = await supabase
          .from("workouts")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("deleted_at", null);

        const { data: rpcToday } = await supabase.rpc("my_today");
        const todayStr = typeof rpcToday === "string" ? rpcToday : null;

        let weeklyWorkouts = totalWorkouts ?? 0;
        const parsedToday = parseCalendarDate(todayStr);
        const weekStart = parsedToday ? addDays(parsedToday, -6) : null;
        if (parsedToday && weekStart) {
          const { count } = await supabase
            .from("workouts")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)
            .is("deleted_at", null)
            .gte("local_date", weekStart)
            .lte("local_date", parsedToday);
          weeklyWorkouts = count ?? weeklyWorkouts;
        }

        for (const goal of workoutGoals) {
          const isWeekly = /\bweek|weekly\b/i.test(goal.title);
          const upd = await applyGoalValueUpdate(
            supabase,
            userId,
            goal,
            isWeekly ? weeklyWorkouts : (totalWorkouts ?? 0),
          );
          if (upd) updates.push(upd);
        }
      }
    } else if (trigger.kind === "habit") {
      const { data: habitRow } = await supabase
        .from("habits")
        .select("goal_id")
        .eq("id", trigger.habitId)
        .eq("user_id", userId)
        .maybeSingle();

      const goalId = habitRow?.goal_id;
      if (goalId) {
        const goal = activeGoals.find((g) => g.id === goalId);
        if (goal) {
          const { data: linkedHabits } = await supabase
            .from("habits")
            .select("id")
            .eq("user_id", userId)
            .eq("goal_id", goalId)
            .is("deleted_at", null);
          const ids = (linkedHabits ?? []).map((h) => h.id);
          if (ids.length > 0) {
            const { count } = await supabase
              .from("habit_logs")
              .select("id", { count: "exact", head: true })
              .eq("user_id", userId)
              .eq("done", true)
              .is("deleted_at", null)
              .in("habit_id", ids);
            const upd = await applyGoalValueUpdate(supabase, userId, goal, count ?? 0);
            if (upd) updates.push(upd);
          }
        }
      }
    } else if (trigger.kind === "task") {
      const { data: todoRow } = await supabase
        .from("todos")
        .select("goal_id")
        .eq("id", trigger.todoId)
        .eq("user_id", userId)
        .maybeSingle();

      const goalId = todoRow?.goal_id;
      if (goalId) {
        const goal = activeGoals.find((g) => g.id === goalId);
        if (goal) {
          const { count } = await supabase
            .from("todos")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("goal_id", goalId)
            .eq("status", "done")
            .is("deleted_at", null);
          const upd = await applyGoalValueUpdate(supabase, userId, goal, count ?? 0);
          if (upd) updates.push(upd);
        }
      }
    }

    if (updates.length > 0) {
      revalidatePath("/goals");
      revalidatePath("/dashboard");
    }
  } catch {
    // Goal auto-sync is a non-blocking enhancement; never break the primary user write.
  }

  return updates;
}
