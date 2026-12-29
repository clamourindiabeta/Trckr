import { describe, expect, it } from "vitest";
import {
  getGrowthStatusLabel,
  GROWTH_3D_STAGE_META,
  resolveGrowth3DStage,
} from "@/lib/year-garden/growth-3d";

describe("3D Year Garden botanical growth mapping", () => {
  it("maps consistency percentages across all 6 stages accurately", () => {
    expect(resolveGrowth3DStage(null)).toBe("bare_soil");
    expect(resolveGrowth3DStage(0)).toBe("bare_soil");
    expect(resolveGrowth3DStage(25)).toBe("sprout");
    expect(resolveGrowth3DStage(55)).toBe("leafy");
    expect(resolveGrowth3DStage(80)).toBe("budding");
    expect(resolveGrowth3DStage(95)).toBe("bloom");
    expect(resolveGrowth3DStage(100, true)).toBe("milestone");
  });

  it("provides clear labels and color tokens for every stage", () => {
    expect(GROWTH_3D_STAGE_META).toHaveLength(6);
    expect(getGrowthStatusLabel("milestone")).toBe("Golden milestone bloom");
    expect(getGrowthStatusLabel("bloom")).toBe("Full bloom");
    expect(getGrowthStatusLabel("bare_soil")).toBe("Bare soil (Rest / unlogged)");
  });
});
