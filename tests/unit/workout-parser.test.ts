import { describe, expect, it } from "vitest";
import {
  parseMealNotesPayload,
  parseWorkoutLocally,
  serializeMealNotesPayload,
} from "@/lib/health/health-smart";

describe("smart gym workout parser", () => {
  it("parses casual splits, shorthand, and mixed cardio realistically", () => {
    const push = parseWorkoutLocally("push day heavy, bp 3x12, 15m incline tm", 60, 72);
    expect(push.summary).toContain("Push Day");
    expect(push.breakdown.length).toBeGreaterThanOrEqual(2);
    expect(push.estimated_kcal).toBeGreaterThan(200);

    const mixed = parseWorkoutLocally("40m weights + 20m treadmill", 45, 70);
    expect(mixed.estimated_minutes).toBe(60);
    expect(mixed.breakdown.some((b) => b.exercise.toLowerCase().includes("treadmill"))).toBe(true);
  });

  it("scales estimates by intensity and body weight", () => {
    const light = parseWorkoutLocally("light gym 45m", 45, 65);
    const heavy = parseWorkoutLocally("heavy gym 45m", 45, 85);
    expect(heavy.estimated_kcal).toBeGreaterThan(light.estimated_kcal);
  });

  it("preserves workoutDetails inside meal_notes JSON backward-compatibly", () => {
    const raw = serializeMealNotesPayload({
      version: 1,
      targets: { kcal: 2400, protein_g: 110, carbs_g: 280, weeklyWorkouts: 3 },
      meals: [],
      workoutCalories: { "w-1": 295 },
      workoutDetails: {
        "w-1": {
          summary: "Push Day (Chest & Triceps)",
          breakdown: [{ exercise: "Bench Press", minutes: 30, kcal: 150 }],
        },
      },
    });
    const parsed = parseMealNotesPayload(raw);
    expect(parsed.workoutDetails?.["w-1"]?.summary).toBe("Push Day (Chest & Triceps)");
  });
});
