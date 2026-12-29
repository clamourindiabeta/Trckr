import { createClient } from "@/lib/data/supabase/server";
import { addDays, eachDayInRange, getWeekRange } from "@/lib/dates";
import { computeHabitStreak } from "@/lib/habits/visuals";
import { buildDailyHabitItems, isHabitDueOnDate } from "@/lib/habits/schedule";
import { comparePriorities } from "@/lib/priority";
import { mapHabitDbError } from "@/lib/validations/habit";
import type { CalendarDate } from "@/types/date";
import { HABIT_SELECT_COLUMNS, type Habit } from "@/types/habit";
import {
  HABIT_LOG_SELECT_COLUMNS,
  type DailyHabitItem,
  type HabitLog,
  type HabitPauseRecord,
  type HabitScheduleRecord,
} from "@/types/habit-log";

export interface DailyHabitsResult {
  items: DailyHabitItem[];
  usingFallback: boolean;
  error: string | null;
}

export async function getDailyHabits(
  selectedDate: CalendarDate,
  timeZone: string,
): Promise<DailyHabitsResult> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      items: [],
      usingFallback: false,
      error: "Please sign in to track your habits.",
    };
  }

  let dueHabits: Habit[] = [];
  let usingFallback = false;

  // Prefer the approved `public.habits_due(date)` RPC when present in Supabase.
  const rpcResult = await supabase.rpc("habits_due", { p_date: selectedDate });

  if (!rpcResult.error && Array.isArray(rpcResult.data)) {
    dueHabits = rpcResult.data as Habit[];
  } else if (rpcResult.error?.code === "PGRST202") {
    // RPC not yet installed: safely compute due habits from real RLS-scoped tables.
    usingFallback = true;
    const [habitsRes, schedulesRes, pausesRes] = await Promise.all([
      supabase
        .from("habits")
        .select(HABIT_SELECT_COLUMNS)
        .eq("user_id", user.id),
      supabase
        .from("habit_schedules")
        .select("id,habit_id,effective_from,anchor_date,schedule_type,weekdays,interval_days")
        .eq("user_id", user.id),
      supabase
        .from("habit_pauses")
        .select("id,habit_id,start_date,end_date,deleted_at")
        .eq("user_id", user.id)
        .is("deleted_at", null),
    ]);

    if (habitsRes.error || schedulesRes.error || pausesRes.error) {
      const msg =
        habitsRes.error?.message ??
        schedulesRes.error?.message ??
        pausesRes.error?.message ??
        "Could not load habits.";
      return { items: [], usingFallback, error: mapHabitDbError(msg) };
    }

    const allHabits = (habitsRes.data as unknown as Habit[]) ?? [];
    const schedules = (schedulesRes.data as unknown as HabitScheduleRecord[]) ?? [];
    const pauses = (pausesRes.data as unknown as HabitPauseRecord[]) ?? [];

    dueHabits = allHabits.filter((habit) =>
      isHabitDueOnDate(habit, selectedDate, schedules, pauses, timeZone),
    );
  } else if (rpcResult.error) {
    return {
      items: [],
      usingFallback: false,
      error: mapHabitDbError(rpcResult.error.message),
    };
  }

  dueHabits.sort((a, b) => comparePriorities(a.priority, b.priority));

  const { data: logsData, error: logsError } = await supabase
    .from("habit_logs")
    .select(HABIT_LOG_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .eq("local_date", selectedDate)
    .is("deleted_at", null);

  if (logsError) {
    return {
      items: [],
      usingFallback,
      error: mapHabitDbError(logsError.message),
    };
  }

  const logs = (logsData as unknown as HabitLog[]) ?? [];
  return {
    items: buildDailyHabitItems(dueHabits, logs),
    usingFallback,
    error: null,
  };
}

export interface HabitsPageStats {
  currentStreak: number;
  bestStreak: number;
  last7Days: CalendarDate[];
  weekGridDays: CalendarDate[];
  doneByHabitDate: Record<string, Record<string, boolean>>;
  habitStreaks: Record<string, number>;
}

export async function getHabitsPageStats(
  selectedDate: CalendarDate,
  today: CalendarDate,
): Promise<HabitsPageStats> {
  const last7Start = addDays(selectedDate, -6) ?? selectedDate;
  const last7Days = eachDayInRange({ start: last7Start, end: selectedDate });

  const weekRange = getWeekRange(selectedDate, 1);
  const weekGridDays = weekRange
    ? eachDayInRange(weekRange)
    : last7Days;

  const streakLookbackStart = addDays(today, -35) ?? today;
  const queryStart = streakLookbackStart < last7Start ? streakLookbackStart : last7Start;
  const weekEnd = weekGridDays[weekGridDays.length - 1] ?? selectedDate;
  const queryEnd = weekEnd > selectedDate ? weekEnd : selectedDate;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      currentStreak: 0,
      bestStreak: 0,
      last7Days,
      weekGridDays,
      doneByHabitDate: {},
      habitStreaks: {},
    };
  }

  const [streaksRes, logsRes] = await Promise.all([
    supabase.rpc("my_streaks"),
    supabase
      .from("habit_logs")
      .select("habit_id,local_date,done")
      .eq("user_id", user.id)
      .eq("done", true)
      .is("deleted_at", null)
      .gte("local_date", queryStart)
      .lte("local_date", queryEnd),
  ]);

  const streakRow = Array.isArray(streaksRes.data)
    ? (streaksRes.data[0] as { current_streak?: number; best_streak?: number } | undefined)
    : undefined;

  const doneByHabitDate: Record<string, Record<string, boolean>> = {};
  const completedSets: Record<string, Set<string>> = {};

  for (const row of (logsRes.data as unknown as Array<{
    habit_id: string;
    local_date: string;
    done: boolean;
  }>) ?? []) {
    if (!row.done) continue;
    const byDate = (doneByHabitDate[row.habit_id] ??= {});
    byDate[row.local_date] = true;
    const set = (completedSets[row.habit_id] ??= new Set<string>());
    set.add(row.local_date);
  }

  const habitStreaks: Record<string, number> = {};
  for (const [habitId, dates] of Object.entries(completedSets)) {
    habitStreaks[habitId] = computeHabitStreak(dates, today);
  }

  return {
    currentStreak: Number(streakRow?.current_streak ?? 0),
    bestStreak: Number(streakRow?.best_streak ?? 0),
    last7Days,
    weekGridDays,
    doneByHabitDate,
    habitStreaks,
  };
}
