"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import { isValidUuid } from "@/lib/validations/habit";
import {
  buildVisionStoragePath,
  isExternalHttpsImageUrl,
  isUserScopedPlannerPath,
  mapVisionDbError,
  validateVisionFile,
  validateVisionMetadata,
  type VisionErrorLike,
} from "@/lib/validations/vision";
import {
  CURATED_VISION_SEEDS,
  VISION_PRESET_ART_LIST,
  isPresetArtPath,
  serializeVisionMeta,
  type VisionBoardPrefs,
  type VisionItemKind,
  type VisionNoteAccent,
} from "@/lib/vision/collage";
import {
  VISION_ITEM_SELECT_COLUMNS,
  type VisionBoardItem,
} from "@/types/vision";

export type VisionItemActionResult =
  | { ok: true; item: VisionBoardItem }
  | { ok: false; error: string };

function logVisionError(context: string, err: unknown) {
  const e = (err && typeof err === "object" ? err : {}) as VisionErrorLike;
  console.error(`[vision-board] ${context}`, {
    statusCode: e.statusCode ?? e.status ?? null,
    code: e.code ?? null,
    message: e.message ?? String(err),
    details: e.details ?? null,
    hint: e.hint ?? null,
  });
}

function revalidateVisionRoutes() {
  revalidatePath("/vision");
  revalidatePath("/vision-board");
}

/**
 * Inserts a vision board item pointing at an object already uploaded directly
 * by the browser client to the private `planner` bucket (`<user.id>/<uuid>.<ext>`).
 * Keeping file bytes out of the Server Action avoids Next.js's 1 MB default limit.
 */
