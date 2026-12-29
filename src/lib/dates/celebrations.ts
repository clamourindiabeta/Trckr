import { getFestivalsForDate, type Festival } from "@/lib/dates/festivals";
import type { PlaybookItem } from "@/lib/milestones/celebration";

export type CelebrationKind =
  | "extraordinary"
  | "user_birthday"
  | "friend_birthday"
  | "festival";

export interface BirthdayCalendarEventInput {
  id: string;
  title: string;
  /** Local date (`YYYY-MM-DD`) derived from `starts_at`. */
  localDate: string;
}

export interface TodayCelebration {
  id: string;
  kind: CelebrationKind;
  badge: string;
  headline: string;
  subtext: string;
  reminderText?: string;
  tint: "gold" | "rose" | "mist";
  playbook: ReadonlyArray<PlaybookItem>;
  primaryLabel: string;
  secondaryLabel?: string;
  dismissLabel: string;
  showConfetti: boolean;
}

export function getCelebrationSeenKey(
  occasionId: string,
  todayStr: string,
): string {
  return `celebration_seen_${occasionId}_${todayStr}`;
}

export function hasSeenCelebrationToday(
  occasionId: string,
  todayStr: string,
): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(getCelebrationSeenKey(occasionId, todayStr)) === "1";
  } catch {
    return true;
  }
}

