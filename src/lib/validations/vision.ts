import { isValidUuid } from "@/lib/validations/habit";

/** Matches private `planner` bucket config in docs/schema.sql lines 607–609. */
export const VISION_MAX_FILE_BYTES = 5_242_880; // 5 MB
export const VISION_ALLOWED_MIME_TYPES: ReadonlyArray<string> = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const EXT_TO_MIME: Readonly<Record<string, { mime: string; ext: string }>> = {
  jpg: { mime: "image/jpeg", ext: "jpg" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  png: { mime: "image/png", ext: "png" },
  webp: { mime: "image/webp", ext: "webp" },
};

export interface VisionErrorLike {
  message?: string | null;
  code?: string | number | null;
  statusCode?: string | number | null;
  status?: string | number | null;
  details?: string | null;
  hint?: string | null;
}

export function validateVisionFile(file: {
  type: string;
  size: number;
  name?: string;
}): { error: string | null; extension: string | null; contentType?: string } {
  let mime = file.type.trim().toLowerCase();
  if (!mime && file.name) {
    const ext = file.name.split(".").pop()?.trim().toLowerCase() ?? "";
    const fallback = EXT_TO_MIME[ext];
    if (fallback) {
      mime = fallback.mime;
    }
  }
  if (!(VISION_ALLOWED_MIME_TYPES as ReadonlyArray<string>).includes(mime)) {
    return {
      error: "Upload a JPG, PNG, or WebP image.",
      extension: null,
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      error: "Selected file is empty.",
      extension: null,
    };
  }
  if (file.size > VISION_MAX_FILE_BYTES) {
    return {
      error: "Image must be 5 MB or smaller.",
      extension: null,
    };
  }
  return { error: null, extension: MIME_TO_EXT[mime] ?? "jpg", contentType: mime };
}

/** Secure user-scoped object path satisfying `planner_files` RLS policy. */
export function buildVisionStoragePath(
  userId: string,
  fileUuid: string,
  extension: string,
): string {
  const cleanExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
  return `${userId}/${fileUuid}.${cleanExt}`;
}

export function isExternalHttpsImageUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isUserScopedPlannerPath(path: string, userId: string): boolean {
  if (!path || path.includes("..")) return false;
  return path.startsWith(`${userId}/`);
}

export function validateVisionMetadata(input: {
  caption: string;
  alt_text: string;
  goal_id: string;
  width?: number;
  height?: number;
  pos_x?: number;
  pos_y?: number;
}): {
  error: string | null;
  normalized: {
    caption: string | null;
    alt_text: string | null;
    goal_id: string | null;
    width?: number;
    height?: number;
    pos_x?: number;
    pos_y?: number;
  } | null;
} {
  const caption = input.caption.trim() || null;
  if (caption && caption.length > 280) {
    return { error: "Caption must be 280 characters or fewer.", normalized: null };
  }
  const altText = input.alt_text.trim() || null;
  if (altText && altText.length > 1000) {
    return { error: "Description must be 1000 characters or fewer.", normalized: null };
  }
  const rawGoalId = input.goal_id.trim();
  if (rawGoalId && !isValidUuid(rawGoalId)) {
    return { error: "Select a valid goal.", normalized: null };
  }

  let width: number | undefined;
  if (input.width !== undefined) {
    if (!Number.isFinite(input.width) || input.width <= 0 || input.width > 1200) {
      return { error: "Width must be between 1 and 1200.", normalized: null };
    }
    width = Math.round(input.width);
  }

  let height: number | undefined;
  if (input.height !== undefined) {
    if (!Number.isFinite(input.height) || input.height <= 0 || input.height > 1200) {
      return { error: "Height must be between 1 and 1200.", normalized: null };
    }
    height = Math.round(input.height);
  }

  let posX: number | undefined;
  if (input.pos_x !== undefined) {
    if (!Number.isFinite(input.pos_x)) {
      return { error: "Invalid horizontal position.", normalized: null };
    }
    posX = Math.max(0, Math.min(2000, Math.round(input.pos_x)));
  }

  let posY: number | undefined;
  if (input.pos_y !== undefined) {
    if (!Number.isFinite(input.pos_y)) {
      return { error: "Invalid vertical position.", normalized: null };
    }
    posY = Math.max(0, Math.min(4000, Math.round(input.pos_y)));
  }

  return {
    error: null,
    normalized: {
      caption,
      alt_text: altText,
      goal_id: rawGoalId || null,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(posX !== undefined ? { pos_x: posX } : {}),
      ...(posY !== undefined ? { pos_y: posY } : {}),
    },
  };
}

const NETWORK_ERROR_PATTERN =
  /failed to fetch|networkerror|network request failed|load failed|fetch failed|econnrefused|enotfound|err_network/i;

/** Returns true only for genuine offline / transport-level network failures. */
export function isGenuineVisionNetworkError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (!error) return false;
  if (error instanceof TypeError && NETWORK_ERROR_PATTERN.test(error.message)) {
    return true;
  }
  const message =
    typeof error === "string"
      ? error
      : typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : "";
  return NETWORK_ERROR_PATTERN.test(message);
}

