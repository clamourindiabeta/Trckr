"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/data/supabase/server";
import {
  mapProfileDbError,
  validateDisplayName,
  validateTheme,
  validateTimezone,
  validateWeekStart,
  validateWordOfYear,
} from "@/lib/validations/onboarding";
import {
  validateProfileSettings,
  type ProfileSettingsErrors,
  type ProfileSettingsInput,
} from "@/lib/validations/settings";
import {
  isColourPaletteId,
  isUiSceneMode,
  normalizeClimberStyle,
  toDbSceneMode,
} from "@/lib/utils/theme";
import { normalizeVoiceSettings, type AuraVoiceSettings } from "@/lib/voice-settings";
import type { NotificationPreferences, ProfileCustomColours } from "@/types/profile";

export type ActionResult<TFieldErrors = Record<string, string>> =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: TFieldErrors };

export async function saveOnboardingDraftAction(input: {
  display_name?: string;
  timezone?: string;
  week_start?: number;
  word_of_year?: string;
  theme?: string;
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const updates: Record<string, unknown> = {};

  if (input.display_name !== undefined) {
    const err = validateDisplayName(input.display_name);
    if (err) return { ok: false, error: err };
    updates.display_name = input.display_name.trim();
  }

  if (input.timezone !== undefined) {
    const err = validateTimezone(input.timezone);
    if (err) return { ok: false, error: err };
    updates.timezone = input.timezone.trim();
  }

  if (input.week_start !== undefined) {
    const err = validateWeekStart(input.week_start);
    if (err) return { ok: false, error: err };
    updates.week_start = input.week_start;
  }

  if (input.word_of_year !== undefined) {
    const err = validateWordOfYear(input.word_of_year);
    if (err) return { ok: false, error: err };
    updates.word_of_year = input.word_of_year.trim() || null;
  }

  if (input.theme !== undefined) {
    if (!validateTheme(input.theme)) {
      return { ok: false, error: "Choose Light, Dark, or System." };
    }
    updates.theme = input.theme;
  }

  if (Object.keys(updates).length === 0) {
    return { ok: true };
  }

  const { error } = await supabase
    .from("profiles")
    .update(updates)
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapProfileDbError(error.message) };
  }

  revalidatePath("/onboarding");
  revalidatePath("/settings");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function completeOnboardingAction(input: {
  display_name: string;
  timezone: string;
  week_start: number;
  word_of_year: string;
  theme: string;
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const nameError = validateDisplayName(input.display_name);
  if (nameError) return { ok: false, error: nameError };

  const tzError = validateTimezone(input.timezone);
  if (tzError) return { ok: false, error: tzError };

  const weekError = validateWeekStart(input.week_start);
  if (weekError) return { ok: false, error: weekError };

  const wordError = validateWordOfYear(input.word_of_year);
  if (wordError) return { ok: false, error: wordError };

  if (!validateTheme(input.theme)) {
    return { ok: false, error: "Choose Light, Dark, or System." };
  }

  // Only UPDATE the trigger-created profile row; set onboarded_at once all fields pass.
  const { data, error } = await supabase
    .from("profiles")
    .update({
      display_name: input.display_name.trim(),
      timezone: input.timezone.trim(),
      week_start: input.week_start,
      word_of_year: input.word_of_year.trim() || null,
      theme: input.theme,
      onboarded_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .select("user_id")
    .maybeSingle();

  if (error) {
    return { ok: false, error: mapProfileDbError(error.message) };
  }

  if (!data) {
    return {
      ok: false,
      error: "Profile record was not found. Please contact support or sign in again.",
    };
  }

  revalidatePath("/onboarding");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateProfileSettingsAction(
  input: ProfileSettingsInput,
): Promise<ActionResult<ProfileSettingsErrors>> {
  const fieldErrors = validateProfileSettings(input);
  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Preserve existing notification_preferences and custom_colours keys while updating new appearance settings.
  const { data: existing } = await supabase
    .from("profiles")
    .select("notification_preferences,custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const currentPrefs = (
    existing?.notification_preferences &&
    typeof existing.notification_preferences === "object"
      ? existing.notification_preferences
      : {}
  ) as NotificationPreferences;

  const currentCustomColours = (
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? existing.custom_colours
      : {}
  ) as ProfileCustomColours;

  const uiScene = isUiSceneMode(input.scene) ? input.scene : "auto";
  const dbScene = toDbSceneMode(uiScene);

  const updatedCustomColours: ProfileCustomColours = {
    ...currentCustomColours,
    scene_override: uiScene,
    ...(input.palette && isColourPaletteId(input.palette)
      ? { palette: input.palette }
      : {}),
    ...(input.climber_style !== undefined
      ? { climber_style: normalizeClimberStyle(input.climber_style) }
      : {}),
    ...(input.date_of_birth !== undefined
      ? {
          date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(input.date_of_birth.trim())
            ? input.date_of_birth.trim()
            : null,
        }
      : {}),
    ...(input.celebration_popups !== undefined
      ? { celebration_popups: Boolean(input.celebration_popups) }
      : {}),
  };

  const safeMotivationFreq: 2 | 3 =
    input.motivation_frequency === 2
      ? 2
      : input.motivation_frequency === 3
        ? 3
        : currentPrefs.motivation_frequency === 2
          ? 2
          : 3;

  const safeMotivationTimes = Array.isArray(input.motivation_times)
    ? input.motivation_times
        .map((t) => (typeof t === "string" ? t.trim().slice(0, 5) : ""))
        .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
        .slice(0, safeMotivationFreq)
    : undefined;

  const updatedPrefs: NotificationPreferences = {
    ...currentPrefs,
    push:
      input.push_enabled !== undefined
        ? input.push_enabled
        : currentPrefs.push ?? false,
    habit_reminders:
      input.habit_reminders !== undefined
        ? input.habit_reminders
        : currentPrefs.habit_reminders ?? true,
    task_reminders:
      input.task_reminders !== undefined
        ? input.task_reminders
        : currentPrefs.task_reminders ?? true,
    tracking_reminders:
      input.tracking_reminders !== undefined
        ? input.tracking_reminders
        : currentPrefs.tracking_reminders ?? true,
    stopped_task_alerts:
      input.stopped_task_alerts !== undefined
        ? input.stopped_task_alerts
        : currentPrefs.stopped_task_alerts ?? true,
    motivation_enabled:
      input.motivation_enabled !== undefined
        ? input.motivation_enabled
        : currentPrefs.motivation_enabled ?? true,
    motivation_frequency: safeMotivationFreq,
    ...(safeMotivationTimes && safeMotivationTimes.length > 0
      ? { motivation_times: safeMotivationTimes }
      : {}),
    detailed_preview: input.detailed_preview,
  };

  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: input.display_name.trim(),
      word_of_year: input.word_of_year.trim() || null,
      annual_theme: input.annual_theme.trim() || null,
      theme: input.theme,
      custom_colours: updatedCustomColours,
      reduced_motion: input.reduced_motion,
      scene: dbScene,
      timezone: input.timezone.trim(),
      week_start: input.week_start,
      date_format: input.date_format,
      default_priority: input.default_priority,
      default_calendar_view: input.default_calendar_view,
      notification_preferences: updatedPrefs,
      quiet_start: input.quiet_start.trim() || null,
      quiet_end: input.quiet_end.trim() || null,
    })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapProfileDbError(error.message) };
  }

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  revalidatePath("/", "layout");
  return { ok: true };
}