export function markCelebrationSeenToday(
  occasionId: string,
  todayStr: string,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(getCelebrationSeenKey(occasionId, todayStr), "1");
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

const FESTIVAL_PLAYBOOK: ReadonlyArray<PlaybookItem> = [
  {
    id: "step-away",
    icon: "unplug",
    title: "Step Away From Work",
    description:
      "Close the laptop early today; your tasks can wait until tomorrow.",
  },
  {
    id: "call-family",
    icon: "people",
    title: "Call Family & Elders",
    description:
      "Reach out to parents and loved ones to share wishes and blessings.",
  },
  {
    id: "honor-tradition",
    icon: "compass",
    title: "Honor the Tradition",
    description:
      "Take part in puja, prarthana, lighting diyas, or quiet reflection.",
  },
  {
    id: "share-joy",
    icon: "toast",
    title: "Share the Joy",
    description:
      "Enjoy a festive meal together or share sweets with someone around you.",
  },
];

const USER_BIRTHDAY_PLAYBOOK: ReadonlyArray<PlaybookItem> = [
  {
    id: "zero-guilt",
    icon: "unplug",
    title: "Zero Work Guilt",
    description:
      "Leave the routine checklist alone today and do what genuinely makes you happy.",
  },
  {
    id: "your-people",
    icon: "people",
    title: "Celebrate With Your People",
    description:
      "Spend real time with family or friends who stood by you this year.",
  },
  {
    id: "treat-yourself",
    icon: "toast",
    title: "Treat Yourself",
    description:
      "Enjoy your favorite meal or something you've been putting off for months.",
  },
  {
    id: "quiet-reflection",
    icon: "compass",
    title: "One Quiet Reflection",
    description:
      "Write down 1 thing you're proud of from this past year and 1 wish for the next.",
  },
];

function extractFirstName(displayName: string | null | undefined): string {
  const trimmed = (displayName ?? "").trim();
  if (!trimmed) return "friend";
  return trimmed.split(/\s+/)[0] ?? "friend";
}

function extractBirthdayPersonName(title: string): string {
  const cleaned = title
    .replace(/['’]s\s*birthday\b/gi, "")
    .replace(/\bbirthday\b/gi, "")
    .replace(/\bbday\b/gi, "")
    .replace(/[-–—:]/g, " ")
    .trim();
  return cleaned || "Someone special";
}

function buildFestivalHeadline(festival: Festival): string {
  const lower = festival.name.toLowerCase();
  if (lower.includes("samvatsari") || lower.includes("kshamavani")) {
    return `Michhami Dukkadam — ${festival.name}`;
  }
  if (lower.includes("diwali")) {
    return "Happy Diwali!";
  }
  if (lower.includes("paryushan") || lower.includes("das lakshan")) {
    return festival.name;
  }
  return `Happy ${festival.name}!`;
}

function buildFestivalBadge(festival: Festival): string {
  if (festival.tradition === "both") return "HINDU & JAIN FESTIVAL";
  if (festival.tradition === "jain") return "JAIN FESTIVAL";
  return "HINDU FESTIVAL";
}

/**
 * Checks today's automatic occasions in priority order:
 *   1. User's Birthday (`profile.custom_colours.date_of_birth` MM-DD match)
 *   2. Friend/Family Birthday (`calendar_events` titled with "birthday" MM-DD match)
 *   3. Hindu & Jain Festivals (`getFestivalsForDate(todayStr)`)
 * (Extraordinary Milestones are triggered manually on top with highest priority.)
 */
export function getTodayCelebration(
  todayStr: string,
  profile: {
    display_name?: string | null;
    date_of_birth?: string | null;
    celebration_popups?: boolean;
  },
  events: ReadonlyArray<BirthdayCalendarEventInput> = [],
): TodayCelebration | null {
  if (profile.celebration_popups === false) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayStr)) return null;

  const todayMmDd = todayStr.slice(5); // MM-DD

  // 1. User's own birthday
  const dob = (profile.date_of_birth ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dob) && dob.slice(5) === todayMmDd) {
    const firstName = extractFirstName(profile.display_name);
    return {
      id: "user_birthday",
      kind: "user_birthday",
      badge: "YOUR SPECIAL DAY",
      headline: `Happy Birthday, ${firstName}!`,
      subtext:
        "You made it through another full year of building and growing. Today is strictly about celebrating you.",
      reminderText:
        "Remember: You did not build a life just to fill checkboxes. Pause, soak in today, and celebrate yourself.",
      tint: "rose",
      playbook: USER_BIRTHDAY_PLAYBOOK,
      primaryLabel: "I'm celebrating today",
      secondaryLabel: "Plan a birthday outing",
      dismissLabel: "Remind me later",
      showConfetti: true,
    };
  }

  // 2. Friend / Family birthday from calendar_events
  const birthdayEvent = events.find(
    (e) =>
      /birthday|bday/i.test(e.title) &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.localDate) &&
      e.localDate.slice(5) === todayMmDd,
  );
  if (birthdayEvent) {
    const person = extractBirthdayPersonName(birthdayEvent.title);
    return {
      id: `friend_birthday_${birthdayEvent.id}`,
      kind: "friend_birthday",
      badge: "BIRTHDAY REMINDER",
      headline: `It's ${person}'s Birthday Today!`,
      subtext:
        "Pause for a couple of minutes today to send a heartfelt wish or call them directly — real connections matter more than any checklist.",
      tint: "mist",
      playbook: [
        {
          id: "call-wish",
          icon: "people",
          title: `Reach out to ${person}`,
          description:
            "Send a thoughtful message or call them for five minutes off-screen.",
        },
      ],
      primaryLabel: "I'll wish them today",
      dismissLabel: "Remind me later",
      showConfetti: true,
    };
  }

  // 3. Hindu & Jain Festivals (reuses lib/dates/festivals.ts — zero duplication)
  const festivals = getFestivalsForDate(todayStr);
  const festival = festivals[0];
  if (festival) {
    const slug = festival.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      id: `festival_${slug}`,
      kind: "festival",
      badge: buildFestivalBadge(festival),
      headline: buildFestivalHeadline(festival),
      subtext:
        festival.note ??
        "Pause the work checklist today. Spend time with family, light a lamp, and be present.",
      reminderText:
        "Pause the work checklist today. Spend time with family, light a lamp, and be present.",
      tint: "gold",
      playbook: FESTIVAL_PLAYBOOK,
      primaryLabel: "Celebrate today",
      dismissLabel: "Remind me later",
      showConfetti: /diwali|holi|raksha|navratri|mahavir jayanti/i.test(festival.name),
    };
  }

  return null;
}