export async function createVisionItemFromStoragePathAction(input: {
  storage_path: string;
  caption: string;
  alt_text: string;
  goal_id: string;
  pos_x?: number;
  pos_y?: number;
  width?: number;
  height?: number;
}): Promise<VisionItemActionResult> {
  const storagePath = input.storage_path.trim();

  const meta = validateVisionMetadata({
    caption: input.caption,
    alt_text: input.alt_text,
    goal_id: input.goal_id,
    pos_x: input.pos_x ?? 24,
    pos_y: input.pos_y ?? 80,
    width: input.width ?? 224,
    height: input.height ?? 236,
  });
  if (meta.error || !meta.normalized) {
    return { ok: false, error: meta.error ?? "Invalid vision board item." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  if (!isUserScopedPlannerPath(storagePath, user.id)) {
    return { ok: false, error: "Invalid image storage path for your account." };
  }

  const { data, error: insertError } = await supabase
    .from("vision_board_items")
    .insert({
      user_id: user.id,
      image_path: storagePath,
      caption: meta.normalized.caption,
      alt_text: meta.normalized.alt_text,
      goal_id: meta.normalized.goal_id,
      pos_x: meta.normalized.pos_x ?? 24,
      pos_y: meta.normalized.pos_y ?? 80,
      width: meta.normalized.width ?? 224,
      height: meta.normalized.height ?? 236,
    })
    .select(VISION_ITEM_SELECT_COLUMNS)
    .single();

  if (insertError || !data) {
    if (insertError) logVisionError("insert uploaded vision item failed", insertError);
    await supabase.storage.from("planner").remove([storagePath]);
    return {
      ok: false,
      error: insertError
        ? mapVisionDbError(insertError)
        : "Could not save this vision board item.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

/**
 * Uploads an image (JPG/PNG/WebP <= 5MB) to the private `planner` bucket under
 * `<user.id>/<uuid>.<ext>` (matching RLS policy `planner_files`) and inserts
 * the matching row into `public.vision_board_items`.
 */
export async function uploadVisionItemAction(
  formData: FormData,
): Promise<VisionItemActionResult> {
  const file = formData.get("file");
  const caption = String(formData.get("caption") ?? "");
  const altText = String(formData.get("alt_text") ?? "");
  const goalId = String(formData.get("goal_id") ?? "");
  const rawPosX = Number(formData.get("pos_x") ?? 24);
  const rawPosY = Number(formData.get("pos_y") ?? 80);

  if (!(file instanceof File)) {
    return { ok: false, error: "Choose an image file to upload." };
  }

  const fileCheck = validateVisionFile(file);
  if (fileCheck.error || !fileCheck.extension) {
    return { ok: false, error: fileCheck.error ?? "Invalid image file." };
  }

  const meta = validateVisionMetadata({
    caption,
    alt_text: altText,
    goal_id: goalId,
    pos_x: Number.isFinite(rawPosX) ? rawPosX : 24,
    pos_y: Number.isFinite(rawPosY) ? rawPosY : 80,
    width: 224,
    height: 236,
  });
  if (meta.error || !meta.normalized) {
    return { ok: false, error: meta.error ?? "Invalid vision board item." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const objectPath = buildVisionStoragePath(
    user.id,
    crypto.randomUUID(),
    fileCheck.extension,
  );

  const { error: uploadError } = await supabase.storage
    .from("planner")
    .upload(objectPath, file, {
      contentType: fileCheck.contentType ?? file.type,
      upsert: false,
    });

  if (uploadError) {
    logVisionError("server storage upload failed", uploadError);
    return { ok: false, error: mapVisionDbError(uploadError) };
  }

  const { data, error: insertError } = await supabase
    .from("vision_board_items")
    .insert({
      user_id: user.id,
      image_path: objectPath,
      caption: meta.normalized.caption,
      alt_text: meta.normalized.alt_text,
      goal_id: meta.normalized.goal_id,
      pos_x: meta.normalized.pos_x ?? 24,
      pos_y: meta.normalized.pos_y ?? 80,
      width: meta.normalized.width ?? 224,
      height: meta.normalized.height ?? 236,
    })
    .select(VISION_ITEM_SELECT_COLUMNS)
    .single();

  if (insertError || !data) {
    if (insertError) logVisionError("server insert uploaded vision item failed", insertError);
    await supabase.storage.from("planner").remove([objectPath]);
    return {
      ok: false,
      error: insertError
        ? mapVisionDbError(insertError)
        : "Could not save this vision board item.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

/** Saves a vision board item referencing an external `https://` image URL or curated preset art. */
export async function createVisionItemFromUrlAction(input: {
  image_url: string;
  caption: string;
  alt_text: string;
  goal_id: string;
  pos_x?: number;
  pos_y?: number;
}): Promise<VisionItemActionResult> {
  const url = input.image_url.trim();
  if (!isExternalHttpsImageUrl(url) && !isPresetArtPath(url)) {
    return { ok: false, error: "Enter a valid https:// image URL or pick a preset illustration." };
  }

  const meta = validateVisionMetadata({
    caption: input.caption,
    alt_text: input.alt_text,
    goal_id: input.goal_id,
    pos_x: input.pos_x ?? 32,
    pos_y: input.pos_y ?? 88,
    width: 224,
    height: 236,
  });
  if (meta.error || !meta.normalized) {
    return { ok: false, error: meta.error ?? "Invalid vision board item." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("vision_board_items")
    .insert({
      user_id: user.id,
      image_path: url,
      caption: meta.normalized.caption,
      alt_text: meta.normalized.alt_text,
      goal_id: meta.normalized.goal_id,
      pos_x: meta.normalized.pos_x ?? 32,
      pos_y: meta.normalized.pos_y ?? 88,
      width: meta.normalized.width ?? 224,
      height: meta.normalized.height ?? 236,
    })
    .select(VISION_ITEM_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    if (error) logVisionError("create vision item from URL failed", error);
    return {
      ok: false,
      error: error
        ? mapVisionDbError(error)
        : "Could not save this vision board item.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

/** Creates a sticky note or quote card inside `public.vision_board_items` using virtual path + metadata. */
export async function createVisionNoteAction(input: {
  title: string;
  caption: string;
  kind: Extract<VisionItemKind, "note" | "quote">;
  accent: VisionNoteAccent;
  goal_id: string;
  rotation?: number;
  pos_x?: number;
  pos_y?: number;
}): Promise<VisionItemActionResult> {
  const cleanCaption = input.caption.trim();
  if (!cleanCaption) {
    return { ok: false, error: "Write a note or quote first." };
  }
  const encodedAlt = serializeVisionMeta({
    kind: input.kind,
    title: input.title.trim() || (input.kind === "quote" ? "Quote" : "Note"),
    rotation: input.rotation ?? -2.5,
    pinned: true,
    accent: input.accent,
    sticker: "pin",
    alt: cleanCaption,
  });

  const meta = validateVisionMetadata({
    caption: cleanCaption,
    alt_text: encodedAlt,
    goal_id: input.goal_id,
    pos_x: input.pos_x ?? 60,
    pos_y: input.pos_y ?? 120,
    width: 210,
    height: 152,
  });
  if (meta.error || !meta.normalized) {
    return { ok: false, error: meta.error ?? "Invalid note." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const virtualPath = `trckr-${input.kind}://${crypto.randomUUID()}`;
  const { data, error } = await supabase
    .from("vision_board_items")
    .insert({
      user_id: user.id,
      image_path: virtualPath,
      caption: meta.normalized.caption,
      alt_text: meta.normalized.alt_text,
      goal_id: meta.normalized.goal_id,
      pos_x: meta.normalized.pos_x ?? 60,
      pos_y: meta.normalized.pos_y ?? 120,
      width: meta.normalized.width ?? 210,
      height: meta.normalized.height ?? 152,
    })
    .select(VISION_ITEM_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    if (error) logVisionError("create vision note failed", error);
    return {
      ok: false,
      error: error ? mapVisionDbError(error) : "Could not save note.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

/** Loads the 7 curated 2027 collage cards into the user's board (duplicate-safe by image_path/title). */
export async function createStarterVisionBoardAction(canvasWidth = 1080, canvasHeight = 680): Promise<
  { ok: true; count: number } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const [existingRes, goalsRes] = await Promise.all([
    supabase
      .from("vision_board_items")
      .select("image_path")
      .eq("user_id", user.id)
      .is("deleted_at", null),
    supabase
      .from("goals")
      .select("id,title")
      .eq("user_id", user.id)
      .is("deleted_at", null),
  ]);

  const existingPaths = new Set(
    ((existingRes.data as unknown as Array<{ image_path: string }>) ?? []).map(
      (r) => r.image_path,
    ),
  );
  const goals = (goalsRes.data as unknown as Array<{ id: string; title: string }>) ?? [];

  const rowsToInsert = CURATED_VISION_SEEDS.filter(
    (seed) => !existingPaths.has(seed.image_path),
  ).map((seed) => {
    const matchedGoal = seed.meta.goalHint
      ? goals.find((g) =>
          g.title.toLowerCase().includes(seed.meta.goalHint!.toLowerCase().split(" ")[0] ?? ""),
        )
      : undefined;

    return {
      user_id: user.id,
      image_path: seed.image_path,
      caption: seed.caption,
      alt_text: serializeVisionMeta(seed.meta),
      goal_id: matchedGoal?.id ?? null,
      pos_x: Math.max(16, Math.round(seed.relX * Math.max(960, canvasWidth))),
      pos_y: Math.max(66, Math.round(seed.relY * Math.max(600, canvasHeight))),
      width: seed.width,
      height: seed.height,
    };
  });

  if (rowsToInsert.length === 0) {
    return { ok: true, count: 0 };
  }

  const { error } = await supabase
    .from("vision_board_items")
    .insert(rowsToInsert);

  if (error) {
    logVisionError("create starter vision board failed", error);
    return { ok: false, error: mapVisionDbError(error) };
  }

  revalidateVisionRoutes();
  return { ok: true, count: rowsToInsert.length };
}

export async function updateVisionItemAction(
  itemId: string,
  input: {
    caption: string;
    alt_text: string;
    goal_id: string;
    width?: number;
    height?: number;
    pos_x?: number;
    pos_y?: number;
  },
): Promise<VisionItemActionResult> {
  if (!isValidUuid(itemId)) {
    return { ok: false, error: "Item not found." };
  }

  const meta = validateVisionMetadata(input);
  if (meta.error || !meta.normalized) {
    return { ok: false, error: meta.error ?? "Invalid input." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("vision_board_items")
    .update(meta.normalized)
    .eq("id", itemId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(VISION_ITEM_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    if (error) logVisionError("update vision item failed", error);
    return {
      ok: false,
      error: error
        ? mapVisionDbError(error)
        : "Item not found or access denied.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

export async function updateVisionLayoutAction(
  itemId: string,
  layout: { pos_x: number; pos_y: number; width: number; height: number; alt_text?: string },
): Promise<VisionItemActionResult> {
  if (!isValidUuid(itemId)) {
    return { ok: false, error: "Item not found." };
  }

  const meta = validateVisionMetadata({
    caption: "",
    alt_text: layout.alt_text ?? "",
    goal_id: "",
    pos_x: layout.pos_x,
    pos_y: layout.pos_y,
    width: layout.width,
    height: layout.height,
  });
  if (meta.error || !meta.normalized) {
    return { ok: false, error: meta.error ?? "Invalid layout." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const patch: Record<string, unknown> = {
    pos_x: meta.normalized.pos_x,
    pos_y: meta.normalized.pos_y,
    width: meta.normalized.width,
    height: meta.normalized.height,
  };
  if (layout.alt_text !== undefined) {
    patch.alt_text = meta.normalized.alt_text;
  }

  const { data, error } = await supabase
    .from("vision_board_items")
    .update(patch)
    .eq("id", itemId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(VISION_ITEM_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    if (error) logVisionError("update vision layout failed", error);
    return {
      ok: false,
      error: error ? mapVisionDbError(error) : "Could not update layout.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

export async function saveVisionBatchLayoutAction(
  updates: Array<{ id: string; pos_x: number; pos_y: number; width: number; height: number }>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const safeUpdates = updates.filter((u) => isValidUuid(u.id)).slice(0, 40);
  await Promise.all(
    safeUpdates.map((u) =>
      supabase
        .from("vision_board_items")
        .update({
          pos_x: Math.max(0, Math.min(2000, Math.round(u.pos_x))),
          pos_y: Math.max(0, Math.min(4000, Math.round(u.pos_y))),
          width: Math.max(120, Math.min(1200, Math.round(u.width))),
          height: Math.max(100, Math.min(1200, Math.round(u.height))),
        })
        .eq("id", u.id)
        .eq("user_id", user.id)
        .is("deleted_at", null),
    ),
  );

  revalidateVisionRoutes();
  return { ok: true };
}

export async function linkVisionItemGoalAction(
  itemId: string,
  goalId: string | null,
): Promise<VisionItemActionResult> {
  if (!isValidUuid(itemId)) return { ok: false, error: "Item not found." };
  if (goalId !== null && goalId !== "" && !isValidUuid(goalId)) {
    return { ok: false, error: "Select a valid goal." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("vision_board_items")
    .update({ goal_id: goalId || null })
    .eq("id", itemId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(VISION_ITEM_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    if (error) logVisionError("link vision item goal failed", error);
    return {
      ok: false,
      error: error ? mapVisionDbError(error) : "Could not link goal.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

export async function saveVisionBoardPrefsAction(
  prefs: VisionBoardPrefs,
): Promise<{ ok: true; prefs: VisionBoardPrefs } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const base =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const { error } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...base,
        vision_board_prefs: prefs,
      },
    })
    .eq("user_id", user.id);

  if (error) {
    logVisionError("create starter vision board failed", error);
    return { ok: false, error: mapVisionDbError(error) };
  }

  revalidateVisionRoutes();
  return { ok: true, prefs };
}

export async function deleteVisionItemAction(
  itemId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(itemId)) {
    return { ok: false, error: "Item not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("vision_board_items")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", itemId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    logVisionError("create starter vision board failed", error);
    return { ok: false, error: mapVisionDbError(error) };
  }

  revalidateVisionRoutes();
  return { ok: true };
}

export async function restoreVisionItemAction(
  itemId: string,
): Promise<VisionItemActionResult> {
  if (!isValidUuid(itemId)) {
    return { ok: false, error: "Item not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("vision_board_items")
    .update({ deleted_at: null })
    .eq("id", itemId)
    .eq("user_id", user.id)
    .select(VISION_ITEM_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    if (error) logVisionError("restore vision item failed", error);
    return {
      ok: false,
      error: error ? mapVisionDbError(error) : "Could not restore item.",
    };
  }

  revalidateVisionRoutes();
  return { ok: true, item: data as unknown as VisionBoardItem };
}

/** Keeps unused preset list import clean for server-side validation checks. */
export async function getVisionPresetCountAction(): Promise<number> {
  return VISION_PRESET_ART_LIST.length;
}
