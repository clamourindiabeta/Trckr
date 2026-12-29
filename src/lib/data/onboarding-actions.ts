"use server";

import { revalidatePath } from "next/cache";
import type { ColourPaletteId, StrictThemeMode } from "@/config/tokens";
import { createClient } from "@/lib/data/supabase/server";
import {
  DEFAULT_BODY_STATS,
  parseStoredBodyStats,
  type DietPreference,
  type NutritionGoalMode,
} from "@/lib/health/nutrition-planner";
import {
  selectStarterItems,
  type FocusAreaId,
} from "@/lib/onboarding/starters";
import { isColourPaletteId } from "@/lib/utils/theme";
import {
  mapProfileDbError,
  validateDisplayName,
  validateTheme,
  validateWordOfYear,
} from "@/lib/validations/onboarding";

export interface CompleteFiveStepOnboardingInput {
  display_name: string;
  word_of_year: string;
  timezone: string;
  theme: StrictThemeMode;
  palette: ColourPaletteId;
  focus_areas: FocusAreaId[];
  skip_health: boolean;
  health?: {
    weightKg: string;
    heightCm: string;
    goal: NutritionGoalMode;
    diet: DietPreference;
    avoidedFoods: string[];
  };
  weather_sync_enabled: boolean;
  reminders_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
}

