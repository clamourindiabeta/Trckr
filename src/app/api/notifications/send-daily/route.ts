import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { sendNotification, setVapidDetails } from "web-push";
import { generateText, hasGeminiKey } from "@/lib/ai/gemini";
import {
  buildPushPayload,
  getLocalClockInTimeZone,
  getMotivationSlotForTime,
  isTimeWithinDispatchWindow,
  isTimeWithinQuietHours,
  normalizeNotificationPreferences,
  pickMotivationMessage,
  shouldDisableSubscriptionForStatus,
} from "@/lib/notifications";

export const runtime = "nodejs";

function verifyCronSecret(request: Request, expected: string): boolean {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerToken = request.headers.get("x-cron-secret")?.trim() ?? "";
  const supplied = bearerToken || headerToken;
  if (!supplied) return false;

  const a = Buffer.from(supplied, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readSentSlots(
  customColours: unknown,
  localDate: string,
): string[] {
  if (!customColours || typeof customColours !== "object" || Array.isArray(customColours)) {
    return [];
  }
  const log = (customColours as Record<string, unknown>).last_motivation_slots;
  if (!log || typeof log !== "object" || Array.isArray(log)) return [];
  const raw = (log as Record<string, unknown>)[localDate];
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
}

async function handleSendDaily(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim() || "";
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on the server." },
      { status: 503 },
    );
  }
  if (!verifyCronSecret(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:hello@aura.app";
  if (!publicKey || !privateKey) {
    return NextResponse.json(
      {
        error:
          "VAPID keys missing. Set NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT.",
      },
      { status: 503 },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json(
      { error: "SUPABASE_SERVICE_ROLE_KEY is required for scheduled daily push dispatch." },
      { status: 503 },
    );
  }

  const reqUrl = new URL(request.url);
  const forceSlot = reqUrl.searchParams.get("force") === "true";

  const admin = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  setVapidDetails(subject, publicKey, privateKey);

  const { data: subs, error: subsErr } = await admin
    .from("device_subscriptions")
    .select("id,user_id,endpoint,p256dh,auth_key")
    .eq("enabled", true)
    .is("deleted_at", null);

  if (subsErr) {
    console.error("[notifications:send-daily] failed loading subscriptions:", subsErr);
    return NextResponse.json({ error: "Could not load active subscriptions." }, { status: 500 });
  }

  if (!subs || subs.length === 0) {
    return NextResponse.json({
      ok: true,
      usersChecked: 0,
      sent: 0,
      skippedAlreadySent: 0,
      skippedQuietHours: 0,
      expired: 0,
    });
  }

  const subsByUser = new Map<string, typeof subs>();
  for (const sub of subs) {
    const list = subsByUser.get(sub.user_id) ?? [];
    list.push(sub);
    subsByUser.set(sub.user_id, list);
  }

  const userIds = Array.from(subsByUser.keys());
  const { data: profiles, error: profErr } = await admin
    .from("profiles")
    .select("user_id,timezone,notification_preferences,quiet_start,quiet_end,custom_colours")
    .in("user_id", userIds);

  if (profErr) {
    console.error("[notifications:send-daily] failed loading profiles:", profErr);
    return NextResponse.json({ error: "Could not load user profiles." }, { status: 500 });
  }

  const now = new Date();
  let sent = 0;
  let expired = 0;
  let skippedQuietHours = 0;
  let skippedAlreadySent = 0;

  for (const profile of profiles ?? []) {
    const prefs = normalizeNotificationPreferences(profile.notification_preferences);
    if (!prefs.push || !prefs.motivation_enabled) continue;

    const tz = profile.timezone || "Asia/Kolkata";
    const { localDate, localTime } = getLocalClockInTimeZone(now, tz);

    if (
      !forceSlot &&
      isTimeWithinQuietHours(localTime, profile.quiet_start, profile.quiet_end)
    ) {
      skippedQuietHours += 1;
      continue;
    }

    const activeTimes = prefs.motivation_times.slice(0, prefs.motivation_frequency);
    const matchingTime = forceSlot
      ? activeTimes[0] || localTime
      : activeTimes.find((t) => isTimeWithinDispatchWindow(localTime, t, 15));

    if (!matchingTime) continue;

    const slot = getMotivationSlotForTime(matchingTime);
    const slotKey = `${slot}:${matchingTime}`;
    const alreadySent = readSentSlots(profile.custom_colours, localDate);

    if (!forceSlot && (alreadySent.includes(slotKey) || alreadySent.includes(slot))) {
      skippedAlreadySent += 1;
      continue;
    }

    const daySeed = Number(localDate.replace(/-/g, "")) || 1;
    const fallbackPrompt = pickMotivationMessage(
      slot,
      daySeed + (slot === "morning" ? 0 : slot === "afternoon" ? 1 : 2),
    );
    let pushTitle = fallbackPrompt.title;
    let pushBody = fallbackPrompt.body;

    if (prefs.detailed_preview && hasGeminiKey()) {
      try {
        const { data: openTodos } = await admin
          .from("todos")
          .select("title")
          .eq("user_id", profile.user_id)
          .is("deleted_at", null)
          .in("status", ["not_started", "in_progress"])
          .limit(3);
        const pendingSummary = (openTodos ?? [])
          .map((t) => t.title)
          .filter(Boolean)
          .join(", ");
        const ai = await generateText(
          `Write one crisp, grounded, non-cheesy ${slot} push notification body (max 110 characters, no quotes, no hashtags, no emojis) for a user tracking daily habits and tasks. Pending tasks: ${pendingSummary || "none listed"}. Keep it calm, specific, and actionable.`,
          { temperature: 0.7, maxOutputTokens: 60 },
        );
        const line = ai.text.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim();
        if (line && line.length <= 160) {
          pushBody = line;
          pushTitle =
            slot === "morning"
              ? "Morning focus"
              : slot === "afternoon"
                ? "Afternoon reset"
                : "Evening check-in";
        }
      } catch {
        // Fall back silently to curated static motivation prompt.
      }
    }

    const payload = JSON.stringify(
      buildPushPayload({
        title: pushTitle,
        body: pushBody,
        url: slot === "evening" ? "/habits" : "/dashboard",
        tag: `aura-motivation-${slot}-${localDate}`,
        detailedPreview: prefs.detailed_preview,
      }),
    );

    const userSubs = subsByUser.get(profile.user_id) ?? [];
    let deliveredForUser = 0;

    await Promise.all(
      userSubs.map(async (sub) => {
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth_key },
            },
            payload,
          );
          sent += 1;
          deliveredForUser += 1;
        } catch (err: unknown) {
          const statusCode =
            err && typeof err === "object" && "statusCode" in err
              ? Number((err as { statusCode?: unknown }).statusCode)
              : 0;
          if (shouldDisableSubscriptionForStatus(statusCode)) {
            expired += 1;
            await admin
              .from("device_subscriptions")
              .update({ enabled: false })
              .eq("id", sub.id);
          } else {
            console.error("[notifications:send-daily] push error:", {
              subId: sub.id,
              statusCode,
            });
          }
        }
      }),
    );

    if (deliveredForUser > 0) {
      const currentColours =
        profile.custom_colours &&
        typeof profile.custom_colours === "object" &&
        !Array.isArray(profile.custom_colours)
          ? (profile.custom_colours as Record<string, unknown>)
          : {};
      const nextSlots = Array.from(new Set([...alreadySent, slot, slotKey]));
      // Keep only today's date entry so JSONB stays tiny over time.
      await admin
        .from("profiles")
        .update({
          custom_colours: {
            ...currentColours,
            last_motivation_slots: { [localDate]: nextSlots },
          },
        })
        .eq("user_id", profile.user_id);
    }
  }

  return NextResponse.json({
    ok: true,
    usersChecked: (profiles ?? []).length,
    sent,
    skippedAlreadySent,
    skippedQuietHours,
    expired,
  });
}

export async function GET(request: Request) {
  return handleSendDaily(request);
}

export async function POST(request: Request) {
  return handleSendDaily(request);
}
