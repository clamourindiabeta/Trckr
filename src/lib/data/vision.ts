import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import {
  isExternalHttpsImageUrl,
  isUserScopedPlannerPath,
  mapVisionDbError,
} from "@/lib/validations/vision";
import {
  isPresetArtPath,
  isVirtualNotePath,
  parseVisionBoardPrefs,
} from "@/lib/vision/collage";
import {
  VISION_ITEM_SELECT_COLUMNS,
  type VisionBoardDisplayItem,
  type VisionBoardItem,
  type VisionBoardPageData,
  type VisionGoalOption,
} from "@/types/vision";

export type VisionBoardLoadResult =
  | { ok: true; data: VisionBoardPageData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

export async function getVisionBoardData(): Promise<VisionBoardLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const supabase = await createClient();
  const errors: string[] = [];

  const [itemsRes, goalsRes] = await Promise.all([
    supabase
      .from("vision_board_items")
      .select(VISION_ITEM_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("goals")
      .select("id,title")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("title", { ascending: true }),
  ]);

  if (itemsRes.error) {
    console.error("[vision-board] load vision items failed", {
      code: itemsRes.error.code ?? null,
      message: itemsRes.error.message,
      details: itemsRes.error.details ?? null,
      hint: itemsRes.error.hint ?? null,
    });
    errors.push(mapVisionDbError(itemsRes.error));
  }

  const rawItems = ((itemsRes.data as unknown as VisionBoardItem[]) ?? []).map((item) => ({
    ...item,
    pos_x: Number(item.pos_x),
    pos_y: Number(item.pos_y),
    width: Number(item.width),
    height: Number(item.height),
  }));

  const goals = ((goalsRes.data as unknown as VisionGoalOption[]) ?? []);
  const goalTitleById = new Map(goals.map((g) => [g.id, g.title]));

  // Generate 1-hour signed URLs only for real private `planner` bucket paths.
  const storagePaths = rawItems
    .map((item) => item.image_path)
    .filter(
      (p) =>
        !isExternalHttpsImageUrl(p) &&
        !isPresetArtPath(p) &&
        !isVirtualNotePath(p) &&
        isUserScopedPlannerPath(p, userId),
    );

  const signedUrlMap = new Map<string, string>();
  if (storagePaths.length > 0) {
    const { data: signedData, error: signedError } = await supabase.storage
      .from("planner")
      .createSignedUrls(storagePaths, 3600);

    if (signedError) {
      errors.push(
        "Some stored images could not be loaded right now. Check the private planner bucket in Supabase.",
      );
    } else if (signedData) {
      for (const entry of signedData) {
        if (entry.path && entry.signedUrl) {
          signedUrlMap.set(entry.path, entry.signedUrl);
        }
      }
    }
  }

  const items: VisionBoardDisplayItem[] = rawItems.map((item) => ({
    item,
    imageUrl: isExternalHttpsImageUrl(item.image_path)
      ? item.image_path
      : signedUrlMap.get(item.image_path) ?? null,
    goalTitle: item.goal_id ? goalTitleById.get(item.goal_id) ?? null : null,
  }));

  const customColours =
    profile.custom_colours &&
    typeof profile.custom_colours === "object" &&
    !Array.isArray(profile.custom_colours)
      ? (profile.custom_colours as Record<string, unknown>)
      : {};

  return {
    ok: true,
    data: {
      items,
      goals,
      prefs: parseVisionBoardPrefs(customColours.vision_board_prefs),
      wordOfYear: profile.word_of_year,
      errors,
    },
  };
}
