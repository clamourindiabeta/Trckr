"use server";

import { createHash } from "node:crypto";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import { isValidUuid } from "@/lib/validations/habit";
import {
  STARTER_RESOURCE_FOLDERS,
  mapResourceDbError,
  mustForceDownload,
  normalizeResourceTags,
  validateFolderName,
  validateResourceColor,
  validateResourceDescription,
  type ResourceErrorLike,
} from "@/lib/validations/resources";
import {
  RESOURCE_FILE_SELECT_COLUMNS,
  RESOURCE_FOLDER_SELECT_COLUMNS,
  type ResourceFile,
  type ResourceFolder,
} from "@/types/resources";

export type FolderActionResult =
  | { ok: true; folder: ResourceFolder }
  | { ok: false; error: string };

export type FileActionResult =
  | { ok: true; file: ResourceFile }
  | { ok: false; error: string };

function logResourceError(context: string, err: unknown) {
  const e = (err && typeof err === "object" ? err : {}) as ResourceErrorLike;
  console.error(`[resources] ${context}`, {
    code: e.code ?? null,
    message: e.message ?? String(err),
    details: e.details ?? null,
    hint: e.hint ?? null,
  });
}

export async function createFolderAction(input: {
  name: string;
  parentId: string | null;
  color?: string;
  tag?: string;
}): Promise<FolderActionResult> {
  const nameCheck = validateFolderName(input.name);
  if (nameCheck.error || !nameCheck.name) {
    return { ok: false, error: nameCheck.error ?? "Invalid folder name." };
  }
  const normalizedParentId = input.parentId?.trim() || null;
  if (normalizedParentId && !isValidUuid(normalizedParentId)) {
    return { ok: false, error: "Invalid parent folder." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    if (authError) logResourceError("createFolderAction auth failed", authError);
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const cleanTag = input.tag?.trim().slice(0, 50) || null;
  // Omit `user_id` so Postgres fills DEFAULT auth.uid() and satisfies the
  // column-level INSERT grant in docs/schema.sql line 1388:
  // `grant insert (id, parent_id, name, icon, color, sort_order) on public.resource_folders to authenticated;`
  const { data, error } = await supabase
    .from("resource_folders")
    .insert({
      parent_id: normalizedParentId,
      name: nameCheck.name,
      color: validateResourceColor(input.color ?? ""),
      icon: cleanTag ? (cleanTag.startsWith("#") ? cleanTag : `#${cleanTag}`) : null,
    })
    .select(RESOURCE_FOLDER_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    if (error) logResourceError("createFolderAction insert failed", error);
    return {
      ok: false,
      error: error ? mapResourceDbError(error) : "Could not create folder.",
    };
  }

  revalidatePath("/resources");
  return { ok: true, folder: data as unknown as ResourceFolder };
}

export async function createStarterFoldersAction(): Promise<
  { ok: true; count: number } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data: existing } = await supabase
    .from("resource_folders")
    .select("name")
    .eq("user_id", user.id)
    .is("deleted_at", null);

  const existingNames = new Set(
    ((existing as unknown as Array<{ name: string }>) ?? []).map((r) =>
      r.name.trim().toLowerCase(),
    ),
  );

  // Omit `user_id` so Postgres fills DEFAULT auth.uid() per column-level INSERT grant.
  const toInsert = STARTER_RESOURCE_FOLDERS.filter(
    (spec) => !existingNames.has(spec.name.toLowerCase()),
  ).map((spec, idx) => ({
    parent_id: null,
    name: spec.name,
    color: spec.color,
    icon: spec.tag,
    sort_order: idx + 1,
  }));

  if (toInsert.length === 0) return { ok: true, count: 0 };

  const { error } = await supabase.from("resource_folders").insert(toInsert);
  if (error) {
    logResourceError("createStarterFoldersAction insert failed", error);
    return { ok: false, error: mapResourceDbError(error) };
  }

  revalidatePath("/resources");
  return { ok: true, count: toInsert.length };
}

