import { describe, expect, it } from "vitest";
import {
  addDays,
  compareDates,
  createDateRange,
  dayOfYear,
  daysInMonth,
  daysInYear,
  diffInDays,
  eachDayInRange,
  formatDateByPattern,
  formatDateDisplay,
  formatRelativeDayLabel,
  getIsoWeekday,
  getMonthRange,
  getMonthRangeForDate,
  getToday,
  getWeekRange,
  getYearRange,
  isAfter,
  isBefore,
  isFutureDate,
  isLeapYear,
  isOverdue,
  isSameDay,
  isToday,
  isValidCalendarDate,
  isWithinRange,
  parseCalendarDate,
  resolveSafeTimeZone,
  subtractDays,
  yearProgress,
} from "@/lib/dates";
import type { CalendarDate } from "@/types/date";

describe("date parsing and validation", () => {
  it("accepts valid calendar dates and rejects invalid ones", () => {
    expect(isValidCalendarDate("2026-12-29")).toBe(true);
    expect(isValidCalendarDate("2028-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-13-01")).toBe(false);
    expect(isValidCalendarDate("2026-04-31")).toBe(false);
    expect(isValidCalendarDate("")).toBe(false);
    expect(isValidCalendarDate(null)).toBe(false);
  });

  it("parses strings, ISO timestamps with timezone, and Date instances safely", () => {
    expect(parseCalendarDate("2027-01-01")).toBe("2027-01-01");
    expect(parseCalendarDate("  2028-02-29  ")).toBe("2028-02-29");
    expect(parseCalendarDate("2026-12-31T20:00:00Z", "Asia/Kolkata")).toBe("2027-01-01");
    expect(parseCalendarDate("2026-12-31T20:00:00Z", "America/Los_Angeles")).toBe("2026-12-31");
    expect(parseCalendarDate(new Date("2026-06-15T00:00:00Z"), "UTC")).toBe("2026-06-15");
    expect(parseCalendarDate(new Date("invalid"))).toBeNull();
    expect(parseCalendarDate("not-a-date")).toBeNull();
    expect(parseCalendarDate(undefined)).toBeNull();
  });

  it("handles leap years and month lengths accurately across centuries", () => {
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2100)).toBe(false);

    expect(daysInYear(2026)).toBe(365);
    expect(daysInYear(2028)).toBe(366);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 13)).toBe(0);
  });
});

describe("timezone-safe today", () => {
  it("resolves different calendar dates for the same UTC instant across zones", () => {
    const instant = new Date("2026-12-31T22:30:00Z");
    expect(getToday("UTC", instant)).toBe("2026-12-31");
    expect(getToday("Asia/Kolkata", instant)).toBe("2027-01-01");
    expect(getToday("America/New_York", instant)).toBe("2026-12-31");
  });

  it("falls back safely to UTC for invalid or empty timezones", () => {
    expect(resolveSafeTimeZone("Invalid/Zone")).toBe("UTC");
    expect(resolveSafeTimeZone("")).toBe("UTC");
    expect(resolveSafeTimeZone("Asia/Kolkata")).toBe("Asia/Kolkata");
  });
});

describe("date comparisons, arithmetic, and year boundaries", () => {
  it("compares dates chronologically and detects overdue/today/future", () => {
    const yesterday: CalendarDate = "2026-12-31";
    const today: CalendarDate = "2027-01-01";
    const tomorrow: CalendarDate = "2027-01-02";

    expect(compareDates(yesterday, today)).toBeLessThan(0);
    expect(compareDates(today, today)).toBe(0);
    expect(compareDates(tomorrow, today)).toBeGreaterThan(0);
    expect(isBefore(yesterday, today)).toBe(true);
    expect(isAfter(tomorrow, today)).toBe(true);
    expect(isSameDay(today, today)).toBe(true);
    expect(isToday(today, today)).toBe(true);
    expect(isOverdue(yesterday, today)).toBe(true);
    expect(isOverdue(today, today)).toBe(false);
    expect(isFutureDate(tomorrow, today)).toBe(true);
  });

  it("adds, subtracts, and diffs across year boundaries and leap day", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(subtractDays("2027-01-01", 1)).toBe("2026-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(diffInDays("2028-03-01", "2028-02-28")).toBe(2);
    expect(diffInDays("2027-03-01", "2027-02-28")).toBe(1);
    expect(addDays("2026-01-01", 1.5)).toBeNull();
  });

  it("calculates dayOfYear and yearProgress for normal and leap years", () => {
    expect(dayOfYear("2026-01-01")).toBe(1);
    expect(dayOfYear("2026-12-31")).toBe(365);
    expect(dayOfYear("2028-12-31")).toBe(366);
    expect(yearProgress("2028-12-31")).toBe(100);
    expect(yearProgress("2028-02-29")).toBe(16.39);
  });

  it("returns ISO weekdays (1 = Mon .. 7 = Sun)", () => {
    expect(getIsoWeekday("2026-12-28")).toBe(1); // Monday
    expect(getIsoWeekday("2027-01-01")).toBe(5); // Friday
    expect(getIsoWeekday("2027-01-03")).toBe(7); // Sunday
  });
});

describe("date ranges and formatting", () => {
  it("creates valid ranges, checks containment, and enumerates days", () => {
    expect(createDateRange("2026-12-31", "2026-12-30")).toBeNull();
    const range = createDateRange("2026-12-30", "2027-01-02");
    expect(range).not.toBeNull();
    if (!range) return;

    expect(isWithinRange("2026-12-31", range)).toBe(true);
    expect(isWithinRange("2027-01-03", range)).toBe(false);
    expect(eachDayInRange(range)).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });

  it("computes week, month, and year ranges honoring weekStart", () => {
    // 2027-01-01 is Friday (isodow 5)
    expect(getWeekRange("2027-01-01", 1)).toEqual({
      start: "2026-12-28",
      end: "2027-01-03",
    });
    expect(getWeekRange("2027-01-01", 7)).toEqual({
      start: "2026-12-27",
      end: "2027-01-02",
    });
    expect(getMonthRange(2028, 2)).toEqual({
      start: "2028-02-01",
      end: "2028-02-29",
    });
    expect(getMonthRangeForDate("2026-02-14")).toEqual({
      start: "2026-02-01",
      end: "2026-02-28",
    });
    expect(getYearRange(2027)).toEqual({
      start: "2027-01-01",
      end: "2027-12-31",
    });
  });

  it("formats dates with profile patterns, display styles, and relative labels", () => {
    expect(formatDateByPattern("2026-12-29", "DD/MM/YYYY")).toBe("29/12/2026");
    expect(formatDateByPattern("2026-12-29", "MM/DD/YYYY")).toBe("12/29/2026");
    expect(formatDateByPattern("2026-12-29", "YYYY-MM-DD")).toBe("2026-12-29");
    expect(formatDateDisplay("2028-02-29", "medium", "en-US")).toBe("Feb 29, 2028");
    expect(formatRelativeDayLabel("2027-01-01", "2027-01-01")).toBe("Today");
    expect(formatRelativeDayLabel("2026-12-31", "2027-01-01")).toBe("Yesterday");
    expect(formatRelativeDayLabel("2027-01-02", "2027-01-01")).toBe("Tomorrow");
  });
});
