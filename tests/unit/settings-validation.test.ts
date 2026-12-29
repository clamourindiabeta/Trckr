import { describe, expect, it } from "vitest";
import {
  ALL_NAV_ITEMS,
  getPageTitle,
  isNavActive,
} from "@/config/navigation";
import {
  validateProfileSettings,
  type ProfileSettingsInput,
} from "@/lib/validations/settings";

const validInput: ProfileSettingsInput = {
  display_name: "Maya",
  word_of_year: "Steady",
  annual_theme: "Quiet progress",
  theme: "system",
  reduced_motion: false,
  scene: "auto",
  timezone: "Asia/Kolkata",
  week_start: 1,
  date_format: "DD/MM/YYYY",
  default_priority: "normal",
  default_calendar_view: "month",
  detailed_preview: false,
  quiet_start: "22:00",
  quiet_end: "07:00",
};

describe("settings validation", () => {
  it("accepts a valid profile settings payload", () => {
    expect(validateProfileSettings(validInput)).toEqual({});
  });

  it("flags invalid fields accurately", () => {
    const errors = validateProfileSettings({
      ...validInput,
      display_name: "",
      theme: "neon",
      scene: "midnight",
      timezone: "Invalid/Zone",
      week_start: 9,
      date_format: "MM-DD",
      default_priority: "urgent",
      default_calendar_view: "decade",
      quiet_start: "25:99",
    });

    expect(errors.display_name).toBeTruthy();
    expect(errors.theme).toBeTruthy();
    expect(errors.scene).toBeTruthy();
    expect(errors.timezone).toBeTruthy();
    expect(errors.week_start).toBeTruthy();
    expect(errors.date_format).toBeTruthy();
    expect(errors.default_priority).toBeTruthy();
    expect(errors.default_calendar_view).toBeTruthy();
    expect(errors.quiet_start).toBeTruthy();
  });
});

describe("navigation config", () => {
  it("has unique hrefs for every destination", () => {
    const hrefs = ALL_NAV_ITEMS.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("matches active routes and resolves page titles", () => {
    expect(isNavActive("/dashboard", "/dashboard")).toBe(true);
    expect(isNavActive("/settings/profile", "/settings")).toBe(true);
    expect(isNavActive("/calendar", "/dashboard")).toBe(false);
    expect(getPageTitle("/settings")).toBe("Settings");
    expect(getPageTitle("/year")).toBe("Year garden");
  });
});
