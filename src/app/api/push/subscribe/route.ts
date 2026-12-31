import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import { formatBrowserDeviceLabel } from "@/lib/notifications";

export const runtime = "nodejs";

/**
 * Stores a device Web Push subscription into `public.device_subscriptions`
 * via the sanctioned `register_device` RPC from `docs/schema.sql`.
 * Each browser endpoint gets its own row so multi-browser fan-out works cleanly.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
    p256dh?: unknown;
    auth?: unknown;
    deviceLabel?: unknown;
    user_agent?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid subscription payload." }, { status: 400 });
  }

  const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
  const p256dh =
    typeof body.keys?.p256dh === "string"
      ? body.keys.p256dh.trim()
      : typeof body.p256dh === "string"
        ? body.p256dh.trim()
        : "";
  const authKey =
    typeof body.keys?.auth === "string"
      ? body.keys.auth.trim()
      : typeof body.auth === "string"
        ? body.auth.trim()
        : "";
  const userAgent =
    typeof body.user_agent === "string" && body.user_agent.trim()
      ? body.user_agent.trim()
      : request.headers.get("user-agent") ?? "";
  const explicitLabel =
    typeof body.deviceLabel === "string" && body.deviceLabel.trim()
      ? body.deviceLabel.trim().slice(0, 80)
      : "";
  const label =
    explicitLabel && !explicitLabel.includes("Mozilla/")
      ? explicitLabel
      : formatBrowserDeviceLabel(userAgent);

  if (!endpoint.startsWith("https://") || !p256dh || !authKey) {
    return NextResponse.json(
      { error: "Incomplete push subscription details." },
      { status: 400 },
    );
  }

  const nowIso = new Date().toISOString();
  let deviceId: unknown = null;

  // Check for an existing row first (including soft-deleted) so re-subscribing never hits 409 Conflict.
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
        device_label: label,
        enabled: true,
        deleted_at: null,
        last_seen_at: nowIso,
      })
      .eq("id", existingRow.id)
      .eq("user_id", user.id);

    if (updateErr) {
      console.error("Push subscribe update error:", updateErr);
      return NextResponse.json(
        { error: updateErr.message || "Could not update device subscription." },
        { status: 500 },
      );
    }
    deviceId = existingRow.id;
  } else {
    const { data, error } = await supabase.rpc("register_device", {
      p_endpoint: endpoint,
      p_p256dh: p256dh,
      p_auth_key: authKey,
      p_label: label,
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
              device_label: label,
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
        return NextResponse.json(
          { error: error.message || "Could not save device subscription." },
          { status: 500 },
        );
      }
    } else {
      deviceId = data;
    }
  }

  // Auto-flip profiles.notification_preferences.push = true once subscribed.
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
    await supabase
      .from("profiles")
      .update({
        notification_preferences: {
          ...currentPrefs,
          push: true,
        },
      })
      .eq("user_id", user.id);
  }

  return NextResponse.json({ ok: true, id: deviceId, device_label: label }, { status: 200 });
}
