import { describe, expect, it } from "vitest";
import {
  getCelebrationSeenKey,
  getTodayCelebration,
} from "@/lib/dates/celebrations";

describe("unified festival and birthday celebrations", () => {
  it("prioritizes user birthday over friend birthday and festivals", () => {
    const res = getTodayCelebration(
      "2026-11-08", // Diwali
      {
        display_name: "Sambhav Jain",
        date_of_birth: "2001-11-08",
        celebration_popups: true,
      },
      [{ id: "ev-1", title: "Aarav's Birthday", localDate: "2026-11-08" }],
    );

    expect(res?.kind).toBe("user_birthday");
    expect(res?.headline).toBe("Happy Birthday, Sambhav!");
    expect(res?.badge).toBe("YOUR SPECIAL DAY");
    expect(res?.tint).toBe("rose");
  });

  it("prioritizes friend birthday over festivals and uses concise prompt", () => {
    const res = getTodayCelebration(
      "2026-11-08",
      { display_name: "Sambhav", date_of_birth: "2001-05-10", celebration_popups: true },
      [{ id: "ev-1", title: "Aarav's Birthday", localDate: "2026-11-08" }],
    );

    expect(res?.kind).toBe("friend_birthday");
    expect(res?.headline).toBe("It's Aarav's Birthday Today!");
    expect(res?.playbook).toHaveLength(1);
  });

  it("returns tailored Hindu & Jain festival popups from lib/dates/festivals.ts", () => {
    const diwali = getTodayCelebration("2026-11-08", {
      display_name: "Sambhav",
      celebration_popups: true,
    });
    expect(diwali?.kind).toBe("festival");
    expect(diwali?.badge).toBe("HINDU & JAIN FESTIVAL");
    expect(diwali?.headline).toBe("Happy Diwali!");
    expect(diwali?.playbook).toHaveLength(4);

    const samvatsari = getTodayCelebration("2026-09-15", {
      display_name: "Sambhav",
      celebration_popups: true,
    });
    expect(samvatsari?.badge).toBe("JAIN FESTIVAL");
    expect(samvatsari?.headline).toContain("Michhami Dukkadam");
  });

  it("respects celebration_popups toggle and formats localStorage seen key", () => {
    expect(
      getTodayCelebration("2026-11-08", { celebration_popups: false }),
    ).toBeNull();
    expect(getCelebrationSeenKey("user_birthday", "2026-11-08")).toBe(
      "celebration_seen_user_birthday_2026-11-08",
    );
  });
});
