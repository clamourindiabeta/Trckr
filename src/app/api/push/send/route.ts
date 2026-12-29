import { NextResponse } from "next/server";
import { sendNotification, setVapidDetails } from "web-push";
import { createClient } from "@/lib/data/supabase/server";
import {
  sanitizeNotificationUrl,
  shouldDisableSubscriptionForStatus,
} from "@/lib/notifications";

export const runtime = "nodejs";

/**
 * Fans out a Web Push notification to EVERY enabled browser/device subscription
 * belonging to the signed-in user in `public.device_subscriptions`, and prunes
 * expired (404/410) endpoints automatically.
 */
export async function POST(request: Request) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:hello@trckr.app";

  if (!publicKey || !privateKey) {
    return NextResponse.json(
      {
        error:
          "VAPID keys are not configured on the server yet. Add NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to enable background push.",
      },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { title?: unknown; body?: unknown; url?: unknown; tag?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // Allow empty body for a default test notification.
  }

  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 80)
      : "TRCKR reminder";
  const message =
    typeof body.body === "string" && body.body.trim()
      ? body.body.trim().slice(0, 180)
      : "Background push notifications are active on this device.";
  const url = sanitizeNotificationUrl(
    typeof body.url === "string" ? body.url : "/dashboard",
  );
  const tag =
    typeof body.tag === "string" && body.tag.trim()
      ? body.tag.trim().slice(0, 48)
      : "trckr-test";

  const { data: subs, error: subsError } = await supabase
    .from("device_subscriptions")
    .select("id,endpoint,p256dh,auth_key")
    .eq("user_id", user.id)
    .eq("enabled", true)
    .is("deleted_at", null);

  if (subsError) {
    console.error("[push:send] failed loading subscriptions:", subsError);
    return NextResponse.json({ error: "Could not load registered devices." }, { status: 500 });
  }

  if (!subs || subs.length === 0) {
    return NextResponse.json(
      { error: "No devices are subscribed yet. Enable push notifications on this device first." },
      { status: 404 },
    );
  }

  setVapidDetails(subject, publicKey, privateKey);

  const payload = JSON.stringify({
    title,
    body: message,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    url,
    tag,
  });

  let sent = 0;
  let expired = 0;
  let failed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth_key,
            },
          },
          payload,
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          err && typeof err === "object" && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (shouldDisableSubscriptionForStatus(statusCode)) {
          expired += 1;
          await supabase
            .from("device_subscriptions")
            .update({ enabled: false })
            .eq("id", sub.id)
            .eq("user_id", user.id);
        } else {
          failed += 1;
          console.error("[push:send] delivery error:", { subId: sub.id, statusCode });
        }
      }
    }),
  );

  return NextResponse.json({
    ok: true,
    sent,
    expired,
    failed,
    total: subs.length,
  });
}
