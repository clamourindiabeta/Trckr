import { describe, expect, it } from "vitest";
import {
  isTodoStatus,
  mapTaskDbError,
  normalizeStartTime,
  sortTodos,
  validateTaskInput,
} from "@/lib/validations/task";
import type { Todo, TodoFormInput } from "@/types/task";

const baseInput: TodoFormInput = {
  title: "Submit invoice",
  notes: "Send PDF to accounting",
  category: "Work",
  due_date: "2026-12-29",
  start_time: "09:30",
  duration_minutes: "30",
  priority: "high",
  status: "not_started",
};

function makeTodo(overrides: Partial<Todo> & Pick<Todo, "id">): Todo {
  return {
    user_id: "user-1",
    title: "Task",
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

describe("task validation", () => {
  it("normalizes a valid task payload", () => {
    const result = validateTaskInput(baseInput);
    expect(result.errors).toEqual({});
    expect(result.normalized).toEqual({
      title: "Submit invoice",
      notes: "Send PDF to accounting",
      category: "Work",
      due_date: "2026-12-29",
      start_time: "09:30",
      duration_minutes: 30,
      priority: "high",
      status: "not_started",
    });
  });

  it("handles optional blank fields cleanly", () => {
    const result = validateTaskInput({
      ...baseInput,
      notes: "",
      category: "",
      start_time: "",
      duration_minutes: "",
    });
    expect(result.errors).toEqual({});
    expect(result.normalized?.notes).toBeNull();
    expect(result.normalized?.category).toBeNull();
    expect(result.normalized?.start_time).toBeNull();
    expect(result.normalized?.duration_minutes).toBeNull();
  });

  it("rejects empty title, invalid due date, invalid time, duration, priority, and status", () => {
    const result = validateTaskInput({
      ...baseInput,
      title: "   ",
      due_date: "2026-02-30",
      start_time: "25:00",
      duration_minutes: "-5",
      priority: "urgent",
      status: "archived",
    });
    expect(result.normalized).toBeNull();
    expect(result.errors.title).toBeTruthy();
    expect(result.errors.due_date).toBeTruthy();
    expect(result.errors.start_time).toBeTruthy();
    expect(result.errors.duration_minutes).toBeTruthy();
    expect(result.errors.priority).toBeTruthy();
    expect(result.errors.status).toBeTruthy();
  });

  it("validates status enum and start time normalization", () => {
    expect(isTodoStatus("not_started")).toBe(true);
    expect(isTodoStatus("in_progress")).toBe(true);
    expect(isTodoStatus("done")).toBe(true);
    expect(isTodoStatus("cancelled")).toBe(true);
    expect(isTodoStatus("completed")).toBe(false);
    expect(normalizeStartTime("08:15:00")).toBe("08:15");
    expect(normalizeStartTime("99:00")).toBeNull();
  });
});

describe("task sorting and error mapping", () => {
  it("sorts overdue, timed, untimed by priority, and done/cancelled last", () => {
    const today = "2026-12-29" as const;
    const todos = [
      makeTodo({ id: "done", status: "done", priority: "critical", start_time: "07:00" }),
      makeTodo({ id: "cancelled", status: "cancelled", priority: "high" }),
      makeTodo({ id: "untimed-low", priority: "low" }),
      makeTodo({ id: "untimed-high", priority: "high" }),
      makeTodo({ id: "timed-11", start_time: "11:00", priority: "normal" }),
      makeTodo({ id: "timed-09-low", start_time: "09:00", priority: "low" }),
      makeTodo({ id: "timed-09-crit", start_time: "09:00", priority: "critical" }),
      makeTodo({ id: "overdue-normal", due_date: "2026-12-28", priority: "normal" }),
      makeTodo({ id: "overdue-crit", due_date: "2026-12-27", priority: "critical" }),
    ];

    expect(sortTodos(todos, today).map((t) => t.id)).toEqual([
      "overdue-crit",
      "overdue-normal",
      "timed-09-crit",
      "timed-09-low",
      "timed-11",
      "untimed-high",
      "untimed-low",
      "done",
      "cancelled",
    ]);
  });

  it("maps Supabase task errors clearly", () => {
    expect(mapTaskDbError("Failed to fetch")).toMatch(/no connection/i);
    expect(mapTaskDbError("row-level security")).toMatch(/do not have permission/i);
  });
});
