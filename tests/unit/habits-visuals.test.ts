import { describe, expect, it } from "vitest";
import {
  computeHabitStreak,
  getPastelCardStyle,
  HABIT_PASTEL_PALETTE,
  resolveHabitIconKey,
  STARTER_HABITS,
} from "@/lib/habits/visuals";

describe("habits visual helpers", () => {
  it("cycles cleanly through 8 pastel card themes", () => {
    expect(HABIT_PASTEL_PALETTE).toHaveLength(8);
    expect(getPastelCardStyle(0).id).toBe("coral");
    expect(getPastelCardStyle(8).id).toBe("coral");
    expect(getPastelCardStyle(3).id).toBe("sky");
  });

  it("maps habit titles to appropriate monochrome icons", () => {
    expect(resolveHabitIconKey("Morning walk")).toBe("leaf");
    expect(resolveHabitIconKey("Drink 8 glasses of water")).toBe("droplet");
    expect(resolveHabitIconKey("Read 15 pages")).toBe("book");
    expect(resolveHabitIconKey("Journal 3 lines")).toBe("pencil");
    expect(resolveHabitIconKey("No phone before bed")).toBe("phone-off");
    expect(resolveHabitIconKey("Stretch for 10 min")).toBe("stretch");
    expect(resolveHabitIconKey("Plan tomorrow")).toBe("checklist");
    expect(resolveHabitIconKey("Sleep on time")).toBe("moon");
  });

  it("computes consecutive streaks including graceful yesterday fallback", () => {
    const done = new Set(["2026-12-26", "2026-12-27", "2026-12-28"]);
    expect(computeHabitStreak(done, "2026-12-28")).toBe(3);
    expect(computeHabitStreak(done, "2026-12-29")).toBe(3);
    expect(computeHabitStreak(done, "2026-12-30")).toBe(0);
  });

  it("provides 8 unique starter habits", () => {
    expect(STARTER_HABITS).toHaveLength(8);
    const names = new Set(STARTER_HABITS.map((h) => h.name.toLowerCase()));
    expect(names.size).toBe(8);
  });
});
