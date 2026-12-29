import { describe, expect, it } from "vitest";
import {
  formatMonthYearLabel,
  getPreviousMonthStart,
  getReviewMonthRange,
  mapReviewDbError,
  normalizeMonthStart,
  stepMonthStart,
  toMonthQueryParam,
  validateMonthlyResetInput,
} from "@/lib/validations/review";

describe("monthly reset month boundaries and timezone transitions", () => {
  it("handles December-to-January and January-to-December transitions safely", () => {
    expect(getPreviousMonthStart("2027-01-01")).toBe("2026-12-01");
    expect(stepMonthStart("2026-12-01", 1)).toBe("2027-01-01");
    expect(stepMonthStart("2027-01-01", -1)).toBe("2026-12-01");
    expect(stepMonthStart("2026-12-01", 13)).toBe("2028-01-01");
  });

  it("handles leap-year February ranges accurately", () => {
    expect(getReviewMonthRange("2028-02-01")).toEqual({
      start: "2028-02-01",
      end: "2028-02-29",
    });
    expect(getReviewMonthRange("2027-02-01")).toEqual({
      start: "2027-02-01",
      end: "2027-02-28",
    });
  });

  it("normalizes YYYY-MM and YYYY-MM-DD query values safely", () => {
    expect(normalizeMonthStart("2026-12")).toBe("2026-12-01");
    expect(normalizeMonthStart("2026-12-29")).toBe("2026-12-01");
    expect(normalizeMonthStart("2026-13")).toBeNull();
    expect(normalizeMonthStart("2026-02-30")).toBeNull();
    expect(normalizeMonthStart("")).toBeNull();
    expect(toMonthQueryParam("2026-12-01")).toBe("2026-12");
    expect(formatMonthYearLabel("2026-12-01")).toBe("December 2026");
  });
});

describe("monthly reset validation and error mapping", () => {
  it("validates 4-step review payloads and trims blanks to null", () => {
    const valid = validateMonthlyResetInput({
      period_start: "2026-12",
      went_well: "  Kept reading daily.  ",
      difficult: "",
      next_changes: "Sleep earlier.",
      notes: "  Carry over tax prep. ",
    });
    expect(valid.error).toBeNull();
    expect(valid.normalized).toEqual({
      period_start: "2026-12-01",
      went_well: "Kept reading daily.",
      difficult: null,
      next_changes: "Sleep earlier.",
      notes: "Carry over tax prep.",
    });

    expect(
      validateMonthlyResetInput({
        period_start: "not-a-month",
        went_well: "",
        difficult: "",
        next_changes: "",
        notes: "",
      }).error,
    ).toBeTruthy();

    expect(
      validateMonthlyResetInput({
        period_start: "2026-12",
        went_well: "a".repeat(10_001),
        difficult: "",
        next_changes: "",
        notes: "",
      }).error,
    ).toMatch(/10,000/);
  });

  it("maps review database errors clearly", () => {
    expect(mapReviewDbError("Failed to fetch")).toMatch(/no connection/i);
    expect(mapReviewDbError("row-level security")).toMatch(/do not have permission/i);
  });
});
