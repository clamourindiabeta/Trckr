import type { PointsSnapshot, StreaksSnapshot } from "@/types/dashboard";
import type { CalendarDate, DateRange } from "@/types/date";
import type {
  HabitConsistencyRow,
  ProgressTaskSummary,
} from "@/types/progress";
import type { Todo } from "@/types/task";

export type ReviewPeriodType = "month" | "year";

/** Exact columns of `public.reviews` from docs/schema.sql. */
export interface ReviewRecord {
  id: string;
  user_id: string;
  period_type: ReviewPeriodType;
  period_start: CalendarDate;
  went_well: string | null;
  difficult: string | null;
  next_changes: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface MonthlyResetFormInput {
  period_start: string;
  went_well: string;
  difficult: string;
  next_changes: string;
  notes: string;
}

export interface MonthlyGoalSnapshot {
  id: string;
  title: string;
  status: string;
  currentValue: number;
  targetValue: number;
  unit: string | null;
  percentage: number;
  health: "done" | "on_track" | "behind";
}

export interface MonthlyHealthSummary {
  avgSleepHours: number | null;
  sleepTargetHours: number;
  sleepDaysLogged: number;
  weekendAvgSleep: number | null;
  weekdayAvgSleep: number | null;
  totalSteps: number;
  stepsTargetMonthly: number;
  stepsDaysLogged: number;
  workoutsCount: number;
  workoutsGoalMonthly: number;
  waterTargetDaysHit: number;
  waterTargetGlasses: number;
}

export interface MonthlyFinanceSummary {
  currency: string;
  income: number;
  expense: number;
  netSavings: number;
  foodSpend: number;
  foodBudget: number;
}

export interface MonthlyResetData {
  today: CalendarDate;
  /** First day of the month being reviewed (`YYYY-MM-01`). */
  monthStart: CalendarDate;
  range: DateRange;
  previousMonthStart: CalendarDate;
  nextMonthStart: CalendarDate;
  isCurrentOrFutureMonth: boolean;
  availableMonths: CalendarDate[];
  review: ReviewRecord | null;
  plannedItems: number;
  completedItems: number;
  averagePct: number | null;
  successRate: number | null;
  points: PointsSnapshot | null;
  streaks: StreaksSnapshot | null;
  habitRows: HabitConsistencyRow[];
  strongestHabit: HabitConsistencyRow | null;
  weakestHabit: HabitConsistencyRow | null;
  taskSummary: ProgressTaskSummary;
  unfinishedTasks: Todo[];
  goals: MonthlyGoalSnapshot[];
  healthSummary: MonthlyHealthSummary;
  financeSummary: MonthlyFinanceSummary;
  errors: string[];
}

export const REVIEW_SELECT_COLUMNS = [
  "id",
  "user_id",
  "period_type",
  "period_start",
  "went_well",
  "difficult",
  "next_changes",
  "notes",
  "completed_at",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
