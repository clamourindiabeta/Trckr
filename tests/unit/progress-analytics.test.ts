import { describe, expect, it } from "vitest";
import {
  buildHolisticCategories,
  buildProgressInsights,
  buildProgressMilestones,
  computeAscentStats,
  computeMomentumScore,
} from "@/lib/progress/analytics";

describe("progress analytics helpers", () => {
  it("computes momentum score without punishing missing pillars", () => {
    expect(
      computeMomentumScore({
        habitsPct: 90,
        healthPct: null,
        tasksPct: 80,
        financesPct: null,
      }),
    ).toBe(86);

    expect(
      computeMomentumScore({
        habitsPct: null,
        healthPct: null,
        tasksPct: null,
        financesPct: null,
      }),
    ).toBe(0);
  });

  it("maps momentum percentage to mountain ascent meters", () => {
    expect(computeAscentStats(96, 5000)).toEqual({
      ascentMeters: 4800,
      ascentPeakMeters: 5000,
      ascentPct: 96,
    });
  });

  it("identifies strongest and focus holistic categories", () => {
    const bundle = buildHolisticCategories({
      habitsPct: 92,
      healthPct: 82,
      tasksPct: 84,
      financesPct: 78,
      contentPct: 60,
    });

    expect(bundle.categories).toHaveLength(5);
    expect(bundle.strongestCategory).toBe("Habits");
    expect(bundle.focusCategory).toBe("Content & Vision");
  });

  it("builds milestones and real weekday insights", () => {
    const milestones = buildProgressMilestones({
      bestStreak: 52,
      level: 7,
      points: 5913,
      daysOverStepsTarget: 21,
      goalsDone: 2,
      goalsTotal: 4,
    });
    expect(milestones[0]?.done).toBe(true);
    expect(milestones[2]?.done).toBe(true);
    expect(milestones[3]?.done).toBe(false);

    const insights = buildProgressInsights({
      scores: [
        { localDate: "2026-12-29", planned: 5, done: 5, percentage: 100 }, // Tue
        { localDate: "2026-12-30", planned: 5, done: 3, percentage: 60 }, // Wed
      ],
      strongestHabit: {
        habitId: "h-1",
        name: "Morning walk",
        dueDays: 13,
        doneDays: 13,
        percentage: 100,
      },
      avgSleepHours: 6.8,
      sleepTargetHours: 8,
      weekendSleepDrop: 1.2,
      taskSummary: { total: 10, done: 8, pending: 2, overdue: 0 },
    });

    expect(insights[0]?.detail).toContain("Tuesday");
    expect(insights[1]?.detail).toContain("Morning walk");
    expect(insights[2]?.detail).toContain("1.2h");
  });
});
