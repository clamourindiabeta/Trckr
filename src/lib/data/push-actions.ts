"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import {
  formatBrowserDeviceLabel,
  mapNotificationDbError,
} from "@/lib/notifications";
import type { PushSubscriptionPayload } from "@/lib/notifications/push-client";
import type { ConnectedDeviceSummary } from "@/types/notification";

export type DeviceActionResult =
  | { ok: true; deviceId?: string }
  | { ok: false; error: string };

/**
 * Registers or updates a browser PushSubscription using the exact existing RPC
 * `public.register_device(p_endpoint, p_p256dh, p_auth_key, p_label)` from docs/schema.sql.
 * Stores every distinct browser endpoint as its own row so multi-browser fan-out works cleanly.
 */
export async function registerDeviceAction(
  payload: PushSubscriptionPayload,
): Promise<DeviceActionResult> {
  const endpoint = payload.endpoint.trim();
  const p256dh = payload.p256dh.trim();
  const authKey = payload.auth_key.trim();

  if (!endpoint || !p256dh || !authKey) {
    return { ok: false, error: "Incomplete push subscription data." };
  }

  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:") {
      return { ok: false, error: "Push endpoint must use HTTPS." };
    }
  } catch {
    return { ok: false, error: "Push endpoint URL is invalid." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const rawLabel = payload.device_label?.trim() || "";
  const friendlyLabel =
    rawLabel && !rawLabel.includes("Mozilla/")
      ? rawLabel.slice(0, 80)
      : formatBrowserDeviceLabel(rawLabel);

  const nowIso = new Date().toISOString();
  let deviceId: string | undefined;

  // Update existing device row cleanly (including soft-deleted rows) to prevent 409 conflicts.
  const { data: existingRow } = await supabase
    .from("device_subscriptions")
    .select("id")
    .eq("user_id", user.id)
    .eq("endpoint", endpoint)
    .maybeSingle();

  if (existingRow?.id) {
    const { error: updateErr } = await supabase
      .from("device_subscriptions")
      .update({
        p256dh,
        auth_key: authKey,
        device_label: friendlyLabel,
        enabled: true,
        deleted_at: null,
        last_seen_at: nowIso,
      })
      .eq("id", existingRow.id)
      .eq("user_id", user.id);

    if (updateErr) {
      console.error("Push subscribe update error:", updateErr);
      return { ok: false, error: mapNotificationDbError(updateErr.message) };
    }
    deviceId = existingRow.id;
  } else {
    const { data, error } = await supabase.rpc("register_device", {
      p_endpoint: endpoint,
      p_p256dh: p256dh,
      p_auth_key: authKey,
      p_label: friendlyLabel,
    });

    if (error) {
      const msg = (error.message || "").toLowerCase();
      const isConflict =
        error.code === "23505" || msg.includes("duplicate") || msg.includes("conflict");
      if (isConflict) {
        const { data: retryRow } = await supabase
          .from("device_subscriptions")
          .select("id")
          .eq("endpoint", endpoint)
          .maybeSingle();
        if (retryRow?.id) {
          await supabase
            .from("device_subscriptions")
            .update({
              p256dh,
              auth_key: authKey,
              device_label: friendlyLabel,
              enabled: true,
              deleted_at: null,
              last_seen_at: nowIso,
            })
            .eq("id", retryRow.id)
            .eq("user_id", user.id);
          deviceId = retryRow.id;
        }
      } else {
        console.error("Push subscribe error:", error);
        return {
          ok: false,
          error: error.message || mapNotificationDbError(error.message),
        };
      }
    } else if (typeof data === "string") {
      deviceId = data;
    }
  }

  // Auto-flip profiles.notification_preferences.push = true on successful subscription.
  const { data: profileRow } = await supabase
    .from("profiles")
    .select("notification_preferences")
    .eq("user_id", user.id)
    .maybeSingle();

  const currentPrefs =
    profileRow?.notification_preferences &&
    typeof profileRow.notification_preferences === "object" &&
    !Array.isArray(profileRow.notification_preferences)
      ? (profileRow.notification_preferences as Record<string, unknown>)
      : {};

  if (currentPrefs.push !== true) {
    const { error: prefErr } = await supabase
      .from("profiles")
      .update({
        notification_preferences: {
          ...currentPrefs,
          push: true,
        },
      })
      .eq("user_id", user.id);
    if (prefErr) {
      console.error("Push subscribe error (auto-enable pref):", prefErr);
    }
  }

  revalidatePath("/settings");
  return { ok: true, deviceId };
}

/**
 * Lists all active connected browser/device subscriptions for the signed-in user.
 */
export async function listConnectedDevicesAction(): Promise<
  { ok: true; devices: ConnectedDeviceSummary[] } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("device_subscriptions")
    .select("id,device_label,endpoint,last_seen_at,created_at")
    .eq("user_id", user.id)
    .eq("enabled", true)
    .is("deleted_at", null)
    .order("last_seen_at", { ascending: false });

  if (error) {
    return { ok: false, error: mapNotificationDbError(error.message) };
  }

  const devices: ConnectedDeviceSummary[] = (data ?? []).map((row) => ({
    id: row.id,
    device_label: row.device_label?.trim() || "Web browser",
    endpoint: row.endpoint,
    last_seen_at: row.last_seen_at,
    created_at: row.created_at,
  }));

  return { ok: true, devices };
}

/**
 * Disables a browser's subscription by endpoint for the currently authenticated user.
 */
export async function disableDeviceSubscriptionAction(
  endpoint: string,
): Promise<DeviceActionResult> {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    return { ok: false, error: "No active device subscription found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("device_subscriptions")
    .update({ enabled: false })
    .eq("user_id", user.id)
    .eq("endpoint", trimmed);

  if (error) {
    return { ok: false, error: mapNotificationDbError(error.message) };
  }

  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Removes/disables a specific connected device subscription by its row ID.
 */
export async function removeDeviceSubscriptionAction(
  deviceId: string,
): Promise<DeviceActionResult> {
  const trimmed = deviceId.trim();
  if (!trimmed) {
    return { ok: false, error: "Device ID is required." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("device_subscriptions")
    .update({ enabled: false })
    .eq("user_id", user.id)
    .eq("id", trimmed);

  if (error) {
    return { ok: false, error: mapNotificationDbError(error.message) };
  }

  revalidatePath("/settings");
  return { ok: true };
}