export async function renameResourceFolderAction(
  folderId: string,
  newName: string,
): Promise<FolderActionResult> {
  if (!isValidUuid(folderId)) return { ok: false, error: "Folder not found." };
  const nameCheck = validateFolderName(newName);
  if (nameCheck.error || !nameCheck.name) {
    return { ok: false, error: nameCheck.error ?? "Invalid folder name." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data, error } = await supabase
    .from("resource_folders")
    .update({ name: nameCheck.name })
    .eq("id", folderId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(RESOURCE_FOLDER_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapResourceDbError(error.message) : "Folder not found.",
    };
  }

  revalidatePath("/resources");
  return { ok: true, folder: data as unknown as ResourceFolder };
}

/**
 * Lightweight JSON Server Action reserving a `pending` row via `start_resource_upload`
 * so the browser uploads the binary directly to Supabase Storage (no Server Action proxy!).
 */
export async function prepareResourceUploadAction(input: {
  name: string;
  size: number;
  sha256: string;
  folderId: string | null;
}): Promise<FileActionResult> {
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return { ok: false, error: "Choose a non-empty file to upload." };
  }
  if (input.size > 50 * 1024 * 1024) {
    return { ok: false, error: "File must be 50 MB or smaller." };
  }
  if (!/^[a-f0-9]{64}$/i.test(input.sha256)) {
    return { ok: false, error: "Could not verify file checksum." };
  }

  const folderId =
    input.folderId && isValidUuid(input.folderId) ? input.folderId : null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const cleanName = input.name
    .replace(/[/\\\u0000-\u001F\u007F]/g, "_")
    .trim()
    .slice(0, 255);
  const fileId = crypto.randomUUID();

  const { data: started, error: startError } = await supabase.rpc(
    "start_resource_upload",
    {
      p_id: fileId,
      p_folder: folderId,
      p_name: cleanName,
      p_size: Math.round(input.size),
      p_sha256: input.sha256.toLowerCase(),
    },
  );

  if (startError || !started) {
    if (startError) {
      console.error("Resource upload error:", startError);
      logResourceError("prepareResourceUploadAction failed", startError);
    }
    return {
      ok: false,
      error: startError
        ? startError.message || mapResourceDbError(startError)
        : "Could not prepare upload.",
    };
  }

  return { ok: true, file: started as unknown as ResourceFile };
}

/**
 * Server-only finalizer calling the sanctioned `public.finish_resource_upload`
 * RPC with `service_role` after computing the real SHA-256 of the uploaded bytes
 * in the private `resources` bucket (per docs/schema.sql lines 965–995).
 */
async function verifyAndFinalizeResourceFile(
  userId: string,
  fileId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

  if (!supabaseUrl || !serviceRoleKey) {
    return {
      ok: false,
      error:
        "Upload saved, but finalizing verification requires SUPABASE_SERVICE_ROLE_KEY in your server environment.",
    };
  }

  const admin = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: fileRow, error: rowErr } = await admin
    .from("resource_files")
    .select("id,user_id,status,storage_path")
    .eq("id", fileId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (rowErr || !fileRow) {
    console.error("Resource verify error (lookup):", rowErr);
    return {
      ok: false,
      error: rowErr?.message || "Uploaded file record was not found.",
    };
  }

  if (fileRow.status === "ready") {
    return { ok: true };
  }

  // Compute authoritative SHA-256 from stored bytes (matches finish_resource_upload contract).
  const { data: blob, error: dlErr } = await admin.storage
    .from("resources")
    .download(fileRow.storage_path);

  if (dlErr || !blob) {
    console.error("Resource verify error (download):", dlErr);
    return {
      ok: false,
      error:
        dlErr?.message ||
        "Uploaded file bytes were not found in Storage. Please upload again.",
    };
  }

  const bytes = Buffer.from(await blob.arrayBuffer());
  const computedSha256 = createHash("sha256").update(bytes).digest("hex");

  const { error: finishErr } = await admin.rpc("finish_resource_upload", {
    p_user: userId,
    p_id: fileId,
    p_sha256: computedSha256,
  });

  if (finishErr) {
    console.error("Resource verify error (finish_resource_upload):", finishErr);
    return {
      ok: false,
      error: finishErr.message || mapResourceDbError(finishErr),
    };
  }

  return { ok: true };
}

