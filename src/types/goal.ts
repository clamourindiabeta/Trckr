import type { CalendarDate } from "@/types/date";
import type { PriorityLevel } from "@/lib/priority";

export type GoalStatus = "active" | "completed" | "archived";
export type GoalHealth = "done" | "on_track" | "behind";

/** Exact columns of `public.goals` from docs/schema.sql. */
export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string | null;
  start_date: CalendarDate | null;
  target_date: CalendarDate | null;
  target_value: number;
  current_value: number;
  unit: string | null;
  priority: PriorityLevel;
  status: GoalStatus;
  completion_date: CalendarDate | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Exact columns of `public.goal_milestones`. */
export interface GoalMilestone {
  id: string;
  user_id: string;
  goal_id: string;
  title: string;
  target_date: CalendarDate | null;
  done: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Exact columns of `public.goal_progress_logs` (written automatically by DB trigger). */
export interface GoalProgressLog {
  id: string;
  user_id: string;
  goal_id: string;
  value: number;
  logged_at: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Derived fields matching `public.goal_progress` view (docs/schema.sql). */
export interface GoalProgressMetrics {
  percentage: number;
  expected: number;
  health: GoalHealth;
}

export interface GoalLinkedItem {
  id: string;
  title: string;
  kind: "habit" | "todo";
  meta: string;
}

export interface GoalWithDetails {
  goal: Goal;
  progress: GoalProgressMetrics;
  milestones: GoalMilestone[];
  logs: GoalProgressLog[];
  linkedHabits: GoalLinkedItem[];
  linkedTasks: GoalLinkedItem[];
}

export interface GoalsSummary {
  total: number;
  active: number;
  completed: number;
  archived: number;
  onTrack: number;
  behind: number;
  averagePercentage: number;
}

export interface GoalFormInput {
  title: string;
  description: string;
  category: string;
  start_date: string;
  target_date: string;
  target_value: string;
  current_value: string;
  unit: string;
  priority: string;
  status: string;
}

export interface NormalizedGoalWrite {
  title: string;
  description: string | null;
  category: string | null;
  start_date: CalendarDate | null;
  target_date: CalendarDate | null;
  target_value: number;
  current_value: number;
  unit: string | null;
  priority: PriorityLevel;
  status: GoalStatus;
}

export const GOAL_SELECT_COLUMNS = [
  "id",
  "user_id",
  "title",
  "description",
  "category",
  "start_date",
  "target_date",
  "target_value",
  "current_value",
  "unit",
  "priority",
  "status",
  "completion_date",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");

export const GOAL_MILESTONE_SELECT_COLUMNS = [
  "id",
  "user_id",
  "goal_id",
  "title",
  "target_date",
  "done",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");

export const GOAL_PROGRESS_LOG_SELECT_COLUMNS = [
  "id",
  "user_id",
  "goal_id",
  "value",
  "logged_at",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
