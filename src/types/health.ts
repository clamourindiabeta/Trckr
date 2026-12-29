import type { CalendarDate } from "@/types/date";

export type WaterUnit = "glass" | "ml";

/** Exact columns of `public.health_logs` from docs/schema.sql. */
export interface HealthLog {
  id: string;
  user_id: string;
  local_date: CalendarDate;
  water_value: number | null;
  water_unit: WaterUnit;
  sleep_hours: number | null;
  steps: number | null;
  meal_notes: string | null;
  weight: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Exact columns of `public.workouts` from docs/schema.sql. */
export interface WorkoutLog {
  id: string;
  user_id: string;
  local_date: CalendarDate;
  workout_type: string;
  duration_minutes: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Profile targets from `public.profiles`. */
export interface HealthTargets {
  water_target: number;
  steps_target: number;
  sleep_target: number | null;
}

export interface HealthLogFormInput {
  local_date: string;
  water_value: string;
  water_unit: string;
  sleep_hours: string;
  steps: string;
  meal_notes: string;
  weight: string;
}

export interface HealthAverages {
  avgWaterGlasses: number | null;
  waterDaysLogged: number;
  avgSleepHours: number | null;
  sleepDaysLogged: number;
  avgSteps: number | null;
  stepsDaysLogged: number;
  totalWorkoutMinutes: number;
  workoutCount: number;
}

export interface HealthLinkedHabit {
  id: string;
  name: string;
  category: string | null;
  schedule_type: string;
}

export interface HealthLinkedGoal {
  id: string;
  title: string;
  category: string | null;
  percentage: number;
}

import type { BodyStatsProfile } from "@/lib/health/nutrition-planner";

export interface HealthPageData {
  today: CalendarDate;
  selectedDate: CalendarDate;
  targets: HealthTargets;
  log: HealthLog | null;
  workouts: WorkoutLog[];
  recentWorkouts: WorkoutLog[];
  recentLogs: HealthLog[];
  recentDays: CalendarDate[];
  averages: HealthAverages;
  healthHabits: HealthLinkedHabit[];
  healthGoals: HealthLinkedGoal[];
  bodyStats?: BodyStatsProfile;
  errors: string[];
}

export const HEALTH_LOG_SELECT_COLUMNS = [
  "id",
  "user_id",
  "local_date",
  "water_value",
  "water_unit",
  "sleep_hours",
  "steps",
  "meal_notes",
  "weight",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");

export const WORKOUT_SELECT_COLUMNS = [
  "id",
  "user_id",
  "local_date",
  "workout_type",
  "duration_minutes",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
