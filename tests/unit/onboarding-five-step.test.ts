import { describe, expect, it } from "vitest";
import {
  FOCUS_AREA_OPTIONS,
  QUIET_HOURS_PRESETS,
  selectStarterItems,
} from "@/lib/onboarding/starters";
import { mapAuthError } from "@/lib/utils/auth-errors";

describe("5-step onboarding starters & real auth errors", () => {
  it("dedupes and caps starter habits (3) and goals (2)", () => {
    expect(FOCUS_AREA_OPTIONS).toHaveLength(7);
    expect(QUIET_HOURS_PRESETS.length).toBeGreaterThanOrEqual(3);

    const empty = selectStarterItems([]);
    expect(empty.habits).toEqual([]);
    expect(empty.goals).toEqual([]);

    const picked = selectStarterItems([
      "fitness",
      "fitness",
      "career",
      "reading",
      "mindfulness",
    ]);
    expect(picked.habits).toHaveLength(3);
    expect(picked.goals).toHaveLength(2);
    expect(picked.habits[0]?.name).toBe("Daily movement");
    expect(picked.goals[0]?.title).toMatch(/workout rhythm/i);
  });

  it("surfaces real Supabase auth error messages instead of masking them", () => {
    expect(mapAuthError(new Error("Invalid login credentials"))).toMatch(
      /incorrect email or password/i,
    );
    expect(mapAuthError(new Error("Unsupported provider: provider is not enabled"))).toMatch(
      /google sign-in is not enabled/i,
    );
    expect(mapAuthError(new Error("Custom Auth0 hook rejected user"))).toBe(
      "Custom Auth0 hook rejected user",
    );
  });
});
