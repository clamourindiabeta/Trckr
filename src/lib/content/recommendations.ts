import {
  addDays,
  compareDates,
  getWeekRange,
  toCalendarDateParts,
} from "@/lib/dates";
import type { ContentPost, ContentStatus } from "@/types/content";
import type { CalendarDate, WeekStart } from "@/types/date";

export type ContentCategory = "Educational" | "Story" | "Promo" | "Lifestyle";

export const CONTENT_CATEGORIES: ReadonlyArray<ContentCategory> = [
  "Educational",
  "Story",
  "Promo",
  "Lifestyle",
];

export const CONTENT_PRIMARY_PLATFORMS: ReadonlyArray<string> = [
  "Instagram",
  "TikTok",
  "YouTube",
  "Pinterest",
];

export const CONTENT_NICHES: ReadonlyArray<string> = [
  "Startup",
  "Fitness",
  "Tech",
  "Design",
  "Habits",
];

export type ContentRecommendationKind = "hook" | "progress" | "bts";

export interface ContentRecommendation {
  id: string;
  kind: ContentRecommendationKind;
  kindLabel: string;
  title: string;
  platform: string;
  platformLabel: string;
  category: ContentCategory;
  reasonTag: string;
  targetLabel: "Monday" | "Friday" | "Next Week";
  targetDate: CalendarDate;
}

export interface ContentRecommendationContext {
  today: CalendarDate;
  habits: ReadonlyArray<string>;
  goals: ReadonlyArray<string>;
  wordOfYear: string | null;
  annualTheme: string | null;
  topics: ReadonlyArray<string>;
  recentTitles: ReadonlyArray<string>;
}

export interface ParsedContentNotesMeta {
  category: ContentCategory | null;
  notes: string;
}

export interface PipelineStageMeta {
  status: ContentStatus;
  label: string;
  /** Subtle badge/thumbnail background + foreground compatible with light and dark modes. */
  thumbClass: string;
  pillClass: string;
  dotClass: string;
}

/** Maps exact `public.content_posts.status` enum to Content Calendar pipeline stages. */
export const CONTENT_PIPELINE_STAGES: ReadonlyArray<PipelineStageMeta> = [
  {
    status: "idea",
    label: "Idea",
    thumbClass: "bg-mist-soft text-ink border-mist/45",
    pillClass: "bg-mist-soft text-ink border-mist/45",
    dotClass: "bg-mist",
  },
  {
    status: "draft",
    label: "Filmed",
    thumbClass: "bg-sage-soft text-sage-deep border-sage/45",
    pillClass: "bg-sage-soft text-sage-deep border-sage/45",
    dotClass: "bg-sage",
  },
  {
    status: "ready",
    label: "Edited",
    thumbClass:
      "bg-[var(--gold-surface)] text-[var(--gold-text)] border-[var(--gold-border)]",
    pillClass:
      "bg-[var(--gold-surface)] text-[var(--gold-text)] border-[var(--gold-border)]",
    dotClass: "bg-[var(--gold-accent)]",
  },
  {
    status: "published",
    label: "Posted",
    thumbClass: "bg-apricot-soft text-ink border-apricot/45",
    pillClass: "bg-apricot-soft text-ink border-apricot/45",
    dotClass: "bg-apricot",
  },
];

export function getPipelineStageMeta(status: ContentStatus): PipelineStageMeta {
  const found = CONTENT_PIPELINE_STAGES.find((stage) => stage.status === status);
  if (found) return found;
  return {
    status: "cancelled",
    label: "Cancelled",
    thumbClass: "bg-divider/50 text-muted border-divider",
    pillClass: "bg-divider/50 text-muted border-divider",
    dotClass: "bg-muted",
  };
}

export function isContentCategory(value: unknown): value is ContentCategory {
  return (
    typeof value === "string" &&
    (CONTENT_CATEGORIES as ReadonlyArray<string>).includes(value)
  );
}

const META_MARKER_KEY = "__trckr_content";

/**
 * Parses backward-compatible category metadata stored inside `content_posts.notes`.
 * Legacy plain-text notes pass through unchanged with `category: null`.
 */
export function parseContentNotesMeta(
  rawNotes: string | null | undefined,
): ParsedContentNotesMeta {
  if (!rawNotes) return { category: null, notes: "" };
  const trimmed = rawNotes.trim();
  if (!trimmed.startsWith("{")) {
    return { category: null, notes: rawNotes };
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && parsed[META_MARKER_KEY] === 1) {
      const category = isContentCategory(parsed.category)
        ? parsed.category
        : null;
      const notes = typeof parsed.notes === "string" ? parsed.notes : "";
      return { category, notes };
    }
  } catch {
    // Plain text that happens to start with `{` falls through cleanly.
  }
  return { category: null, notes: rawNotes };
}

