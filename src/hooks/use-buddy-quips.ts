"use client";

import { useCallback, useEffect, useRef } from "react";
import { createClient } from "@/lib/data/supabase/client";

interface BuddySnapshot {
  pendingCount: number;
  nextTask: string | null;
  topHabit: string | null;
  topStreak: number;
  uncheckedHabit: string | null;
  topGoal: string | null;
  goalPct: number | null;
  loggedFinanceToday: boolean;
  nextEventTitle: string | null;
  fetchedAt: number;
}

const CACHE_TTL_MS = 3 * 60 * 1000;

const ROUTE_QUIPS: ReadonlyArray<{ prefix: string; lines: string[] }> = [
  { prefix: "/dashboard", lines: ["Ready to make today count?", "Pick one priority and start calm."] },
  { prefix: "/ai", lines: ["Ooh, creating something cool?", "Try asking for an image!"] },
  { prefix: "/tasks", lines: ["One focused block at a time.", "Knock out one task and I'll cheer!"] },
  { prefix: "/habits", lines: ["Small reps compound fast.", "Streak check—how's today looking?"] },
  { prefix: "/calendar", lines: ["Clear calendar, calm mind.", "Mapping out the week ahead?"] },
  { prefix: "/goals", lines: ["Eyes on the big picture!", "Tiny steps move big goals."] },
  { prefix: "/finances", lines: ["Keeping numbers tidy pays off.", "Snap a receipt to log it fast."] },
  { prefix: "/vision", lines: ["Dream big, pin bigger!", "Keep what inspires you close."] },
];

function shortLabel(raw: string, maxLen = 24): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trim()}…`;
}

function getLocalDateKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function computeStreak(dates: Set<string>, todayKey: string): number {
  let streak = 0;
  const cursor = new Date(`${todayKey}T12:00:00Z`);
  if (!dates.has(todayKey)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  for (let i = 0; i < 30; i += 1) {
    const key = cursor.toISOString().slice(0, 10);
    if (!dates.has(key)) break;
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export type SmartBuddyTrigger =
  | "greeting"
  | "idle"
  | "tap"
  | "reply_done"
  | "color_change"
  | "ledge_fall"
  | "sleepy";

export interface SmartBuddyContext {
  pathname: string;
  name: string;
  colorName?: string;
}

function buildGreetingQuips(hour: number, name: string): string[] {
  if (hour >= 23 || hour < 5) {
    return [
      "Late night session? I've got your back.",
      `Up late, ${name}? Ready when you are.`,
    ];
  }
  if (hour < 12) {
    return [
      "Good morning! Let's make progress.",
      `Hey ${name}! Ready to tackle today?`,
    ];
  }
  if (hour < 17) {
    return [
      "Hey! Ready to tackle today?",
      `Afternoon check-in, ${name}! Let's build.`,
    ];
  }
  return [
    "Hey! Wrapping up the day strong?",
    `Good evening, ${name}! Here if you need me.`,
  ];
}

function pickNonRepeating(
  pool: readonly string[],
  lastRef: { current: string },
): string {
  if (pool.length === 0) return "Hey! Need anything?";
  const filtered =
    pool.length > 1 ? pool.filter((line) => line !== lastRef.current) : pool;
  const choice = filtered[Math.floor(Math.random() * filtered.length)] ?? pool[0]!;
  lastRef.current = choice;
  return choice;
}

function buildTimeQuips(hour: number, name: string): string[] {
  if (hour >= 23 || hour < 5) {
    return [
      `Up late, ${name}? Don't forget to rest.`,
      "Cozy late-night hours—wrap up gently.",
      "Night owl mode! Hydrate and stretch.",
    ];
  }
  if (hour < 12) {
    return [
      `Good morning, ${name}! Fresh slate ahead.`,
      "Morning kickoff—pick one easy win first.",
      `Ready to build today, ${name}?`,
    ];
  }
  if (hour < 17) {
    return [
      `Afternoon check-in, ${name}! Doing great.`,
      "Halfway through—take a calm breath.",
      "Steady pace beats rushing every time.",
    ];
  }
  return [
    `Evening wind-down, ${name}?`,
    "One last small win, then relax.",
    "Nice work showing up today!",
  ];
}

