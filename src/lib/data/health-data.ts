import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import { addDays, eachDayInRange, getToday, parseCalendarDate } from "@/lib/dates";
import { parseStoredBodyStats } from "@/lib/health/nutrition-planner";
import {
  calculateHealthAverages,
  isHealthCategory,
  mapHealthDbError,
} from "@/lib/validations/health";
import {
  HEALTH_LOG_SELECT_COLUMNS,
  WORKOUT_SELECT_COLUMNS,
  type HealthLinkedGoal,
  type HealthLinkedHabit,
  type HealthLog,
  type HealthPageData,
  type HealthTargets,
  type WorkoutLog,
} from "@/types/health";

export type HealthLoadResult =
  | { ok: true; data: HealthPageData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

function normalizeHealthLogRow(row: unknown): HealthLog {
  const r = row as HealthLog;
  return {
    ...r,
    water_value: r.water_value !== null ? Number(r.water_value) : null,
    sleep_hours: r.sleep_hours !== null ? Number(r.sleep_hours) : null,
    steps: r.steps !== null ? Number(r.steps) : null,
    weight: r.weight !== null ? Number(r.weight) : null,
  };
}

export async function getHealthPageData(
  rawDate?: string | null,
): Promise<HealthLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const timeZone = profile.timezone || "UTC";
  const supabase = await createClient();

  // Read the user's authoritative local date from Postgres rpc('my_today') (never toISOString()).
  const { data: rpcToday, error: rpcTodayError } = await supabase.rpc("my_today");
  const today =
    !rpcTodayError && typeof rpcToday === "string"
      ? (parseCalendarDate(rpcToday) ?? getToday(timeZone))
      : getToday(timeZone);

  const selectedDate = parseCalendarDate(rawDate) ?? today;
  const rangeStart = addDays(selectedDate, -6) ?? selectedDate;
  const recentDays = eachDayInRange({ start: rangeStart, end: selectedDate });
  const errors: string[] = [];

  const [targetsRes, recentLogsRes, recentWorkoutsRes, habitsRes, goalsRes] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("water_target,steps_target,sleep_target")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("health_logs")
        .select(HEALTH_LOG_SELECT_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("local_date", rangeStart)
        .lte("local_date", selectedDate)
        .order("local_date", { ascending: true }),
      supabase
        .from("workouts")
        .select(WORKOUT_SELECT_COLUMNS)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("local_date", rangeStart)
        .lte("local_date", selectedDate)
        .order("created_at", { ascending: false }),
      supabase
        .from("habits")
        .select("id,name,category,schedule_type")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("goal_progress")
        .select("id,title,percentage")
        .eq("user_id", userId),
    ]);

  if (recentLogsRes.error) {
    errors.push(mapHealthDbError(recentLogsRes.error.message));
  }
  if (recentWorkoutsRes.error) {
    errors.push("Could not load workouts right now.");
  }

  const targets: HealthTargets = {
    water_target:
      targetsRes.data?.water_target && targetsRes.data.water_target > 0
        ? Number(targetsRes.data.water_target)
        : 8,
    steps_target:
      targetsRes.data?.steps_target && targetsRes.data.steps_target > 0
        ? Number(targetsRes.data.steps_target)
        : 8000,
    sleep_target:
      targetsRes.data?.sleep_target !== null &&
      targetsRes.data?.sleep_target !== undefined
        ? Number(targetsRes.data.sleep_target)
        : null,
  };

  const recentLogs = recentLogsRes.error
    ? []
    : ((recentLogsRes.data ?? []) as unknown[]).map(normalizeHealthLogRow);
  const recentWorkouts = recentWorkoutsRes.error
    ? []
    : (((recentWorkoutsRes.data ?? []) as unknown as WorkoutLog[]).map((w) => ({
        ...w,
        duration_minutes: Number(w.duration_minutes),
      })));

  const log = recentLogs.find((item) => item.local_date === selectedDate) ?? null;
  const workouts = recentWorkouts.filter((w) => w.local_date === selectedDate);
  const averages = calculateHealthAverages(recentLogs, recentWorkouts);

  const healthHabits: HealthLinkedHabit[] = (
    (habitsRes.data as unknown as HealthLinkedHabit[]) ?? []
  ).filter((h) => isHealthCategory(h.category));

  const goalsData = (goalsRes.data as unknown as Array<{ id: string; title: string; percentage: number | string }>) ?? [];
  const healthGoals: HealthLinkedGoal[] = goalsData
    .filter((g) => isHealthCategory(g.title))
    .slice(0, 5)
    .map((g) => ({
      id: g.id,
      title: g.title,
      category: null,
      percentage: Number(g.percentage),
    }));

  const latestWeight =
    log?.weight ??
    recentLogs
      .slice()
      .reverse()
      .find((entry) => typeof entry.weight === "number" && entry.weight > 0)?.weight ??
    null;

  const customColours =
    profile.custom_colours &&
    typeof profile.custom_colours === "object" &&
    !Array.isArray(profile.custom_colours)
      ? (profile.custom_colours as Record<string, unknown>)
      : {};
  const bodyStats = parseStoredBodyStats(
    customColours.nutrition_body_stats,
    latestWeight,
  );

  return {
    ok: true,
    data: {
      today,
      selectedDate,
      targets,
      log,
      workouts,
      recentWorkouts,
      recentLogs,
      recentDays,
      averages,
      healthHabits,
      healthGoals,
      bodyStats,
      errors,
    },
  };
}
