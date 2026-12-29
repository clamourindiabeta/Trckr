import { describe, expect, it } from "vitest";
import {
  buildHealthMonitorNote,
  calculateWeightedHealthScore,
  DEFAULT_NUTRITION_TARGETS,
  estimateWorkoutCalories,
  parseMealLocally,
  parseMealNotesPayload,
  serializeMealNotesPayload,
  sumMealTotals,
  totalWorkoutCaloriesForDay,
  waterToMl,
} from "@/lib/health/health-smart";
import type { HealthLog, WorkoutLog } from "@/types/health";

function makeLog(overrides: Partial<HealthLog> = {}): HealthLog {
  return {
    id: "h-1",
    user_id: "u-1",
    local_date: "2026-12-28",
    water_value: null,
    water_unit: "glass",
    sleep_hours: null,
    steps: null,
    meal_notes: null,
    weight: null,
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
    deleted_at: null,
    version: 1,
    ...overrides,
  };
}

function makeWorkout(overrides: Partial<WorkoutLog> = {}): WorkoutLog {
  return {
    id: "w-1",
    user_id: "u-1",
    local_date: "2026-12-28",
    workout_type: "Gym",
    duration_minutes: 60,
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
    deleted_at: null,
    version: 1,
    ...overrides,
  };
}

describe("health-smart helpers", () => {
  it("calculates priority-weighted score without punishing skipped low-priority pillars", () => {
    const breakdown = calculateWeightedHealthScore({
      log: makeLog({ water_value: 8, water_unit: "glass", sleep_hours: 8, steps: 0 }),
      waterTargetGlasses: 8,
      stepsTarget: 8000,
      sleepTargetHours: 8,
      mealsTotals: { kcal: 2400, protein_g: 110 },
      nutritionTargets: DEFAULT_NUTRITION_TARGETS,
      workoutsThisWeekCount: 3,
    });

    // Meals 40 + Workouts 25 + Sleep 20 + Water 10 + Steps 0 = 95%
    expect(breakdown.score).toBe(95);
    expect(breakdown.mealsPct).toBe(100);
    expect(breakdown.stepsPct).toBe(0);
    expect(breakdown.label).toBe("On track");
  });

  it("caps individual pillars at 100% and uses calm labels on lower scores", () => {
    const low = calculateWeightedHealthScore({
      log: makeLog({ water_value: 2, water_unit: "glass", sleep_hours: 4 }),
      waterTargetGlasses: 8,
      stepsTarget: 8000,
      sleepTargetHours: 8,
      mealsTotals: { kcal: 0, protein_g: 0 },
      nutritionTargets: DEFAULT_NUTRITION_TARGETS,
      workoutsThisWeekCount: 0,
    });

    expect(low.score).toBeGreaterThan(0);
    expect(low.label).toBe("Gentle start");

    const capped = calculateWeightedHealthScore({
      log: makeLog({ water_value: 5000, water_unit: "ml", sleep_hours: 12, steps: 25000 }),
      waterTargetGlasses: 8,
      stepsTarget: 8000,
      sleepTargetHours: 8,
      mealsTotals: { kcal: 4000, protein_g: 250 },
      nutritionTargets: DEFAULT_NUTRITION_TARGETS,
      workoutsThisWeekCount: 10,
    });

    expect(capped.score).toBe(100);
  });

  it("estimates workout calories and respects per-workout overrides", () => {
    expect(estimateWorkoutCalories("Gym", 60)).toBe(300);
    expect(estimateWorkoutCalories("Run", 30)).toBe(285);
    expect(estimateWorkoutCalories("Yoga", 45)).toBe(135);
    expect(estimateWorkoutCalories("Custom", 20)).toBe(90);

    const total = totalWorkoutCaloriesForDay(
      [makeWorkout({ id: "w-1" }), makeWorkout({ id: "w-2", workout_type: "Walk", duration_minutes: 30 })],
      { "w-1": 420 },
    );
    expect(total).toBe(420 + 120);
  });

  it("round-trips structured meal_notes JSON and preserves legacy plain text", () => {
    const payload = {
      version: 1 as const,
      targets: { kcal: 2200, protein_g: 120, carbs_g: 240, weeklyWorkouts: 4 },
      meals: [
        {
          id: "m-1",
          label: "2 roti & daal",
          kcal: 370,
          protein_g: 15,
          carbs_g: 64,
          fats_g: 5,
          source: "ai" as const,
        },
      ],
      workoutCalories: { "w-1": 310 },
      rawNote: "Morning smoothie",
    };

    const parsed = parseMealNotesPayload(serializeMealNotesPayload(payload));
    expect(parsed).toEqual(payload);

    const legacy = parseMealNotesPayload("Oats and banana for breakfast");
    expect(legacy.meals).toEqual([]);
    expect(legacy.rawNote).toBe("Oats and banana for breakfast");
    expect(legacy.targets).toEqual(DEFAULT_NUTRITION_TARGETS);
  });

  it("converts water units cleanly to ml", () => {
    expect(waterToMl(null, "glass")).toBe(0);
    expect(waterToMl(4, "glass")).toBe(1000);
    expect(waterToMl(1500, "ml")).toBe(1500);
  });

  it("parses Indian/everyday meals locally and builds a calm monitor sentence", () => {
    const meal = parseMealLocally("2 roti, 1 bowl daal, 1 banana");
    expect(meal.source).toBe("local");
    expect(meal.kcal).toBeGreaterThan(400);
    expect(meal.protein_g).toBeGreaterThan(10);

    const totals = sumMealTotals([meal]);
    expect(totals.kcal).toBe(meal.kcal);

    expect(
      buildHealthMonitorNote({
        kcalEaten: 0,
        proteinEaten: 0,
        workoutKcalBurnt: 0,
        targets: DEFAULT_NUTRITION_TARGETS,
      }),
    ).toContain("Log your first meal");

    const activeNote = buildHealthMonitorNote({
      kcalEaten: 1800,
      proteinEaten: 90,
      workoutKcalBurnt: 300,
      targets: DEFAULT_NUTRITION_TARGETS,
    });
    expect(activeNote).toContain("900 kcal remaining");
    expect(activeNote).toContain("20g protein to go");
  });
});
