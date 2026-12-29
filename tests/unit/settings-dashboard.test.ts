import { describe, expect, it } from "vitest";
import { sanitizeContentTopics } from "@/lib/content/recommendations";
import { calculateNutritionTargets, parseStoredBodyStats } from "@/lib/health/nutrition-planner";

describe("settings dashboard cross-page preferences", () => {
  it("parses and calculates body stats targets consistently for /health and /settings", () => {
    const stats = parseStoredBodyStats({
      weightKg: 49,
      heightCm: 168,
      age: 22,
      sex: "male",
      activity: "active",
      goal: "bulk",
      diet: "vegetarian",
      avoidedFoods: ["Paneer", "Shellfish"],
    });
    expect(stats.weightKg).toBe(49);
    expect(stats.avoidedFoods).toEqual(["paneer", "shellfish"]);

    const targets = calculateNutritionTargets(stats, 0);
    expect(targets.kcal).toBeGreaterThan(2000);
    expect(targets.protein_g).toBe(98);
  });

  it("deduplicates content niche tags for /content recommendations", () => {
    expect(
      sanitizeContentTopics(["startup", "Startup", "fitness", "productivity", "habits"]),
    ).toEqual(["startup", "fitness", "productivity", "habits"]);
  });
});