/** Saves optional tags/description and verifies `pending` -> `ready` immediately. */
export async function finalizeResourceMetadataAction(input: {
  fileId: string;
  tags: string;
  description?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(input.fileId)) {
    return { ok: false, error: "File not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const tags = normalizeResourceTags(input.tags);
  const descCheck = validateResourceDescription(input.description ?? "");
  if (tags.length > 0 || descCheck.description) {
    const { error } = await supabase
      .from("resource_files")
      .update({
        tags,
        description: descCheck.description,
      })
      .eq("id", input.fileId)
      .eq("user_id", user.id);

    if (error) {
      logResourceError("finalizeResourceMetadataAction failed", error);
      return { ok: false, error: mapResourceDbError(error) };
    }
  }

  const verified = await verifyAndFinalizeResourceFile(user.id, input.fileId);
  if (!verified.ok) {
    revalidatePath("/resources");
    return verified;
  }

  revalidatePath("/resources");
  return { ok: true };
}

/** Cleans up a reserved `pending` upload row when direct Storage upload fails or times out. */
export async function cancelResourceUploadAction(fileId: string): Promise<void> {
  if (!isValidUuid(fileId)) return;
  try {
    const supabase = await createClient();
    await supabase.rpc("cancel_resource_upload", { p_id: fileId });
  } catch {
    // Best-effort cleanup only.
  }
}

export async function uploadResourceFileAction(
  formData: FormData,
): Promise<FileActionResult> {
  const file = formData.get("file");
  const folderIdRaw = String(formData.get("folder_id") ?? "").trim();
  const tagsRaw = String(formData.get("tags") ?? "");
  const descriptionRaw = String(formData.get("description") ?? "");

  if (!(file instanceof File) || file.size <= 0) {
    return { ok: false, error: "Choose a file to upload." };
  }
  if (file.size > 50 * 1024 * 1024) {
    return { ok: false, error: "File must be 50 MB or smaller." };
  }

  const folderId = folderIdRaw && isValidUuid(folderIdRaw) ? folderIdRaw : null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const buffer = Buffer.from(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const fileId = crypto.randomUUID();
  const cleanName = file.name.replace(/[/\\\u0000-\u001F\u007F]/g, "_").trim().slice(0, 255);

  const { data: started, error: startError } = await supabase.rpc("start_resource_upload", {
    p_id: fileId,
    p_folder: folderId,
    p_name: cleanName,
    p_size: buffer.byteLength,
    p_sha256: sha256,
  });

  if (startError || !started) {
    return {
      ok: false,
      error: startError
        ? mapResourceDbError(startError.message)
        : "Could not prepare upload.",
    };
  }

  const record = started as unknown as ResourceFile;
  const { error: uploadError } = await supabase.storage
    .from("resources")
    .upload(record.storage_path, buffer, {
      contentType: file.type || record.mime_type || "application/octet-stream",
      upsert: false,
    });

  if (uploadError) {
    await supabase.rpc("cancel_resource_upload", { p_id: record.id });
    return {
      ok: false,
      error: "File storage is not ready yet. You can still save links and folders.",
    };
  }

  const tags = normalizeResourceTags(tagsRaw);
  const descCheck = validateResourceDescription(descriptionRaw);
  if (tags.length > 0 || descCheck.description) {
    await supabase
      .from("resource_files")
      .update({
        tags,
        description: descCheck.description,
      })
      .eq("id", record.id)
      .eq("user_id", user.id);
  }

  revalidatePath("/resources");
  return { ok: true, file: record };
}

export async function createResourceBookmarkAction(input: {
  title: string;
  url: string;
  folderId: string | null;
  tags: string;
}): Promise<FileActionResult> {
  const title = input.title.trim();
  const url = input.url.trim();
  if (!title) return { ok: false, error: "Enter a bookmark title." };
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: "Enter a valid https:// link." };
    }
  } catch {
    return { ok: false, error: "Enter a valid https:// link." };
  }

  const folderId =
    input.folderId && isValidUuid(input.folderId) ? input.folderId : null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const safeFileName = `${title.replace(/[/\\\u0000-\u001F\u007F]/g, " ").trim().slice(0, 240)}.txt`;
  const payload = `${title}\n${url}\n`;
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const fileId = crypto.randomUUID();

  const { data: started, error: startError } = await supabase.rpc("start_resource_upload", {
    p_id: fileId,
    p_folder: folderId,
    p_name: safeFileName,
    p_size: Buffer.byteLength(payload, "utf8"),
    p_sha256: sha256,
  });

  if (startError || !started) {
    return {
      ok: false,
      error: startError
        ? mapResourceDbError(startError.message)
        : "Could not save bookmark.",
    };
  }

  const record = started as unknown as ResourceFile;
  const tags = normalizeResourceTags(`bookmark,${input.tags}`);

  const { data: updated } = await supabase
    .from("resource_files")
    .update({
      description: url,
      tags,
    })
    .eq("id", record.id)
    .eq("user_id", user.id)
    .select(RESOURCE_FILE_SELECT_COLUMNS)
    .maybeSingle();

  revalidatePath("/resources");
  return { ok: true, file: (updated as unknown as ResourceFile) ?? record };
}

