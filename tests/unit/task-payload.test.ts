import { describe, expect, it } from "vitest";
import {
  isGenuineNetworkError,
  mapTaskDbError,
  toPostgresTime,
  validateTaskInput,
} from "@/lib/validations/task";

describe("task insert payload normalization and error handling", () => {
  it("normalizes the exact 'call gf' task payload with UI labels and HH:MM start time", () => {
    const res = validateTaskInput({
      title: "call gf",
      notes: "",
      category: "",
      due_date: "2026-12-29",
      start_time: "09:28",
      duration_minutes: "",
      priority: "Normal",
      status: "Not started",
    });

    expect(res.errors).toEqual({});
    expect(res.normalized).toEqual({
      title: "call gf",
      notes: null,
      category: null,
      due_date: "2026-12-29",
      start_time: "09:28",
      duration_minutes: null,
      priority: "normal",
      status: "not_started",
    });
    expect(toPostgresTime(res.normalized?.start_time)).toBe("09:28:00");
    expect(toPostgresTime(null)).toBeNull();
  });

  it("parses valid duration_minutes strictly and rejects decimals or NaN", () => {
    const ok = validateTaskInput({
      title: "Workout",
      notes: "Upper body",
      category: "Health",
      due_date: "2026-12-29",
      start_time: "18:00",
      duration_minutes: "45",
      priority: "high",
      status: "in_progress",
    });
    expect(ok.normalized?.duration_minutes).toBe(45);

    const bad = validateTaskInput({
      title: "Workout",
      notes: "",
      category: "",
      due_date: "2026-12-29",
      start_time: "",
      duration_minutes: "45.5",
      priority: "normal",
      status: "not_started",
    });
    expect(bad.normalized).toBeNull();
    expect(bad.errors.duration_minutes).toBeTruthy();
  });

  it("distinguishes genuine network failures from database/validation errors", () => {
    expect(isGenuineNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isGenuineNetworkError(new Error("invalid input syntax for type time"))).toBe(false);
    expect(mapTaskDbError("violates foreign key constraint", "23503")).toMatch(/goal/i);
    expect(mapTaskDbError("violates check constraint", "23514")).toMatch(/invalid/i);
    expect(mapTaskDbError("row-level security", "42501")).toMatch(/permission/i);
    expect(mapTaskDbError("invalid input syntax", "22P02")).toMatch(/format/i);
  });
});
