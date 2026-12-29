import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

export type NotificationPermissionStatus = "granted" | "denied" | "prompt";

export const AURA_REMINDERS_CHANNEL_ID = "aura-reminders";

export interface ScheduleNotificationOptions {
  id: number;
  title: string;
  body: string;
  at?: Date;
}

export function isNativeNotificationPlatform(): boolean {
  return Capacitor.isNativePlatform();
}

function normalizeDisplayStatus(raw: string): NotificationPermissionStatus {
  if (raw === "granted") return "granted";
  if (raw === "denied") return "denied";
  return "prompt";
}

async function ensureAndroidChannel(): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
  try {
    await LocalNotifications.createChannel({
      id: AURA_REMINDERS_CHANNEL_ID,
      name: "Aura Reminders",
      description: "Habit, task, and daily check-in reminders from Aura.",
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // Channel may already exist or platform may not support channels.
  }
}

/**
 * Checks notification permission across both native Capacitor (`@capacitor/local-notifications`)
 * and standard web browsers (`Notification.permission`).
 */
export async function checkNotificationPermission(): Promise<NotificationPermissionStatus> {
  if (typeof window === "undefined") return "prompt";

  if (Capacitor.isNativePlatform()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      return normalizeDisplayStatus(status.display);
    } catch {
      return "prompt";
    }
  }

  if (!("Notification" in window)) return "denied";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "prompt";
}

/**
 * Requests notification permission on native Android/iOS (and creates the high-importance
 * `aura-reminders` channel on Android) or via `Notification.requestPermission()` on web.
 */
export async function requestNotificationPermission(): Promise<NotificationPermissionStatus> {
  if (typeof window === "undefined") return "prompt";

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await LocalNotifications.requestPermissions();
      const normalized = normalizeDisplayStatus(res.display);
      if (normalized === "granted") {
        await ensureAndroidChannel();
      }
      return normalized;
    } catch {
      return "denied";
    }
  }

  if (!("Notification" in window)) return "denied";
  try {
    const result = await Notification.requestPermission();
    if (result === "granted") return "granted";
    if (result === "denied") return "denied";
    return "prompt";
  } catch {
    return "denied";
  }
}

/**
 * Schedules a local notification on native Android/iOS (using channel `aura-reminders`)
 * or shows a standard browser `Notification` when running on the web.
 */
export async function scheduleNotification({
  id,
  title,
  body,
  at,
}: ScheduleNotificationOptions): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Notifications require a browser or device environment." };
  }

  const status = await checkNotificationPermission();
  if (status !== "granted") {
    return {
      ok: false,
      error: Capacitor.isNativePlatform()
        ? "Enable in Phone Settings → Apps → Aura → Permissions → Notifications."
        : "Allow notifications in your browser site settings.",
    };
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            id,
            title,
            body,
            channelId: AURA_REMINDERS_CHANNEL_ID,
            smallIcon: "ic_stat_aura",
            largeIcon: "ic_aura_large",
            schedule: { at: at ?? new Date(Date.now() + 1000) },
          },
        ],
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Could not schedule notification.",
      };
    }
  }

  try {
    new Notification(title, { body, icon: "/icons/icon-192.png" });
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not display browser notification." };
  }
}

/**
 * Fires an immediate test notification (1s delay on native Android/iOS so it appears
 * cleanly in the notification shade even while testing).
 */
export async function sendTestNotification(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  return scheduleNotification({
    id: Math.floor(Date.now() % 2_000_000_000),
    title: "Aura test reminder",
    body: "Your Aura notifications are working!",
    at: new Date(Date.now() + 1000),
  });
}