export async function renameResourceFileAction(
  fileId: string,
  newName: string,
): Promise<FileActionResult> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };
  const cleaned = newName.replace(/[/\\\u0000-\u001F\u007F]/g, "").trim();
  if (!cleaned || cleaned.length > 255) {
    return { ok: false, error: "Enter a valid file name." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data, error } = await supabase
    .from("resource_files")
    .update({ name: cleaned })
    .eq("id", fileId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(RESOURCE_FILE_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapResourceDbError(error.message) : "File not found.",
    };
  }

  revalidatePath("/resources");
  return { ok: true, file: data as unknown as ResourceFile };
}

export async function moveResourceFileAction(
  fileId: string,
  folderId: string | null,
): Promise<FileActionResult> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };
  if (folderId !== null && !isValidUuid(folderId)) {
    return { ok: false, error: "Choose a valid folder." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data, error } = await supabase
    .from("resource_files")
    .update({ folder_id: folderId })
    .eq("id", fileId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(RESOURCE_FILE_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapResourceDbError(error.message) : "Could not move file.",
    };
  }

  revalidatePath("/resources");
  return { ok: true, file: data as unknown as ResourceFile };
}

export async function trashFolderAction(
  folderId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(folderId)) return { ok: false, error: "Folder not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { error } = await supabase.rpc("trash_resource_folder", {
    p_id: folderId,
    p_mode: "cascade",
    p_destination: null,
  });

  if (error) return { ok: false, error: mapResourceDbError(error.message) };
  revalidatePath("/resources");
  return { ok: true };
}

export async function restoreFolderAction(
  folderId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(folderId)) return { ok: false, error: "Folder not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { error } = await supabase.rpc("restore_resource_folder", {
    p_id: folderId,
  });

  if (error) return { ok: false, error: mapResourceDbError(error.message) };
  revalidatePath("/resources");
  return { ok: true };
}

export async function updateResourceFileAction(
  fileId: string,
  input: {
    description: string;
    tags: string;
    is_favorite: boolean;
  },
): Promise<FileActionResult> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };

  const descCheck = validateResourceDescription(input.description);
  if (descCheck.error) return { ok: false, error: descCheck.error };

  const tags = normalizeResourceTags(input.tags);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data, error } = await supabase
    .from("resource_files")
    .update({
      description: descCheck.description,
      tags,
      is_favorite: input.is_favorite,
    })
    .eq("id", fileId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(RESOURCE_FILE_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapResourceDbError(error.message) : "File not found.",
    };
  }

  revalidatePath("/resources");
  return { ok: true, file: data as unknown as ResourceFile };
}

