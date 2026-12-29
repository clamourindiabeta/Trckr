import { parseNullableNumber } from "@/lib/data/dashboard-stats";
import {
  addDays,
  eachDayInRange,
  getMonthRangeForDate,
  getWeekRange,
  getYearRange,
  isOverdue,
  toCalendarDateParts,
} from "@/lib/dates";
import { isHabitDueOnDate } from "@/lib/habits/schedule";
import type { CalendarDate, DateRange, WeekStart } from "@/types/date";
import type { Habit } from "@/types/habit";
import type { HabitPauseRecord, HabitScheduleRecord } from "@/types/habit-log";
import type {
  DailyScorePoint,
  HabitConsistencyRow,
  MonthBucketPoint,
  ProgressPeriod,
  ProgressTaskSummary,
} from "@/types/progress";
import type { Todo } from "@/types/task";

export const PROGRESS_PERIODS: ReadonlyArray<ProgressPeriod> = [
  "week",
  "month",
  "year",
];

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isProgressPeriod(value: unknown): value is ProgressPeriod {
  return (
    typeof value === "string" &&
    (PROGRESS_PERIODS as ReadonlyArray<string>).includes(value)
  );
}

export function getProgressRange(
  anchorDate: CalendarDate,
  period: ProgressPeriod,
  weekStart: WeekStart = 1,
): DateRange {
  if (period === "week") {
    return (
      getWeekRange(anchorDate, weekStart) ?? { start: anchorDate, end: anchorDate }
    );
  }
  if (period === "month") {
    return (
      getMonthRangeForDate(anchorDate) ?? { start: anchorDate, end: anchorDate }
    );
  }
  const parts = toCalendarDateParts(anchorDate);
  const year = parts?.year ?? 2026;
  return getYearRange(year) ?? { start: anchorDate, end: anchorDate };
}

