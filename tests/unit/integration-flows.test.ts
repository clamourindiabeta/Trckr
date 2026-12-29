import { describe, expect, it } from "vitest";
import { buildMonthGridDays, eventToLocalDate } from "@/lib/calendar/helpers";
import {
  calculateDailyScore,
  calculatePointsFromTotals,
} from "@/lib/data/dashboard-stats";
import {
  buildProgressSummarySentence,
  calculateDeltaPoints,
  calculateSuccessRateFromScores,
  parseDailyScoreRows,
} from "@/lib/data/progress-stats";
import { getToday } from "@/lib/dates";
import { computeEventNextFireAt, computeTaskNextFireAt } from "@/lib/notifications";
import { sortTodos } from "@/lib/validations/task";
import type { Todo } from "@/types/task";

function makeTodo(overrides: Partial<Todo>): Todo {
  return {
    id: overrides.id ?? "t1",
    user_id: "u1",
    title: overrides.title ?? "Task",
    notes: null,
    category: null,
    due_date: overrides.due_date ?? "2026-12-29",
    original_due_date: overrides.original_due_date ?? "2026-12-29",
    start_time: overrides.start_time ?? null,
    duration_minutes: null,
    priority: overrides.priority ?? "normal",
    status: overrides.status ?? "not_started",
    completed_at: null,
    goal_id: null,
    recurrence_rule: null,
    created_at: overrides.created_at ?? "2026-12-29T00:00:00Z",
    updated_at: "2026-12-29T00:00:00Z",
    deleted_at: null,
    version: 1,
  };
}

describe("Day 1 + Day 2 end-to-end calculation journeys", () => {
  it("matches plan.txt Phase 4: 2 habit ticks + 3 completed tasks = 35 points", () => {
    const totalPoints = 2 * 10 + 3 * 5;
    expect(calculatePointsFromTotals(totalPoints)).toEqual({
      points: 35,
      level: 1,
      toNext: 465,
      levelProgressPct: 7,
    });

    // Day % for 2/2 habits and 3/4 tasks = 5/6 = 83.33%
    expect(
      calculateDailyScore({
        localDate: "2026-12-29",
        habitsPlanned: 2,
        habitsDone: 2,
        tasksPlanned: 4,
        tasksDone: 3,
      }),
    ).toMatchObject({
      planned: 6,
      done: 5,
      percentage: 83.33,
    });
  });

  it("matches plan.txt Phase 6: 29 February 2028 event renders and schedules reminder", () => {
    const grid = buildMonthGridDays(2028, 2, 1);
    expect(grid).toContain("2028-02-29");

    const localDate = eventToLocalDate(
      {
        starts_at: "2028-02-29T00:00:00.000Z",
        all_day: true,
        timezone: "UTC",
      },
      "America/Los_Angeles",
    );
    expect(localDate).toBe("2028-02-29");
    expect(computeEventNextFireAt("2028-02-29T18:00:00.000Z", 30)).toBe(
      "2028-02-29T17:30:00.000Z",
    );
  });

  it("matches plan.txt Phase 7 & 9: year rollover, midnight timezone, empty days", () => {
    // 2026-12-31 20:00 UTC is already 2027-01-01 01:30 in Asia/Kolkata
    const utcNow = new Date("2026-12-31T20:00:00.000Z");
    expect(getToday("UTC", utcNow)).toBe("2026-12-31");
    expect(getToday("Asia/Kolkata", utcNow)).toBe("2027-01-01");

    // Empty planned day stays null across year boundary
    const scores = parseDailyScoreRows([
      { local_date: "2026-12-30", planned: 4, done: 4, percentage: 100 },
      { local_date: "2026-12-31", planned: 0, done: 0, percentage: null },
      { local_date: "2027-01-01", planned: 5, done: 4, percentage: 80 },
      { local_date: "2027-01-02", planned: 4, done: 0, percentage: 0 }, // today
    ]);
    expect(scores[1].percentage).toBeNull();
    expect(calculateSuccessRateFromScores(scores, "2027-01-02")).toBe(90);
    expect(calculateDeltaPoints(90, null)).toBeNull();
    expect(
      buildProgressSummarySentence({
        period: "week",
        planned: 0,
        done: 0,
        averagePct: null,
        deltaPoints: null,
        strongestHabit: null,
      }),
    ).toMatch(/nothing planned/i);
  });

  it("orders tasks overdue -> timed -> untimed priority -> done last", () => {
    const sorted = sortTodos(
      [
        makeTodo({ id: "done", status: "done", priority: "critical" }),
        makeTodo({ id: "low", priority: "low" }),
        makeTodo({ id: "high", priority: "high" }),
        makeTodo({ id: "timed-late", start_time: "15:00", priority: "critical" }),
        makeTodo({ id: "timed-early", start_time: "09:00", priority: "low" }),
        makeTodo({ id: "overdue", due_date: "2026-12-28", priority: "normal" }),
      ],
      "2026-12-29",
    );

    expect(sorted.map((t) => t.id)).toEqual([
      "overdue",
      "timed-early",
      "timed-late",
      "high",
      "low",
      "done",
    ]);

    // Untimed reminder defaults to 09:00 local time
    expect(
      computeTaskNextFireAt({
        dueDate: "2027-01-01",
        startTime: null,
        offsetMinutes: 0,
        timeZone: "UTC",
      }),
    ).toBe("2027-01-01T09:00:00.000Z");
  });
});
