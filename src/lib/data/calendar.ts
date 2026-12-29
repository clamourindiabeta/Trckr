import {
  eventToLocalDate,
  formatEventTimeLabel,
  getCalendarFetchRange,
} from "@/lib/calendar/helpers";
import { createClient } from "@/lib/data/supabase/server";
import { addDays, eachDayInRange } from "@/lib/dates";
import { isHabitDueOnDate } from "@/lib/habits/schedule";
import { mapCalendarDbError } from "@/lib/validations/calendar";
import {
  CALENDAR_EVENT_SELECT_COLUMNS,
  type CalendarEvent,
  type CalendarEventDisplayItem,
  type CalendarViewMode,
} from "@/types/calendar";
import type { CalendarDate, WeekStart } from "@/types/date";
import { HABIT_SELECT_COLUMNS, type Habit } from "@/types/habit";
import type { HabitPauseRecord, HabitScheduleRecord } from "@/types/habit-log";
import { TODO_SELECT_COLUMNS, type Todo } from "@/types/task";

export interface CalendarData {
  rangeStart: CalendarDate;
  rangeEnd: CalendarDate;
  events: CalendarEventDisplayItem[];
  todos: Todo[];
  habitCountsByDate: Record<string, number>;
  errors: string[];
}

export async function getCalendarData(params: {
  anchorDate: CalendarDate;
  view: CalendarViewMode;
  weekStart: WeekStart;
  timeZone: string;
}): Promise<CalendarData> {
  const range = getCalendarFetchRange(
    params.anchorDate,
    params.view,
    params.weekStart,
  );
  const errors: string[] = [];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      rangeStart: range.start,
      rangeEnd: range.end,
      events: [],
      todos: [],
      habitCountsByDate: {},
      errors: ["Please sign in to view your calendar."],
    };
  }

  // Pad UTC bounds by ±1 day so timezone-shifted all-day/timed events are never clipped at edges.
  const queryFrom = `${addDays(range.start, -1) ?? range.start}T00:00:00.000Z`;
  const queryTo = `${addDays(range.end, 1) ?? range.end}T23:59:59.999Z`;

  const [eventsRes, todosRes, habitsRes, schedulesRes, pausesRes] =
    await Promise.all([
      supabase
        .from("calendar_events")
        .select(CALENDAR_EVENT_SELECT_COLUMNS)
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .gte("starts_at", queryFrom)
        .lte("starts_at", queryTo)
        .order("starts_at", { ascending: true }),
      supabase
        .from("todos")
        .select(TODO_SELECT_COLUMNS)
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .gte("due_date", range.start)
        .lte("due_date", range.end)
        .order("due_date", { ascending: true }),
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

  let events: CalendarEventDisplayItem[] = [];
  if (eventsRes.error) {
    errors.push(mapCalendarDbError(eventsRes.error.message));
  } else {
    const rawEvents = (eventsRes.data as unknown as CalendarEvent[]) ?? [];
    events = rawEvents
      .map((event) => {
        const localDate = eventToLocalDate(event, params.timeZone);
        if (!localDate) return null;
        if (localDate < range.start || localDate > range.end) return null;
        return {
          event,
          localDate,
          timeLabel: formatEventTimeLabel(event, params.timeZone),
        };
      })
      .filter((item): item is CalendarEventDisplayItem => item !== null);
  }

  let todos: Todo[] = [];
  if (todosRes.error) {
    errors.push("Could not load tasks for this period.");
  } else {
    todos = (todosRes.data as unknown as Todo[]) ?? [];
  }

  const habitCountsByDate: Record<string, number> = {};
  if (!habitsRes.error && !schedulesRes.error && !pausesRes.error) {
    const habits = (habitsRes.data as unknown as Habit[]) ?? [];
    const schedules = (schedulesRes.data as unknown as HabitScheduleRecord[]) ?? [];
    const pauses = (pausesRes.data as unknown as HabitPauseRecord[]) ?? [];
    const days = eachDayInRange(range);

    for (const day of days) {
      let count = 0;
      for (const h of habits) {
        if (isHabitDueOnDate(h, day, schedules, pauses, params.timeZone)) {
          count += 1;
        }
      }
      if (count > 0) habitCountsByDate[day] = count;
    }
  }

  return {
    rangeStart: range.start,
    rangeEnd: range.end,
    events,
    todos,
    habitCountsByDate,
    errors,
  };
}
