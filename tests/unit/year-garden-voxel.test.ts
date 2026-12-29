import { describe, expect, it } from "vitest";
import { evalBonemealPopScale, voxelRand } from "@/lib/year-garden/voxel-textures";
import {
  VILLAGER_SPECS,
  clampExplorePosition,
  evalWalkSwing,
} from "@/lib/year-garden/voxel-world";

describe("voxel year garden helpers", () => {
  it("runs a bouncy bonemeal pop-in curve from 0 -> 1.2 -> 1.0", () => {
    expect(evalBonemealPopScale(0)).toBe(0);
    expect(evalBonemealPopScale(0.65)).toBeCloseTo(1.2, 2);
    expect(evalBonemealPopScale(1)).toBe(1);
    expect(evalBonemealPopScale(2)).toBe(1);
  });

  it("produces deterministic values in [0, 1)", () => {
    const a = voxelRand(42);
    const b = voxelRand(42);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
  });

  it("clamps Free Explore coordinates inside valley bounds and animates villager limbs", () => {
    expect(VILLAGER_SPECS).toHaveLength(4);
    expect(clampExplorePosition(-50, 0.2, 30)).toEqual({ x: -24, y: 1.2, z: 22 });
    expect(evalWalkSwing(1.2, false).limbAngle).toBe(0);
    expect(Math.abs(evalWalkSwing(0.21, true).limbAngle)).toBeGreaterThan(0.3);
  });
});