export async function completeFiveStepOnboardingAction(
  input: CompleteFiveStepOnboardingInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const nameErr = validateDisplayName(input.display_name);
  if (nameErr) return { ok: false, error: nameErr };

  const wordErr = validateWordOfYear(input.word_of_year);
  if (wordErr) return { ok: false, error: wordErr };

  if (!validateTheme(input.theme)) {
    return { ok: false, error: "Choose Light or Dark theme." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Merge safely with existing custom_colours so server-only keys (e.g. resource_folder_locks) stay intact.
  const { data: existingProfile, error: readError } = await supabase
    .from("profiles")
    .select("custom_colours,notification_preferences")
    .eq("user_id", user.id)
    .maybeSingle();

  if (readError) {
    console.error("[onboarding] failed to read existing profile", readError);
    return { ok: false, error: mapProfileDbError(readError.message) };
  }

  const baseColours =
    existingProfile?.custom_colours &&
    typeof existingProfile.custom_colours === "object" &&
    !Array.isArray(existingProfile.custom_colours)
      ? (existingProfile.custom_colours as Record<string, unknown>)
      : {};

  const baseNotif =
    existingProfile?.notification_preferences &&
    typeof existingProfile.notification_preferences === "object" &&
    !Array.isArray(existingProfile.notification_preferences)
      ? (existingProfile.notification_preferences as Record<string, unknown>)
      : {};

  const nextColours: Record<string, unknown> = {
    ...baseColours,
    palette: isColourPaletteId(input.palette) ? input.palette : "sage",
    weather_sync_enabled: Boolean(input.weather_sync_enabled),
  };

  let weightToLog: number | null = null;
  if (!input.skip_health && input.health) {
    const parsedWeight = Number(input.health.weightKg);
    const parsedHeight = Number(input.health.heightCm);
    const hasWeight = Number.isFinite(parsedWeight) && parsedWeight >= 25 && parsedWeight <= 300;
    const hasHeight = Number.isFinite(parsedHeight) && parsedHeight >= 100 && parsedHeight <= 250;

    if (hasWeight || hasHeight) {
      const normalizedStats = parseStoredBodyStats(
        {
          ...DEFAULT_BODY_STATS,
          ...(hasWeight ? { weightKg: parsedWeight } : {}),
          ...(hasHeight ? { heightCm: parsedHeight } : {}),
          goal: input.health.goal,
          diet: input.health.diet,
          avoidedFoods: input.health.avoidedFoods.slice(0, 12),
        },
        hasWeight ? parsedWeight : DEFAULT_BODY_STATS.weightKg,
      );
      nextColours.nutrition_body_stats = normalizedStats;
      if (hasWeight) weightToLog = parsedWeight;
    }
  }

  const quietStart = input.reminders_enabled && input.quiet_start ? input.quiet_start : null;
  const quietEnd = input.reminders_enabled && input.quiet_end ? input.quiet_end : null;

  const { data: updatedProfile, error: updateError } = await supabase
    .from("profiles")
    .update({
      display_name: input.display_name.trim(),
      word_of_year: input.word_of_year.trim() || null,
      timezone: input.timezone.trim() || "UTC",
      theme: input.theme,
      custom_colours: nextColours,
      quiet_start: quietStart,
      quiet_end: quietEnd,
      notification_preferences: {
        ...baseNotif,
        push: Boolean(input.reminders_enabled),
        habit_reminders: Boolean(input.reminders_enabled),
        task_reminders: Boolean(input.reminders_enabled),
      },
      onboarded_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .select("user_id")
    .maybeSingle();

  if (updateError) {
    console.error("[onboarding] failed to complete profile update", {
      code: updateError.code,
      message: updateError.message,
      details: updateError.details,
      hint: updateError.hint,
    });
    return { ok: false, error: mapProfileDbError(updateError.message) };
  }

  if (!updatedProfile) {
    return {
      ok: false,
      error: "Profile record was not found. Please sign in again.",
    };
  }

  // Fetch user's local date once via RPC (never toISOString()).
  const { data: todayData } = await supabase.rpc("my_today");
  const todayStr = typeof todayData === "string" && /^\d{4}-\d{2}-\d{2}$/.test(todayData)
    ? todayData
    : null;

  // Optional initial weight entry in health_logs.
  if (weightToLog !== null && todayStr) {
    const { error: weightErr } = await supabase
      .from("health_logs")
      .upsert(
        {
          user_id: user.id,
          local_date: todayStr,
          weight: weightToLog,
        },
        { onConflict: "user_id,local_date" },
      );
    if (weightErr) {
      console.error("[onboarding] initial health_logs weight failed", weightErr);
    }
  }

  // Idempotent starter goal & habit seeding so /goals and /year-garden start alive.
  if (input.focus_areas.length > 0 && todayStr) {
    const starters = selectStarterItems(input.focus_areas);

    const [existingHabitsRes, existingGoalsRes] = await Promise.all([
      supabase
        .from("habits")
        .select("name")
        .eq("user_id", user.id)
        .is("deleted_at", null),
      supabase
        .from("goals")
        .select("title")
        .eq("user_id", user.id)
        .is("deleted_at", null),
    ]);

    const habitNames = new Set(
      ((existingHabitsRes.data as unknown as Array<{ name: string }>) ?? []).map((r) =>
        r.name.trim().toLowerCase(),
      ),
    );
    const goalTitles = new Set(
      ((existingGoalsRes.data as unknown as Array<{ title: string }>) ?? []).map((r) =>
        r.title.trim().toLowerCase(),
      ),
    );

    const habitsToInsert = starters.habits
      .filter((h) => !habitNames.has(h.name.toLowerCase()))
      .map((h) => ({
        user_id: user.id,
        name: h.name,
        category: h.category,
        description: h.description,
        duration_minutes: h.durationMinutes,
        start_date: todayStr,
        schedule_type: "daily",
        priority: "normal",
        status: "active",
      }));

    if (habitsToInsert.length > 0) {
      const { error: habitErr } = await supabase.from("habits").insert(habitsToInsert);
      if (habitErr) {
        console.error("[onboarding] starter habits insert failed", habitErr);
      }
    }

    const goalsToInsert = starters.goals
      .filter((g) => !goalTitles.has(g.title.toLowerCase()))
      .map((g) => ({
        user_id: user.id,
        title: g.title,
        category: g.category,
        description: g.description,
        start_date: todayStr,
        target_value: g.targetValue,
        current_value: 0,
        unit: g.unit,
        priority: "normal",
        status: "active",
      }));

    if (goalsToInsert.length > 0) {
      const { error: goalErr } = await supabase.from("goals").insert(goalsToInsert);
      if (goalErr) {
        console.error("[onboarding] starter goals insert failed", goalErr);
      }
    }
  }

  revalidatePath("/onboarding");
  revalidatePath("/dashboard");
  revalidatePath("/goals");
  revalidatePath("/habits");
  revalidatePath("/health");
  revalidatePath("/year-garden");
  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return { ok: true };
}