export interface UnifiedSettingsExtrasInput {
  bodyStats: import("@/lib/health/nutrition-planner").BodyStatsProfile;
  contentTopics: string[];
  autoLockMinutes: number;
  faceLockDefault: boolean;
}

/**
 * Saves Body Stats, Content Niche Topics, and Folder Lock defaults inside
 * `profiles.custom_colours` while preserving all existing keys (especially
 * server-only `resource_folder_locks` hashes and `finance_budgets`).
 */
export async function saveSettingsExtrasAction(
  input: UnifiedSettingsExtrasInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { parseStoredBodyStats } = await import("@/lib/health/nutrition-planner");
  const { sanitizeContentTopics } = await import("@/lib/content/recommendations");

  const safeBodyStats = parseStoredBodyStats(input.bodyStats, input.bodyStats.weightKg);
  const safeTopics = sanitizeContentTopics(input.contentTopics);
  const safeAutoLock = [5, 10, 15, 30].includes(input.autoLockMinutes)
    ? input.autoLockMinutes
    : 10;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Your session expired. Please sign in again." };

  const { data: existing, error: readErr } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  if (readErr) return { ok: false, error: "Could not load your preferences." };

  const baseColours =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const { error } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...baseColours,
        nutrition_body_stats: safeBodyStats,
        content_topics: safeTopics,
        privacy_settings: {
          autoLockMinutes: safeAutoLock,
          faceLockDefault: Boolean(input.faceLockDefault),
        },
      },
    })
    .eq("user_id", user.id);

  if (error) return { ok: false, error: "Could not save your preferences." };

  revalidatePath("/settings");
  revalidatePath("/health");
  revalidatePath("/content");
  revalidatePath("/resources");
  return { ok: true };
}

