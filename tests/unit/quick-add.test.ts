import { describe, expect, it } from "vitest";
import {
  buildQuickHabitInput,
  buildQuickTaskInput,
  shouldIgnoreQuickAddShortcut,
} from "@/components/quick-add/quick-add-helpers";
import { validateHabitInput } from "@/lib/validations/habit";
import { validateTaskInput } from "@/lib/validations/task";

describe("Quick Add helpers (reusing habit and task validation)", () => {
  it("builds a valid task payload passing validateTaskInput", () => {
    const payload = buildQuickTaskInput({
      title: "Buy groceries",
      dueDate: "2026-12-29",
      priority: "high",
    });
    const result = validateTaskInput(payload);
    expect(result.errors).toEqual({});
    expect(result.normalized).toEqual({
      title: "Buy groceries",
      notes: null,
      category: null,
      due_date: "2026-12-29",
      start_time: null,
      duration_minutes: null,
      priority: "high",
      status: "not_started",
    });
  });

  it("rejects empty quick task titles via shared validation", () => {
    const payload = buildQuickTaskInput({
      title: "   ",
      dueDate: "2026-12-29",
      priority: "normal",
    });
    const result = validateTaskInput(payload);
    expect(result.normalized).toBeNull();
    expect(result.errors.title).toBeTruthy();
  });

  it("builds valid daily, weekday, and interval habit payloads passing validateHabitInput", () => {
    const daily = validateHabitInput(
      buildQuickHabitInput({
        name: "Stretch",
        startDate: "2026-12-29",
        scheduleType: "daily",
        weekdays: [1, 2],
        intervalDays: "3",
        priority: "normal",
      }),
    );
    expect(daily.errors).toEqual({});
    expect(daily.normalized?.weekdays).toEqual([]);
    expect(daily.normalized?.interval_days).toBeNull();

    const weekdays = validateHabitInput(
      buildQuickHabitInput({
        name: "Run",
        startDate: "2026-12-29",
        scheduleType: "weekdays",
        weekdays: [1, 3, 5],
        intervalDays: "",
        priority: "high",
      }),
    );
    expect(weekdays.errors).toEqual({});
    expect(weekdays.normalized?.weekdays).toEqual([1, 3, 5]);

    const invalidInterval = validateHabitInput(
      buildQuickHabitInput({
        name: "Journal",
        startDate: "2026-12-29",
        scheduleType: "interval",
        weekdays: [],
        intervalDays: "0",
        priority: "low",
      }),
    );
    expect(invalidInterval.normalized).toBeNull();
    expect(invalidInterval.errors.interval_days).toBeTruthy();
  });

  it("ignores keyboard shortcut N inside editable controls or with modifiers", () => {
    expect(shouldIgnoreQuickAddShortcut({ tagName: "INPUT" })).toBe(true);
    expect(shouldIgnoreQuickAddShortcut({ tagName: "TEXTAREA" })).toBe(true);
    expect(shouldIgnoreQuickAddShortcut({ tagName: "SELECT" })).toBe(true);
    expect(shouldIgnoreQuickAddShortcut({ isContentEditable: true })).toBe(true);
    expect(shouldIgnoreQuickAddShortcut({ tagName: "BODY", ctrlKey: true })).toBe(true);
    expect(shouldIgnoreQuickAddShortcut({ tagName: "BODY", metaKey: true })).toBe(true);
    expect(shouldIgnoreQuickAddShortcut({ tagName: "BODY" })).toBe(false);
    expect(shouldIgnoreQuickAddShortcut({ tagName: "MAIN" })).toBe(false);
  });
});
