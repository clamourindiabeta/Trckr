import { createClient } from "@/lib/data/supabase/server";
import { addDays, eachDayInRange } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";

export interface HeatmapDayCell {
  date: CalendarDate;
  weekIndex: number; // 0..51
  dayOfWeek: number; // 0..6 (Sun..Sat row order matching GitHub)
  habitsDone: number;
  tasksDone: number;
  healthLogged: boolean;
  activityCount: number;
  scorePct: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ContributionHeatmapData {
  startDate: CalendarDate;
  endDate: CalendarDate;
  weeks: HeatmapDayCell[][]; // 52 columns x 7 rows
  monthLabels: Array<{ weekIndex: number; label: string }>;
  totalActiveDays: number;
  currentStreak: number;
  longestStreak: number;
}

export interface RawDayActivityCounts {
  habitsDone: number;
  tasksDone: number;
  healthLogged: boolean;
}

export function resolveHeatLevel(
  habitsDone: number,
  tasksDone: number,
  healthLogged: boolean,
): { activityCount: number; scorePct: number; level: 0 | 1 | 2 | 3 | 4 } {
  const activityCount = habitsDone + tasksDone + (healthLogged ? 1 : 0);
  if (activityCount <= 0) {
    return { activityCount: 0, scorePct: 0, level: 0 };
  }
  const scorePct = Math.min(100, Math.round((activityCount / 6) * 100));
  if (activityCount === 1) return { activityCount, scorePct, level: 1 };
  if (activityCount <= 3) return { activityCount, scorePct, level: 2 };
  if (activityCount <= 5) return { activityCount, scorePct, level: 3 };
  return { activityCount, scorePct, level: 4 };
}

function getMonthShortLabel(dateStr: CalendarDate): string {
  const m = Number(dateStr.slice(5, 7));
  const labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return labels[Math.max(0, Math.min(11, m - 1))] ?? "";
}

/** Pure builder producing a 52-week × 7-day GitHub-style contribution grid ending on `endDate`. */
export function buildContributionHeatmap(
  endDate: CalendarDate,
  activityByDate: Readonly<Record<string, RawDayActivityCounts>>,
): ContributionHeatmapData {
  const totalDays = 52 * 7; // 364 days
  const startDate = addDays(endDate, -(totalDays - 1)) ?? endDate;
  const allDates = eachDayInRange({ start: startDate, end: endDate });

  const weeks: HeatmapDayCell[][] = [];
  const monthLabels: Array<{ weekIndex: number; label: string }> = [];
  let prevMonth = "";

  let totalActiveDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;

  for (let i = 0; i < allDates.length; i += 1) {
    const date = allDates[i]!;
    const weekIndex = Math.floor(i / 7);
    const dayOfWeek = i % 7;

    if (dayOfWeek === 0) {
      weeks.push([]);
      const month = date.slice(0, 7);
      if (month !== prevMonth) {
        prevMonth = month;
        monthLabels.push({ weekIndex, label: getMonthShortLabel(date) });
      }
    }

    const entry = activityByDate[date] ?? {
      habitsDone: 0,
      tasksDone: 0,
      healthLogged: false,
    };
    const { activityCount, scorePct, level } = resolveHeatLevel(
      entry.habitsDone,
      entry.tasksDone,
      entry.healthLogged,
    );

    if (activityCount > 0) {
      totalActiveDays += 1;
      runningStreak += 1;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }

    weeks[weekIndex]!.push({
      date,
      weekIndex,
      dayOfWeek,
      habitsDone: entry.habitsDone,
      tasksDone: entry.tasksDone,
      healthLogged: entry.healthLogged,
      activityCount,
      scorePct,
      level,
    });
  }

  // Current streak walks backwards from today (allowing today to be unlogged if yesterday is active).
  let currentStreak = 0;
  for (let i = allDates.length - 1; i >= 0; i -= 1) {
    const date = allDates[i]!;
    const entry = activityByDate[date];
    const active = Boolean(
      entry && (entry.habitsDone > 0 || entry.tasksDone > 0 || entry.healthLogged),
    );
    if (active) {
      currentStreak += 1;
    } else if (i === allDates.length - 1) {
      continue;
    } else {
      break;
    }
  }

  return {
    startDate,
    endDate,
    weeks,
    monthLabels,
    totalActiveDays,
    currentStreak,
    longestStreak,
  };
}

/** Fetches real trailing 52-week user activity from habit_logs, todos, and health_logs. */
export async function getProgressHeatmapData(
  endDate: CalendarDate,
): Promise<ContributionHeatmapData | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const startDate = addDays(endDate, -(52 * 7 - 1)) ?? endDate;

  const [habitsRes, todosRes, healthRes] = await Promise.all([
    supabase
      .from("habit_logs")
      .select("local_date")
      .eq("user_id", user.id)
      .eq("done", true)
      .is("deleted_at", null)
      .gte("local_date", startDate)
      .lte("local_date", endDate),
    supabase
      .from("todos")
      .select("due_date")
      .eq("user_id", user.id)
      .eq("status", "done")
      .is("deleted_at", null)
      .gte("due_date", startDate)
      .lte("due_date", endDate),
    supabase
      .from("health_logs")
      .select("local_date,water_value,sleep_hours,steps,weight")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .gte("local_date", startDate)
      .lte("local_date", endDate),
  ]);

  const map: Record<string, RawDayActivityCounts> = {};
  const ensure = (d: string) => {
    if (!map[d]) map[d] = { habitsDone: 0, tasksDone: 0, healthLogged: false };
    return map[d]!;
  };

  for (const row of (habitsRes.data as Array<{ local_date: string }>) ?? []) {
    ensure(row.local_date).habitsDone += 1;
  }
  for (const row of (todosRes.data as Array<{ due_date: string }>) ?? []) {
    ensure(row.due_date).tasksDone += 1;
  }
  for (const row of (healthRes.data as Array<{
    local_date: string;
    water_value: number | null;
    sleep_hours: number | null;
    steps: number | null;
    weight: number | null;
  }>) ?? []) {
    if (
      (row.water_value ?? 0) > 0 ||
      (row.sleep_hours ?? 0) > 0 ||
      (row.steps ?? 0) > 0 ||
      (row.weight ?? 0) > 0
    ) {
      ensure(row.local_date).healthLogged = true;
    }
  }

  return buildContributionHeatmap(endDate, map);
}
