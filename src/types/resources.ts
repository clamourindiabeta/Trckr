export type ResourceFileKind =
  | "document"
  | "image"
  | "video"
  | "audio"
  | "spreadsheet"
  | "presentation"
  | "archive"
  | "other";

export type ResourceFileStatus = "pending" | "ready";
export type ResourceScopeView = "all" | "folders" | "favorites" | "recent" | "trash";

/** Exact columns of `public.resource_folders` from docs/schema.sql. */
export interface ResourceFolder {
  id: string;
  user_id: string;
  parent_id: string | null;
  name: string;
  icon: string | null;
  color: string | null;
  sort_order: number;
  deleted_at: string | null;
  trash_batch: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

/** Exact columns of `public.resource_files` from docs/schema.sql. */
export interface ResourceFile {
  id: string;
  user_id: string;
  folder_id: string | null;
  name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  content_sha256: string;
  storage_path: string;
  status: ResourceFileStatus;
  description: string | null;
  tags: string[];
  is_favorite: boolean;
  uploaded_at: string | null;
  last_opened_at: string | null;
  deleted_at: string | null;
  trash_batch: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface ResourceFileWithKind extends ResourceFile {
  kind: ResourceFileKind;
}

export interface ResourceUsage {
  used_bytes: number;
  trash_bytes: number;
  quota_bytes: number;
  available_bytes: number;
}

export interface ResourceBreadcrumb {
  id: string;
  name: string;
}

export interface ResourcesCounts {
  totalFiles: number;
  favoriteFiles: number;
  totalFolders: number;
  trashItems: number;
}

import type { PublicFolderLockState } from "@/lib/resources/folder-lock";

export interface ResourcesPageData {
  view: ResourceScopeView;
  folderId: string | null;
  searchQuery: string;
  kindFilter: ResourceFileKind | "all";
  breadcrumbs: ResourceBreadcrumb[];
  folders: ResourceFolder[];
  allFolders: ResourceFolder[];
  itemCountsByFolder: Record<string, number>;
  folderLocks: Record<string, PublicFolderLockState>;
  lockedFolderCount: number;
  files: ResourceFileWithKind[];
  usage: ResourceUsage | null;
  counts: ResourcesCounts;
  userId: string;
  errors: string[];
}

export const RESOURCE_FOLDER_SELECT_COLUMNS = [
  "id",
  "user_id",
  "parent_id",
  "name",
  "icon",
  "color",
  "sort_order",
  "deleted_at",
  "trash_batch",
  "created_at",
  "updated_at",
  "version",
].join(",");

export const RESOURCE_FILE_SELECT_COLUMNS = [
  "id",
  "user_id",
  "folder_id",
  "name",
  "extension",
  "mime_type",
  "size_bytes",
  "content_sha256",
  "storage_path",
  "status",
  "description",
  "tags",
  "is_favorite",
  "uploaded_at",
  "last_opened_at",
  "deleted_at",
  "trash_batch",
  "created_at",
  "updated_at",
  "version",
].join(",");
