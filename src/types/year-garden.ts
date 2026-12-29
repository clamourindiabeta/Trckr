import type { PointsSnapshot, StreaksSnapshot } from "@/types/dashboard";
import type { CalendarDate } from "@/types/date";

/** Authoritative spec §5.1 plant stages decided solely by day score. */
export type PlantStage = "soil" | "seed" | "sprout" | "leaf" | "flower";

export interface GardenDayItem {
  id: string;
  title: string;
  done: boolean;
}

export interface GardenDayCell {
  localDate: CalendarDate;
  dayOfMonth: number;
  planned: number;
  done: number;
  percentage: number | null;
  stage: PlantStage;
  isFuture: boolean;
  habitsDoneCount: number;
  tasksDoneCount: number;
  points: number;
  habitItems: GardenDayItem[];
  taskItems: GardenDayItem[];
}

export interface GardenMonthBed {
  month: number; // 1..12
  label: string;
  fullLabel: string;
  monthStart: CalendarDate;
  days: GardenDayCell[];
  plannedItems: number;
  doneItems: number;
  activeDays: number;
  consistencyPct: number | null;
  habitsDone: number;
  tasksDone: number;
  points: number;
  flowerDays: number;
}

export interface GardenMilestone {
  id: string;
  title: string;
  detail: string;
  achieved: boolean;
  progressText: string;
}

export interface YearGardenData {
  year: number;
  currentYear: number;
  today: CalendarDate;
  totalDaysInYear: number;
  beds: GardenMonthBed[];
  totalHabitsDone: number;
  totalTasksDone: number;
  yearPoints: number;
  overallPoints: PointsSnapshot | null;
  streaks: StreaksSnapshot | null;
  yearlyConsistencyPct: number | null;
  flowerDays: number;
  bestMonth: GardenMonthBed | null;
  completedGoalsInYear: number;
  totalCompletedGoals: number;
  milestones: GardenMilestone[];
  errors: string[];
}
