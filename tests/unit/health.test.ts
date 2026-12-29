import { describe, expect, it } from "vitest";
import {
  calculateHealthAverages,
  isHealthCategory,
  mapHealthDbError,
  validateHealthLogInput,
  validateHealthTargets,
  validateWorkoutInput,
} from "@/lib/validations/health";
import type { HealthLog, WorkoutLog } from "@/types/health";

function makeLog(overrides: Partial<HealthLog>): HealthLog {
  return {
    id: overrides.id ?? "l1",
    user_id: "u1",
    local_date: overrides.local_date ?? "2026-12-29",
    water_value: overrides.water_value ?? null,
    water_unit: overrides.water_unit ?? "glass",
    sleep_hours: overrides.sleep_hours ?? null,
    steps: overrides.steps ?? null,
    meal_notes: null,
    weight: null,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    version: 1,
  };
}

describe("health validation", () => {
  it("accepts valid health entries and treats blank fields as null", () => {
    const res = validateHealthLogInput({
      local_date: "2026-12-29",
      water_value: "8",
      water_unit: "glass",
      sleep_hours: "7.5",
      steps: "8500",
      meal_notes: "  Oats & fruit ",
      weight: "68.2",
    });
    expect(res.error).toBeNull();
    expect(res.normalized).toEqual({
      local_date: "2026-12-29",
      water_value: 8,
      water_unit: "glass",
      sleep_hours: 7.5,
      steps: 8500,
      meal_notes: "Oats & fruit",
      weight: 68.2,
    });

    const empty = validateHealthLogInput({
      local_date: "2026-12-29",
      water_value: "",
      water_unit: "ml",
      sleep_hours: "",
      steps: "",
      meal_notes: "",
      weight: "",
    });
    expect(empty.error).toBeNull();
    expect(empty.normalized?.water_value).toBeNull();
    expect(empty.normalized?.sleep_hours).toBeNull();
    expect(empty.normalized?.steps).toBeNull();
  });

  it("rejects out-of-range sleep, negative steps, zero weight, and invalid units", () => {
    const res = validateHealthLogInput({
      local_date: "2026-12-29",
      water_value: "-1",
      water_unit: "liters",
      sleep_hours: "25",
      steps: "-10",
      meal_notes: "",
      weight: "0",
    });
    expect(res.normalized).toBeNull();
    expect(res.fieldErrors.water_value).toBeTruthy();
    expect(res.fieldErrors.water_unit).toBeTruthy();
    expect(res.fieldErrors.sleep_hours).toBeTruthy();
    expect(res.fieldErrors.steps).toBeTruthy();
    expect(res.fieldErrors.weight).toBeTruthy();
  });

  it("validates workouts and daily targets strictly", () => {
    expect(
      validateWorkoutInput({ local_date: "2026-12-29", workout_type: "", duration_minutes: "30" }).error,
    ).toBeTruthy();
    expect(
      validateWorkoutInput({ local_date: "2026-12-29", workout_type: "Walk", duration_minutes: "0" }).error,
    ).toBeTruthy();
    expect(
      validateWorkoutInput({ local_date: "2026-12-29", workout_type: "Walk", duration_minutes: "45" }).normalized,
    ).toEqual({ local_date: "2026-12-29", workout_type: "Walk", duration_minutes: 45 });

    expect(
      validateHealthTargets({ water_target: "0", steps_target: "8000", sleep_target: "" }).error,
    ).toBeTruthy();
    expect(
      validateHealthTargets({ water_target: "10", steps_target: "10000", sleep_target: "8" }).normalized,
    ).toEqual({ water_target: 10, steps_target: 10000, sleep_target: 8 });
  });
});

describe("health averages (empty days excluded per spec §9.10)", () => {
  it("never counts missing or null days as zero", () => {
    const logs: HealthLog[] = [
      makeLog({ id: "l1", water_value: 8, sleep_hours: 8, steps: 9000 }),
      makeLog({ id: "l2", water_value: 6, sleep_hours: null, steps: null }),
      makeLog({ id: "l3", water_value: 1500, water_unit: "ml", sleep_hours: 6, steps: 7000 }),
    ];
    const workouts: WorkoutLog[] = [
      {
        id: "w1",
        user_id: "u1",
        local_date: "2026-12-29",
        workout_type: "Walk",
        duration_minutes: 30,
        created_at: "",
        updated_at: "",
        deleted_at: null,
        version: 1,
      },
      {
        id: "w2",
        user_id: "u1",
        local_date: "2026-12-29",
        workout_type: "Stretch",
        duration_minutes: 15,
        created_at: "",
        updated_at: "",
        deleted_at: null,
        version: 1,
      },
    ];

    expect(calculateHealthAverages(logs, workouts)).toEqual({
      avgWaterGlasses: 7,
      waterDaysLogged: 2, // ml day excluded from glasses average
      avgSleepHours: 7,
      sleepDaysLogged: 2,
      avgSteps: 8000,
      stepsDaysLogged: 2,
      totalWorkoutMinutes: 45,
      workoutCount: 2,
    });

    expect(isHealthCategory("Fitness")).toBe(true);
    expect(isHealthCategory("Work")).toBe(false);
    expect(mapHealthDbError("Failed to fetch")).toMatch(/no connection/i);
  });
});
