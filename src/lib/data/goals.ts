import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import { getToday } from "@/lib/dates";
import {
  calculateGoalsSummary,
  computeGoalProgress,
  mapGoalDbError,
} from "@/lib/validations/goal";
import type { CalendarDate } from "@/types/date";
import {
  GOAL_MILESTONE_SELECT_COLUMNS,
  GOAL_PROGRESS_LOG_SELECT_COLUMNS,
  GOAL_SELECT_COLUMNS,
  type Goal,
  type GoalHealth,
  type GoalLinkedItem,
  type GoalMilestone,
  type GoalProgressLog,
  type GoalProgressMetrics,
  type GoalsSummary,
  type GoalWithDetails,
} from "@/types/goal";

export type GoalsLoadResult =
  | {
      ok: true;
      today: CalendarDate;
      items: GoalWithDetails[];
      summary: GoalsSummary;
      errors: string[];
    }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

interface GoalProgressViewRow {
  id: string;
  percentage: number | string;
  expected: number | string;
  health: GoalHealth;
}

export async function getGoalsPageData(): Promise<GoalsLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const timeZone = profile.timezone || "UTC";
  const today = getToday(timeZone);
  const supabase = await createClient();
  const errors: string[] = [];

  const [goalsRes, progressRes, milestonesRes, logsRes, habitsRes, todosRes] =
    await Promise.all([
      supabase
        .from("goals")
        .select(GOAL_SELECT_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("goal_progress")
        .select("id,percentage,expected,health")
        .eq("user_id", userId),
      supabase
        .from("goal_milestones")
        .select(GOAL_MILESTONE_SELECT_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("target_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true }),
      supabase
        .from("goal_progress_logs")
        .select(GOAL_PROGRESS_LOG_SELECT_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("logged_at", { ascending: false })
        .limit(500),
      supabase
        .from("habits")
        .select("id,name,goal_id,schedule_type")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .not("goal_id", "is", null),
      supabase
        .from("todos")
        .select("id,title,goal_id,status,due_date")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .not("goal_id", "is", null),
    ]);

  if (goalsRes.error) {
    return {
      ok: false,
      reason: "error",
      error: mapGoalDbError(goalsRes.error.message),
    };
  }

  const goals = ((goalsRes.data as unknown as Goal[]) ?? []).map((g) => ({
    ...g,
    target_value: Number(g.target_value),
    current_value: Number(g.current_value),
  }));

  const progressMap = new Map<string, GoalProgressMetrics>();
  if (!progressRes.error && progressRes.data) {
    for (const row of progressRes.data as unknown as GoalProgressViewRow[]) {
      progressMap.set(row.id, {
        percentage: Number(row.percentage),
        expected: Number(row.expected),
        health: row.health,
      });
    }
  } else if (progressRes.error) {
    errors.push("Calculated goal progress locally because the progress view could not be loaded.");
  }

  const milestonesByGoal = new Map<string, GoalMilestone[]>();
  if (!milestonesRes.error && milestonesRes.data) {
    for (const m of milestonesRes.data as unknown as GoalMilestone[]) {
      const list = milestonesByGoal.get(m.goal_id) ?? [];
      list.push(m);
      milestonesByGoal.set(m.goal_id, list);
    }
  }

  const logsByGoal = new Map<string, GoalProgressLog[]>();
  if (!logsRes.error && logsRes.data) {
    for (const log of logsRes.data as unknown as GoalProgressLog[]) {
      const list = logsByGoal.get(log.goal_id) ?? [];
      if (list.length < 20) {
        list.push({ ...log, value: Number(log.value) });
      }
      logsByGoal.set(log.goal_id, list);
    }
  }

  const habitsByGoal = new Map<string, GoalLinkedItem[]>();
  if (!habitsRes.error && habitsRes.data) {
    for (const h of habitsRes.data as unknown as Array<{
      id: string;
      name: string;
      goal_id: string;
      schedule_type: string;
    }>) {
      const list = habitsByGoal.get(h.goal_id) ?? [];
      list.push({
        id: h.id,
        title: h.name,
        kind: "habit",
        meta: h.schedule_type,
      });
      habitsByGoal.set(h.goal_id, list);
    }
  }

  const tasksByGoal = new Map<string, GoalLinkedItem[]>();
  if (!todosRes.error && todosRes.data) {
    for (const t of todosRes.data as unknown as Array<{
      id: string;
      title: string;
      goal_id: string;
      status: string;
      due_date: string;
    }>) {
      const list = tasksByGoal.get(t.goal_id) ?? [];
      list.push({
        id: t.id,
        title: t.title,
        kind: "todo",
        meta: t.status === "done" ? "Done" : t.due_date,
      });
      tasksByGoal.set(t.goal_id, list);
    }
  }

  const items: GoalWithDetails[] = goals.map((goal) => ({
    goal,
    progress:
      progressMap.get(goal.id) ??
      computeGoalProgress({
        current_value: goal.current_value,
        target_value: goal.target_value,
        status: goal.status,
        start_date: goal.start_date,
        target_date: goal.target_date,
        today,
      }),
    milestones: milestonesByGoal.get(goal.id) ?? [],
    logs: logsByGoal.get(goal.id) ?? [],
    linkedHabits: habitsByGoal.get(goal.id) ?? [],
    linkedTasks: tasksByGoal.get(goal.id) ?? [],
  }));

  return {
    ok: true,
    today,
    items,
    summary: calculateGoalsSummary(items),
    errors,
  };
}

export async function listActiveGoalOptions(): Promise<
  Array<{ id: string; title: string }>
> {
  const { userId } = await getCurrentProfile();
  if (!userId) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("goals")
    .select("id,title")
    .eq("user_id", userId)
    .eq("status", "active")
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  if (error || !data) return [];
  return (data as unknown as Array<{ id: string; title: string }>).map((g) => ({
    id: g.id,
    title: g.title,
  }));
}
