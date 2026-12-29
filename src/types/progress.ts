import type { PointsSnapshot, StreaksSnapshot } from "@/types/dashboard";
import type { CalendarDate, DateRange } from "@/types/date";

export type ProgressPeriod = "week" | "month" | "year";

export interface DailyScorePoint {
  localDate: CalendarDate;
  planned: number;
  done: number;
  /** `null` when `planned === 0` (must display as empty, never 0%). */
  percentage: number | null;
}

export interface MonthBucketPoint {
  month: number; // 1..12
  label: string;
  planned: number;
  done: number;
  activeDays: number;
  percentage: number | null;
}

export interface HabitConsistencyRow {
  habitId: string;
  name: string;
  dueDays: number;
  doneDays: number;
  percentage: number | null;
}

export interface ProgressTaskSummary {
  total: number;
  done: number;
  pending: number;
  overdue: number;
}

export interface TrajectoryDayPoint {
  date: CalendarDate;
  label: string;
  habitsPct: number | null;
  healthPct: number | null;
  tasksPct: number | null;
  habitsDone: number;
  habitsPlanned: number;
  tasksDone: number;
}

export interface HolisticCategoryMetric {
  id: "habits" | "health" | "tasks" | "finances" | "content";
  label: string;
  percentage: number;
  status: string;
  color: string;
}

export interface ProgressMilestoneItem {
  id: string;
  label: string;
  done: boolean;
}

export interface ProgressInsightItem {
  id: "best-day" | "peak-habit" | "gap" | "tip";
  title: string;
  detail: string;
}

export interface ProgressHolisticAnalytics {
  momentumScore: number;
  ascentMeters: number;
  ascentPeakMeters: number;
  ascentPct: number;
  avgSleepHours: number | null;
  sleepTargetHours: number;
  weekendSleepDrop: number | null;
  totalSteps: number;
  stepsTargetDaily: number;
  daysOverStepsTarget: number;
  workoutsCount: number;
  netSavings: number;
  income: number;
  expense: number;
  currency: string;
  goalsDone: number;
  goalsTotal: number;
  contentPublished: number;
  contentTotal: number;
  visionItemsCount: number;
  trajectory: TrajectoryDayPoint[];
  categories: HolisticCategoryMetric[];
  strongestCategory: string;
  focusCategory: string;
  milestones: ProgressMilestoneItem[];
  insights: ProgressInsightItem[];
}

export interface ProgressData {
  period: ProgressPeriod;
  anchorDate: CalendarDate;
  today: CalendarDate;
  range: DateRange;
  scores: DailyScorePoint[];
  monthlyBuckets: MonthBucketPoint[];
  periodPlanned: number;
  periodDone: number;
  periodAveragePct: number | null;
  previousAveragePct: number | null;
  deltaPoints: number | null;
  successRate: number | null;
  points: PointsSnapshot | null;
  streaks: StreaksSnapshot | null;
  habitRows: HabitConsistencyRow[];
  strongestHabit: HabitConsistencyRow | null;
  weakestHabit: HabitConsistencyRow | null;
  taskSummary: ProgressTaskSummary;
  summarySentence: string;
  analytics?: ProgressHolisticAnalytics;
  errors: string[];
}
