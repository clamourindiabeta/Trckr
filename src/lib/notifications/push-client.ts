import { formatBrowserDeviceLabel } from "./dispatch-helpers";

export interface PushSubscriptionPayload {
  endpoint: string;
  p256dh: string;
  auth_key: string;
  device_label: string | null;
}

export const INVALID_VAPID_KEY_MESSAGE =
  "Invalid NEXT_PUBLIC_VAPID_PUBLIC_KEY — regenerate with npx web-push generate-vapid-keys";

/** Strips accidental whitespace and wrapping quotes from env-provided VAPID keys. */
export function sanitizeVapidPublicKey(rawKey: string | null | undefined): string {
  if (!rawKey) return "";
  return rawKey.trim().replace(/^["']+|["']+$/g, "").trim();
}

/**
 * Validates that a VAPID public key is clean base64url (no spaces, '@', quotes, etc.)
 * and decodes to an uncompressed P-256 public key (65 bytes).
 */
export function validateVapidPublicKey(rawKey: string | null | undefined): string | null {
  const key = sanitizeVapidPublicKey(rawKey);
  if (!key) {
    return "Push notifications are not configured yet (missing NEXT_PUBLIC_VAPID_PUBLIC_KEY).";
  }
  // Reject spaces, '@', '=', quotes, or any non-base64url character.
  if (!/^[A-Za-z0-9\-_]+$/.test(key)) {
    return INVALID_VAPID_KEY_MESSAGE;
  }
  try {
    const bytes = urlBase64ToUint8Array(key);
    if (bytes.byteLength !== 65 || bytes[0] !== 4) {
      return INVALID_VAPID_KEY_MESSAGE;
    }
    return null;
  } catch {
    return INVALID_VAPID_KEY_MESSAGE;
  }
}

/**
 * Converts a URL-safe base64 VAPID public key into a Uint8Array suitable for
 * `PushManager.subscribe({ applicationServerKey })`.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const cleaned = sanitizeVapidPublicKey(base64String);
  if (cleaned.length === 0) {
    throw new Error("VAPID public key is empty.");
  }
  if (!/^[A-Za-z0-9\-_]+$/.test(cleaned)) {
    throw new Error(INVALID_VAPID_KEY_MESSAGE);
  }
  const padding = "=".repeat((4 - (cleaned.length % 4)) % 4);
  const base64 = (cleaned + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw =
    typeof atob === "function"
      ? atob(base64)
      : Buffer.from(base64, "base64").toString("binary");

  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function extractPushSubscriptionKeys(
  subscription: {
    endpoint?: string;
    toJSON?: () => { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  },
  deviceLabel?: string | null,
): PushSubscriptionPayload | null {
  const json = typeof subscription.toJSON === "function" ? subscription.toJSON() : null;
  const endpoint = (json?.endpoint ?? subscription.endpoint ?? "").trim();
  const p256dh = (json?.keys?.p256dh ?? "").trim();
  const authKey = (json?.keys?.auth ?? "").trim();

  if (!endpoint || !p256dh || !authKey) return null;

  return {
    endpoint,
    p256dh,
    auth_key: authKey,
    device_label: deviceLabel?.trim() || null,
  };
}

export type PushSubscribeResult =
  | { ok: true; subscription: PushSubscriptionPayload }
  | {
      ok: false;
      reason: "unsupported" | "missing_vapid" | "denied" | "error";
      error: string;
    };

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  await navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
  // Always wait until the service worker is active before calling pushManager.subscribe().
  const readyRegistration = await navigator.serviceWorker.ready;
  return readyRegistration;
}

/**
 * Must ONLY be called inside an explicit user click/tap handler (never on page load).
 */
export async function subscribeBrowserToPush(
  vapidPublicKey: string | null,
): Promise<PushSubscribeResult> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return {
      ok: false,
      reason: "unsupported",
      error: "Web Push is not supported on this browser or device.",
    };
  }

  const vapidError = validateVapidPublicKey(vapidPublicKey);
  if (vapidError) {
    console.error("Push subscribe error:", vapidError);
    return {
      ok: false,
      reason: "missing_vapid",
      error: vapidError,
    };
  }

  try {
    const permission =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (permission !== "granted") {
      return {
        ok: false,
        reason: "denied",
        error:
          permission === "denied"
            ? "Notifications are blocked. Enable them in your browser or device settings."
            : "Notification permission was not granted.",
      };
    }

    const registration = await registerPushServiceWorker();
    if (!registration) {
      return {
        ok: false,
        reason: "unsupported",
        error: "Could not register the notification service worker (/sw.js).",
      };
    }

    if (!registration.pushManager) {
      return {
        ok: false,
        reason: "unsupported",
        error: "Push messaging is not supported in this browser.",
      };
    }

    const vapidKey = sanitizeVapidPublicKey(vapidPublicKey);
    const applicationServerKey = urlBase64ToUint8Array(vapidKey);

    // Reuse an existing subscription if present; otherwise create a fresh one.
    let pushSub = await registration.pushManager.getSubscription();
    if (!pushSub) {
      pushSub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    const label =
      typeof navigator.userAgent === "string"
        ? formatBrowserDeviceLabel(navigator.userAgent)
        : "Web browser";
    const extracted = extractPushSubscriptionKeys(pushSub, label);

    if (!extracted) {
      const msg = "Browser returned an incomplete push subscription (missing p256dh/auth keys).";
      console.error("Push subscribe error:", msg, pushSub);
      return {
        ok: false,
        reason: "error",
        error: msg,
      };
    }

    return { ok: true, subscription: extracted };
  } catch (err) {
    console.error("Push subscribe error:", err);
    const name = err instanceof Error ? err.name : "";
    const detail =
      err instanceof Error
        ? `${name ? `${name}: ` : ""}${err.message}`.trim()
        : String(err);

    if (name === "AbortError" || /push service error|registration failed/i.test(detail)) {
      return {
        ok: false,
        reason: "error",
        error:
          "Please ensure notifications are allowed in your browser settings. If you're testing locally, your browser may require HTTPS or reachable push services.",
      };
    }

    const friendly =
      /applicationServerKey|InvalidAccessError|InvalidCharacterError|atob/i.test(detail)
        ? INVALID_VAPID_KEY_MESSAGE
        : `Could not connect push notifications right now. Please try again.`;
    return {
      ok: false,
      reason: "error",
      error: friendly,
    };
  }
}

export async function getCurrentBrowserPushEndpoint(): Promise<string | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const sub = await registration?.pushManager.getSubscription();
    return sub?.endpoint ?? null;
  } catch {
    return null;
  }
}

export async function unsubscribeBrowserFromPush(): Promise<string | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const sub = await registration?.pushManager.getSubscription();
    if (!sub) return null;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    return endpoint;
  } catch {
    return null;
  }
}
