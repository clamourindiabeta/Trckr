import { describe, expect, it } from "vitest";
import {
  isMilestoneSuppressedInStore,
  PLAYBOOK_ITEMS,
  SNOOZE_DURATION_MS,
  type CelebrationStore,
} from "@/lib/milestones/celebration";

describe("extraordinary milestone celebration helpers", () => {
  it("contains 4 distinct calm playbook cards", () => {
    expect(PLAYBOOK_ITEMS).toHaveLength(4);
    expect(PLAYBOOK_ITEMS.map((i) => i.title)).toEqual([
      "Unplug For 48 Hours",
      "The Founders' Toast",
      "Honor Your People",
      "Real Life First",
    ]);
  });

  it("suppresses celebrated, dismissed, and active snoozes while re-opening expired snoozes", () => {
    const now = 1_700_000_000_000;
    const store: CelebrationStore = {
      celebrated: {
        "g-done": { id: "g-done", title: "Graduation", celebratedAt: "2026-12-29T00:00:00Z" },
      },
      dismissed: { "g-dismiss": now - 1000 },
      snoozedUntil: {
        "g-snoozed": now + SNOOZE_DURATION_MS,
        "g-expired": now - 1000,
      },
    };

    expect(isMilestoneSuppressedInStore(store, "g-done", now)).toBe(true);
    expect(isMilestoneSuppressedInStore(store, "g-dismiss", now)).toBe(true);
    expect(isMilestoneSuppressedInStore(store, "g-snoozed", now)).toBe(true);
    expect(isMilestoneSuppressedInStore(store, "g-expired", now)).toBe(false);
    expect(isMilestoneSuppressedInStore(store, "g-new", now)).toBe(false);
  });
});
