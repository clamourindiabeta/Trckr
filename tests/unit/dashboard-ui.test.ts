import { describe, expect, it } from "vitest";
import {
  formatGreetingLabel,
  getGreeting,
  getHourInTimeZone,
} from "@/components/dashboard/dashboard-helpers";
import {
  MOUNTAIN_TRAIL_POINTS,
  getClimberPointOnTrail,
  isSafeAvatarUrl,
  resolveActiveScene,
} from "@/components/dashboard/scene-backdrop";

describe("dashboard greeting helpers", () => {
  it("matches spec §9.12 scene hour windows", () => {
    expect(getGreeting(5)).toBe("Good morning");
    expect(getGreeting(11)).toBe("Good morning");
    expect(getGreeting(12)).toBe("Good afternoon");
    expect(getGreeting(16)).toBe("Good afternoon");
    expect(getGreeting(17)).toBe("Good evening");
    expect(getGreeting(20)).toBe("Good evening");
    expect(getGreeting(21)).toBe("Good night");
    expect(getGreeting(4)).toBe("Good night");
    expect(getGreeting(0)).toBe("Good night");
  });

  it("includes display name when present and omits gracefully when blank", () => {
    expect(formatGreetingLabel("Maya", 9)).toBe("Good morning, Maya");
    expect(formatGreetingLabel("   ", 9)).toBe("Good morning");
    expect(formatGreetingLabel(null, 19)).toBe("Good evening");
  });

  it("resolves hour accurately across timezones with safe UTC fallback", () => {
    const instant = new Date("2026-12-31T22:30:00Z");
    expect(getHourInTimeZone("UTC", instant)).toBe(22);
    expect(getHourInTimeZone("Asia/Kolkata", instant)).toBe(4);
    expect(getHourInTimeZone("Invalid/Zone", instant)).toBe(22);
  });

  it("maps 5 scenes and positions the mountain climber pin safely along the trail", () => {
    expect(resolveActiveScene("auto", 5)).toBe("dawn");
    expect(resolveActiveScene("auto", 9)).toBe("morning");
    expect(resolveActiveScene("auto", 14)).toBe("afternoon");
    expect(resolveActiveScene("auto", 19)).toBe("evening");
    expect(resolveActiveScene("auto", 23)).toBe("night");
    expect(resolveActiveScene("dawn", 22)).toBe("dawn");

    const start = MOUNTAIN_TRAIL_POINTS[0];
    const end = MOUNTAIN_TRAIL_POINTS[MOUNTAIN_TRAIL_POINTS.length - 1];
    expect(getClimberPointOnTrail(0)).toEqual(start);
    expect(getClimberPointOnTrail(-10)).toEqual(start);
    expect(getClimberPointOnTrail(100)).toEqual(end);
    expect(getClimberPointOnTrail(150)).toEqual(end);
    expect(getClimberPointOnTrail(Number.NaN)).toEqual(start);

    expect(isSafeAvatarUrl("https://example.com/avatar.png")).toBe("https://example.com/avatar.png");
    expect(isSafeAvatarUrl("/avatars/me.png")).toBe("/avatars/me.png");
    expect(isSafeAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(isSafeAvatarUrl("//evil.example/x.png")).toBeNull();
    expect(isSafeAvatarUrl("")).toBeNull();
  });
});
