import { describe, expect, it } from "vitest";
import {
  buildMonthGridDays,
  eventToLocalDate,
  formatEventTimeLabel,
  getCalendarFetchRange,
  getOrderedWeekdayLabels,
  isCalendarViewMode,
  stepCalendarDate,
} from "@/lib/calendar/helpers";
import {
  mapCalendarDbError,
  validateCalendarEventInput,
} from "@/lib/validations/calendar";
import type { CalendarEventFormInput } from "@/types/calendar";

const baseEventInput: CalendarEventFormInput = {
  title: "Leap day planning",
  description: "Review yearly goals",
  location: "Studio",
  kind: "event",
  start_date: "2028-02-29",
  start_time: "10:00",
  end_date: "2028-02-29",
  end_time: "11:00",
  all_day: false,
  timezone: "Asia/Kolkata",
  priority: "high",
  status: "planned",
};

describe("calendar grid and navigation", () => {
  it("builds leap-year Feb 2028 grid containing 2028-02-29 for Mon & Sun week starts", () => {
    const monGrid = buildMonthGridDays(2028, 2, 1);
    expect(monGrid.length % 7).toBe(0);
    expect(monGrid).toContain("2028-02-29");
    expect(getOrderedWeekdayLabels(1)[0]).toBe("Mon");
    expect(getOrderedWeekdayLabels(7)[0]).toBe("Sun");
    expect(monGrid[0]).toBe("2028-01-31"); // Tuesday Feb 1 padded back to Monday

    const sunGrid = buildMonthGridDays(2028, 2, 7);
    expect(sunGrid).toContain("2028-02-29");
    expect(sunGrid[0]).toBe("2028-01-30"); // Sunday before Feb 1
  });

  it("steps months safely across clamping and year boundaries", () => {
    expect(stepCalendarDate("2028-01-31", "month", 1)).toBe("2028-02-29");
    expect(stepCalendarDate("2027-01-31", "month", 1)).toBe("2027-02-28");
    expect(stepCalendarDate("2026-12-15", "month", 1)).toBe("2027-01-15");
    expect(stepCalendarDate("2027-01-15", "month", -1)).toBe("2026-12-15");
    expect(stepCalendarDate("2027-01-01", "week", 1)).toBe("2027-01-08");
    expect(stepCalendarDate("2027-01-01", "day", -1)).toBe("2026-12-31");
  });

  it("computes fetch ranges and validates view modes", () => {
    expect(isCalendarViewMode("month")).toBe(true);
    expect(isCalendarViewMode("decade")).toBe(false);
    expect(getCalendarFetchRange("2028-02-29", "day", 1)).toEqual({
      start: "2028-02-29",
      end: "2028-02-29",
    });
    expect(getCalendarFetchRange("2028-02-29", "month", 1).end >= "2028-02-29").toBe(true);
  });

  it("keeps all-day events in their own timezone and shifts timed events to user timezone", () => {
    const instant = "2026-12-31T22:30:00Z";
    // All-day event created in UTC stays on 2026-12-31 even for an Asia/Kolkata viewer.
    expect(
      eventToLocalDate(
        { starts_at: instant, all_day: true, timezone: "UTC" },
        "Asia/Kolkata",
      ),
    ).toBe("2026-12-31");
    // Timed event displays on 2027-01-01 in Asia/Kolkata.
    expect(
      eventToLocalDate(
        { starts_at: instant, all_day: false, timezone: "UTC" },
        "Asia/Kolkata",
      ),
    ).toBe("2027-01-01");
    expect(
      formatEventTimeLabel(
        {
          starts_at: "2028-02-29T04:30:00.000Z",
          ends_at: "2028-02-29T05:30:00.000Z",
          all_day: false,
          timezone: "Asia/Kolkata",
        },
        "Asia/Kolkata",
      ),
    ).toBe("10:00 – 11:00");
    expect(
      formatEventTimeLabel(
        {
          starts_at: "2028-02-29T00:00:00.000Z",
          ends_at: null,
          all_day: true,
          timezone: "UTC",
        },
        "Asia/Kolkata",
      ),
    ).toBe("All day");
  });
});

describe("calendar event validation", () => {
  it("accepts a valid timed event on 29 February 2028", () => {
    const res = validateCalendarEventInput(baseEventInput);
    expect(res.errors).toEqual({});
    expect(res.normalized?.starts_at).toBe("2028-02-29T04:30:00.000Z");
    expect(res.normalized?.ends_at).toBe("2028-02-29T05:30:00.000Z");
  });

  it("enforces required end time for timed events and rejects ends_at <= starts_at", () => {
    const missingEnd = validateCalendarEventInput({
      ...baseEventInput,
      end_time: "",
    });
    expect(missingEnd.normalized).toBeNull();
    expect(missingEnd.errors.end_time).toBeTruthy();

    const reversed = validateCalendarEventInput({
      ...baseEventInput,
      start_time: "14:00",
      end_time: "13:00",
    });
    expect(reversed.normalized).toBeNull();
    expect(reversed.errors.end_time).toBeTruthy();

    // Non-event kinds (e.g. reminder) may be a single moment without ends_at.
    const reminder = validateCalendarEventInput({
      ...baseEventInput,
      kind: "reminder",
      end_time: "",
    });
    expect(reminder.errors).toEqual({});
    expect(reminder.normalized?.ends_at).toBeNull();
  });

  it("rejects empty title and invalid timezone, and maps DB errors safely", () => {
    const bad = validateCalendarEventInput({
      ...baseEventInput,
      title: "   ",
      timezone: "Mars/Base",
    });
    expect(bad.errors.title).toBeTruthy();
    expect(bad.errors.timezone).toBeTruthy();
    expect(mapCalendarDbError("Unknown time zone: X")).toMatch(/not recognized/i);
    expect(mapCalendarDbError("Failed to fetch")).toMatch(/no connection/i);
  });
});
