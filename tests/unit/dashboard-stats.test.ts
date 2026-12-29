import { describe, expect, it } from "vitest";
import {
  buildHabitCardHistory,
  calculateDailyScore,
  calculateHabitStats,
  calculatePointsFromCounts,
  calculatePointsFromTotals,
  calculateTaskStats,
  parseNullableNumber,
  partitionDashboardTasks,
} from "@/lib/data/dashboard-stats";
import type { Habit } from "@/types/habit";
import type { DailyHabitItem } from "@/types/habit-log";
import type { Todo } from "@/types/task";

function makeHabit(id: string): Habit {
  return {
    id,
    user_id: "user-1",
    name: `Habit ${id}`,
    description: null,
    category: null,
    start_date: "2026-12-01",
    end_date: null,
    schedule_type: "daily",
    weekdays: [],
    interval_days: null,
    priority: "normal",
    status: "active",
    target_count: null,
    duration_minutes: null,
    goal_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    deleted_at: null,
    version: 1,
  };
}

function makeDailyHabit(id: string, done: boolean): DailyHabitItem {
  return {
    habit: makeHabit(id),
    done,
    completedAt: done ? "2026-12-29T08:00:00Z" : null,
    logId: done ? `log-${id}` : null,
  };
}

function makeTodo(overrides: Partial<Todo> & Pick<Todo, "id">): Todo {
  return {
    user_id: "user-1",
    title: `Task ${overrides.id}`,
    notes: null,
    category: null,
    due_date: "2026-12-29",
    original_due_date: "2026-12-29",
    start_time: null,
    duration_minutes: null,
    priority: "normal",
    status: "not_started",
    completed_at: null,
    goal_id: null,
    recurrence_rule: null,
    created_at: "2026-12-29T01:00:00Z",
    updated_at: "2026-12-29T01:00:00Z",
    deleted_at: null,
    version: 1,
    ...overrides,
  };
}

describe("calculateHabitStats", () => {
  it("returns null percentage when no habits are scheduled", () => {
    expect(calculateHabitStats([])).toEqual({
      total: 0,
      done: 0,
      remaining: 0,
      percentage: null,
    });
  });

  it("calculates done, remaining, and percentage accurately", () => {
    expect(
      calculateHabitStats([
        makeDailyHabit("1", true),
        makeDailyHabit("2", true),
        makeDailyHabit("3", false),
      ]),
    ).toEqual({
      total: 3,
      done: 2,
      remaining: 1,
      percentage: 66.67,
    });
  });
});

describe("calculateTaskStats and partitionDashboardTasks", () => {
  it("counts today, overdue, upcoming, and priority breakdown while excluding cancelled/deleted", () => {
    const today = "2026-12-29" as const;
    const todos = [
      makeTodo({ id: "t-done", status: "done", priority: "critical" }),
      makeTodo({ id: "t-open-high", status: "not_started", priority: "high" }),
      makeTodo({ id: "t-open-normal", status: "in_progress", priority: "normal" }),
      makeTodo({ id: "t-cancelled", status: "cancelled", priority: "critical" }),
      makeTodo({ id: "t-deleted", deleted_at: "2026-12-29T05:00:00Z", priority: "critical" }),
      makeTodo({ id: "t-overdue-crit", due_date: "2026-12-28", status: "not_started", priority: "critical" }),
      makeTodo({ id: "t-overdue-done", due_date: "2026-12-27", status: "done", priority: "low" }),
      makeTodo({ id: "t-upcoming", due_date: "2027-01-01", status: "not_started", priority: "low" }),
    ];

    expect(calculateTaskStats(todos, today)).toEqual({
      dueTodayTotal: 3,
      dueTodayDone: 1,
      dueTodayPending: 2,
      overdueCount: 1,
      upcomingCount: 1,
      byPriority: {
        critical: 1, // overdue critical only (done/cancelled/deleted excluded)
        high: 1,
        normal: 1,
        low: 0,
      },
    });

    const partitioned = partitionDashboardTasks(todos, today);
    expect(partitioned.todayAndOverdue.map((t) => t.id)).toEqual([
      "t-overdue-crit",
      "t-open-high",
      "t-open-normal",
      "t-done",
      "t-cancelled",
    ]);
    expect(partitioned.upcoming.map((t) => t.id)).toEqual(["t-upcoming"]);
  });
});

describe("calculateDailyScore and points calculations", () => {
  it("returns null percentage when planned is 0 (spec §9.3)", () => {
    expect(
      calculateDailyScore({
        localDate: "2027-01-01",
        habitsPlanned: 0,
        habitsDone: 0,
        tasksPlanned: 0,
        tasksDone: 0,
      }),
    ).toEqual({
      localDate: "2027-01-01",
      planned: 0,
      done: 0,
      percentage: null,
    });
  });

  it("matches authoritative plan.txt and spec.txt examples", () => {
    // plan.txt Phase 4: 2 habit ticks + 3 completed tasks = 35 points
    expect(calculatePointsFromCounts(2, 3)).toEqual({
      points: 35,
      level: 1,
      toNext: 465,
      levelProgressPct: 7,
    });

    // spec.txt §9.4: 40 habit ticks + 30 tasks = 550 points, level 2, 450 to go
    expect(calculatePointsFromCounts(40, 30)).toEqual({
      points: 550,
      level: 2,
      toNext: 450,
      levelProgressPct: 10,
    });

    expect(
      calculateDailyScore({
        localDate: "2026-12-29",
        habitsPlanned: 2,
        habitsDone: 2,
        tasksPlanned: 3,
        tasksDone: 2,
      }),
    ).toEqual({
      localDate: "2026-12-29",
      planned: 5,
      done: 4,
      percentage: 80,
    });
  });

  it("clamps invalid/negative point totals safely and parses numeric RPC strings", () => {
    expect(calculatePointsFromTotals(-10)).toEqual({
      points: 0,
      level: 1,
      toNext: 500,
      levelProgressPct: 0,
    });
    expect(calculatePointsFromTotals(Number.NaN).points).toBe(0);
    expect(parseNullableNumber("80.00")).toBe(80);
    expect(parseNullableNumber(null)).toBeNull();
    expect(parseNullableNumber("not-a-number")).toBeNull();
  });
});

describe("buildHabitCardHistory", () => {
  it("computes real 7-day dots across year boundary and consecutive streaks", () => {
    const history = buildHabitCardHistory(
      ["h1", "h2"],
      [
        { habit_id: "h1", local_date: "2027-01-02" },
        { habit_id: "h1", local_date: "2027-01-01" },
        { habit_id: "h1", local_date: "2026-12-31" },
        // h2 done yesterday & day before, not yet today -> streak still 2
        { habit_id: "h2", local_date: "2027-01-01" },
        { habit_id: "h2", local_date: "2026-12-31" },
      ],
      "2027-01-02",
    );

    expect(history.h1.last7Days).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
    expect(history.h1.streakDays).toBe(3);
    expect(history.h2.last7Days).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
    expect(history.h2.streakDays).toBe(2);
  });
});
