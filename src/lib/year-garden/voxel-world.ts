export interface Waypoint3D {
  x: number;
  y: number;
  z: number;
  /** Optional pause in seconds to gently nod and "tend" nearby plants. */
  pauseSec?: number;
}

export interface VillagerSpec {
  id: string;
  tunicColor: number;
  hatColor: number;
  speed: number;
  startOffset: number;
  path: ReadonlyArray<Waypoint3D>;
}

/**
 * Safe cobblestone walkway loops matching the de-clustered 3×4 bed layout:
 * - Row Z centers: -5.8 (JAN–APR), +0.2 (MAY–AUG), +6.4 (SEP–DEC)
 * - Column X centers: -9.6, -3.6, +3.6, +9.6 (central river at x = 0)
 * - Cross-stream at z = 3.3; wooden arched bridge spans x = 0 across z = 1.6..5.0
 */
export const VILLAGER_SPECS: ReadonlyArray<VillagerSpec> = [
  {
    id: "sage",
    tunicColor: 0x4f7d5a,
    hatColor: 0x8f6b47,
    speed: 1.55,
    startOffset: 0,
    path: [
      { x: -11.8, y: 0.04, z: -2.8, pauseSec: 2.2 },
      { x: -6.6, y: 0.04, z: -2.8 },
      { x: -1.8, y: 0.04, z: -2.8, pauseSec: 1.8 },
      { x: -6.6, y: 0.04, z: -2.8 },
    ],
  },
  {
    id: "terracotta",
    tunicColor: 0xc26e4f,
    hatColor: 0xd9c28c,
    speed: 1.38,
    startOffset: 2,
    path: [
      { x: 1.8, y: 0.04, z: -2.8 },
      { x: 6.6, y: 0.04, z: -2.8, pauseSec: 1.6 },
      { x: 11.8, y: 0.04, z: -2.8, pauseSec: 1.8 },
      { x: 6.6, y: 0.04, z: -2.8 },
    ],
  },
  {
    id: "mist",
    tunicColor: 0x5c89ab,
    hatColor: 0x455a64,
    speed: 1.3,
    startOffset: 1,
    path: [
      { x: -6.6, y: 0.04, z: 9.2, pauseSec: 1.8 },
      { x: 0, y: 0.04, z: 9.2 },
      { x: 6.6, y: 0.04, z: 9.2, pauseSec: 2.0 },
      { x: 12.2, y: 0.04, z: 9.2, pauseSec: 1.6 },
      { x: 6.6, y: 0.04, z: 9.2 },
    ],
  },
  {
    id: "ochre",
    tunicColor: 0xc29248,
    hatColor: 0x61442c,
    speed: 1.18,
    startOffset: 0,
    path: [
      { x: -13.6, y: 0.04, z: -4.2, pauseSec: 2.4 },
      { x: -13.6, y: 0.04, z: 1.4, pauseSec: 2.0 },
      { x: -13.6, y: 0.04, z: -4.2 },
    ],
  },
];

export function clampExplorePosition(
  x: number,
  y: number,
  z: number,
): { x: number; y: number; z: number } {
  return {
    x: Math.max(-24, Math.min(24, x)),
    y: Math.max(1.2, Math.min(24, y)),
    z: Math.max(-21, Math.min(22, z)),
  };
}

export function evalWalkSwing(phase: number, walking: boolean): {
  limbAngle: number;
  bobOffset: number;
  headNod: number;
} {
  if (!walking) {
    return {
      limbAngle: 0,
      bobOffset: 0,
      headNod: Math.sin(phase * 2.2) * 0.14,
    };
  }
  return {
    limbAngle: Math.sin(phase * 7.5) * 0.45,
    bobOffset: Math.abs(Math.sin(phase * 7.5)) * 0.045,
    headNod: 0,
  };
}