function buildQuipPool(
  snapshot: BuddySnapshot | null,
  pathname: string,
  name: string,
): string[] {
  const pool: string[] = [];

  if (snapshot) {
    if (snapshot.pendingCount > 0 && snapshot.nextTask) {
      const noun = snapshot.pendingCount === 1 ? "task" : "tasks";
      pool.push(
        `You've got ${snapshot.pendingCount} ${noun} left—tackle "${snapshot.nextTask}"?`,
        `"${snapshot.nextTask}" is waiting when you're ready.`,
      );
    } else if (snapshot.pendingCount === 0) {
      pool.push("All tasks clear today—nice focus!");
    }

    if (snapshot.topHabit && snapshot.topStreak >= 2) {
      pool.push(`Nice ${snapshot.topStreak}-day streak on ${snapshot.topHabit}!`);
    }
    if (snapshot.uncheckedHabit) {
      pool.push(`Don't forget ${snapshot.uncheckedHabit} today!`);
    }

    if (snapshot.topGoal) {
      pool.push(
        snapshot.goalPct !== null
          ? `Steady progress on ${snapshot.topGoal} (${snapshot.goalPct}%).`
          : `One small step on ${snapshot.topGoal} counts!`,
      );
    }

    if (snapshot.loggedFinanceToday) {
      pool.push("Today's expenses are logged—nice and clean!");
    } else {
      pool.push("Logged today's expenses yet? Keeps things clear.");
    }

    if (snapshot.nextEventTitle) {
      pool.push(`Upcoming soon: "${snapshot.nextEventTitle}".`);
    }
  } else {
    pool.push(
      "Quick nudge: check your pending tasks?",
      "Logged today's expenses yet? Keeping it clean pays off.",
      "One small step today counts!",
    );
  }

  const routeMatch = ROUTE_QUIPS.find((r) => pathname.startsWith(r.prefix));
  if (routeMatch) pool.push(...routeMatch.lines);

  pool.push(...buildTimeQuips(new Date().getHours(), name));
  pool.push(
    "I'm cheering for you down here.",
    "Tap me anytime for a quick hand.",
  );

  return Array.from(new Set(pool));
}

