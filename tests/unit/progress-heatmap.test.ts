import { describe, expect, it } from "vitest";
import {
  buildContributionHeatmap,
  resolveHeatLevel,
} from "@/lib/data/progress-heatmap";

describe("GitHub-style contribution heatmap builder", () => {
  it("maps activity counts across all 5 intensity levels", () => {
    expect(resolveHeatLevel(0, 0, false).level).toBe(0);
    expect(resolveHeatLevel(1, 0, false).level).toBe(1);
    expect(resolveHeatLevel(1, 1, false).level).toBe(2);
    expect(resolveHeatLevel(2, 2, true).level).toBe(3);
    expect(resolveHeatLevel(4, 2, true).level).toBe(4);
    expect(resolveHeatLevel(4, 2, true).scorePct).toBe(100);
  });

  it("builds a 52x7 grid and computes active days, current streak, and longest streak", () => {
    const map = {
      "2026-12-26": { habitsDone: 2, tasksDone: 1, healthLogged: false },
      "2026-12-27": { habitsDone: 3, tasksDone: 2, healthLogged: true },
      "2026-12-28": { habitsDone: 1, tasksDone: 0, healthLogged: false },
      "2026-12-20": { habitsDone: 4, tasksDone: 2, healthLogged: true },
    };

    const grid = buildContributionHeatmap("2026-12-29", map);
    expect(grid.weeks).toHaveLength(52);
    expect(grid.weeks.every((w) => w.length === 7)).toBe(true);
    expect(grid.totalActiveDays).toBe(4);
    expect(grid.longestStreak).toBe(3);
    // Today (Dec 29) has 0 logs, so streak ending yesterday (Dec 26-28) still counts as 3.
    expect(grid.currentStreak).toBe(3);
  });
});
