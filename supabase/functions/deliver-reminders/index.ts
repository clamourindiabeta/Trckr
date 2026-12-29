// TRCKR Edge Function: deliver-reminders (Prompt 5.2, docs/plan.txt Phase 5)
// Deploy separately to Supabase Edge Functions with these server-only secrets:
//   - SUPABASE_URL
//   - SUPABASE_SERVICE_ROLE_KEY
//   - VAPID_PUBLIC_KEY
//   - VAPID_PRIVATE_KEY
//   - VAPID_SUBJECT (e.g. mailto:you@example.com)
//   - CRON_SECRET (shared secret expected on every invocation)
//
// Schedule every minute via Supabase Cron / pg_net once deployed.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

interface NotificationRow {
  id: string;
  user_id: string;
  item_type: string;
  item_id: string | null;
  title: string;
  body: string | null;
  dedup_key: string;
}

interface DeviceRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function targetPath(itemType: string, itemId: string | null): string {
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
      return "/dashboard";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  // a. Reject calls without the configured CRON_SECRET.
  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = req.headers.get("x-cron-secret")?.trim() ?? "";
  const presented = bearerToken || headerSecret;

  if (!cronSecret || !presented || !timingSafeEqual(presented, cronSecret)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:noreply@example.com";

  if (!supabaseUrl || !serviceRoleKey || !vapidPublic || !vapidPrivate) {
    return new Response(
      JSON.stringify({ error: "Missing server notification configuration" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // b. Claim due reminders (respects quiet hours and dedup_key atomically in Postgres).
  const { error: claimError } = await admin.rpc("claim_due_reminders", {
    p_limit: 100,
  });

  if (claimError) {
    return new Response(
      JSON.stringify({ error: "Failed to claim reminders" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  // c. Read pending push notifications (also recovers rows left pending after a prior crash).
  const { data: pendingRows, error: fetchError } = await admin
    .from("notifications")
    .select("id,user_id,item_type,item_id,title,body,dedup_key")
    .eq("channel", "push")
    .eq("status", "pending")
    .is("deleted_at", null)
    .order("scheduled_at", { ascending: true })
    .limit(100);

  if (fetchError) {
    return new Response(
      JSON.stringify({ error: "Failed to read pending notifications" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const notifications = (pendingRows ?? []) as NotificationRow[];
  let sent = 0;
  let failed = 0;
  let disabledDevices = 0;

  for (const n of notifications) {
    // d. Send to each enabled device of that user.
    const { data: deviceRows } = await admin
      .from("device_subscriptions")
      .select("id,endpoint,p256dh,auth_key")
      .eq("user_id", n.user_id)
      .eq("enabled", true)
      .is("deleted_at", null);

    const devices = (deviceRows ?? []) as DeviceRow[];
    if (devices.length === 0) {
      await admin
        .from("notifications")
        .update({ status: "failed" })
        .eq("id", n.id);
      failed += 1;
      continue;
    }

    const payload = JSON.stringify({
      title: n.title || "You have a planner reminder",
      body: n.body || "Open TRCKR to view your reminder.",
      url: targetPath(n.item_type, n.item_id),
      tag: n.dedup_key,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
    });

    let delivered = 0;
    for (const d of devices) {
      try {
        await webpush.sendNotification(
          {
            endpoint: d.endpoint,
            keys: { p256dh: d.p256dh, auth: d.auth_key },
          },
          payload,
        );
        delivered += 1;
      } catch (err) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 0;
        // f. Disable expired/unsubscribed push subscriptions.
        if (statusCode === 404 || statusCode === 410) {
          await admin
            .from("device_subscriptions")
            .update({ enabled: false })
            .eq("id", d.id);
          disabledDevices += 1;
        }
      }
    }

    // e. Mark notification sent (with sent_at) or failed.
    if (delivered > 0) {
      await admin
        .from("notifications")
        .update({ status: "sent", sent_at: new Date().toISOString() })
        .eq("id", n.id);
      sent += 1;
    } else {
      await admin
        .from("notifications")
        .update({ status: "failed" })
        .eq("id", n.id);
      failed += 1;
    }
  }

  return new Response(
    JSON.stringify({
      processed: notifications.length,
      sent,
      failed,
      disabledDevices,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
});