export function stepProgressAnchor(
  anchorDate: CalendarDate,
  period: ProgressPeriod,
  direction: -1 | 1,
): CalendarDate {
  if (period === "week") {
    return addDays(anchorDate, direction * 7) ?? anchorDate;
  }
  const parts = toCalendarDateParts(anchorDate);
  if (!parts) return anchorDate;

  if (period === "year") {
    const nextYear = parts.year + direction;
    const mm = String(parts.month).padStart(2, "0");
    return `${nextYear}-${mm}-01` as CalendarDate;
  }

  let nextMonth = parts.month + direction;
  let nextYear = parts.year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  } else if (nextMonth < 1) {
    nextMonth = 12;
    nextYear -= 1;
  }
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-01` as CalendarDate;
}

export function parseDailyScoreRows(
  rows: ReadonlyArray<Record<string, unknown>> | null | undefined,
): DailyScorePoint[] {
  if (!rows) return [];
  return rows
    .map((row): DailyScorePoint | null => {
      const localDate = typeof row.local_date === "string" ? row.local_date : null;
      if (!localDate) return null;
      const planned = Math.max(0, Math.trunc(parseNullableNumber(row.planned) ?? 0));
      const done = Math.max(0, Math.trunc(parseNullableNumber(row.done) ?? 0));
      const rawPct = parseNullableNumber(row.percentage);
      return {
        localDate: localDate as CalendarDate,
        planned,
        done,
        // Preserve null for empty days (never treat planned = 0 as 0%).
        percentage: planned === 0 ? null : rawPct,
      };
    })
    .filter((item): item is DailyScorePoint => item !== null)
    .sort((a, b) => (a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0));
}

export function calculatePeriodTotals(scores: ReadonlyArray<DailyScorePoint>): {
  planned: number;
  done: number;
  averagePct: number | null;
  activeDays: number;
} {
  let planned = 0;
  let done = 0;
  let pctSum = 0;
  let activeDays = 0;

  for (const s of scores) {
    if (s.planned > 0 && s.percentage !== null) {
      planned += s.planned;
      done += s.done;
      pctSum += s.percentage;
      activeDays += 1;
    }
  }

  return {
    planned,
    done,
    averagePct: activeDays === 0 ? null : roundTwo(pctSum / activeDays),
    activeDays,
  };
}

/**
 * Exact mirror of `public.success_rate(p_from, p_to)`:
 * averages daily percentages over finished days (`localDate < today`) where `planned > 0`.
 */
export function calculateSuccessRateFromScores(
  scores: ReadonlyArray<DailyScorePoint>,
  today: CalendarDate,
): number | null {
  let sum = 0;
  let count = 0;
  for (const s of scores) {
    if (s.localDate < today && s.planned > 0 && s.percentage !== null) {
      sum += s.percentage;
      count += 1;
    }
  }
  return count === 0 ? null : roundTwo(sum / count);
}

export function calculateDeltaPoints(
  currentAveragePct: number | null,
  previousAveragePct: number | null,
): number | null {
  if (currentAveragePct === null || previousAveragePct === null) return null;
  return Math.round(currentAveragePct - previousAveragePct);
}

export function aggregateMonthlyScores(
  scores: ReadonlyArray<DailyScorePoint>,
): MonthBucketPoint[] {
  const buckets: MonthBucketPoint[] = MONTH_LABELS.map((label, idx) => ({
    month: idx + 1,
    label,
    planned: 0,
    done: 0,
    activeDays: 0,
    percentage: null,
  }));
  const pctSums = new Array<number>(12).fill(0);

  for (const s of scores) {
    const parts = toCalendarDateParts(s.localDate);
    if (!parts) continue;
    const idx = parts.month - 1;
    if (idx < 0 || idx > 11) continue;
    if (s.planned > 0 && s.percentage !== null) {
      buckets[idx].planned += s.planned;
      buckets[idx].done += s.done;
      buckets[idx].activeDays += 1;
      pctSums[idx] += s.percentage;
    }
  }

  for (let i = 0; i < 12; i += 1) {
    if (buckets[i].activeDays > 0) {
      buckets[i].percentage = roundTwo(pctSums[i] / buckets[i].activeDays);
    }
  }

  return buckets;
}

/**
 * Schedule- and pause-aware habit consistency calculation matching spec §9.7:
 * only counts days up to `today` where each habit was actually due (never unscheduled/paused days).
 */
export function calculateHabitConsistency(params: {
  habits: ReadonlyArray<Habit>;
  schedules: ReadonlyArray<HabitScheduleRecord>;
  pauses: ReadonlyArray<HabitPauseRecord>;
  completedLogs: ReadonlyArray<{ habit_id: string; local_date: CalendarDate }>;
  range: DateRange;
  today: CalendarDate;
  timeZone: string;
}): {
  rows: HabitConsistencyRow[];
  strongest: HabitConsistencyRow | null;
  weakest: HabitConsistencyRow | null;
} {
  const endCap = params.range.end > params.today ? params.today : params.range.end;
  if (params.range.start > endCap) {
    return { rows: [], strongest: null, weakest: null };
  }

  const days = eachDayInRange({ start: params.range.start, end: endCap });
  const doneSetByHabit = new Map<string, Set<CalendarDate>>();
  for (const log of params.completedLogs) {
    let set = doneSetByHabit.get(log.habit_id);
    if (!set) {
      set = new Set();
      doneSetByHabit.set(log.habit_id, set);
    }
    set.add(log.local_date);
  }

  const rows: HabitConsistencyRow[] = [];

  for (const habit of params.habits) {
    let dueDays = 0;
    let doneDays = 0;
    const doneDates = doneSetByHabit.get(habit.id);

    for (const day of days) {
      if (isHabitDueOnDate(habit, day, params.schedules, params.pauses, params.timeZone)) {
        dueDays += 1;
        if (doneDates?.has(day)) {
          doneDays += 1;
        }
      }
    }

    if (dueDays > 0) {
      rows.push({
        habitId: habit.id,
        name: habit.name,
        dueDays,
        doneDays,
        percentage: roundTwo((doneDays / dueDays) * 100),
      });
    }
  }

  rows.sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1));

  const strongest = rows.length > 0 ? rows[0] : null;
  const weakest = rows.length > 1 ? rows[rows.length - 1] : null;

  return { rows, strongest, weakest };
}

export function calculateProgressTaskSummary(
  todos: ReadonlyArray<Todo>,
  today: CalendarDate,
): ProgressTaskSummary {
  let total = 0;
  let done = 0;
  let pending = 0;
  let overdue = 0;

  for (const todo of todos) {
    if (todo.deleted_at !== null || todo.status === "cancelled") continue;
    total += 1;
    if (todo.status === "done") {
      done += 1;
    } else {
      pending += 1;
      if (isOverdue(todo.due_date, today)) {
        overdue += 1;
      }
    }
  }

  return { total, done, pending, overdue };
}

export function buildProgressSummarySentence(params: {
  period: ProgressPeriod;
  planned: number;
  done: number;
  averagePct: number | null;
  deltaPoints: number | null;
  strongestHabit: HabitConsistencyRow | null;
}): string {
  const periodLabel =
    params.period === "week"
      ? "This week"
      : params.period === "month"
        ? "This month"
        : "This year";
  const prevLabel =
    params.period === "week"
      ? "last week"
      : params.period === "month"
        ? "last month"
        : "last year";

  if (params.planned === 0 || params.averagePct === null) {
    return `${periodLabel} has nothing planned yet. Add a habit or task to start tracking progress.`;
  }

  let sentence = `${periodLabel} you completed ${params.done} of ${params.planned} items (${Math.round(params.averagePct)}%)`;

  if (params.deltaPoints !== null && params.deltaPoints !== 0) {
    const abs = Math.abs(params.deltaPoints);
    const dir = params.deltaPoints > 0 ? "higher" : "lower";
    sentence += `, ${abs} point${abs === 1 ? "" : "s"} ${dir} than ${prevLabel}`;
  } else if (params.deltaPoints === 0) {
    sentence += `, matching ${prevLabel}`;
  }

  sentence += ".";

  if (params.strongestHabit) {
    sentence += ` ${params.strongestHabit.name} was your strongest habit.`;
  }

  return sentence;
}