export async function exportPlannerBackupAction(): Promise<
  { ok: true; json: string } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in again." };

  const { data, error } = await supabase.rpc("export_my_data");
  if (error || !data) {
    return { ok: false, error: "Could not export backup right now." };
  }
  return { ok: true, json: JSON.stringify(data, null, 2) };
}

const AVATAR_PATH_PATTERN = /^([0-9a-f-]+)\/avatar-[0-9a-f-]+\.(jpg|jpeg|png|webp)$/i;

export async function updateAvatarPathAction(
  avatarPath: string | null,
): Promise<{ ok: true; avatarUrl: string | null } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  let nextPath: string | null = null;
  if (avatarPath !== null) {
    const clean = avatarPath.trim();
    const match = AVATAR_PATH_PATTERN.exec(clean);
    if (!clean || clean.includes("..") || !match || match[1] !== user.id) {
      return { ok: false, error: "Invalid profile photo path." };
    }
    nextPath = clean;
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("avatar_path")
    .eq("user_id", user.id)
    .maybeSingle();

  const previousPath =
    typeof existing?.avatar_path === "string" ? existing.avatar_path.trim() : null;

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_path: nextPath })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapProfileDbError(error.message) };
  }

  // Clean up previous avatar object inside the user's own planner folder.
  if (
    previousPath &&
    previousPath !== nextPath &&
    previousPath.startsWith(`${user.id}/`)
  ) {
    await supabase.storage.from("planner").remove([previousPath]).catch(() => {});
  }

  let avatarUrl: string | null = null;
  if (nextPath) {
    const { data: signed } = await supabase.storage
      .from("planner")
      .createSignedUrl(nextPath, 60 * 60);
    avatarUrl = signed?.signedUrl ?? null;
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings");
  revalidatePath("/dashboard");
  return { ok: true, avatarUrl };
}

export async function saveVoiceSettingsAction(
  input: Partial<AuraVoiceSettings>,
): Promise<{ ok: true; settings: AuraVoiceSettings } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const currentColours =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const existingVoice =
    currentColours.voice_settings &&
    typeof currentColours.voice_settings === "object" &&
    !Array.isArray(currentColours.voice_settings)
      ? (currentColours.voice_settings as Record<string, unknown>)
      : {};

  const normalized = normalizeVoiceSettings({
    ...existingVoice,
    ...input,
  });

  const { error } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...currentColours,
        voice_settings: normalized,
      },
    })
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapProfileDbError(error.message) };
  }

  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return { ok: true, settings: normalized };
}
