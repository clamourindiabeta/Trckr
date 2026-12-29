import { describe, expect, it } from "vitest";
import {
  DEFAULT_BODY_STATS,
  buildQuickGapSuggestions,
  calculateNutrientGaps,
  calculateNutritionTargets,
  parseStoredBodyStats,
  recommendFromAvailableItems,
} from "@/lib/health/nutrition-planner";

describe("nutrition target calculator and gap engine", () => {
  it("computes Mifflin-St Jeor targets adjusted upward for today's workout burn", () => {
    const rest = calculateNutritionTargets(
      { ...DEFAULT_BODY_STATS, weightKg: 70, heightCm: 175, age: 25, sex: "male", activity: "moderate", goal: "bulk" },
      0,
    );
    const active = calculateNutritionTargets(
      { ...DEFAULT_BODY_STATS, weightKg: 70, heightCm: 175, age: 25, sex: "male", activity: "moderate", goal: "bulk" },
      400,
    );
    expect(rest.bmr).toBe(1674);
    expect(active.kcal).toBeGreaterThan(rest.kcal);
    expect(active.kcal - rest.kcal).toBe(400);
    expect(active.protein_g).toBe(140);
  });

  it("detects shortfalls and respects diet & avoided foods in suggestions", () => {
    const gaps = calculateNutrientGaps(
      { kcal: 1500, protein_g: 60, carbs_g: 180, fats_g: 40 },
      { kcal: 2400, protein_g: 120, carbs_g: 280, fats_g: 65 },
    );
    expect(gaps.isShort).toBe(true);
    expect(gaps.summaryBadge).toContain("60g protein");

    const vegSuggestions = buildQuickGapSuggestions(gaps, "vegetarian", ["paneer"]);
    expect(vegSuggestions.length).toBeGreaterThan(0);
    expect(vegSuggestions.every((s) => !s.title.toLowerCase().includes("paneer"))).toBe(true);
    expect(vegSuggestions.every((s) => !s.title.toLowerCase().includes("egg"))).toBe(true);
  });

  it("parses casual kitchen items locally and respects avoided foods", () => {
    const parsed = parseStoredBodyStats({ weightKg: 64, diet: "vegan", avoidedFoods: ["Paneer"] });
    expect(parsed.weightKg).toBe(64);
    expect(parsed.diet).toBe("vegan");
    expect(parsed.avoidedFoods).toEqual(["paneer"]);

    const rec = recommendFromAvailableItems({
      remaining_kcal: 900,
      remaining_protein_g: 50,
      remaining_carbs_g: 110,
      remaining_fats_g: 25,
      diet: "vegetarian",
      avoided_foods: ["paneer"],
      available_items_text: "4 rotis, 1 daal, 1 banana, 1 protein powder, paneer",
    });
    expect(rec.coveredMacros.kcal).toBeGreaterThan(500);
    expect(rec.coveredMacros.protein_g).toBeGreaterThan(35);
    expect(rec.portionPlan.every((line) => !line.toLowerCase().includes("paneer"))).toBe(true);
    expect(rec.budgetAddOns.every((line) => !line.toLowerCase().includes("paneer"))).toBe(true);
  });
});
