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

interface OutboundNotification {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/**
 * Secure cron/scheduler dispatch endpoint protected by `CRON_SECRET`.
 * Fans out tracking check-ins, overdue/stopped task alerts, and daily motivation
 * (2–3×/day) to every enabled device subscription while respecting quiet hours.
 *
 * Optional query/body parameter `type`: "auto" | "tracking" | "stopped" | "motivation"
 */
export async function POST(request: Request) {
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
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:hello@trckr.app";
  if (!publicKey || !privateKey) {
    return NextResponse.json(
      { error: "VAPID keys are not configured on the server." },
      { status: 503 },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json(
      {
        error:
          "SUPABASE_SERVICE_ROLE_KEY is required on the server for scheduled multi-user dispatch.",
      },
      { status: 503 },
    );
  }

  const reqUrl = new URL(request.url);
  const modeParam = reqUrl.searchParams.get("type") ?? "auto";
  const mode: "auto" | "tracking" | "stopped" | "motivation" =
    modeParam === "tracking" ||
    modeParam === "stopped" ||
    modeParam === "motivation"
      ? modeParam
      : "auto";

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
    console.error("[notifications:dispatch] failed loading subscriptions:", subsErr);
    return NextResponse.json(
      { error: "Could not load active device subscriptions." },
      { status: 500 },
    );
  }

  if (!subs || subs.length === 0) {
    return NextResponse.json({
      ok: true,
      usersChecked: 0,
      sent: 0,
      expired: 0,
      skippedQuietHours: 0,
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
    .select("user_id,timezone,notification_preferences,quiet_start,quiet_end")
    .in("user_id", userIds);

  if (profErr) {
    console.error("[notifications:dispatch] failed loading profiles:", profErr);
    return NextResponse.json({ error: "Could not load user profiles." }, { status: 500 });
  }

  const now = new Date();
  let sent = 0;
  let expired = 0;
  let skippedQuietHours = 0;
  let usersNotified = 0;

  for (const profile of profiles ?? []) {
    const prefs = normalizeNotificationPreferences(profile.notification_preferences);
    if (!prefs.push) continue;

    const { localDate, localTime } = getLocalClockInTimeZone(
      now,
      profile.timezone || "UTC",
    );

    if (isTimeWithinQuietHours(localTime, profile.quiet_start, profile.quiet_end)) {
      skippedQuietHours += 1;
      continue;
    }

    const userSubs = subsByUser.get(profile.user_id) ?? [];
    if (userSubs.length === 0) continue;

    const queue: OutboundNotification[] = [];
    const daySeed = Number(localDate.replace(/-/g, "")) || 1;

    // 1. Tracking & Finance check-in reminder (19:30–21:00 local window, or forced mode=tracking)
    const shouldSendTracking =
      prefs.tracking_reminders &&
      (mode === "tracking" ||
        (mode === "auto" && isTimeWithinDispatchWindow(localTime, "20:00", 20)));
    if (shouldSendTracking) {
      queue.push({
        title: "Daily check-in",
        body: "Quick check-in: log today's habits, expenses, and Year Garden progress.",
        url: "/finances",
        tag: `trckr-tracking-${localDate}`,
      });
    }

    // 2. Stopped / overdue task alerts (incomplete past due date)
    const shouldCheckStopped =
      prefs.stopped_task_alerts &&
      (mode === "stopped" ||
        (mode === "auto" && isTimeWithinDispatchWindow(localTime, "11:00", 20)));
    if (shouldCheckStopped) {
      const { data: overdueTasks } = await admin
        .from("todos")
        .select("id,title,due_date")
        .eq("user_id", profile.user_id)
        .is("deleted_at", null)
        .in("status", ["not_started", "in_progress"])
        .lt("due_date", localDate)
        .order("due_date", { ascending: true })
        .limit(3);

      if (overdueTasks && overdueTasks.length > 0) {
        const first = overdueTasks[0]!;
        const extra = overdueTasks.length - 1;
        const body =
          extra > 0
            ? `"${first.title}" (+${extra} more) is overdue. Tap to reschedule or finish.`
            : `"${first.title}" is overdue. Tap to pick it back up.`;
        queue.push({
          title: "Overdue task",
          body,
          url: "/tasks",
          tag: `trckr-overdue-${localDate}`,
        });
      }
    }

    // 3. Daily motivation (2–3×/day matching editable schedule times)
    if (prefs.motivation_enabled) {
      const matchingTime =
        mode === "motivation"
          ? localTime
          : mode === "auto"
            ? prefs.motivation_times.find((t) =>
                isTimeWithinDispatchWindow(localTime, t, 15),
              )
            : undefined;

      if (matchingTime) {
        const slot = getMotivationSlotForTime(matchingTime);
        const fallbackPrompt = pickMotivationMessage(
          slot,
          daySeed + (slot === "morning" ? 0 : slot === "afternoon" ? 1 : 2),
        );
        let pushTitle = fallbackPrompt.title;
        let pushBody = fallbackPrompt.body;

        if (hasGeminiKey()) {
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
            // Fall back silently to curated static motivation on rate-limit or API error.
          }
        }

        queue.push({
          title: pushTitle,
          body: pushBody,
          url: slot === "evening" ? "/habits" : "/dashboard",
          tag: `trckr-motivation-${slot}-${localDate}`,
        });
      }
    }

    if (queue.length === 0) continue;
    usersNotified += 1;

    for (const item of queue) {
      const payload = JSON.stringify(
        buildPushPayload({
          title: item.title,
          body: item.body,
          url: item.url,
          tag: item.tag,
          detailedPreview: prefs.detailed_preview,
        }),
      );

      await Promise.all(
        userSubs.map(async (sub) => {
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
              await admin
                .from("device_subscriptions")
                .update({ enabled: false })
                .eq("id", sub.id);
            } else {
              console.error("[notifications:dispatch] push error:", {
                subId: sub.id,
                statusCode,
              });
            }
          }
        }),
      );
    }
  }

  return NextResponse.json({
    ok: true,
    mode,
    usersChecked: (profiles ?? []).length,
    usersNotified,
    sent,
    expired,
    skippedQuietHours,
  });
}

export async function GET(request: Request) {
  return POST(request);
}
