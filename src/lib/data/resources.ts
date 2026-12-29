import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import {
  collectLockedFolderIds,
  parseStoredFolderLocks,
  toPublicFolderLockMap,
} from "@/lib/resources/folder-lock";
import { isValidUuid } from "@/lib/validations/habit";
import {
  DEFAULT_DISPLAY_QUOTA_BYTES,
  isResourceFileKind,
  isResourceScopeView,
  mapResourceDbError,
} from "@/lib/validations/resources";
import {
  RESOURCE_FILE_SELECT_COLUMNS,
  RESOURCE_FOLDER_SELECT_COLUMNS,
  type ResourceBreadcrumb,
  type ResourceFile,
  type ResourceFileKind,
  type ResourceFileWithKind,
  type ResourceFolder,
  type ResourcesPageData,
  type ResourceUsage,
} from "@/types/resources";

export type ResourcesLoadResult =
  | { ok: true; data: ResourcesPageData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

export async function getResourcesPageData(params: {
  view?: string;
  folderId?: string;
  search?: string;
  kind?: string;
}): Promise<ResourcesLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const view = isResourceScopeView(params.view) ? params.view : "all";
  const folderId =
    view === "all" && params.folderId && isValidUuid(params.folderId)
      ? params.folderId
      : null;
  const searchQuery = (params.search ?? "").trim();
  const kindFilter: ResourceFileKind | "all" = isResourceFileKind(params.kind)
    ? params.kind
    : "all";

  const customColours =
    profile.custom_colours &&
    typeof profile.custom_colours === "object" &&
    !Array.isArray(profile.custom_colours)
      ? (profile.custom_colours as Record<string, unknown>)
      : {};
  const storedLocks = parseStoredFolderLocks(customColours.resource_folder_locks);
  const publicLocks = toPublicFolderLockMap(storedLocks);
  const directlyLockedIds = new Set(Object.keys(publicLocks));

  const supabase = await createClient();
  const errors: string[] = [];

  const [
    typesRes,
    usageRes,
    breadcrumbsRes,
    allFoldersRes,
    allFileFolderRefsRes,
    filesCountRes,
    favCountRes,
    trashFilesCountRes,
    trashFoldersCountRes,
  ] = await Promise.all([
    supabase.from("resource_file_types").select("extension,kind"),
    supabase.rpc("resource_usage"),
    folderId
      ? supabase.rpc("resource_breadcrumbs", { p_folder: folderId })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("resource_folders")
      .select(RESOURCE_FOLDER_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("resource_files")
      .select("folder_id,size_bytes")
      .eq("user_id", userId)
      .is("deleted_at", null),
    supabase
      .from("resource_files")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("deleted_at", null),
    supabase
      .from("resource_files")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_favorite", true)
      .is("deleted_at", null),
    supabase
      .from("resource_files")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .not("deleted_at", "is", null),
    supabase
      .from("resource_folders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .not("deleted_at", "is", null),
  ]);

  const kindByExtension = new Map<string, ResourceFileKind>();
  if (!typesRes.error && typesRes.data) {
    for (const row of typesRes.data as unknown as Array<{ extension: string; kind: ResourceFileKind }>) {
      kindByExtension.set(row.extension.toLowerCase(), row.kind);
    }
  }

  // Compute active (non-deleted) bytes directly so soft-deleted files in Trash
  // never keep the folder storage meter inflated after refresh.
  let activeBytesFromRows = 0;
  const itemCountsByFolder: Record<string, number> = {};
  if (!allFileFolderRefsRes.error && allFileFolderRefsRes.data) {
    for (const row of allFileFolderRefsRes.data as unknown as Array<{
      folder_id: string | null;
      size_bytes?: number | string | null;
    }>) {
      activeBytesFromRows += Math.max(0, Number(row.size_bytes ?? 0) || 0);
      if (!row.folder_id) continue;
      itemCountsByFolder[row.folder_id] = (itemCountsByFolder[row.folder_id] ?? 0) + 1;
    }
  }

  let usage: ResourceUsage | null = null;
  if (!usageRes.error && usageRes.data) {
    const row = Array.isArray(usageRes.data) ? usageRes.data[0] : usageRes.data;
    if (row && typeof row === "object") {
      const r = row as Record<string, unknown>;
      const quota = Number(r.quota_bytes ?? 0) || DEFAULT_DISPLAY_QUOTA_BYTES;
      const trash = Math.max(0, Number(r.trash_bytes ?? 0));
      const rpcUsed = Math.max(0, Number(r.used_bytes ?? 0) - trash);
      const used = !allFileFolderRefsRes.error ? activeBytesFromRows : rpcUsed;
      usage = {
        used_bytes: used,
        trash_bytes: trash,
        quota_bytes: quota,
        available_bytes: Math.max(0, quota - used),
      };
    }
  } else if (!allFileFolderRefsRes.error) {
    usage = {
      used_bytes: activeBytesFromRows,
      trash_bytes: 0,
      quota_bytes: DEFAULT_DISPLAY_QUOTA_BYTES,
      available_bytes: Math.max(0, DEFAULT_DISPLAY_QUOTA_BYTES - activeBytesFromRows),
    };
  }

  const breadcrumbs =
    !breadcrumbsRes.error && breadcrumbsRes.data
      ? (breadcrumbsRes.data as unknown as ResourceBreadcrumb[])
      : [];

  const allFolders = (allFoldersRes.data as unknown as ResourceFolder[]) ?? [];
  const allLockedFolderIds = collectLockedFolderIds(allFolders, directlyLockedIds);

  let folders: ResourceFolder[] = [];
  if (!searchQuery && (view === "all" || view === "folders" || view === "trash")) {
    if (view === "trash") {
      const { data, error } = await supabase
        .from("resource_folders")
        .select(RESOURCE_FOLDER_SELECT_COLUMNS)
        .eq("user_id", userId)
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false });
      if (error) {
        errors.push(mapResourceDbError(error.message));
      } else {
        folders = (data as unknown as ResourceFolder[]) ?? [];
      }
    } else if (view === "folders") {
      folders = allFolders;
    } else {
      folders = folderId
        ? allFolders.filter((f) => f.parent_id === folderId)
        : allFolders.filter((f) => f.parent_id === null);
    }
  }

  // NEVER return file rows from locked folders during SSR/RSC load.
  let rawFiles: ResourceFile[] = [];
  if (folderId && allLockedFolderIds.has(folderId)) {
    rawFiles = [];
  } else if (searchQuery) {
    const { data, error } = await supabase.rpc("search_resources", {
      q: searchQuery,
      p_limit: 50,
      p_offset: 0,
    });
    if (error) {
      errors.push(mapResourceDbError(error.message));
    } else {
      rawFiles = (data as unknown as ResourceFile[]) ?? [];
    }
  } else if (view !== "folders") {
    let query = supabase
      .from("resource_files")
      .select(RESOURCE_FILE_SELECT_COLUMNS)
      .eq("user_id", userId);

    if (view === "trash") {
      query = query.not("deleted_at", "is", null).order("deleted_at", { ascending: false });
    } else if (view === "favorites") {
      query = query
        .is("deleted_at", null)
        .eq("is_favorite", true)
        .order("updated_at", { ascending: false });
    } else if (view === "recent") {
      query = query
        .is("deleted_at", null)
        .order("last_opened_at", { ascending: false, nullsFirst: false })
        .order("updated_at", { ascending: false })
        .limit(30);
    } else if (folderId) {
      query = query
        .is("deleted_at", null)
        .eq("folder_id", folderId)
        .order("updated_at", { ascending: false });
    } else {
      query = query
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(24);
    }

    const { data, error } = await query;
    if (error) {
      errors.push(mapResourceDbError(error.message));
    } else {
      rawFiles = (data as unknown as ResourceFile[]) ?? [];
    }
  }

  // Filter locked folder items out of search, Recent, Starred, and landing previews.
  let files: ResourceFileWithKind[] = rawFiles
    .filter((f) => !(f.folder_id && allLockedFolderIds.has(f.folder_id)))
    .map((f) => ({
      ...f,
      size_bytes: Number(f.size_bytes),
      tags: Array.isArray(f.tags) ? f.tags : [],
      kind: kindByExtension.get(f.extension.toLowerCase()) ?? "other",
    }));

  if (kindFilter !== "all") {
    files = files.filter((f) => f.kind === kindFilter);
  }

  return {
    ok: true,
    data: {
      view,
      folderId,
      searchQuery,
      kindFilter,
      breadcrumbs,
      folders,
      allFolders,
      itemCountsByFolder,
      folderLocks: publicLocks,
      lockedFolderCount: directlyLockedIds.size,
      files,
      usage,
      counts: {
        totalFiles: filesCountRes.count ?? 0,
        favoriteFiles: favCountRes.count ?? 0,
        totalFolders: allFolders.length,
        trashItems: (trashFilesCountRes.count ?? 0) + (trashFoldersCountRes.count ?? 0),
      },
      userId,
      errors,
    },
  };
}