/**
 * Serializes optional category + plain notes into `content_posts.notes`.
 * When no category is selected, stores plain text without any wrapper.
 */
export function serializeContentNotesMeta(
  plainNotes: string,
  category: ContentCategory | null,
): string {
  const trimmed = plainNotes.trim();
  if (!category) return trimmed;
  return JSON.stringify({
    [META_MARKER_KEY]: 1,
    category,
    notes: trimmed,
  });
}

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const WEEKDAY_SHORT_NAMES = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export function formatDayMonthShort(date: CalendarDate): string {
  const parts = toCalendarDateParts(date);
  if (!parts) return date;
  return `${parts.day} ${MONTH_SHORT_NAMES[parts.month - 1] ?? ""}`;
}

export function formatWeekdayDayMonth(date: CalendarDate): string {
  const parts = toCalendarDateParts(date);
  if (!parts) return date;
  const weekday = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day),
  ).getUTCDay();
  const wk = WEEKDAY_SHORT_NAMES[weekday] ?? "";
  return `${wk} ${parts.day} ${MONTH_SHORT_NAMES[parts.month - 1] ?? ""}`;
}

export function formatWeekRangeLabel(
  start: CalendarDate,
  end: CalendarDate,
): string {
  return `Week of ${formatDayMonthShort(start)} to ${formatDayMonthShort(end)}`;
}

export function getMonthPrefix(date: CalendarDate): string {
  return date.slice(0, 7);
}

/** Counts non-deleted posts with `status === 'published'` (Posted) in the given `YYYY-MM` month. */
export function countPostedInMonth(
  posts: ReadonlyArray<ContentPost>,
  monthAnchor: CalendarDate,
): number {
  const prefix = getMonthPrefix(monthAnchor);
  let count = 0;
  for (const post of posts) {
    if (post.deleted_at) continue;
    if (post.status !== "published") continue;
    const dateRef = post.publish_date ?? (post.created_at ? post.created_at.slice(0, 10) : "");
    if (dateRef.startsWith(prefix)) count += 1;
  }
  return count;
}

export function resolveWeekDays(
  anchor: CalendarDate,
  weekStart: WeekStart = 1,
): { start: CalendarDate; end: CalendarDate; days: CalendarDate[] } {
  const range = getWeekRange(anchor, weekStart);
  const start = range?.start ?? anchor;
  const end = range?.end ?? (addDays(start, 6) ?? start);
  const days: CalendarDate[] = [];
  for (let i = 0; i < 7; i += 1) {
    const next = addDays(start, i);
    if (next) days.push(next);
  }
  return { start, end, days };
}

export function getRecommendationTargetDates(today: CalendarDate): {
  monday: CalendarDate;
  friday: CalendarDate;
  nextWeek: CalendarDate;
} {
  const week = getWeekRange(today, 1);
  const currentMonday = week?.start ?? today;
  const currentFriday = addDays(currentMonday, 4) ?? today;
  const nextMonday = addDays(currentMonday, 7) ?? today;

  const monday =
    compareDates(currentMonday, today) >= 0 ? currentMonday : nextMonday;
  const friday =
    compareDates(currentFriday, today) >= 0
      ? currentFriday
      : (addDays(nextMonday, 4) ?? nextMonday);

  return {
    monday,
    friday,
    nextWeek: nextMonday,
  };
}

function cleanSnippet(value: string, fallback: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return fallback;
  return trimmed.length > 42 ? `${trimmed.slice(0, 41).trim()}…` : trimmed;
}

function pickVariant<T>(list: ReadonlyArray<T>, index: number): T {
  const safe = ((index % list.length) + list.length) % list.length;
  return list[safe] as T;
}

export function sanitizeContentTopics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 32) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 8) break;
  }
  return out;
}

/**
 * Generates 3 personalized, deterministic content recommendations grounded in the
 * user's real habits, goals, themes, topics, and recent posts. Used both directly
 * and as a seamless fallback when no AI key is configured.
 */
