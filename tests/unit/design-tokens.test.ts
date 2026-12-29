import { describe, expect, it } from "vitest";
import {
  BREAKPOINTS,
  COLOUR_PALETTES,
  PRIORITY_META,
  PRIORITY_ORDER,
  TOUCH_TARGET_PX,
  UI_SCENE_MODES,
} from "@/config/tokens";
import {
  isThemeMode,
  nextThemeMode,
  normalizeClimberStyle,
  normalizeColourPalette,
  normalizeThemeMode,
  normalizeUiSceneMode,
  toDbSceneMode,
} from "@/lib/utils/theme";

describe("design tokens", () => {
  it("defines all four priority levels in ascending rank order", () => {
    expect(PRIORITY_ORDER).toEqual(["critical", "high", "normal", "low"]);
    const ranks = PRIORITY_ORDER.map((level) => PRIORITY_META[level].rank);
    expect(ranks).toEqual([0, 1, 2, 3]);
  });

  it("maps every priority level to a label, icon key, and CSS custom property", () => {
    for (const level of PRIORITY_ORDER) {
      const meta = PRIORITY_META[level];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.icon.length).toBeGreaterThan(0);
      expect(meta.colorVar).toMatch(/^var\(--priority-/);
      expect(meta.bgVar).toMatch(/^var\(--priority-/);
    }
  });

  it("matches authoritative responsive breakpoints and minimum touch target", () => {
    expect(BREAKPOINTS.mobileMin).toBe(320);
    expect(BREAKPOINTS.tablet).toBe(600);
    expect(BREAKPOINTS.laptop).toBe(1024);
    expect(BREAKPOINTS.wide).toBe(1440);
    expect(BREAKPOINTS.contentMax).toBe(1360);
    expect(TOUCH_TARGET_PX).toBeGreaterThanOrEqual(44);
  });
});

describe("theme helpers", () => {
  it("validates theme modes strictly", () => {
    expect(isThemeMode("light")).toBe(true);
    expect(isThemeMode("dark")).toBe(true);
    expect(isThemeMode("system")).toBe(true);
    expect(isThemeMode("midnight")).toBe(false);
    expect(isThemeMode(null)).toBe(false);
  });

  it("locks theme normalization and toggle helpers strictly to light mode", () => {
    expect(normalizeThemeMode("dark")).toBe("light");
    expect(normalizeThemeMode("invalid")).toBe("light");
    expect(normalizeThemeMode(undefined)).toBe("light");
    expect(nextThemeMode("light")).toBe("light");
    expect(nextThemeMode("dark")).toBe("light");
    expect(nextThemeMode("system")).toBe("light");
  });

  it("defines 13 three-color accent palettes (Aura default + 12 preserved) and migrates legacy palette IDs", () => {
    expect(COLOUR_PALETTES).toHaveLength(13);
    expect(COLOUR_PALETTES.map((p) => p.id)).toEqual([
      "aura",
      "sage",
      "matcha",
      "bloom",
      "ocean",
      "berry",
      "amber",
      "terracotta",
      "slate",
      "amethyst",
      "aegean",
      "rosewood",
      "olive",
    ]);
    for (const p of COLOUR_PALETTES) {
      expect(p.isDark).toBe(false);
      expect(p.accentPrimary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.accentSecondary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(p.accentGlow).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    expect(normalizeColourPalette("lavender", "light")).toBe("bloom");
    expect(normalizeColourPalette("invalid", "dark")).toBe("aura");
    expect(normalizeColourPalette(undefined, "light")).toBe("aura");

    expect(UI_SCENE_MODES).toContain("dawn");
    expect(normalizeUiSceneMode("dawn", "morning")).toBe("dawn");
    expect(normalizeUiSceneMode(undefined, "evening")).toBe("evening");
    expect(toDbSceneMode("dawn")).toBe("morning");
    expect(toDbSceneMode("night")).toBe("night");

    expect(normalizeClimberStyle("photo")).toBe("photo");
    expect(normalizeClimberStyle("invalid")).toBe("drawn");
  });
});
