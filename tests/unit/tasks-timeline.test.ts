import { describe, expect, it } from "vitest";
import {
  clampDurationMinutes,
  computeTimelineLayouts,
  formatDaySwitcherLabel,
  formatHourLabel,
  HOUR_HEIGHT_PX,
  minutesToTimeString,
  parseTimeToMinutes,
  snapMinutes,
  yOffsetToSnappedMinutes,
} from "@/lib/tasks/timeline";
import type { Todo } from "@/types/task";

function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    id: "t-1",
    user_id: "u-1",
    title: "Deep work",
    notes: null,
    category: null,
    due_date: "2026-12-29",
    original_due_date: "2026-12-29",
    start_time: "09:00:00",
    duration_minutes: 60,
    priority: "normal",
    status: "not_started",
    completed_at: null,
    goal_id: null,
    recurrence_rule: null,
    created_at: "2026-12-29T00:00:00Z",
    updated_at: "2026-12-29T00:00:00Z",
    deleted_at: null,
    version: 1,
    ...overrides,
  };
}

describe("tasks timeline helpers", () => {
  it("parses and formats HH:MM time strings safely", () => {
    expect(parseTimeToMinutes("00:00:00")).toBe(0);
    expect(parseTimeToMinutes("09:30")).toBe(570);
    expect(parseTimeToMinutes("23:45:00")).toBe(1425);
    expect(parseTimeToMinutes("24:00")).toBeNull();
    expect(parseTimeToMinutes(null)).toBeNull();

    expect(minutesToTimeString(0)).toBe("00:00");
    expect(minutesToTimeString(570)).toBe("09:30");
    expect(minutesToTimeString(1600)).toBe("23:59");
    expect(formatHourLabel(8)).toBe("08:00");
    expect(formatDaySwitcherLabel("2026-12-29")).toBe("Tue 29 Dec");
  });

  it("snaps drops and clamps duration within 24 hours", () => {
    expect(snapMinutes(44, 30)).toBe(30);
    expect(snapMinutes(46, 30)).toBe(60);
    expect(snapMinutes(1435, 30)).toBe(1410);

    expect(yOffsetToSnappedMinutes(HOUR_HEIGHT_PX * 8.4, HOUR_HEIGHT_PX, 30)).toBe(510);
    expect(clampDurationMinutes(5, 600, 15)).toBe(15);
    expect(clampDurationMinutes(180, 23 * 60, 15)).toBe(60);
  });

  it("places overlapping blocks in separate lanes", () => {
    const layout = computeTimelineLayouts([
      makeTodo({ id: "a", start_time: "09:00:00", duration_minutes: 90 }),
      makeTodo({ id: "b", start_time: "09:30:00", duration_minutes: 60 }),
      makeTodo({ id: "c", start_time: "12:00:00", duration_minutes: 30 }),
    ]);

    const a = layout.find((x) => x.todo.id === "a");
    const b = layout.find((x) => x.todo.id === "b");
    const c = layout.find((x) => x.todo.id === "c");

    expect(a?.totalLanes).toBe(2);
    expect(b?.totalLanes).toBe(2);
    expect(a?.lane).not.toBe(b?.lane);
    expect(c?.totalLanes).toBe(1);
    expect(c?.lane).toBe(0);
  });
});
