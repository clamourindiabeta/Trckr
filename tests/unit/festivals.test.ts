import { describe, expect, it } from "vitest";
import {
  FESTIVALS,
  getFestivalsForDate,
  getFestivalsForMonth,
} from "@/lib/dates/festivals";

describe("Hindu and Jain festivals data module", () => {
  it("contains only valid YYYY-MM-DD entries for 2026 and 2027", () => {
    expect(FESTIVALS.length).toBeGreaterThanOrEqual(45);
    for (const fest of FESTIVALS) {
      expect(fest.date).toMatch(/^202[67]-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
      expect(["hindu", "jain", "both"]).toContain(fest.tradition);
      expect(fest.name.trim().length).toBeGreaterThan(0);
    }
  });

  it("returns shared festivals under both hindu and jain filters", () => {
    const diwali2026All = getFestivalsForDate("2026-11-08", "all");
    const diwali2026Hindu = getFestivalsForDate("2026-11-08", "hindu");
    const diwali2026Jain = getFestivalsForDate("2026-11-08", "jain");

    expect(diwali2026All).toHaveLength(1);
    expect(diwali2026All[0]?.tradition).toBe("both");
    expect(diwali2026Hindu).toHaveLength(1);
    expect(diwali2026Jain).toHaveLength(1);
  });

  it("filters tradition-specific festivals properly by month", () => {
    const sep2026Jain = getFestivalsForMonth(2026, 9, "jain");
    expect(sep2026Jain.some((f) => f.name === "Paryushan Begins")).toBe(true);
    expect(sep2026Jain.some((f) => f.name === "Samvatsari")).toBe(true);
    expect(sep2026Jain.some((f) => f.name === "Ganesh Chaturthi")).toBe(false);

    const oct2027Hindu = getFestivalsForMonth(2027, 10, "hindu");
    expect(oct2027Hindu.some((f) => f.name === "Dussehra (Vijayadashami)")).toBe(true);
    expect(oct2027Hindu.some((f) => f.name === "Diwali / Mahavir Nirvan Diwas")).toBe(true);
    expect(oct2027Hindu.some((f) => f.name === "Gyan Panchami")).toBe(false);
  });
});
