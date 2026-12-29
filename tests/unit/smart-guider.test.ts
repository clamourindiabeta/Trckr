import { describe, expect, it } from "vitest";
import {
  buildSmartGuiderReport,
  computeMonthlyMedals,
  formatWrappedShareText,
  parseReviewNotesPayload,
  serializeReviewNotesPayload,
} from "@/lib/reviews/smart-guider";
import type { MonthlyResetData } from "@/types/review";

function makeData(overrides: Partial<MonthlyResetData> = {}): MonthlyResetData {
  return {
    today: "2027-01-20",
    monthStart: "2027-01-01",
    range: { start: "2027-01-01", end: "2027-01-31" },
    previousMonthStart: "2026-12-01",
    nextMonthStart: "2027-02-01",
    isCurrentOrFutureMonth: true,
    availableMonths: ["2027-01-01", "2026-12-01"],
    review: null,
    plannedItems: 20,
    completedItems: 16,
    averagePct: 82,
    successRate: 82,
    points: { points: 540, level: 2, toNext: 460, levelProgressPct: 8 },
    streaks: { currentStreak: 12, bestStreak: 24 },
    habitRows: [],
    strongestHabit: null,
    weakestHabit: null,
    taskSummary: { total: 4, done: 3, pending: 1, overdue: 0 },
    unfinishedTasks: [],
    goals: [
      {
        id: "g-1",
        title: "Save ₹15,000",
        status: "completed",
        currentValue: 15000,
        targetValue: 15000,
        unit: "INR",
        percentage: 100,
        health: "done",
      },
    ],
    healthSummary: {
      avgSleepHours: 6.8,
      sleepTargetHours: 8,
      sleepDaysLogged: 15,
      weekendAvgSleep: 5.9,
      weekdayAvgSleep: 7.3,
      totalSteps: 172400,
      stepsTargetMonthly: 160000,
      stepsDaysLogged: 20,
      workoutsCount: 6,
      workoutsGoalMonthly: 12,
      waterTargetDaysHit: 7,
      waterTargetGlasses: 8,
    },
    financeSummary: {
      currency: "INR",
      income: 30000,
      expense: 13600,
      netSavings: 16400,
      foodSpend: 4200,
      foodBudget: 3000,
    },
    errors: [],
    ...overrides,
  };
}

describe("Smart Guider & Monthly Reset helpers", () => {
  it("round-trips structured review notes JSON and preserves legacy text", () => {
    const meta = {
      version: 1 as const,
      rating: 4,
      sentiment: "Felt productive overall",
      selectedActions: ["fix-sleep"],
      carryForwardGoals: true,
      journal: "Anchor weekends earlier.",
    };
    expect(parseReviewNotesPayload(serializeReviewNotesPayload(meta))).toEqual(meta);

    const legacy = parseReviewNotesPayload("Old reflection note");
    expect(legacy.journal).toBe("Old reflection note");
    expect(legacy.rating).toBe(0);
  });

  it("computes earned vs locked medals from real monthly metrics", () => {
    const medals = computeMonthlyMedals(makeData());
    const byId = new Map(medals.map((m) => [m.id, m.earned]));
    expect(byId.get("hydrated")).toBe(true);
    expect(byId.get("sleep-star")).toBe(false);
    expect(byId.get("saver")).toBe(true);
    expect(byId.get("deep-focus")).toBe(true);
    expect(byId.get("consistent")).toBe(true);
    expect(byId.get("goal-getter")).toBe(true);
  });

  it("diagnoses weekend sleep drops, workout gaps, and food overspending", () => {
    const report = buildSmartGuiderReport(makeData());
    expect(report.mistakes.some((m) => m.includes("Weekend Sleep Drop"))).toBe(true);
    expect(report.mistakes.some((m) => m.includes("Workout Gap"))).toBe(true);
    expect(report.mistakes.some((m) => m.includes("Food Budget Leakage"))).toBe(true);
    expect(report.actions).toHaveLength(3);
    expect(report.gaps.find((g) => g.id === "steps")?.tone).toBe("sage");
    expect(report.gaps.find((g) => g.id === "sleep")?.tone).toBe("coral");
  });

  it("formats a clean shareable Month Wrapped summary", () => {
    const text = formatWrappedShareText("January 2027", makeData(), 4);
    expect(text).toContain("TRCKR Month Wrapped · January 2027");
    expect(text).toContain("Habit score: 82%");
    expect(text).toContain("Rating: 4/5");
  });
});
