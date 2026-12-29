import type { CalendarDate } from "@/types/date";

export type ContentStatus =
  | "idea"
  | "draft"
  | "ready"
  | "published"
  | "cancelled";

/** Exact columns of `public.content_posts` from docs/schema.sql. */
export interface ContentPost {
  id: string;
  user_id: string;
  title: string;
  platform: string | null;
  publish_date: CalendarDate | null;
  status: ContentStatus;
  notes: string | null;
  link: string | null;
  asset_path: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface ContentFormInput {
  title: string;
  platform: string;
  publish_date: string;
  status: string;
  notes: string;
  link: string;
  /** Optional UI category stored cleanly inside `content_posts.notes` metadata. */
  category?: string;
}

export interface NormalizedContentWrite {
  title: string;
  platform: string | null;
  publish_date: CalendarDate | null;
  status: ContentStatus;
  notes: string | null;
  link: string | null;
}

export const CONTENT_POST_SELECT_COLUMNS = [
  "id",
  "user_id",
  "title",
  "platform",
  "publish_date",
  "status",
  "notes",
  "link",
  "asset_path",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
