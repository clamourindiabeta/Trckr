"use client";

import { Capacitor } from "@capacitor/core";

export interface FcmRegisterResult {
  ok: true;
  token: string;
}

export interface FcmRegisterFailure {
  ok: false;
  error: string;
}

/**
 * Registers the Capacitor Android/iOS app for native FCM push notifications
 * via `@capacitor/push-notifications`.
 *
 * Requires `android/app/google-services.json` (from Firebase Console) to be
 * bundled inside the APK before calling `PushNotifications.register()`.
 */
export async function registerNativePushNotifications(options?: {
  onNotificationTap?: (url: string) => void;
}): Promise<FcmRegisterResult | FcmRegisterFailure> {
  if (typeof window === "undefined" || !Capacitor.isNativePlatform()) {
    return { ok: false, error: "Native push is only available in the mobile app." };
  }

  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");

    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === "prompt") {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== "granted") {
      return {
        ok: false,
        error: "Enable in Phone Settings → Apps → Aura → Permissions → Notifications.",
      };
    }

    if (options?.onNotificationTap) {
      await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
        const rawUrl = (action.notification?.data as { url?: unknown } | undefined)?.url;
        if (typeof rawUrl === "string" && rawUrl.startsWith("/")) {
          options.onNotificationTap?.(rawUrl);
        }
      });
    }

    const token = await new Promise<string>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error("FCM registration timed out. Check google-services.json in android/app/."));
      }, 10_000);

      void PushNotifications.addListener("registration", (ev) => {
        window.clearTimeout(timeout);
        resolve(ev.value);
      });
      void PushNotifications.addListener("registrationError", (err) => {
        window.clearTimeout(timeout);
        reject(new Error(err.error || "FCM registration failed."));
      });

      void PushNotifications.register().catch((err) => {
        window.clearTimeout(timeout);
        reject(err instanceof Error ? err : new Error("Push register failed."));
      });
    });

    // Store native FCM token in Aura's device_subscriptions via the existing authenticated endpoint.
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: `https://fcm.googleapis.com/fcm/send/${token}`,
        keys: { p256dh: "native-fcm", auth: "native-fcm" },
        deviceLabel: `Aura ${Capacitor.getPlatform() === "android" ? "Android" : "iOS"} App (FCM)`,
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: errJson.error || "Could not save native device token.",
      };
    }

    return { ok: true, token };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Native push registration failed. Ensure google-services.json is configured.",
    };
  }
}
