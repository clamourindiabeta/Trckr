import { describe, expect, it } from "vitest";
import {
  mapProfileDbError,
  validateDisplayName,
  validateTheme,
  validateTimezone,
  validateWeekStart,
  validateWordOfYear,
} from "@/lib/validations/onboarding";

describe("onboarding validation", () => {
  it("validates display name presence and length", () => {
    expect(validateDisplayName("   ")).toBeTruthy();
    expect(validateDisplayName("A".repeat(81))).toBeTruthy();
    expect(validateDisplayName("Maya")).toBeNull();
  });

  it("validates IANA time zones using Intl", () => {
    expect(validateTimezone("")).toBeTruthy();
    expect(validateTimezone("Mars/Olympus")).toBeTruthy();
    expect(validateTimezone("UTC")).toBeNull();
    expect(validateTimezone("Asia/Kolkata")).toBeNull();
  });

  it("validates week_start range 1..7 matching schema check constraint", () => {
    expect(validateWeekStart(0)).toBeTruthy();
    expect(validateWeekStart(8)).toBeTruthy();
    expect(validateWeekStart(1.5)).toBeTruthy();
    expect(validateWeekStart(1)).toBeNull();
    expect(validateWeekStart(7)).toBeNull();
  });

  it("validates optional word_of_year length and theme enum", () => {
    expect(validateWordOfYear("")).toBeNull();
    expect(validateWordOfYear("Steady")).toBeNull();
    expect(validateWordOfYear("x".repeat(61))).toBeTruthy();
    expect(validateTheme("light")).toBe(true);
    expect(validateTheme("dark")).toBe(true);
    expect(validateTheme("system")).toBe(true);
    expect(validateTheme("solarized")).toBe(false);
  });

  it("maps valid_tz database errors to user-friendly feedback", () => {
    expect(mapProfileDbError("Unknown time zone: Foo/Bar")).toMatch(
      /not recognized/i,
    );
    expect(mapProfileDbError("Failed to fetch")).toMatch(/no connection/i);
  });
});
