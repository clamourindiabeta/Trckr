export const PRIVATE_REMINDER_TITLE = "You have a planner reminder";
export const DEFAULT_NOTIFICATION_URL = "/dashboard";

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  icon: string;
  badge: string;
}

export function sanitizeNotificationUrl(candidate: string | null | undefined): string {
  if (!candidate) return DEFAULT_NOTIFICATION_URL;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return DEFAULT_NOTIFICATION_URL;
  }
  return trimmed;
}

/**
 * Builds a Web Push JSON payload respecting private-by-default lock screen rules
 * (docs/spec.txt v1.0 §11.4).
 */
export function buildPushPayload(params: {
  title?: string | null;
  body?: string | null;
  url?: string | null;
  tag?: string | null;
  detailedPreview: boolean;
}): PushPayload {
  const safeUrl = sanitizeNotificationUrl(params.url);
  const tag = params.tag?.trim() || "trckr-reminder";

  if (!params.detailedPreview) {
    return {
      title: PRIVATE_REMINDER_TITLE,
      body: "Open TRCKR to view your reminder.",
      url: safeUrl,
      tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
    };
  }

  return {
    title: params.title?.trim() || PRIVATE_REMINDER_TITLE,
    body: params.body?.trim() || "Open TRCKR to view your reminder.",
    url: safeUrl,
    tag,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  };
}

/**
 * Returns true when a push service HTTP status indicates the subscription expired
 * or was revoked by the browser (RFC 8030).
 */
export function shouldDisableSubscriptionForStatus(httpStatus: number): boolean {
  return httpStatus === 404 || httpStatus === 410;
}

export function classifyDeliveryOutcome(params: {
  sentCount: number;
  failedCount: number;
}): "sent" | "failed" {
  if (params.sentCount > 0) return "sent";
  return params.failedCount > 0 ? "failed" : "failed";
}

export function getTargetPathForReminder(
  itemType: string | null | undefined,
  itemId?: string | null,
): string {
  switch (itemType) {
    case "habit":
      return "/habits";
    case "todo":
      return itemId ? `/tasks/${itemId}/edit` : "/tasks";
    case "event":
      return "/calendar";
    case "review":
      return "/reviews";
    default:
      return DEFAULT_NOTIFICATION_URL;
  }
}
