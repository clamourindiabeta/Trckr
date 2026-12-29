import type { ResourceFileKind, ResourceScopeView } from "@/types/resources";

export const RESOURCE_FILE_KINDS: ReadonlyArray<ResourceFileKind> = [
  "document",
  "image",
  "video",
  "audio",
  "spreadsheet",
  "presentation",
  "archive",
  "other",
];

export const RESOURCE_KIND_LABELS: Readonly<Record<ResourceFileKind, string>> = {
  document: "Document",
  image: "Image",
  video: "Video",
  audio: "Audio",
  spreadsheet: "Spreadsheet",
  presentation: "Presentation",
  archive: "Archive",
  other: "Other",
};

export function isResourceScopeView(value: unknown): value is ResourceScopeView {
  return (
    value === "all" ||
    value === "folders" ||
    value === "favorites" ||
    value === "recent" ||
    value === "trash"
  );
}

export function isResourceFileKind(value: unknown): value is ResourceFileKind {
  return (
    typeof value === "string" &&
    (RESOURCE_FILE_KINDS as ReadonlyArray<string>).includes(value)
  );
}

/** Matches `public.resource_folders.name` SQL CHECK constraint strictly. */
export function validateFolderName(raw: string): {
  error: string | null;
  name: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { error: "Enter a folder name.", name: null };
  if (trimmed.length > 255) {
    return { error: "Folder name must be 255 characters or fewer.", name: null };
  }
  if (trimmed === "." || trimmed === "..") {
    return { error: "Folder name cannot be '.' or '..'.", name: null };
  }
  if (/[/\\\u0000-\u001F\u007F]/.test(trimmed)) {
    return {
      error: "Folder name cannot contain slashes or control characters.",
      name: null,
    };
  }
  return { error: null, name: trimmed };
}

export function validateResourceColor(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : null;
}

export function normalizeResourceTags(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part.trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 30) break;
  }
  return result;
}

export function validateResourceDescription(raw: string): {
  error: string | null;
  description: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { error: null, description: null };
  if (trimmed.length > 5000) {
    return { error: "Description must be 5,000 characters or fewer.", description: null };
  }
  return { error: null, description: trimmed };
}

/** SVG can carry scripts (schema.sql line 619 / spec §12): always download, never inline. */
export function mustForceDownload(extension: string, mimeType: string): boolean {
  return (
    extension.toLowerCase() === "svg" ||
    mimeType.toLowerCase() === "image/svg+xml"
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const formatted = value >= 10 || unitIdx === 0 ? Math.round(value).toString() : value.toFixed(1);
  return `${formatted} ${units[unitIdx]}`;
}

export interface ResourceErrorLike {
  code?: string | number | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
}

export function mapResourceDbError(error: string | ResourceErrorLike): string {
  const errObj: ResourceErrorLike = typeof error === "string" ? { message: error } : error;
  const rawMessage = (errObj.message ?? "").trim();
  const normalized = rawMessage.toLowerCase();
  const code = errObj.code !== undefined && errObj.code !== null ? String(errObj.code) : "";

  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror") ||
    normalized.includes("network request failed") ||
    normalized.includes("load failed")
  ) {
    return "No connection right now. Please try again.";
  }
  if (code === "23505" || normalized.includes("duplicate") || normalized.includes("unique")) {
    return "An item with that name already exists in this folder.";
  }
  if (
    code === "42501" ||
    normalized.includes("permission denied") ||
    normalized.includes("row-level security")
  ) {
    return rawMessage
      ? `You do not have permission to change this resource (${code || "42501"}: ${rawMessage.slice(0, 140)}).`
      : "You do not have permission to change this resource.";
  }
  if (normalized.includes("not allowed") || normalized.includes("unsupported")) {
    return "That file type is not supported yet. Try PDF, DOCX, TXT, PNG, JPG, WebP, XLSX, CSV, or ZIP.";
  }
  if (normalized.includes("quota")) {
    return "You have reached your storage limit. Remove unused files to free up space.";
  }
  if (rawMessage) {
    return code
      ? `Could not update resources (${code}): ${rawMessage.slice(0, 160)}`
      : `Could not update resources: ${rawMessage.slice(0, 160)}`;
  }
  return "Could not update resources right now. Please try again.";
}

export interface StarterFolderSpec {
  name: string;
  color: string;
  tag: string;
}

export const STARTER_RESOURCE_FOLDERS: ReadonlyArray<StarterFolderSpec> = [
  { name: "Startup & Venture", color: "#E9A178", tag: "#startup" },
  { name: "Health & Training", color: "#5F8D6E", tag: "#fitness" },
  { name: "Reading & Bookmarks", color: "#8FB3C9", tag: "#reading" },
  { name: "Design & Inspiration", color: "#B8A5DA", tag: "#inspo" },
];

export const DEFAULT_DISPLAY_QUOTA_BYTES = 2 * 1024 * 1024 * 1024; // 2.0 GB display fallback

export function formatStorageSummary(usedBytes: number, quotaBytes: number): {
  label: string;
  percent: number;
} {
  const safeQuota = quotaBytes > 0 ? quotaBytes : DEFAULT_DISPLAY_QUOTA_BYTES;
  const safeUsed = Math.max(0, usedBytes);
  const percent = Math.max(0, Math.min(100, Math.round((safeUsed / safeQuota) * 100)));
  return {
    label: `${formatBytes(safeUsed)} / ${formatBytes(safeQuota)} used`,
    percent,
  };
}

export function extractBookmarkUrl(description: string | null | undefined): string | null {
  if (!description) return null;
  const trimmed = description.trim();
  const match = /https?:\/\/[^\s]+/i.exec(trimmed);
  if (!match) return null;
  try {
    const parsed = new URL(match[0]);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function formatRelativeUpdatedLabel(iso: string | null | undefined): string {
  if (!iso) return "Recently added";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Recently added";
  const diffDays = Math.floor((Date.now() - ts) / 86_400_000);
  if (diffDays <= 0) return "Updated today";
  if (diffDays === 1) return "Updated yesterday";
  if (diffDays < 7) return `Updated ${diffDays} days ago`;
  if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return weeks === 1 ? "Updated 1 week ago" : `Updated ${weeks} weeks ago`;
  }
  const d = new Date(ts);
  return `Updated ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}
