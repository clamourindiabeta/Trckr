import { describe, expect, it } from "vitest";
import {
  buildYearGardenBeds,
  calculateGardenMilestones,
  getDeterministicPlantVariant,
  getPlantStage,
} from "@/lib/year-garden/helpers";

describe("year garden plant stages (spec §5.1)", () => {
  it("maps planned & percentage strictly to soil, seed, sprout, leaf, and flower", () => {
    expect(getPlantStage(0, null)).toBe("soil");
    expect(getPlantStage(0, 0)).toBe("soil");
    expect(getPlantStage(4, 0)).toBe("seed");
    expect(getPlantStage(4, 1)).toBe("sprout");
    expect(getPlantStage(4, 39)).toBe("sprout");
    expect(getPlantStage(4, 40)).toBe("leaf");
    expect(getPlantStage(4, 79)).toBe("leaf");
    expect(getPlantStage(4, 80)).toBe("flower");
    expect(getPlantStage(4, 100)).toBe("flower");
  });

  it("generates deterministic organic plant variants per date", () => {
    const a = getDeterministicPlantVariant("2026-12-29");
    const b = getDeterministicPlantVariant("2026-12-29");
    expect(a).toEqual(b);
    expect(a.scale).toBeGreaterThanOrEqual(0.92);
    expect(a.scale).toBeLessThanOrEqual(1.08);
  });
});

describe("year garden monthly beds and milestones", () => {
  it("builds 12 beds with 366 days in leap years and 365 in standard years", () => {
    const leap = buildYearGardenBeds({
      year: 2028,
      today: "2028-12-31",
      scores: [],
      habitLogsByDate: new Map(),
      tasksByDate: new Map(),
    });
    expect(leap.beds).toHaveLength(12);
    expect(leap.beds[1].days).toHaveLength(29);
    expect(leap.totalDaysInYear).toBe(366);
    expect(leap.bestMonth).toBeNull();

    const regular = buildYearGardenBeds({
      year: 2027,
      today: "2027-12-31",
      scores: [
        { localDate: "2027-01-05", planned: 4, done: 4, percentage: 100 },
        { localDate: "2027-02-10", planned: 4, done: 2, percentage: 50 },
      ],
      habitLogsByDate: new Map([
        ["2027-01-05", [{ id: "h1", title: "Read", done: true }]],
      ]),
      tasksByDate: new Map([
        [
          "2027-01-05",
          [
            { id: "t1", title: "Email", done: true },
            { id: "t2", title: "Draft", done: false },
          ],
        ],
      ]),
    });
    expect(regular.totalDaysInYear).toBe(365);
    expect(regular.totalHabitsDone).toBe(1);
    expect(regular.totalTasksDone).toBe(1);
    expect(regular.yearPoints).toBe(15); // 10 + 5
    expect(regular.flowerDays).toBe(1);
    expect(regular.bestMonth?.label).toBe("Jan");
    expect(regular.beds[0].days[4].stage).toBe("flower");
    expect(regular.beds[1].days[9].stage).toBe("leaf");
  });

  it("calculates display-only milestones accurately", () => {
    const milestones = calculateGardenMilestones({
      flowerDays: 10,
      bestStreak: 7,
      yearPoints: 520,
      completedGoalsInYear: 0,
    });
    const byId = new Map(milestones.map((m) => [m.id, m]));
    expect(byId.get("first-bloom")?.achieved).toBe(true);
    expect(byId.get("week-streak")?.achieved).toBe(true);
    expect(byId.get("thirty-blooms")?.achieved).toBe(false);
    expect(byId.get("points-500")?.achieved).toBe(true);
    expect(byId.get("goal-done")?.achieved).toBe(false);
  });
});