export function useBuddyQuips(enabled = true) {
  const snapshotRef = useRef<BuddySnapshot | null>(null);
  const lastQuipRef = useRef<string>("");
  const loadingRef = useRef(false);

  const refresh = useCallback(async (force = false) => {
    if (!enabled || typeof window === "undefined" || loadingRef.current) return;
    if (
      !force &&
      snapshotRef.current &&
      Date.now() - snapshotRef.current.fetchedAt < CACHE_TTL_MS
    ) {
      return;
    }

    loadingRef.current = true;
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const today = getLocalDateKey(0);
      const twoWeeksAgo = getLocalDateKey(-14);
      const nowIso = new Date().toISOString();
      const tomorrowIso = new Date(Date.now() + 36 * 60 * 60 * 1000).toISOString();

      const [todosRes, habitsRes, logsRes, goalsRes, txRes, eventsRes] =
        await Promise.all([
          supabase
            .from("todos")
            .select("title,status,due_date")
            .eq("user_id", user.id)
            .is("deleted_at", null)
            .neq("status", "done")
            .order("created_at", { ascending: false })
            .limit(15),
          supabase
            .from("habits")
            .select("id,name")
            .eq("user_id", user.id)
            .is("deleted_at", null)
            .eq("status", "active")
            .limit(15),
          supabase
            .from("habit_logs")
            .select("habit_id,local_date")
            .eq("user_id", user.id)
            .is("deleted_at", null)
            .gte("local_date", twoWeeksAgo)
            .lte("local_date", today)
            .limit(120),
          supabase
            .from("goals")
            .select("title,current_value,target_value")
            .eq("user_id", user.id)
            .is("deleted_at", null)
            .eq("status", "active")
            .order("created_at", { ascending: false })
            .limit(8),
          supabase
            .from("money_transactions")
            .select("id")
            .eq("user_id", user.id)
            .is("deleted_at", null)
            .eq("local_date", today)
            .limit(1),
          supabase
            .from("calendar_events")
            .select("title,starts_at")
            .eq("user_id", user.id)
            .is("deleted_at", null)
            .gte("starts_at", nowIso)
            .lte("starts_at", tomorrowIso)
            .order("starts_at", { ascending: true })
            .limit(2),
        ]);

      const pendingTodos = (todosRes.data ?? []).filter(
        (t) => !t.due_date || t.due_date <= today,
      );
      const nextTask = pendingTodos[0]?.title
        ? shortLabel(String(pendingTodos[0].title), 22)
        : null;

      const habits = habitsRes.data ?? [];
      const logsByHabit = new Map<string, Set<string>>();
      for (const l of logsRes.data ?? []) {
        const hid = String(l.habit_id);
        let set = logsByHabit.get(hid);
        if (!set) {
          set = new Set<string>();
          logsByHabit.set(hid, set);
        }
        set.add(String(l.local_date));
      }

      let topHabit: string | null = null;
      let topStreak = 0;
      let uncheckedHabit: string | null = null;
      for (const h of habits) {
        const dates = logsByHabit.get(String(h.id)) ?? new Set<string>();
        const st = computeStreak(dates, today);
        if (st > topStreak) {
          topStreak = st;
          topHabit = shortLabel(String(h.name), 20);
        }
        if (!uncheckedHabit && !dates.has(today)) {
          uncheckedHabit = shortLabel(String(h.name), 20);
        }
      }

      const goal = goalsRes.data?.[0];
      const topGoal = goal?.title ? shortLabel(String(goal.title), 22) : null;
      const cur = Number(goal?.current_value ?? 0);
      const tgt = Number(goal?.target_value ?? 0);
      const goalPct =
        Number.isFinite(tgt) && tgt > 0 && Number.isFinite(cur)
          ? Math.min(100, Math.max(0, Math.round((cur / tgt) * 100)))
          : null;

      const nextEventTitle = eventsRes.data?.[0]?.title
        ? shortLabel(String(eventsRes.data[0].title), 22)
        : null;

      snapshotRef.current = {
        pendingCount: pendingTodos.length,
        nextTask,
        topHabit,
        topStreak,
        uncheckedHabit,
        topGoal,
        goalPct,
        loggedFinanceToday: (txRes.data?.length ?? 0) > 0,
        nextEventTitle,
        fetchedAt: Date.now(),
      };
    } catch {
      // Fail quietly; fallback quips remain warm and contextual.
    } finally {
      loadingRef.current = false;
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const initTimer = window.setTimeout(() => {
      void refresh(false);
    }, 1500);
    const interval = window.setInterval(() => {
      void refresh(true);
    }, CACHE_TTL_MS);
    const onCelebrate = () => {
      void refresh(true);
    };
    window.addEventListener("aura:celebrate", onCelebrate);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      window.removeEventListener("aura:celebrate", onCelebrate);
    };
  }, [enabled, refresh]);

  const getSmartBuddyMessage = useCallback(
    (trigger: SmartBuddyTrigger, ctx: SmartBuddyContext): string => {
      switch (trigger) {
        case "greeting":
          return pickNonRepeating(
            buildGreetingQuips(new Date().getHours(), ctx.name),
            lastQuipRef,
          );
        case "tap":
          return pickNonRepeating(
            ["Hey! Need anything?", "What are we building today?", "Right here!"],
            lastQuipRef,
          );
        case "reply_done":
          return pickNonRepeating(
            ["Hope that helped!", "Right here if you need more!"],
            lastQuipRef,
          );
        case "color_change":
          return ctx.colorName
            ? `Ooh, ${ctx.colorName} looks great!`
            : "Ooh, loving the new look!";
        case "ledge_fall":
          return pickNonRepeating(
            ["Whoa, missed the ledge!", "I'm back!"],
            lastQuipRef,
          );
        case "sleepy":
          return "Getting sleepy...";
        case "idle":
        default: {
          const pool = buildQuipPool(snapshotRef.current, ctx.pathname, ctx.name);
          return pickNonRepeating(pool, lastQuipRef);
        }
      }
    },
    [],
  );

  const getNextQuip = useCallback(
    (pathname: string, name: string): string =>
      getSmartBuddyMessage("idle", { pathname, name }),
    [getSmartBuddyMessage],
  );

  return { getNextQuip, getSmartBuddyMessage, refreshQuips: refresh };
}
