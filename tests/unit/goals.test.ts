import { describe, expect, it } from "vitest";
import {
  calculateGoalsSummary,
  computeGoalProgress,
  mapGoalDbError,
  validateGoalInput,
  validateMilestoneInput,
} from "@/lib/validations/goal";
import type { GoalWithDetails } from "@/types/goal";

describe("goal validation", () => {
  it("accepts a valid goal and normalizes blank optional fields to null", () => {
    const res = validateGoalInput({
      title: "  Read 12 books  ",
      description: "",
      category: "Learning",
      start_date: "2027-01-01",
      target_date: "2027-12-31",
      target_value: "12",
      current_value: "3",
      unit: "books",
      priority: "high",
      status: "active",
    });
    expect(res.errors).toEqual({});
    expect(res.normalized).toEqual({
      title: "Read 12 books",
      description: null,
      category: "Learning",
      start_date: "2027-01-01",
      target_date: "2027-12-31",
      target_value: 12,
      current_value: 3,
      unit: "books",
      priority: "high",
      status: "active",
    });
  });

  it("rejects empty title, non-positive target, negative current, and inverted dates", () => {
    const res = validateGoalInput({
      title: "   ",
      description: "",
      category: "",
      start_date: "2027-06-01",
      target_date: "2027-05-01",
      target_value: "0",
      current_value: "-2",
      unit: "",
      priority: "urgent",
      status: "paused",
    });
    expect(res.normalized).toBeNull();
    expect(res.errors.title).toBeTruthy();
    expect(res.errors.target_date).toBeTruthy();
    expect(res.errors.target_value).toBeTruthy();
    expect(res.errors.current_value).toBeTruthy();
    expect(res.errors.priority).toBeTruthy();
    expect(res.errors.status).toBeTruthy();
  });

  it("validates milestones safely", () => {
    expect(validateMilestoneInput({ title: "", target_date: "" }).error).toBeTruthy();
    expect(validateMilestoneInput({ title: "Halfway", target_date: "2026-02-30" }).error).toBeTruthy();
    expect(validateMilestoneInput({ title: "Halfway", target_date: "2028-02-29" })).toEqual({
      error: null,
      normalized: { title: "Halfway", target_date: "2028-02-29" },
    });
  });
});

describe("goal progress calculations (mirroring public.goal_progress view)", () => {
  it("caps percentage at 100 and marks done when target reached or status completed", () => {
    expect(
      computeGoalProgress({
        current_value: 15,
        target_value: 10,
        status: "active",
        start_date: "2027-01-01",
        target_date: "2027-12-31",
        today: "2027-03-01",
      }),
    ).toMatchObject({ percentage: 100, health: "done" });

    expect(
      computeGoalProgress({
        current_value: 2,
        target_value: 10,
        status: "completed",
        start_date: "2027-01-01",
        target_date: "2027-12-31",
        today: "2027-06-01",
      }),
    ).toMatchObject({ percentage: 20, health: "done" });
  });

  it("defaults missing start/target dates to Jan 1 / Dec 31 and detects behind vs on_track", () => {
    // 2028 is a leap year (366 days). On 2028-02-29 = day 60 => expected = 60/366*100 = 16.39%
    const behind = computeGoalProgress({
      current_value: 1,
      target_value: 10,
      status: "active",
      start_date: null,
      target_date: "2028-12-31",
      today: "2028-02-29",
    });
    expect(behind.expected).toBeCloseTo(16.39, 1);
    expect(behind.health).toBe("behind");

    const onTrack = computeGoalProgress({
      current_value: 3,
      target_value: 10,
      status: "active",
      start_date: "2028-01-01",
      target_date: null,
      today: "2028-02-29",
    });
    expect(onTrack.expected).toBeCloseTo(16.39, 1);
    expect(onTrack.health).toBe("on_track");
  });

  it("summarizes goal statuses and maps DB errors safely", () => {
    const base: GoalWithDetails["goal"] = {
      id: "g1",
      user_id: "u1",
      title: "G",
      description: null,
      category: null,
      start_date: null,
      target_date: null,
      target_value: 10,
      current_value: 5,
      unit: null,
      priority: "normal",
      status: "active",
      completion_date: null,
      created_at: "",
      updated_at: "",
      deleted_at: null,
      version: 1,
    };
    const summary = calculateGoalsSummary([
      {
        goal: base,
        progress: { percentage: 50, expected: 40, health: "on_track" },
        milestones: [],
        logs: [],
        linkedHabits: [],
        linkedTasks: [],
      },
      {
        goal: { ...base, id: "g2", status: "completed", current_value: 10 },
        progress: { percentage: 100, expected: 40, health: "done" },
        milestones: [],
        logs: [],
        linkedHabits: [],
        linkedTasks: [],
      },
      {
        goal: { ...base, id: "g3", status: "archived", current_value: 0 },
        progress: { percentage: 0, expected: 40, health: "behind" },
        milestones: [],
        logs: [],
        linkedHabits: [],
        linkedTasks: [],
      },
    ]);
    expect(summary).toEqual({
      total: 3,
      active: 1,
      completed: 1,
      archived: 1,
      onTrack: 1,
      behind: 0,
      averagePercentage: 50,
    });

    expect(mapGoalDbError("Failed to fetch")).toMatch(/no connection/i);
    expect(mapGoalDbError("row-level security")).toMatch(/do not have permission/i);
  });
});