/** Formats structured Supabase Storage / Postgres errors into clear user-facing copy. */
export function mapVisionDbError(error: string | VisionErrorLike): string {
  const errObj: VisionErrorLike = typeof error === "string" ? { message: error } : error;
  const rawMessage = (errObj.message ?? "").trim();
  const normalized = rawMessage.toLowerCase();
  const code = errObj.code !== undefined && errObj.code !== null ? String(errObj.code) : "";
  const statusRaw = errObj.statusCode ?? errObj.status;
  const statusCode = statusRaw !== undefined && statusRaw !== null ? String(statusRaw) : "";

  if (NETWORK_ERROR_PATTERN.test(normalized)) {
    return "No connection right now. Please try again.";
  }
  if (
    statusCode === "413" ||
    normalized.includes("body exceeded") ||
    normalized.includes("payload too large") ||
    normalized.includes("entity too large") ||
    normalized.includes("exceeded the maximum allowed size")
  ) {
    return "This image is too large to upload. Choose a JPG, PNG, or WebP file that is 5 MB or smaller.";
  }
  if (
    statusCode === "401" ||
    normalized.includes("jwt expired") ||
    normalized.includes("invalid jwt") ||
    normalized.includes("not authenticated") ||
    normalized.includes("session expired")
  ) {
    return "Your session expired. Please sign in again.";
  }
  if (
    code === "42501" ||
    statusCode === "403" ||
    normalized.includes("permission denied") ||
    normalized.includes("row-level security") ||
    normalized.includes("new row violates") ||
    normalized.includes("unauthorized")
  ) {
    return "You do not have permission to save to this image folder. Check the 'planner' storage RLS policy in Supabase.";
  }
  if (
    normalized.includes("bucket not found") ||
    (statusCode === "404" && normalized.includes("bucket"))
  ) {
    return "The private 'planner' storage bucket is not configured in Supabase yet.";
  }
  if (
    statusCode === "415" ||
    normalized.includes("mime") ||
    normalized.includes("content-type")
  ) {
    return "Only JPG, PNG, and WebP images are supported.";
  }
  if (normalized.includes("size")) {
    return "Image must be 5 MB or smaller.";
  }
  if (code === "23503" || normalized.includes("foreign key constraint")) {
    return "The linked goal could not be found. Clear the goal link or pick another goal.";
  }
  if (code === "22P02" || normalized.includes("invalid input syntax")) {
    return "One of the fields has an invalid format. Please check your inputs and try again.";
  }
  if (code === "23505" || normalized.includes("duplicate key")) {
    return "This item already exists on your vision board.";
  }
  if (rawMessage) {
    const tag = statusCode || code;
    const concise = rawMessage.slice(0, 160);
    return tag
      ? `Could not save vision board item (${tag}): ${concise}`
      : `Could not save vision board item: ${concise}`;
  }
  return "Could not update your vision board right now. Please try again.";
}