export function generateContentRecommendations(
  ctx: ContentRecommendationContext,
  seed = 0,
): ContentRecommendation[] {
  const targets = getRecommendationTargetDates(ctx.today);
  const topHabit = cleanSnippet(ctx.habits[seed % Math.max(1, ctx.habits.length)] ?? "", "morning routine");
  const topGoal = cleanSnippet(ctx.goals[seed % Math.max(1, ctx.goals.length)] ?? "", "consistency");
  const activeTopic =
    ctx.topics.length > 0
      ? ctx.topics[seed % ctx.topics.length]!
      : ctx.wordOfYear || "Habits";
  const themeLabel = cleanSnippet(
    ctx.wordOfYear || ctx.annualTheme || activeTopic,
    "calm progress",
  );
  const recentSet = new Set(ctx.recentTitles.map((t) => t.trim().toLowerCase()));

  const hookPool: Array<{
    title: string;
    platform: string;
    platformLabel: string;
    reasonTag: string;
  }> = [
    {
      title: `Why 80% of ${activeTopic.toLowerCase()} trackers fail (and the 24h reset that worked)`,
      platform: "YouTube",
      platformLabel: "YouTube Short / TikTok",
      reasonTag: "High engagement predictor",
    },
    {
      title: `3 quiet shifts that finally helped me stick with ${topGoal}`,
      platform: "Instagram",
      platformLabel: "Instagram Reel",
      reasonTag: `Tied to goal: ${topGoal}`,
    },
    {
      title: `How I plan a week around "${themeLabel}" without burning out`,
      platform: "TikTok",
      platformLabel: "TikTok / Short",
      reasonTag: `Matches niche: ${activeTopic}`,
    },
    {
      title: `Stop over-optimizing ${activeTopic.toLowerCase()} — try this 10-minute rule instead`,
      platform: "YouTube",
      platformLabel: "YouTube Short",
      reasonTag: "Strong save rate format",
    },
  ];

  const progressPool: Array<{
    title: string;
    platform: string;
    platformLabel: string;
    reasonTag: string;
  }> = [
    {
      title: `My ${topHabit} streak: reality vs. aesthetic`,
      platform: "Instagram",
      platformLabel: "Instagram Reel",
      reasonTag: `Based on habit: ${topHabit}`,
    },
    {
      title: `What 30 days of ${topHabit} actually taught me about momentum`,
      platform: "TikTok",
      platformLabel: "TikTok Story",
      reasonTag: "Authentic story arc",
    },
    {
      title: `Mid-month check-in: how "${topGoal}" is really going`,
      platform: "Instagram",
      platformLabel: "Instagram Carousel",
      reasonTag: "High comment prompt",
    },
    {
      title: `A calm Sunday reset built around ${topHabit}`,
      platform: "Pinterest",
      platformLabel: "Pinterest Idea Pin",
      reasonTag: "Evergreen discovery",
    },
  ];

  const btsPool: Array<{
    title: string;
    platform: string;
    platformLabel: string;
    reasonTag: string;
  }> = [
    {
      title: `How I built a 3D living garden inside my personal planner`,
      platform: "YouTube",
      platformLabel: "YouTube / LinkedIn",
      reasonTag: "Trending format",
    },
    {
      title: `Inside my ${activeTopic.toLowerCase()} workspace: tools I actually open daily`,
      platform: "Pinterest",
      platformLabel: "Pinterest / Instagram",
      reasonTag: `Tailored to ${activeTopic}`,
    },
    {
      title: `Behind the scenes: turning a messy note into a scheduled post`,
      platform: "Instagram",
      platformLabel: "Instagram Story",
      reasonTag: "Repeatable BTS series",
    },
    {
      title: `The calm 15-minute routine I use before hitting publish`,
      platform: "TikTok",
      platformLabel: "TikTok / Reel",
      reasonTag: "Creator workflow",
    },
  ];

  const pickFresh = <T extends { title: string }>(
    pool: ReadonlyArray<T>,
    offset: number,
  ): T => {
    for (let i = 0; i < pool.length; i += 1) {
      const candidate = pickVariant(pool, seed + offset + i);
      if (!recentSet.has(candidate.title.trim().toLowerCase())) {
        return candidate;
      }
    }
    return pickVariant(pool, seed + offset);
  };

  const hook = pickFresh(hookPool, 0);
  const progress = pickFresh(progressPool, 1);
  const bts = pickFresh(btsPool, 2);

  return [
    {
      id: `rec-hook-${seed}`,
      kind: "hook",
      kindLabel: "Goal Hook",
      title: hook.title,
      platform: hook.platform,
      platformLabel: hook.platformLabel,
      category: "Educational",
      reasonTag: hook.reasonTag,
      targetLabel: "Monday",
      targetDate: targets.monday,
    },
    {
      id: `rec-progress-${seed}`,
      kind: "progress",
      kindLabel: "Progress Story",
      title: progress.title,
      platform: progress.platform,
      platformLabel: progress.platformLabel,
      category: "Story",
      reasonTag: progress.reasonTag,
      targetLabel: "Friday",
      targetDate: targets.friday,
    },
    {
      id: `rec-bts-${seed}`,
      kind: "bts",
      kindLabel: "Behind the Scenes",
      title: bts.title,
      platform: bts.platform,
      platformLabel: bts.platformLabel,
      category: "Lifestyle",
      reasonTag: bts.reasonTag,
      targetLabel: "Next Week",
      targetDate: targets.nextWeek,
    },
  ];
}
