import { describe, expect, it } from "vitest";
import {
  buildDailyHabitItems,
  isHabitDueOnDate,
  mapHabitLogDbError,
} from "@/lib/habits/schedule";
import type { Habit } from "@/types/habit";
import type {
  HabitLog,
  HabitPauseRecord,
  HabitScheduleRecord,
} from "@/types/habit-log";

const sampleHabit: Habit = {
  id: "habit-1",
  user_id: "user-1",
  name: "Read",
  description: null,
  category: null,
  start_date: "2026-12-28", // Monday
  end_date: null,
  schedule_type: "daily",
  weekdays: [],
  interval_days: null,
  priority: "normal",
  status: "active",
  target_count: null,
  duration_minutes: null,
  goal_id: null,
  created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z",
  deleted_at: null,
  version: 1,
};

describe("isHabitDueOnDate (mirror of public.habit_due)", () => {
  it("handles daily schedules, start_date, and end_date", () => {
    const schedules: HabitScheduleRecord[] = [
      {
        id: "s1",
        habit_id: "habit-1",
        effective_from: "2026-12-28",
        anchor_date: "2026-12-28",
        schedule_type: "daily",
        weekdays: [],
        interval_days: null,
      },
    ];
    expect(isHabitDueOnDate(sampleHabit, "2026-12-27", schedules, [], "UTC")).toBe(false);
    expect(isHabitDueOnDate(sampleHabit, "2026-12-28", schedules, [], "UTC")).toBe(true);
    expect(
      isHabitDueOnDate(
        { ...sampleHabit, end_date: "2026-12-31" },
        "2027-01-01",
        schedules,
        [],
        "UTC",
      ),
    ).toBe(false);
  });

  it("handles weekday schedules (1=Mon .. 7=Sun) and rejects other days", () => {
    const schedules: HabitScheduleRecord[] = [
      {
        id: "s1",
        habit_id: "habit-1",
        effective_from: "2026-12-28",
        anchor_date: "2026-12-28",
        schedule_type: "weekdays",
        weekdays: [1, 3, 5],
        interval_days: null,
      },
    ];
    expect(isHabitDueOnDate(sampleHabit, "2026-12-28", schedules, [], "UTC")).toBe(true);  // Mon
    expect(isHabitDueOnDate(sampleHabit, "2026-12-29", schedules, [], "UTC")).toBe(false); // Tue
    expect(isHabitDueOnDate(sampleHabit, "2026-12-30", schedules, [], "UTC")).toBe(true);  // Wed
    expect(isHabitDueOnDate(sampleHabit, "2027-01-01", schedules, [], "UTC")).toBe(true);  // Fri
  });

  it("handles interval schedules across year boundaries and leap day", () => {
    const schedules: HabitScheduleRecord[] = [
      {
        id: "s1",
        habit_id: "habit-1",
        effective_from: "2028-02-27",
        anchor_date: "2028-02-27",
        schedule_type: "interval",
        weekdays: [],
        interval_days: 2,
      },
    ];
    const h = { ...sampleHabit, start_date: "2028-02-27" as const };
    expect(isHabitDueOnDate(h, "2028-02-27", schedules, [], "UTC")).toBe(true);
    expect(isHabitDueOnDate(h, "2028-02-28", schedules, [], "UTC")).toBe(false);
    expect(isHabitDueOnDate(h, "2028-02-29", schedules, [], "UTC")).toBe(true);
    expect(isHabitDueOnDate(h, "2028-03-01", schedules, [], "UTC")).toBe(false);
  });

  it("preserves past schedule history when schedule changes later", () => {
    const schedules: HabitScheduleRecord[] = [
      {
        id: "s1",
        habit_id: "habit-1",
        effective_from: "2026-12-28",
        anchor_date: "2026-12-28",
        schedule_type: "daily",
        weekdays: [],
        interval_days: null,
      },
      {
        id: "s2",
        habit_id: "habit-1",
        effective_from: "2027-01-01",
        anchor_date: "2027-01-01",
        schedule_type: "weekdays",
        weekdays: [1], // Mondays only starting Jan 1
        interval_days: null,
      },
    ];
    // Dec 29 (Tue) still uses the old daily schedule
    expect(isHabitDueOnDate(sampleHabit, "2026-12-29", schedules, [], "UTC")).toBe(true);
    // Jan 1 (Fri) uses the new Monday-only schedule
    expect(isHabitDueOnDate(sampleHabit, "2027-01-01", schedules, [], "UTC")).toBe(false);
    expect(isHabitDueOnDate(sampleHabit, "2027-01-04", schedules, [], "UTC")).toBe(true);
  });

  it("respects active pauses and soft-delete timezone cutoffs", () => {
    const schedules: HabitScheduleRecord[] = [
      {
        id: "s1",
        habit_id: "habit-1",
        effective_from: "2026-12-28",
        anchor_date: "2026-12-28",
        schedule_type: "daily",
        weekdays: [],
        interval_days: null,
      },
    ];
    const pauses: HabitPauseRecord[] = [
      {
        id: "p1",
        habit_id: "habit-1",
        start_date: "2026-12-30",
        end_date: "2026-12-31",
        deleted_at: null,
      },
    ];
    expect(isHabitDueOnDate(sampleHabit, "2026-12-29", schedules, pauses, "UTC")).toBe(true);
    expect(isHabitDueOnDate(sampleHabit, "2026-12-30", schedules, pauses, "UTC")).toBe(false);
    expect(isHabitDueOnDate(sampleHabit, "2027-01-01", schedules, pauses, "UTC")).toBe(true);

    // Deleted at 2026-12-31T20:00Z => Jan 1 in Asia/Kolkata, Dec 31 in UTC.
    const deletedHabit = { ...sampleHabit, deleted_at: "2026-12-31T20:00:00Z" };
    expect(isHabitDueOnDate(deletedHabit, "2026-12-31", schedules, [], "Asia/Kolkata")).toBe(true);
    expect(isHabitDueOnDate(deletedHabit, "2027-01-01", schedules, [], "Asia/Kolkata")).toBe(false);
    expect(isHabitDueOnDate(deletedHabit, "2026-12-31", schedules, [], "UTC")).toBe(false);
  });
});

describe("buildDailyHabitItems and error mapping", () => {
  it("deduplicates multiple logs for the same habit using the latest non-deleted row", () => {
    const logs: HabitLog[] = [
      {
        id: "old",
        user_id: "user-1",
        habit_id: "habit-1",
        local_date: "2026-12-29",
        done: true,
        completed_at: "2026-12-29T08:00:00Z",
        note: null,
        created_at: "2026-12-29T08:00:00Z",
        updated_at: "2026-12-29T08:00:00Z",
        deleted_at: null,
        version: 1,
      },
      {
        id: "latest",
        user_id: "user-1",
        habit_id: "habit-1",
        local_date: "2026-12-29",
        done: false,
        completed_at: null,
        note: null,
        created_at: "2026-12-29T08:00:00Z",
        updated_at: "2026-12-29T09:00:00Z",
        deleted_at: null,
        version: 2,
      },
    ];
    const items = buildDailyHabitItems([sampleHabit], logs);
    expect(items).toHaveLength(1);
    expect(items[0].done).toBe(false);
    expect(items[0].logId).toBe("latest");
  });

  it("maps habit_logs trigger and network errors clearly", () => {
    expect(mapHabitLogDbError("Future habits cannot be completed")).toMatch(/locked/i);
    expect(mapHabitLogDbError("Habit is not scheduled on this date")).toMatch(/not scheduled/i);
    expect(mapHabitLogDbError("Failed to fetch")).toMatch(/no connection/i);
  });
});
