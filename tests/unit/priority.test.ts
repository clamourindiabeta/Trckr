import { describe, expect, it } from "vitest";
import {
  PRIORITY_ORDER,
  compareDayItems,
  comparePriorities,
  getPriorityBgVar,
  getPriorityColorVar,
  getPriorityIcon,
  getPriorityLabel,
  getPriorityRank,
  isPriorityLevel,
  parsePriority,
  sortByPriority,
  type PriorityLevel,
  type SortableDayItem,
} from "@/lib/priority";

describe("priority metadata and parsing", () => {
  it("defines labels, icons, ordering, and CSS token vars for all four levels", () => {
    expect(PRIORITY_ORDER).toEqual(["critical", "high", "normal", "low"]);
    expect(getPriorityLabel("critical")).toBe("Critical");
    expect(getPriorityLabel("high")).toBe("High");
    expect(getPriorityLabel("normal")).toBe("Normal");
    expect(getPriorityLabel("low")).toBe("Low");

    expect(getPriorityIcon("critical")).toBe("diamond");
    expect(getPriorityIcon("high")).toBe("triangle");
    expect(getPriorityIcon("normal")).toBe("circle");
    expect(getPriorityIcon("low")).toBe("circle-hollow");

    expect(getPriorityColorVar("critical")).toBe("var(--priority-critical)");
    expect(getPriorityBgVar("normal")).toBe("var(--priority-normal-bg)");
    expect(getPriorityRank("critical")).toBeLessThan(getPriorityRank("low"));
  });

  it("validates and parses priority safely with fallback", () => {
    expect(isPriorityLevel("critical")).toBe(true);
    expect(isPriorityLevel("urgent")).toBe(false);
    expect(parsePriority(" HIGH ")).toBe("high");
    expect(parsePriority("invalid")).toBe("normal");
    expect(parsePriority(null, "low")).toBe("low");
  });
});

describe("priority comparison and sorting", () => {
  it("sorts priorities Critical -> High -> Normal -> Low without mutating input", () => {
    const input: Array<{ id: string; p: PriorityLevel }> = [
      { id: "a", p: "low" },
      { id: "b", p: "normal" },
      { id: "c", p: "critical" },
      { id: "d", p: "high" },
    ];
    const sorted = sortByPriority(input, (x) => x.p);
    expect(sorted.map((x) => x.p)).toEqual(["critical", "high", "normal", "low"]);
    expect(input.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(comparePriorities("critical", "high")).toBeLessThan(0);
    expect(comparePriorities("low", "normal")).toBeGreaterThan(0);
  });

  it("sorts day items per spec §9.2 (overdue, timed, untimed by priority, done last)", () => {
    const today = "2027-01-01" as const;
    const items: Array<SortableDayItem & { id: string }> = [
      { id: "done-critical", dueDate: today, startTime: "08:00", priority: "critical", done: true },
      { id: "untimed-low", dueDate: today, startTime: null, priority: "low", done: false, createdAt: "2027-01-01T01:00:00Z" },
      { id: "timed-10-normal", dueDate: today, startTime: "10:00", priority: "normal", done: false },
      { id: "timed-09-low", dueDate: today, startTime: "09:00", priority: "low", done: false },
      { id: "timed-09-high", dueDate: today, startTime: "09:00", priority: "high", done: false },
      { id: "untimed-critical", dueDate: today, startTime: null, priority: "critical", done: false, createdAt: "2027-01-01T02:00:00Z" },
      { id: "overdue-high", dueDate: "2026-12-31", startTime: null, priority: "high", done: false },
      { id: "overdue-critical", dueDate: "2026-12-30", startTime: null, priority: "critical", done: false },
    ];

    const sorted = [...items].sort((a, b) => compareDayItems(a, b, today));
    expect(sorted.map((item) => item.id)).toEqual([
      "overdue-critical",
      "overdue-high",
      "timed-09-high",
      "timed-09-low",
      "timed-10-normal",
      "untimed-critical",
      "untimed-low",
      "done-critical",
    ]);
  });
});
