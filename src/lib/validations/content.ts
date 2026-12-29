import { isValidCalendarDate } from "@/lib/dates";
import type {
  ContentFormInput,
  ContentStatus,
  NormalizedContentWrite,
} from "@/types/content";
import type { CalendarDate } from "@/types/date";

export const CONTENT_STATUSES: ReadonlyArray<ContentStatus> = [
  "idea",
  "draft",
  "ready",
  "published",
  "cancelled",
];

export const CONTENT_BOARD_COLUMNS: ReadonlyArray<ContentStatus> = [
  "idea",
  "draft",
  "ready",
  "published",
];

export const CONTENT_STATUS_LABELS: Readonly<Record<ContentStatus, string>> = {
  idea: "Idea",
  draft: "Filmed",
  ready: "Edited",
  published: "Posted",
  cancelled: "Cancelled",
};

export const CONTENT_PLATFORMS: ReadonlyArray<string> = [
  "Instagram",
  "TikTok",
  "YouTube",
  "Pinterest",
  "LinkedIn",
  "Blog",
  "X",
];

export interface ContentFieldErrors {
  title?: string;
  platform?: string;
  publish_date?: string;
  status?: string;
  notes?: string;
  link?: string;
}

export function isContentStatus(value: string): value is ContentStatus {
  return (CONTENT_STATUSES as ReadonlyArray<string>).includes(value);
}

export function getAdjacentContentStatus(
  current: ContentStatus,
  direction: -1 | 1,
): ContentStatus | null {
  const idx = CONTENT_BOARD_COLUMNS.indexOf(current);
  if (idx === -1) {
    return direction === 1 ? "idea" : null;
  }
  const nextIdx = idx + direction;
  if (nextIdx < 0 || nextIdx >= CONTENT_BOARD_COLUMNS.length) return null;
  return CONTENT_BOARD_COLUMNS[nextIdx];
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function validateContentInput(input: ContentFormInput): {
  errors: ContentFieldErrors;
  normalized: NormalizedContentWrite | null;
} {
  const errors: ContentFieldErrors = {};

  const title = input.title.trim();
  if (!title) {
    errors.title = "Enter a post title.";
  } else if (title.length > 180) {
    errors.title = "Title must be 180 characters or fewer.";
  }

  const platform = input.platform.trim() || null;
  if (platform && platform.length > 48) {
    errors.platform = "Platform must be 48 characters or fewer.";
  }

  // Always preserve publish_date as a local YYYY-MM-DD string (never via toISOString).
  let publishDate: CalendarDate | null = null;
  const rawDate = input.publish_date.trim();
  if (rawDate) {
    if (!isValidCalendarDate(rawDate)) {
      errors.publish_date = "Choose a valid publish date (YYYY-MM-DD).";
    } else {
      publishDate = rawDate as CalendarDate;
    }
  }

  if (!isContentStatus(input.status)) {
    errors.status = "Choose a valid status.";
  }

  const notes = input.notes.trim() || null;
  if (notes && notes.length > 4000) {
    errors.notes = "Notes must be 4,000 characters or fewer.";
  }

  const rawLink = input.link.trim();
  let link: string | null = null;
  if (rawLink) {
    if (!isSafeHttpUrl(rawLink)) {
      errors.link = "Enter a valid http:// or https:// URL.";
    } else {
      link = rawLink;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors, normalized: null };
  }

  return {
    errors,
    normalized: {
      title,
      platform,
      publish_date: publishDate,
      status: input.status as ContentStatus,
      notes,
      link,
    },
  };
}

export function mapContentDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to update this post.";
  }
  return "Could not save this content post right now. Please try again.";
}
