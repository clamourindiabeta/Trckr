import { describe, expect, it } from "vitest";
import {
  formatGoalSyncToast,
  isWeightGoal,
  isWorkoutGoal,
} from "@/lib/data/goalSync";

describe("cross-page goalSync helpers", () => {
  it("classifies weight and workout goals cleanly", () => {
    expect(isWeightGoal({ title: "Lean bulk", unit: "kg", category: "health" })).toBe(true);
    expect(isWeightGoal({ title: "Target weight 68", unit: null, category: null })).toBe(true);
    expect(isWeightGoal({ title: "Read 12 books", unit: "books", category: "learning" })).toBe(false);

    expect(isWorkoutGoal({ title: "Weekly workouts", unit: "workouts", category: "health" })).toBe(true);
    expect(isWorkoutGoal({ title: "Gym 100 sessions", unit: null, category: "fitness" })).toBe(true);
    expect(isWorkoutGoal({ title: "Emergency Fund", unit: "INR", category: "finance" })).toBe(false);
  });

  it("formats single and multi-goal auto-update toast messages", () => {
    expect(formatGoalSyncToast([])).toBeNull();
    expect(
      formatGoalSyncToast([
        {
          goalId: "g-1",
          title: "Emergency Fund",
          currentValue: 31000,
          targetValue: 50000,
          percentage: 62,
        },
      ]),
    ).toBe('Goal updated: "Emergency Fund" is now 62%');

    expect(
      formatGoalSyncToast([
        { goalId: "g-1", title: "Emergency Fund", currentValue: 31000, targetValue: 50000, percentage: 62 },
        { goalId: "g-2", title: "Weekly Workouts", currentValue: 3, targetValue: 4, percentage: 75 },
      ]),
    ).toBe('Updated 2 goals — "Emergency Fund" is now 62%');
  });
});
