/** Exact columns of `public.vision_board_items` from docs/schema.sql. */
export interface VisionBoardItem {
  id: string;
  user_id: string;
  image_path: string;
  caption: string | null;
  alt_text: string | null;
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
  goal_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

export interface VisionGoalOption {
  id: string;
  title: string;
}

export interface VisionBoardDisplayItem {
  item: VisionBoardItem;
  /** Signed Storage URL (for `planner` bucket) or validated `https://` URL. */
  imageUrl: string | null;
  goalTitle: string | null;
}

import type { VisionBoardPrefs } from "@/lib/vision/collage";

export interface VisionBoardPageData {
  items: VisionBoardDisplayItem[];
  goals: VisionGoalOption[];
  prefs: VisionBoardPrefs;
  wordOfYear: string | null;
  errors: string[];
}

export const VISION_ITEM_SELECT_COLUMNS = [
  "id",
  "user_id",
  "image_path",
  "caption",
  "alt_text",
  "pos_x",
  "pos_y",
  "width",
  "height",
  "goal_id",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
