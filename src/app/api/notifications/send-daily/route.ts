import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { generateText, hasGeminiKey } from "@/lib/ai/gemini";
import {
  getLocalClockInTimeZone,
  getMotivationSlotForTime,
  isTimeWithinForwardWindow,
  isTimeWithinQuietHours,
  normalizeNotificationPreferences,
  pickMotivationMessage,
} from "@/lib/notifications";
import { getVapidConfig, sendWebPushToUser } from "@/lib/notifications/server-push";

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

function readSentKeys(customColours: unknown, localDate: string): string[] {
  if (!customColours || typeof customColours !== "object" || Array.isArray(customColours)) {
    return [];
  }
  const log = (customColours as Record<string, unknown>).last_motivation_slots;
  if (!log || typeof log !== "object" || Array.isArray(log)) return [];
  const raw = (log as Record<string, unknown>)[localDate];
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
}

interface PendingPushItem {
  slotKey: string;
  title: string;
  body: string;
  url: string;
  tag: string;
}

/**
 * Unified scheduled Web Push dispatcher protected by `CRON_SECRET`.
 * Supports both `GET` (Vercel Cron) and `POST` (Supabase `pg_cron` / cron-job.org / manual).
 *
 * Dispatches ALL 5 Settings categories according to toggle state, user timezone
 * (defaulting to `Asia/Kolkata`), quiet hours, `detailed_preview`, and strict per-day
 * `slotKey` deduplication:
 *   1. Daily motivation (2–3×/day, exact Morning / Afternoon / Evening times)
 *   2. Habit reminders (unchecked habits check-in)
 *   3. Task reminders (timed due tasks + morning summary)
 *   4. Tracking & Finance check-ins (20:00)
 *   5. Stopped / overdue task alerts (11:00)
 *
 * Optional query params:
 *   - `window`: forward window minutes (default 5; clamped 1–30)
 *   - `force`: `"true"` to trigger motivation immediately for testing
 */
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

  const vapid = getVapidConfig();
  if (!vapid.ok) {
    return NextResponse.json({ error: vapid.error }, { status: 503 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json(
      { error: "SUPABASE_SERVICE_ROLE_KEY is required for scheduled multi-user dispatch." },
      { status: 503 },
    );
  }

  const reqUrl = new URL(request.url);
  const rawWindow = Number(reqUrl.searchParams.get("window") ?? "5");
  const windowMinutes = Number.isFinite(rawWindow)
    ? Math.max(1, Math.min(30, Math.round(rawWindow)))
    : 5;
  const forceSlot = reqUrl.searchParams.get("force") === "true";

  const admin = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: subs, error: subsErr } = await admin
    .from("device_subscriptions")
    .select("user_id")
    .eq("enabled", true)
    .is("deleted_at", null);

  if (subsErr) {
    console.error("[notifications:send-daily] failed loading subscriptions:", subsErr);
    return NextResponse.json({ error: "Could not load active subscriptions." }, { status: 500 });
  }

  const userIds = Array.from(new Set((subs ?? []).map((s) => s.user_id)));
  if (userIds.length === 0) {
    return NextResponse.json({
      ok: true,
      usersChecked: 0,
      sent: 0,
      skippedAlreadySent: 0,
      skippedQuietHours: 0,
      expired: 0,
    });
  }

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
    if (!prefs.push) continue;

    const tz = profile.timezone || "Asia/Kolkata";
    const { localDate, localTime } = getLocalClockInTimeZone(now, tz);

    if (
      !forceSlot &&
      isTimeWithinQuietHours(localTime, profile.quiet_start, profile.quiet_end)
    ) {
      skippedQuietHours += 1;
      continue;
    }

    const alreadySent = readSentKeys(profile.custom_colours, localDate);
    const pending: PendingPushItem[] = [];
    const daySeed = Number(localDate.replace(/-/g, "")) || 1;

    // 1. Daily motivation (2–3×/day) — deduped by exact slotIndex:HH:MM (so e.g. 14:30 & 16:29 never collide!)
    if (prefs.motivation_enabled) {
      const activeTimes = prefs.motivation_times.slice(0, prefs.motivation_frequency);
      for (let idx = 0; idx < activeTimes.length; idx += 1) {
        const scheduledTime = activeTimes[idx]!;
        const due = forceSlot
          ? idx === 0
          : isTimeWithinForwardWindow(localTime, scheduledTime, windowMinutes);
        if (!due) continue;

        const slotKey = `motivation:${idx}:${scheduledTime}`;
        if (!forceSlot && alreadySent.includes(slotKey)) {
          skippedAlreadySent += 1;
          continue;
        }

        const slot = getMotivationSlotForTime(scheduledTime);
        const fallback = pickMotivationMessage(slot, daySeed + idx);
        let title = fallback.title;
        let body = fallback.body;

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
              body = line;
              title =
                slot === "morning"
                  ? "Morning focus"
                  : slot === "afternoon"
                    ? "Afternoon reset"
                    : "Evening check-in";
            }
          } catch {
            // Fall back cleanly to static bank.
          }
        }

        pending.push({
          slotKey,
          title,
          body,
          url: slot === "evening" ? "/habits" : "/dashboard",
          tag: `aura-motivation-${idx}-${localDate}`,
        });
      }
    }

    // 2. Habit reminders (19:00 forward window for remaining unchecked habits today)
    if (prefs.habit_reminders && isTimeWithinForwardWindow(localTime, "19:00", windowMinutes)) {
      const slotKey = `habits:${localDate}`;
      if (alreadySent.includes(slotKey)) {
        skippedAlreadySent += 1;
      } else {
        const [{ data: habits }, { data: logs }] = await Promise.all([
          admin
            .from("habits")
            .select("id,name")
            .eq("user_id", profile.user_id)
            .is("deleted_at", null)
            .limit(20),
          admin
            .from("habit_logs")
            .select("habit_id,done")
            .eq("user_id", profile.user_id)
            .eq("local_date", localDate)
            .is("deleted_at", null),
        ]);
        const doneIds = new Set((logs ?? []).filter((l) => l.done).map((l) => l.habit_id));
        const remaining = (habits ?? []).filter((h) => !doneIds.has(h.id));
        if (remaining.length > 0) {
          const first = remaining[0]!.name;
          pending.push({
            slotKey,
            title: "Habit check-in",
            body:
              remaining.length === 1
                ? `"${first}" is still open today.`
                : `${remaining.length} habits left today — start with "${first}".`,
            url: "/habits",
            tag: `aura-habits-${localDate}`,
          });
        }
      }
    }

    // 3. Task reminders (timed due tasks matching current forward window)
    if (prefs.task_reminders) {
      const { data: todayTasks } = await admin
        .from("todos")
        .select("id,title,start_time")
        .eq("user_id", profile.user_id)
        .eq("due_date", localDate)
        .is("deleted_at", null)
        .in("status", ["not_started", "in_progress"])
        .not("start_time", "is", null)
        .limit(12);

      for (const task of todayTasks ?? []) {
        const hhmm = typeof task.start_time === "string" ? task.start_time.slice(0, 5) : "";
        if (!hhmm || !isTimeWithinForwardWindow(localTime, hhmm, windowMinutes)) continue;
        const slotKey = `task:${task.id}:${hhmm}`;
        if (alreadySent.includes(slotKey)) {
          skippedAlreadySent += 1;
          continue;
        }
        pending.push({
          slotKey,
          title: "Task reminder",
          body: `"${task.title}" starts at ${hhmm}.`,
          url: `/tasks/${task.id}/edit`,
          tag: `aura-task-${task.id}-${localDate}`,
        });
      }
    }

    // 4. Tracking & Finance check-in (20:00 forward window)
    if (
      prefs.tracking_reminders &&
      isTimeWithinForwardWindow(localTime, "20:00", windowMinutes)
    ) {
      const slotKey = `tracking:${localDate}`;
      if (alreadySent.includes(slotKey)) {
        skippedAlreadySent += 1;
      } else {
        pending.push({
          slotKey,
          title: "Daily check-in",
          body: "Quick check-in: log today's expenses, habits, and progress.",
          url: "/finances",
          tag: `aura-tracking-${localDate}`,
        });
      }
    }

    // 5. Stopped / overdue task alerts (11:00 forward window)
    if (
      prefs.stopped_task_alerts &&
      isTimeWithinForwardWindow(localTime, "11:00", windowMinutes)
    ) {
      const slotKey = `stopped:${localDate}`;
      if (alreadySent.includes(slotKey)) {
        skippedAlreadySent += 1;
      } else {
        const { data: overdueTasks } = await admin
          .from("todos")
          .select("id,title")
          .eq("user_id", profile.user_id)
          .is("deleted_at", null)
          .in("status", ["not_started", "in_progress"])
          .lt("due_date", localDate)
          .order("due_date", { ascending: true })
          .limit(3);

        if (overdueTasks && overdueTasks.length > 0) {
          const first = overdueTasks[0]!;
          const extra = overdueTasks.length - 1;
          pending.push({
            slotKey,
            title: "Overdue task",
            body:
              extra > 0
                ? `"${first.title}" (+${extra} more) is overdue. Tap to reschedule or finish.`
                : `"${first.title}" is overdue. Tap to pick it back up.`,
            url: "/tasks",
            tag: `aura-overdue-${localDate}`,
          });
        }
      }
    }

    if (pending.length === 0) continue;

    const sentKeysForUser: string[] = [];
    for (const item of pending) {
      const res = await sendWebPushToUser({
        supabase: admin,
        userId: profile.user_id,
        title: item.title,
        body: item.body,
        url: item.url,
        tag: item.tag,
        detailedPreview: prefs.detailed_preview,
        requireMasterPush: true,
      });
      sent += res.sent;
      expired += res.expired;
      if (res.sent > 0) {
        sentKeysForUser.push(item.slotKey);
      }
    }

    if (sentKeysForUser.length > 0) {
      const currentColours =
        profile.custom_colours &&
        typeof profile.custom_colours === "object" &&
        !Array.isArray(profile.custom_colours)
          ? (profile.custom_colours as Record<string, unknown>)
          : {};
      const nextSlots = Array.from(new Set([...alreadySent, ...sentKeysForUser]));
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
    windowMinutes,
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
