export type Growth3DStage =
  | "bare_soil"
  | "sprout"
  | "leafy"
  | "budding"
  | "bloom"
  | "milestone";

export type GardenWeather = "rain_sun" | "sunny" | "mist" | "snow" | "storm";
export type GardenTimeOfDay = "morning" | "afternoon" | "dusk" | "night";
export type GardenCameraMode = "orbit" | "flythrough";

export interface GrowthStageMeta {
  id: Growth3DStage;
  label: string;
  rangeLabel: string;
  swatch: string;
}

export const GROWTH_3D_STAGE_META: ReadonlyArray<GrowthStageMeta> = [
  { id: "bare_soil", label: "Bare soil", rangeLabel: "0%", swatch: "#6E5847" },
  { id: "sprout", label: "Sprout", rangeLabel: "1–39%", swatch: "#8CB978" },
  { id: "leafy", label: "Leafy", rangeLabel: "40–69%", swatch: "#5A8D5E" },
  { id: "budding", label: "Budding", rangeLabel: "70–89%", swatch: "#D4A054" },
  { id: "bloom", label: "Bloom", rangeLabel: "90–100%", swatch: "#E598AC" },
  { id: "milestone", label: "Milestone", rangeLabel: "Today / Win", swatch: "#F2C94C" },
];

export function resolveGrowth3DStage(
  percentage: number | null,
  isMilestone = false,
): Growth3DStage {
  if (isMilestone) return "milestone";
  if (percentage === null || percentage <= 0) return "bare_soil";
  if (percentage < 40) return "sprout";
  if (percentage < 70) return "leafy";
  if (percentage < 90) return "budding";
  return "bloom";
}

export function getGrowthStatusLabel(stage: Growth3DStage): string {
  switch (stage) {
    case "bare_soil":
      return "Bare soil (Rest / unlogged)";
    case "sprout":
      return "Fresh sprouts";
    case "leafy":
      return "Leafy foliage";
    case "budding":
      return "Budding shoots";
    case "bloom":
      return "Full bloom";
    case "milestone":
      return "Golden milestone bloom";
  }
}

export function detectWebGLSupport(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}
