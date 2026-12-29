export const CELEBRATION_STORAGE_KEY = "trckr-celebrations-v1";
export const SNOOZE_DURATION_MS = 24 * 60 * 60 * 1000;

export interface CelebrationMemory {
  id: string;
  title: string;
  celebratedAt: string;
}

export interface CelebrationStore {
  celebrated: Record<string, CelebrationMemory>;
  dismissed: Record<string, number>;
  snoozedUntil: Record<string, number>;
}

const EMPTY_STORE: CelebrationStore = {
  celebrated: {},
  dismissed: {},
  snoozedUntil: {},
};

export function readCelebrationStore(): CelebrationStore {
  if (typeof window === "undefined") return { ...EMPTY_STORE };
  try {
    const raw = window.localStorage.getItem(CELEBRATION_STORAGE_KEY);
    if (!raw) return { ...EMPTY_STORE };
    const parsed = JSON.parse(raw) as Partial<CelebrationStore>;
    return {
      celebrated:
        parsed.celebrated && typeof parsed.celebrated === "object"
          ? parsed.celebrated
          : {},
      dismissed:
        parsed.dismissed && typeof parsed.dismissed === "object"
          ? parsed.dismissed
          : {},
      snoozedUntil:
        parsed.snoozedUntil && typeof parsed.snoozedUntil === "object"
          ? parsed.snoozedUntil
          : {},
    };
  } catch {
    return { ...EMPTY_STORE };
  }
}

function writeCelebrationStore(store: CelebrationStore): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CELEBRATION_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

/** Pure helper checking if a milestone ID is currently celebrated, dismissed, or snoozed. */
export function isMilestoneSuppressedInStore(
  store: CelebrationStore,
  milestoneId: string,
  nowMs: number = Date.now(),
): boolean {
  if (store.celebrated[milestoneId]) return true;
  if (store.dismissed[milestoneId]) return true;
  const snoozeEnd = store.snoozedUntil[milestoneId];
  if (typeof snoozeEnd === "number" && snoozeEnd > nowMs) return true;
  return false;
}

export function isMilestoneSuppressed(milestoneId: string): boolean {
  return isMilestoneSuppressedInStore(readCelebrationStore(), milestoneId);
}

export function markMilestoneCelebrated(milestoneId: string, title: string): void {
  const store = readCelebrationStore();
  store.celebrated[milestoneId] = {
    id: milestoneId,
    title: title.trim(),
    celebratedAt: new Date().toISOString(),
  };
  delete store.snoozedUntil[milestoneId];
  writeCelebrationStore(store);
}

export function dismissMilestone(milestoneId: string): void {
  const store = readCelebrationStore();
  store.dismissed[milestoneId] = Date.now();
  writeCelebrationStore(store);
}

export function snoozeMilestoneTomorrow(milestoneId: string): void {
  const store = readCelebrationStore();
  store.snoozedUntil[milestoneId] = Date.now() + SNOOZE_DURATION_MS;
  writeCelebrationStore(store);
}

export type PlaybookIconKey = "unplug" | "toast" | "people" | "compass";

export interface PlaybookItem {
  id: string;
  icon: PlaybookIconKey;
  title: string;
  description: string;
}

export const PLAYBOOK_ITEMS: ReadonlyArray<PlaybookItem> = [
  {
    id: "unplug",
    icon: "unplug",
    title: "Unplug For 48 Hours",
    description:
      "Put your phone on Do Not Disturb, sleep 9 hours, and let your mind rest.",
  },
  {
    id: "toast",
    icon: "toast",
    title: "The Founders' Toast",
    description:
      "Gather the people who believed in you when it was just an idea.",
  },
  {
    id: "people",
    icon: "people",
    title: "Honor Your People",
    description:
      "Call your parents, partner, or close friends and say thank you.",
  },
  {
    id: "reallife",
    icon: "compass",
    title: "Real Life First",
    description:
      "Take 3 days off for the mountains, ocean, or a quiet dinner. The work will still be there.",
  },
];
