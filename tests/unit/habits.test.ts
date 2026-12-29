import { describe, expect, it } from "vitest";
import {
  formatHabitScheduleSummary,
  isHabitScheduleType,
  isValidUuid,
  mapHabitDbError,
  validateHabitInput,
} from "@/lib/validations/habit";
import type { HabitFormInput } from "@/types/habit";

const baseInput: HabitFormInput = {
  name: "Morning walk",
  description: "20 minutes outdoors",
  category: "Health",
  start_date: "2026-12-29",
  end_date: "",
  schedule_type: "daily",
  weekdays: [],
  interval_days: "",
  priority: "normal",
  target_count: "",
  duration_minutes: "20",
};

describe("habit validation", () => {
  it("normalizes a valid daily habit and clears unused schedule fields", () => {
    const result = validateHabitInput({
      ...baseInput,
      weekdays: [1, 3],
      interval_days: "4",
    });

    expect(result.errors).toEqual({});
    expect(result.normalized).toEqual({
      name: "Morning walk",
      description: "20 minutes outdoors",
      category: "Health",
      start_date: "2026-12-29",
      end_date: null,
      schedule_type: "daily",
      weekdays: [],
      interval_days: null,
      priority: "normal",
      target_count: null,
      duration_minutes: 20,
    });
  });

  it("validates weekday schedule deduplication and sorting (1..7)", () => {
    const missing = validateHabitInput({
      ...baseInput,
      schedule_type: "weekdays",
      weekdays: [],
    });
    expect(missing.normalized).toBeNull();
    expect(missing.errors.weekdays).toBeTruthy();

    const valid = validateHabitInput({
      ...baseInput,
      schedule_type: "weekdays",
      weekdays: [5, 1, 3, 1, 9],
    });
    expect(valid.errors).toEqual({});
    expect(valid.normalized?.weekdays).toEqual([1, 3, 5]);
  });

  it("validates interval schedules strictly", () => {
    expect(
      validateHabitInput({
        ...baseInput,
        schedule_type: "interval",
        interval_days: "0",
      }).errors.interval_days,
    ).toBeTruthy();

    expect(
      validateHabitInput({
        ...baseInput,
        schedule_type: "interval",
        interval_days: "2.5",
      }).errors.interval_days,
    ).toBeTruthy();

    const valid = validateHabitInput({
      ...baseInput,
      schedule_type: "interval",
      interval_days: "3",
    });
    expect(valid.normalized?.interval_days).toBe(3);
  });

  it("rejects empty names, invalid dates, end_date < start_date, and invalid numeric fields", () => {
    const result = validateHabitInput({
      ...baseInput,
      name: "   ",
      start_date: "2026-12-29",
      end_date: "2026-12-20",
      priority: "urgent",
      target_count: "-2",
      duration_minutes: "0",
    });

    expect(result.normalized).toBeNull();
    expect(result.errors.name).toBeTruthy();
    expect(result.errors.end_date).toBeTruthy();
    expect(result.errors.priority).toBeTruthy();
    expect(result.errors.target_count).toBeTruthy();
    expect(result.errors.duration_minutes).toBeTruthy();
  });

  it("validates schedule type guards and UUIDs", () => {
    expect(isHabitScheduleType("daily")).toBe(true);
    expect(isHabitScheduleType("monthly")).toBe(false);
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
  });

  it("formats schedule summaries clearly", () => {
    expect(
      formatHabitScheduleSummary({
        schedule_type: "daily",
        weekdays: [],
        interval_days: null,
      }),
    ).toBe("Every day");
    expect(
      formatHabitScheduleSummary({
        schedule_type: "weekdays",
        weekdays: [1, 3, 5],
        interval_days: null,
      }),
    ).toBe("Mon, Wed, Fri");
    expect(
      formatHabitScheduleSummary({
        schedule_type: "interval",
        weekdays: [],
        interval_days: 3,
      }),
    ).toBe("Every 3 days");
  });

  it("maps network, permission, and constraint database errors cleanly", () => {
    expect(mapHabitDbError("Failed to fetch")).toMatch(/no connection/i);
    expect(mapHabitDbError("new row violates row-level security")).toMatch(
      /do not have permission/i,
    );
    expect(mapHabitDbError("violates check constraint")).toMatch(/check the habit/i);
  });
});
