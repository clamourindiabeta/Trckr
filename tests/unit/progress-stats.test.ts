import { describe, expect, it } from "vitest";
import {
  aggregateMonthlyScores,
  buildProgressSummarySentence,
  calculateDeltaPoints,
  calculateHabitConsistency,
  calculatePeriodTotals,
  calculateProgressTaskSummary,
  calculateSuccessRateFromScores,
  getProgressRange,
  isProgressPeriod,
  parseDailyScoreRows,
  stepProgressAnchor,
} from "@/lib/data/progress-stats";
import type { Habit } from "@/types/habit";
import type { HabitPauseRecord, HabitScheduleRecord } from "@/types/habit-log";
import type { Todo } from "@/types/task";

function makeHabit(id: string, name: string): Habit {
  return {
    id,
    user_id: "u1",
    name,
    description: null,
    category: null,
    start_date: "2026-12-28",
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
}

describe("progress score parsing and rates", () => {
  it("preserves null percentage for planned = 0 (empty days are never 0%)", () => {
    const scores = parseDailyScoreRows([
      { local_date: "2026-12-28", planned: 0, done: 0, percentage: null },
      { local_date: "2026-12-29", planned: 5, done: 5, percentage: "100.00" },
      { local_date: "2026-12-30", planned: 5, done: 3, percentage: "60.00" },
      { local_date: "2026-12-31", planned: 5, done: 4, percentage: "80.00" },
      { local_date: "2027-01-01", planned: 4, done: 0, percentage: "0.00" }, // today
    ]);

    expect(scores[0].percentage).toBeNull();
    // Matches spec §9.6 example: average of 100, 60, 80 = 80% (today & empty excluded)
    expect(calculateSuccessRateFromScores(scores, "2027-01-01")).toBe(80);
    expect(calculatePeriodTotals(scores)).toEqual({
      planned: 19,
      done: 12,
      averagePct: 60,
      activeDays: 4,
    });
  });

  it("aggregates monthly buckets leaving empty months null", () => {
    const buckets = aggregateMonthlyScores([
      { localDate: "2026-12-29", planned: 4, done: 4, percentage: 100 },
      { localDate: "2026-12-30", planned: 4, done: 2, percentage: 50 },
      { localDate: "2026-06-01", planned: 0, done: 0, percentage: null },
    ]);
    expect(buckets[5].percentage).toBeNull(); // June empty
    expect(buckets[11].percentage).toBe(75); // December avg
  });

  it("hides delta when either period has no planned days and builds factual summaries", () => {
    expect(calculateDeltaPoints(80, null)).toBeNull();
    expect(calculateDeltaPoints(null, 70)).toBeNull();
    expect(calculateDeltaPoints(80, 74)).toBe(6);

    expect(
      buildProgressSummarySentence({
        period: "week",
        planned: 30,
        done: 24,
        averagePct: 80,
        deltaPoints: 6,
        strongestHabit: {
          habitId: "h1",
          name: "Reading",
          dueDays: 7,
          doneDays: 7,
          percentage: 100,
        },
      }),
    ).toBe(
      "This week you completed 24 of 30 items (80%), 6 points higher than last week. Reading was your strongest habit.",
    );

    expect(
      buildProgressSummarySentence({
        period: "month",
        planned: 0,
        done: 0,
        averagePct: null,
        deltaPoints: null,
        strongestHabit: null,
      }),
    ).toMatch(/nothing planned/i);
  });
});

describe("schedule-aware habit consistency and task summary", () => {
  it("excludes unscheduled and paused days when computing strongest/weakest habits", () => {
    const habits = [makeHabit("h1", "Reading"), makeHabit("h2", "Run")];
    const schedules: HabitScheduleRecord[] = [
      {
        id: "s1",
        habit_id: "h1",
        effective_from: "2026-12-28",
        anchor_date: "2026-12-28",
        schedule_type: "daily",
        weekdays: [],
        interval_days: null,
      },
      {
        id: "s2",
        habit_id: "h2",
        effective_from: "2026-12-28",
        anchor_date: "2026-12-28",
        schedule_type: "weekdays",
        weekdays: [1, 3], // Mon & Wed only
        interval_days: null,
      },
    ];
    const pauses: HabitPauseRecord[] = [
      {
        id: "p1",
        habit_id: "h1",
        start_date: "2026-12-29",
        end_date: "2026-12-29",
        deleted_at: null,
      },
    ];

    const res = calculateHabitConsistency({
      habits,
      schedules,
      pauses,
      completedLogs: [
        { habit_id: "h1", local_date: "2026-12-28" },
        { habit_id: "h1", local_date: "2026-12-30" },
        { habit_id: "h2", local_date: "2026-12-28" },
      ],
      range: { start: "2026-12-28", end: "2026-12-31" },
      today: "2026-12-30", // future Dec 31 excluded
      timeZone: "UTC",
    });

    // h1 due Dec 28 & Dec 30 (Dec 29 paused) => 2/2 = 100%
    // h2 due Dec 28 (Mon) & Dec 30 (Wed) => 1/2 = 50%
    expect(res.strongest).toMatchObject({ habitId: "h1", dueDays: 2, doneDays: 2, percentage: 100 });
    expect(res.weakest).toMatchObject({ habitId: "h2", dueDays: 2, doneDays: 1, percentage: 50 });
  });

  it("handles ranges, period stepping, and task summary counts", () => {
    expect(isProgressPeriod("week")).toBe(true);
    expect(isProgressPeriod("decade")).toBe(false);
    expect(getProgressRange("2028-02-10", "month", 1)).toEqual({
      start: "2028-02-01",
      end: "2028-02-29",
    });
    expect(stepProgressAnchor("2027-01-01", "year", -1)).toBe("2026-01-01");

    const todos: Todo[] = [
      {
        id: "t1",
        user_id: "u1",
        title: "A",
        notes: null,
        category: null,
        due_date: "2026-12-28",
        original_due_date: "2026-12-28",
        start_time: null,
        duration_minutes: null,
        priority: "normal",
        status: "not_started",
        completed_at: null,
        goal_id: null,
        recurrence_rule: null,
        created_at: "",
        updated_at: "",
        deleted_at: null,
        version: 1,
      },
      {
        id: "t2",
        user_id: "u1",
        title: "B",
        notes: null,
        category: null,
        due_date: "2026-12-29",
        original_due_date: "2026-12-29",
        start_time: null,
        duration_minutes: null,
        priority: "high",
        status: "done",
        completed_at: null,
        goal_id: null,
        recurrence_rule: null,
        created_at: "",
        updated_at: "",
        deleted_at: null,
        version: 1,
      },
      {
        id: "t3",
        user_id: "u1",
        title: "Cancelled",
        notes: null,
        category: null,
        due_date: "2026-12-29",
        original_due_date: "2026-12-29",
        start_time: null,
        duration_minutes: null,
        priority: "low",
        status: "cancelled",
        completed_at: null,
        goal_id: null,
        recurrence_rule: null,
        created_at: "",
        updated_at: "",
        deleted_at: null,
        version: 1,
      },
    ];
    expect(calculateProgressTaskSummary(todos, "2026-12-29")).toEqual({
      total: 2,
      done: 1,
      pending: 1,
      overdue: 1,
    });
  });
});