export async function toggleResourceFavoriteAction(
  fileId: string,
  nextFavorite: boolean,
): Promise<FileActionResult> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data, error } = await supabase
    .from("resource_files")
    .update({ is_favorite: nextFavorite })
    .eq("id", fileId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(RESOURCE_FILE_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapResourceDbError(error.message) : "File not found.",
    };
  }

  revalidatePath("/resources");
  return { ok: true, file: data as unknown as ResourceFile };
}

export async function trashResourceFileAction(
  fileId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { error } = await supabase.rpc("trash_resource_file", {
    p_id: fileId,
  });

  if (error) return { ok: false, error: mapResourceDbError(error.message) };
  revalidatePath("/resources");
  return { ok: true };
}

/**
 * Permanently deletes a trashed resource row via `purge_resource` and immediately
 * removes its object blob from the private `resources` Storage bucket so quota frees up.
 */
export async function permanentlyDeleteResourceFileAction(
  fileId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data: row } = await supabase
    .from("resource_files")
    .select("storage_path")
    .eq("id", fileId)
    .eq("user_id", user.id)
    .maybeSingle();

  const { error } = await supabase.rpc("purge_resource", {
    p_kind: "file",
    p_id: fileId,
  });

  if (error) {
    console.error("Resource permanent delete error:", error);
    return { ok: false, error: error.message || mapResourceDbError(error.message) };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (row?.storage_path && supabaseUrl && serviceRoleKey) {
    const admin = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: rmErr } = await admin.storage
      .from("resources")
      .remove([row.storage_path]);
    if (rmErr) {
      console.error("Resource storage remove error:", rmErr);
    }
  }

  revalidatePath("/resources");
  return { ok: true };
}

export async function restoreResourceFileAction(
  fileId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { error } = await supabase.rpc("restore_resource_file", {
    p_id: fileId,
  });

  if (error) return { ok: false, error: mapResourceDbError(error.message) };
  revalidatePath("/resources");
  return { ok: true };
}

export async function getResourceSignedUrlAction(
  fileId: string,
): Promise<
  | { ok: true; url: string; forceDownload: boolean; fileName: string }
  | { ok: false; error: string }
> {
  if (!isValidUuid(fileId)) return { ok: false, error: "File not found." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data: file, error } = await supabase
    .from("resource_files")
    .select("id,name,extension,mime_type,storage_path,description,status")
    .eq("id", fileId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (error || !file) {
    return { ok: false, error: "File not found." };
  }

  // If this entry is a bookmark link stored in description, open the URL directly.
  if (file.description && /^https?:\/\//i.test(file.description.trim())) {
    await supabase.rpc("mark_resource_opened", { p_id: file.id });
    return {
      ok: true,
      url: file.description.trim(),
      forceDownload: false,
      fileName: file.name,
    };
  }

  if (file.status !== "ready") {
    // Self-heal existing stuck `pending` files on click by running server-side verification now.
    const verified = await verifyAndFinalizeResourceFile(user.id, file.id);
    if (!verified.ok) {
      return {
        ok: false,
        error: verified.error,
      };
    }
    revalidatePath("/resources");
  }

  const forceDownload = mustForceDownload(file.extension, file.mime_type);
  const { data: signed, error: signError } = await supabase.storage
    .from("resources")
    .createSignedUrl(file.storage_path, 300, {
      download: forceDownload ? file.name : undefined,
    });

  if (signError || !signed?.signedUrl) {
    console.error("Resource signed URL error:", signError);
    return {
      ok: false,
      error: signError?.message || "Could not open this file right now.",
    };
  }

  await supabase.rpc("mark_resource_opened", { p_id: file.id });
  return {
    ok: true,
    url: signed.signedUrl,
    forceDownload,
    fileName: file.name,
  };
}
