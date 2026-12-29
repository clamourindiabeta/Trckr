import { describe, expect, it } from "vitest";
import {
  SEASON_META,
  getSeasonForMonth,
  getUpcomingHighlight,
} from "@/lib/calendar/seasons";

describe("calendar seasonal scene helpers", () => {
  it("maps every calendar month to the correct season", () => {
    expect(getSeasonForMonth(12)).toBe("winter");
    expect(getSeasonForMonth(1)).toBe("winter");
    expect(getSeasonForMonth(2)).toBe("winter");
    expect(getSeasonForMonth(3)).toBe("spring");
    expect(getSeasonForMonth(5)).toBe("spring");
    expect(getSeasonForMonth(6)).toBe("summer");
    expect(getSeasonForMonth(8)).toBe("summer");
    expect(getSeasonForMonth(9)).toBe("autumn");
    expect(getSeasonForMonth(11)).toBe("autumn");
  });

  it("exposes labels and particle descriptions for all 4 seasons", () => {
    expect(SEASON_META.winter.particleLabel).toBe("Falling Snow");
    expect(SEASON_META.spring.particleLabel).toBe("Drifting Petals");
    expect(SEASON_META.summer.particleLabel).toBe("Light Motes");
    expect(SEASON_META.autumn.particleLabel).toBe("Falling Leaves");
  });

  it("picks the nearest upcoming festival or New Year's Eve dynamically", () => {
    const upcoming = getUpcomingHighlight("2026-12-29", [], "all");
    expect(upcoming).not.toBeNull();
    expect(upcoming?.date).toBe("2026-12-31");
    expect(upcoming?.label).toContain("New Year");
  });
});
