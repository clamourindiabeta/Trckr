"use server";

import { revalidatePath } from "next/cache";
import {
  isContentCategory,
  sanitizeContentTopics,
  serializeContentNotesMeta,
} from "@/lib/content/recommendations";
import { createClient } from "@/lib/data/supabase/server";
import { isValidCalendarDate } from "@/lib/dates";
import {
  isContentStatus,
  mapContentDbError,
  validateContentInput,
  type ContentFieldErrors,
} from "@/lib/validations/content";
import { isValidUuid } from "@/lib/validations/habit";
import {
  CONTENT_POST_SELECT_COLUMNS,
  type ContentFormInput,
  type ContentPost,
  type ContentStatus,
} from "@/types/content";
import type { CalendarDate } from "@/types/date";

export type ContentActionResult =
  | { ok: true; post: ContentPost }
  | { ok: false; error: string; fieldErrors?: ContentFieldErrors };

function withCategoryInNotes(input: ContentFormInput): ContentFormInput {
  if (!input.category || !isContentCategory(input.category)) {
    return input;
  }
  return {
    ...input,
    notes: serializeContentNotesMeta(input.notes, input.category),
  };
}

export async function createContentPostAction(
  input: ContentFormInput,
): Promise<ContentActionResult> {
  const prepared = withCategoryInNotes(input);
  const { errors, normalized } = validateContentInput(prepared);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("content_posts")
    .insert({
      user_id: user.id,
      title: normalized.title,
      platform: normalized.platform,
      publish_date: normalized.publish_date,
      status: normalized.status,
      notes: normalized.notes,
      link: normalized.link,
    })
    .select(CONTENT_POST_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapContentDbError(error.message)
        : "Could not create this post.",
    };
  }

  revalidatePath("/content");
  return { ok: true, post: data as unknown as ContentPost };
}

export async function updateContentPostAction(
  postId: string,
  input: ContentFormInput,
): Promise<ContentActionResult> {
  if (!isValidUuid(postId)) {
    return { ok: false, error: "Post not found." };
  }

  const prepared = withCategoryInNotes(input);
  const { errors, normalized } = validateContentInput(prepared);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("content_posts")
    .update({
      title: normalized.title,
      platform: normalized.platform,
      publish_date: normalized.publish_date,
      status: normalized.status,
      notes: normalized.notes,
      link: normalized.link,
    })
    .eq("id", postId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(CONTENT_POST_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: mapContentDbError(error.message) };
  }
  if (!data) {
    return { ok: false, error: "Post not found or access denied." };
  }

  revalidatePath("/content");
  return { ok: true, post: data as unknown as ContentPost };
}

export async function setContentStatusAction(
  postId: string,
  status: ContentStatus,
): Promise<ContentActionResult> {
  if (!isValidUuid(postId)) {
    return { ok: false, error: "Post not found." };
  }
  if (!isContentStatus(status)) {
    return { ok: false, error: "Choose a valid status." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("content_posts")
    .update({ status })
    .eq("id", postId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(CONTENT_POST_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapContentDbError(error.message)
        : "Could not update post status.",
    };
  }

  revalidatePath("/content");
  return { ok: true, post: data as unknown as ContentPost };
}

export async function rescheduleContentPostAction(
  postId: string,
  publishDate: CalendarDate | null,
): Promise<ContentActionResult> {
  if (!isValidUuid(postId)) {
    return { ok: false, error: "Post not found." };
  }
  if (publishDate !== null && !isValidCalendarDate(publishDate)) {
    return { ok: false, error: "Choose a valid date (YYYY-MM-DD)." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("content_posts")
    .update({ publish_date: publishDate })
    .eq("id", postId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(CONTENT_POST_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapContentDbError(error.message)
        : "Could not reschedule this post.",
    };
  }

  revalidatePath("/content");
  return { ok: true, post: data as unknown as ContentPost };
}

export async function deleteContentPostAction(
  postId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(postId)) {
    return { ok: false, error: "Post not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Soft delete preserves history and enables Undo.
  const { error } = await supabase
    .from("content_posts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", postId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapContentDbError(error.message) };
  }

  revalidatePath("/content");
  return { ok: true };
}

export async function restoreContentPostAction(
  postId: string,
): Promise<ContentActionResult> {
  if (!isValidUuid(postId)) {
    return { ok: false, error: "Post not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("content_posts")
    .update({ deleted_at: null })
    .eq("id", postId)
    .eq("user_id", user.id)
    .select(CONTENT_POST_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error
        ? mapContentDbError(error.message)
        : "Could not restore this post.",
    };
  }

  revalidatePath("/content");
  return { ok: true, post: data as unknown as ContentPost };
}

/**
 * Persists user's content niche topics safely inside `profiles.custom_colours.content_topics`
 * without overwriting any other stored preference keys.
 */
export async function saveContentTopicsAction(
  topics: string[],
): Promise<{ ok: true; topics: string[] } | { ok: false; error: string }> {
  const sanitized = sanitizeContentTopics(topics);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing, error: readError } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  if (readError) {
    return { ok: false, error: mapContentDbError(readError.message) };
  }

  const baseColours =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const { error: updateError } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...baseColours,
        content_topics: sanitized,
      },
    })
    .eq("user_id", user.id);

  if (updateError) {
    return { ok: false, error: mapContentDbError(updateError.message) };
  }

  revalidatePath("/content");
  return { ok: true, topics: sanitized };
}
