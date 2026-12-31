// Shared server-only Web Push delivery helper using Aura's `public.device_subscriptions` table.
import { sendNotification, setVapidDetails } from "web-push";
import type { createClient } from "@/lib/data/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildPushPayload,
  normalizeNotificationPreferences,
  shouldDisableSubscriptionForStatus,
} from "@/lib/notifications";

export type AnySupabaseClient = Awaited<ReturnType<typeof createClient>> | SupabaseClient;

export interface WebPushSendSummary {
  ok: boolean;
  status: number;
  sent: number;
  expired: number;
  failed: number;
  total: number;
  error?: string;
}

export function getVapidConfig(): {
  ok: true;
  publicKey: string;
  privateKey: string;
  subject: string;
} | {
  ok: false;
  error: string;
} {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:hello@aura.app";

  if (!publicKey || !privateKey) {
    return {
      ok: false,
      error:
        "VAPID keys are not configured. Set NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT in Vercel/env.",
    };
  }
  return { ok: true, publicKey, privateKey, subject };
}

export async function sendWebPushToUser(params: {
  supabase: AnySupabaseClient;
  userId: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  /** When omitted, reads the user's saved `detailed_preview` preference from `profiles`. */
  detailedPreview?: boolean;
  /** If true, requires `notification_preferences.push !== false`. Defaults to false for explicit test pushes. */
  requireMasterPush?: boolean;
}): Promise<WebPushSendSummary> {
  const vapid = getVapidConfig();
  if (!vapid.ok) {
    return { ok: false, status: 503, sent: 0, expired: 0, failed: 0, total: 0, error: vapid.error };
  }

  let detailedPreview = params.detailedPreview;
  if (detailedPreview === undefined || params.requireMasterPush) {
    const { data: profile } = await params.supabase
      .from("profiles")
      .select("notification_preferences")
      .eq("user_id", params.userId)
      .maybeSingle();
    const prefs = normalizeNotificationPreferences(profile?.notification_preferences);
    if (params.requireMasterPush && !prefs.push) {
      return { ok: true, status: 200, sent: 0, expired: 0, failed: 0, total: 0 };
    }
    if (detailedPreview === undefined) {
      detailedPreview = prefs.detailed_preview;
    }
  }

  const { data: subs, error: subsError } = await params.supabase
    .from("device_subscriptions")
    .select("id,endpoint,p256dh,auth_key")
    .eq("user_id", params.userId)
    .eq("enabled", true)
    .is("deleted_at", null);

  if (subsError) {
    console.error("[server-push] failed loading subscriptions:", subsError);
    return {
      ok: false,
      status: 500,
      sent: 0,
      expired: 0,
      failed: 0,
      total: 0,
      error: subsError.message || "Could not load registered devices.",
    };
  }

  if (!subs || subs.length === 0) {
    return {
      ok: false,
      status: 404,
      sent: 0,
      expired: 0,
      failed: 0,
      total: 0,
      error: "No active device subscriptions found. Allow notifications in Settings first.",
    };
  }

  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  const payload = JSON.stringify(
    buildPushPayload({
      title: params.title,
      body: params.body,
      url: params.url ?? "/dashboard",
      tag: params.tag ?? "aura-push",
      detailedPreview: detailedPreview !== false,
    }),
  );

  let sent = 0;
  let expired = 0;
  let failed = 0;
  let lastError = "";

  await Promise.all(
    subs.map(async (sub) => {
      // Skip native FCM placeholder rows (require Firebase Admin SDK HTTP v1 with google-services.json).
      if (sub.p256dh === "native-fcm" && sub.auth_key === "native-fcm") {
        return;
      }
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth_key },
          },
          payload,
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          err && typeof err === "object" && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        const msg = err instanceof Error ? err.message : "Push delivery failed";
        lastError = statusCode ? `HTTP ${statusCode}: ${msg}` : msg;

        if (shouldDisableSubscriptionForStatus(statusCode)) {
          expired += 1;
          await params.supabase
            .from("device_subscriptions")
            .update({ enabled: false })
            .eq("id", sub.id)
            .eq("user_id", params.userId);
        } else {
          failed += 1;
          console.error("[server-push] delivery error:", {
            subId: sub.id,
            statusCode,
            msg,
          });
        }
      }
    }),
  );

  if (sent === 0 && (failed > 0 || expired > 0)) {
    return {
      ok: false,
      status: expired > 0 && failed === 0 ? 410 : 502,
      sent,
      expired,
      failed,
      total: subs.length,
      error:
        lastError ||
        (expired > 0
          ? "Saved browser subscription expired. Toggle reminders off and back on."
          : "Push delivery failed."),
    };
  }

  return { ok: true, status: 200, sent, expired, failed, total: subs.length };
}
