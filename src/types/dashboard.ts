import type { PriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";
import type { DailyHabitItem } from "@/types/habit-log";
import type { UserProfile } from "@/types/profile";
import type { Todo } from "@/types/task";

export interface HabitStats {
  total: number;
  done: number;
  remaining: number;
  /** `null` when no habits are scheduled today (avoid misleading 0%). */
  percentage: number | null;
}

export interface TaskStats {
  dueTodayTotal: number;
  dueTodayDone: number;
  dueTodayPending: number;
  overdueCount: number;
  upcomingCount: number;
  byPriority: Readonly<Record<PriorityLevel, number>>;
}

export interface DailyScoreSnapshot {
  localDate: CalendarDate;
  planned: number;
  done: number;
  /** `null` when `planned === 0` (spec §9.3). */
  percentage: number | null;
}

export interface PointsSnapshot {
  points: number;
  level: number;
  toNext: number;
  /** 0..100 progress inside the current 500-point level. */
  levelProgressPct: number;
}

export interface StreaksSnapshot {
  currentStreak: number;
  bestStreak: number;
}

export interface HabitCardMeta {
  /** Oldest -> newest across the 7 days ending on `today` (index 6 === today). */
  last7Days: boolean[];
  /** Consecutive completed days ending today (or yesterday if today isn't done yet). */
  streakDays: number;
}

export interface DashboardData {
  today: CalendarDate;
  profile: UserProfile;
  habitsToday: DailyHabitItem[];
  habitMetaById: Readonly<Record<string, HabitCardMeta>>;
  habitStats: HabitStats;
  /** Sorted per spec §9.2: overdue -> timed -> untimed by priority -> done last. */
  tasksTodayAndOverdue: Todo[];
  upcomingTasks: Todo[];
  taskStats: TaskStats;
  todayScore: DailyScoreSnapshot | null;
  points: PointsSnapshot | null;
  streaks: StreaksSnapshot | null;
  habitsDueFallback: boolean;
  errors: string[];
}
