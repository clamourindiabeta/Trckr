"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { TimezonePicker } from "@/components/onboarding/timezone-picker";
import { AvatarUploader } from "@/components/settings/avatar-uploader";
import { Input } from "@/components/ui/input";

const NotificationPreferencesPanel = dynamic(
  () =>
    import("@/components/settings/notification-preferences-panel").then(
      (m) => m.NotificationPreferencesPanel,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 animate-pulse rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)]" />
    ),
  },
);

const VoiceWakeWordCard = dynamic(
  () =>
    import("@/components/settings/voice-wake-word-card").then(
      (m) => m.VoiceWakeWordCard,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-56 animate-pulse rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)]" />
    ),
  },
);
import { Select } from "@/components/ui/select";
import { TiltCard3D } from "@/components/ui/tilt-card-3d";
import { ToastViewport } from "@/components/ui/toast";
import {
  COLOUR_PALETTES,
  PRIORITY_ORDER,
  PRIORITY_META,
  UI_SCENE_MODES,
  type ClimberStyle,
  type ColourPaletteId,
  type PriorityLevel,
  type UiSceneMode,
} from "@/config/tokens";
import {
  BUDDY_COLOR_PRESETS,
  useBuddyColor,
} from "@/hooks/use-buddy-color";
import { useBuddyName } from "@/hooks/use-buddy-name";
import { useToast } from "@/hooks/use-toast";
import { signOutAction } from "@/lib/data/auth-actions";
import {
  exportPlannerBackupAction,
  saveSettingsExtrasAction,
  updateProfileSettingsAction,
} from "@/lib/data/profile-actions";
import {
  calculateNutritionTargets,
  type ActivityLevel,
  type BiologicalSex,
  type BodyStatsProfile,
  type DietPreference,
  type NutritionGoalMode,
} from "@/lib/health/nutrition-planner";
import { normalizeNotificationPreferences } from "@/lib/notifications";
import { isPlatformBiometricAvailable } from "@/lib/resources/webauthn-client";
import {
  checkLocationPermission,
  isNativeLocationPlatform,
  requestLocationPermission,
  type LocationPermissionStatus,
} from "@/lib/year-garden/geolocation";
import {
  checkMicrophonePermission,
  isNativeMicPlatform,
  readAuraLiveEnabled,
  readWakePhraseEnabled,
  requestMicrophonePermission,
  setAuraLiveEnabled,
  setWakePhraseEnabled,
  subscribeMicrophonePermission,
  type MicrophonePermissionStatus,
} from "@/lib/microphone";
import { cn } from "@/lib/utils/cn";
import {
  applyPaletteToDocument,
  applyReducedMotionToDocument,
  applyThemeToDocument,
  normalizeClimberStyle,
  normalizeColourPalette,
  normalizeUiSceneMode,
} from "@/lib/utils/theme";
import { WEEK_START_OPTIONS } from "@/lib/validations/onboarding";
import {
  CALENDAR_VIEW_OPTIONS,
  DATE_FORMAT_OPTIONS,
  type ProfileSettingsErrors,
} from "@/lib/validations/settings";
import type { UserProfile } from "@/types/profile";
import type { AuraVoiceSettings } from "@/lib/voice-settings";

export interface SettingsClientProps {
  profile: UserProfile;
  email: string | null;
  initialAvatarUrl: string | null;
  vapidPublicKey: string | null;
  initialBodyStats: BodyStatsProfile;
  initialContentTopics: string[];
  lockedFolderCount: number;
  initialAutoLockMinutes: number;
  initialFaceLockDefault: boolean;
  initialVoiceSettings: AuraVoiceSettings;
}

type SectionId =
  | "profile"
  | "appearance"
  | "notifications"
  | "privacy"
  | "content-ai"
  | "data";

const NAV_ITEMS: ReadonlyArray<{ id: SectionId; label: string }> = [
  { id: "profile", label: "Profile & Body" },
  { id: "appearance", label: "Appearance & Theme" },
  { id: "notifications", label: "Notifications" },
  { id: "privacy", label: "Privacy & Folder Locks" },
  { id: "content-ai", label: "AI & Content Preferences" },
  { id: "data", label: "Data & Backup" },
];

const FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-divider/70 bg-paper px-3.5 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15";

const SCENE_LABELS: Readonly<Record<UiSceneMode, string>> = {
  auto: "Auto (time of day)",
  morning: "Morning",
  dawn: "Dawn",
  afternoon: "Afternoon",
  evening: "Evening",
  night: "Night",
};

function NavIcon({ id }: { id: SectionId }) {
  switch (id) {
    case "profile":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
          <circle cx="10" cy="6.8" r="3" />
          <path d="M4.2 16.2a5.8 5.8 0 0 1 11.6 0" />
        </svg>
      );
    case "appearance":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
          <circle cx="10" cy="10" r="6.8" />
          <circle cx="7.4" cy="8.2" r="1" fill="currentColor" stroke="none" />
          <circle cx="11.8" cy="7.4" r="1" fill="currentColor" stroke="none" />
          <circle cx="13.2" cy="11.2" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "notifications":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
          <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5c0 4.2-1.8 5.5-1.8 5.5h12.6s-1.8-1.3-1.8-5.5A4.5 4.5 0 0 0 10 3Z" />
          <path d="M8.5 16a1.7 1.7 0 0 0 3 0" />
        </svg>
      );
    case "privacy":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
          <rect x="4" y="9" width="12" height="8" rx="2" />
          <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
        </svg>
      );
    case "content-ai":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" className="h-4 w-4 shrink-0">
          <path d="M10 2.5l1.6 4.6L16.2 8.7l-4.6 1.6L10 14.9l-1.6-4.6L3.8 8.7l4.6-1.6L10 2.5Z" />
        </svg>
      );
    case "data":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
          <ellipse cx="10" cy="5.5" rx="6" ry="2.4" />
          <path d="M4 5.5v9c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4v-9" />
          <path d="M4 10c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4" />
        </svg>
      );
  }
}

function getInitials(name: string, email: string | null): string {
  const source = name.trim() || email?.split("@")[0] || "TR";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function formatTimeInput(value: string | null): string {
  if (!value) return "";
  return value.slice(0, 5);
}

export function SettingsClient({
  profile,
  email,
  initialAvatarUrl,
  vapidPublicKey,
  initialBodyStats,
  initialContentTopics,
  lockedFolderCount,
  initialAutoLockMinutes,
  initialFaceLockDefault,
  initialVoiceSettings,
}: SettingsClientProps) {
  const { toasts, show, dismiss } = useToast();
  const { buddyName, setBuddyName } = useBuddyName();
  const { buddyColor, colorPreset, setBuddyColor } = useBuddyColor();
  const [activeSection, setActiveSection] = useState<SectionId>("profile");
  const [editingProfile, setEditingProfile] = useState(false);
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);

  // Core profile state
  const [displayName, setDisplayName] = useState(profile.display_name ?? "");
  const [wordOfYear, setWordOfYear] = useState(profile.word_of_year ?? "");
  const [annualTheme, setAnnualTheme] = useState(profile.annual_theme ?? "");
  const [dateOfBirth, setDateOfBirth] = useState(
    typeof profile.custom_colours?.date_of_birth === "string"
      ? profile.custom_colours.date_of_birth
      : "",
  );
  const [celebrationPopups, setCelebrationPopups] = useState(
    profile.custom_colours?.celebration_popups !== false,
  );
  const [theme] = useState<"light">("light");
  const [palette, setPalette] = useState<ColourPaletteId>(() =>
    normalizeColourPalette(profile.custom_colours?.palette, profile.theme),
  );
  const [reducedMotion, setReducedMotion] = useState(profile.reduced_motion);
  const [scene, setScene] = useState<UiSceneMode>(() =>
    normalizeUiSceneMode(profile.custom_colours?.scene_override, profile.scene),
  );
  const [climberStyle] = useState<ClimberStyle>(() =>
    normalizeClimberStyle(profile.custom_colours?.climber_style),
  );
  const [timezone, setTimezone] = useState(profile.timezone);
  const [weekStart, setWeekStart] = useState(profile.week_start);
  const [dateFormat, setDateFormat] = useState(profile.date_format);
  const [defaultPriority, setDefaultPriority] = useState<PriorityLevel>(
    profile.default_priority,
  );
  const [defaultCalendarView, setDefaultCalendarView] = useState(
    profile.default_calendar_view,
  );

  // Notifications state
  const initialPrefs = normalizeNotificationPreferences(
    profile.notification_preferences,
  );
  const [pushEnabled, setPushEnabled] = useState(initialPrefs.push);
  const [habitReminders, setHabitReminders] = useState(initialPrefs.habit_reminders);
  const [taskReminders, setTaskReminders] = useState(initialPrefs.task_reminders);
  const [trackingReminders, setTrackingReminders] = useState(
    initialPrefs.tracking_reminders,
  );
  const [stoppedTaskAlerts, setStoppedTaskAlerts] = useState(
    initialPrefs.stopped_task_alerts,
  );
  const [motivationEnabled, setMotivationEnabled] = useState(
    initialPrefs.motivation_enabled,
  );
  const [motivationFrequency, setMotivationFrequency] = useState<2 | 3>(
    initialPrefs.motivation_frequency,
  );
  const [motivationTimes, setMotivationTimes] = useState<string[]>(
    initialPrefs.motivation_times,
  );
  const [detailedPreview, setDetailedPreview] = useState(initialPrefs.detailed_preview);
  const [quietStart, setQuietStart] = useState(formatTimeInput(profile.quiet_start));
  const [quietEnd, setQuietEnd] = useState(formatTimeInput(profile.quiet_end));

  // Cross-page extras state
  const [bodyStats, setBodyStats] = useState<BodyStatsProfile>(initialBodyStats);
  const [avoidInput, setAvoidInput] = useState("");
  const [contentTopics, setContentTopics] = useState<string[]>(initialContentTopics);
  const [topicInput, setTopicInput] = useState("");
  const [autoLockMinutes, setAutoLockMinutes] = useState(initialAutoLockMinutes);
  const [faceLockDefault, setFaceLockDefault] = useState(initialFaceLockDefault);

  const [fieldErrors, setFieldErrors] = useState<ProfileSettingsErrors>({});
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Snapshot string for clean dirty-state tracking (disables "Save changes" until modified)
  const buildSnapshot = () =>
    JSON.stringify({
      displayName,
      wordOfYear,
      annualTheme,
      dateOfBirth,
      celebrationPopups,
      theme,
      palette,
      reducedMotion,
      scene,
      timezone,
      weekStart,
      dateFormat,
      defaultPriority,
      defaultCalendarView,
      pushEnabled,
      habitReminders,
      taskReminders,
      trackingReminders,
      stoppedTaskAlerts,
      motivationEnabled,
      motivationFrequency,
      motivationTimes,
      detailedPreview,
      quietStart,
      quietEnd,
      bodyStats,
      contentTopics,
      autoLockMinutes,
      faceLockDefault,
    });

  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => buildSnapshot());
  const isDirty = buildSnapshot() !== savedSnapshot;

  const [locationStatus, setLocationStatus] = useState<LocationPermissionStatus>("prompt");
  const [checkingLocation, setCheckingLocation] = useState(false);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [micStatus, setMicStatus] = useState<MicrophonePermissionStatus>("prompt");
  const [requestingMic, setRequestingMic] = useState(false);
  const [micBlockedAfterAttempt, setMicBlockedAfterAttempt] = useState(false);
  const [liveVoiceEnabled, setLiveVoiceEnabled] = useState(true);
  const [wakePhraseEnabled, setWakePhraseEnabledState] = useState(false);

  useEffect(() => {
    let active = true;
    void isPlatformBiometricAvailable().then((avail) => {
      if (active) setBioAvailable(avail);
    });
    const initTimer = window.setTimeout(() => {
      if (active) {
        setLiveVoiceEnabled(readAuraLiveEnabled());
        setWakePhraseEnabledState(readWakePhraseEnabled());
      }
    }, 0);
    const syncPerm = () => {
      void checkLocationPermission().then((status) => {
        if (active) setLocationStatus(status);
      });
      void checkMicrophonePermission().then((status) => {
        if (active) setMicStatus(status);
      });
    };
    syncPerm();
    const unsubMic = subscribeMicrophonePermission((status) => {
      if (active) {
        setMicStatus(status);
        if (status === "granted") setMicBlockedAfterAttempt(false);
      }
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") syncPerm();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearTimeout(initTimer);
      unsubMic();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const handleAllowMicrophone = async () => {
    if (requestingMic) return;
    setRequestingMic(true);
    try {
      // Trigger getUserMedia directly inside the user click handler.
      const next = await requestMicrophonePermission();
      setMicStatus(next);
      if (next === "granted") {
        setMicBlockedAfterAttempt(false);
        show({ message: "Microphone access allowed for Aura Live.", tone: "success" });
      } else if (next === "insecure") {
        show({ message: "Microphone requires HTTPS or localhost.", tone: "error" });
      } else if (next === "denied") {
        setMicBlockedAfterAttempt(true);
        show({
          message: isNativeMicPlatform()
            ? "Enable Microphone in Phone Settings → Apps → Aura → Permissions → Microphone."
            : "Click the lock/tune icon next to the URL → Microphone → Allow.",
          tone: "neutral",
        });
      }
    } finally {
      setRequestingMic(false);
    }
  };

  const handleToggleLiveVoice = () => {
    const next = !liveVoiceEnabled;
    setLiveVoiceEnabled(next);
    setAuraLiveEnabled(next);
    show({
      message: next ? "Aura Live Voice enabled." : "Aura Live Voice turned off.",
      tone: "neutral",
    });
  };

  const handleToggleWakePhrase = () => {
    const next = !wakePhraseEnabled;
    setWakePhraseEnabledState(next);
    setWakePhraseEnabled(next);
    show({
      message: next
        ? 'Hands-free wake phrase on ("Hey Aura" / "I feel the aura").'
        : "Hands-free wake phrase turned off.",
      tone: "neutral",
    });
  };

  const handleRefreshLocation = async () => {
    if (checkingLocation) return;
    setCheckingLocation(true);
    try {
      const next = await checkLocationPermission();
      setLocationStatus(next);
      show({
        message:
          next === "granted"
            ? "Location access is allowed."
            : next === "denied"
              ? "Location access is currently not allowed."
              : "Location will ask when needed.",
        tone: next === "granted" ? "success" : "neutral",
      });
    } finally {
      setCheckingLocation(false);
    }
  };

  const handleAllowLocation = async () => {
    if (requestingLocation) return;
    setRequestingLocation(true);
    try {
      const next = await requestLocationPermission();
      setLocationStatus(next);
      if (next === "granted") {
        show({ message: "Location enabled for live weather.", tone: "success" });
      } else if (next === "denied") {
        show({
          message: isNativeLocationPlatform()
            ? "Enable Location in Phone Settings → Apps → Aura → Permissions → Location."
            : "Enable Location in your browser site settings.",
          tone: "error",
        });
      }
    } finally {
      setRequestingLocation(false);
    }
  };

  const healthPreview = useMemo(
    () => calculateNutritionTargets(bodyStats, 0),
    [bodyStats],
  );

  const scrollToSection = (id: SectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`settings-${id}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSaveAll = async (e?: FormEvent<HTMLFormElement>) => {
    e?.preventDefault();
    if (saving || !isDirty) return;
    setSaving(true);
    setFieldErrors({});

    try {
      const [profileRes, extrasRes] = await Promise.all([
        updateProfileSettingsAction({
          display_name: displayName,
          word_of_year: wordOfYear,
          annual_theme: annualTheme,
          theme,
          palette,
          reduced_motion: reducedMotion,
          scene,
          climber_style: climberStyle,
          date_of_birth: dateOfBirth,
          celebration_popups: celebrationPopups,
          timezone,
          week_start: weekStart,
          date_format: dateFormat,
          default_priority: defaultPriority,
          default_calendar_view: defaultCalendarView,
          push_enabled: pushEnabled,
          habit_reminders: habitReminders,
          task_reminders: taskReminders,
          tracking_reminders: trackingReminders,
          stopped_task_alerts: stoppedTaskAlerts,
          motivation_enabled: motivationEnabled,
          motivation_frequency: motivationFrequency,
          motivation_times: motivationTimes,
          detailed_preview: detailedPreview,
          quiet_start: quietStart,
          quiet_end: quietEnd,
        }),
        saveSettingsExtrasAction({
          bodyStats,
          contentTopics,
          autoLockMinutes,
          faceLockDefault,
        }),
      ]);

      if (!profileRes.ok) {
        if (profileRes.fieldErrors) setFieldErrors(profileRes.fieldErrors);
        show({ message: profileRes.error, tone: "error" });
        return;
      }
      if (!extrasRes.ok) {
        show({ message: extrasRes.error, tone: "error" });
        return;
      }

      applyThemeToDocument(theme);
      applyPaletteToDocument(palette);
      applyReducedMotionToDocument(reducedMotion);
      setSavedSnapshot(buildSnapshot());
      show({ message: "All settings saved.", tone: "success" });
    } catch {
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleAddAvoid = () => {
    const clean = avoidInput.trim().toLowerCase();
    if (!clean || clean.length > 32) return;
    if (bodyStats.avoidedFoods.includes(clean)) {
      setAvoidInput("");
      return;
    }
    setBodyStats((prev) => ({
      ...prev,
      avoidedFoods: [...prev.avoidedFoods, clean].slice(0, 20),
    }));
    setAvoidInput("");
  };

  const handleAddTopic = () => {
    const clean = topicInput.trim().replace(/^#/, "");
    if (!clean || clean.length > 32) return;
    if (contentTopics.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTopicInput("");
      return;
    }
    setContentTopics((prev) => [...prev, clean].slice(0, 8));
    setTopicInput("");
  };

  const handleExportData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportPlannerBackupAction();
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      const blob = new Blob([res.json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "aura-backup.json";
      a.click();
      URL.revokeObjectURL(url);
      show({ message: "Downloaded JSON backup.", tone: "success" });
    } finally {
      setExporting(false);
    }
  };

  return (
    <form onSubmit={handleSaveAll} noValidate className="flex flex-col gap-6 pb-12">
      {/* SPACIOUS TOP HEADER */}
      <header className="flex flex-col gap-4 pt-[max(0.25rem,env(safe-area-inset-top))] laptop:flex-row laptop:items-end laptop:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Preferences &amp; Account · 2027
          </p>
          <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-[40px]">
            Settings
          </h1>
          <p className="text-sm text-muted">
            Customize your workspace, health targets, privacy, and notifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void signOutAction()}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 text-xs font-semibold text-ink backdrop-blur-xl transition hover:border-danger/45 hover:text-danger cursor-pointer"
          >
            Sign out
          </button>
          <button
            type="submit"
            disabled={!isDirty || saving}
            className="inline-flex min-h-[44px] items-center rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
          >
            {saving ? "Saving…" : isDirty ? "Save changes" : "Saved"}
          </button>
        </div>
      </header>

      {/* TWO-COLUMN DASHBOARD LAYOUT */}
      <div className="flex flex-col gap-6 laptop:flex-row laptop:items-start">
        {/* LEFT COLUMN — Sub-Navigation (horizontal scroll on mobile, sticky card on laptop+) */}
        <aside className="laptop:sticky laptop:top-6 laptop:w-64 laptop:flex-shrink-0">
          <nav
            aria-label="Settings sections"
            className="flex gap-1.5 overflow-x-auto rounded-[20px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-2 shadow-[var(--shadow-1)] backdrop-blur-xl scrollbar-none laptop:flex-col laptop:p-4"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={cn(
                    "flex min-h-[44px] shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 text-xs font-semibold transition cursor-pointer",
                    active
                      ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                      : "text-muted hover:bg-paper/60 hover:text-ink",
                  )}
                >
                  <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                    <NavIcon id={item.id} />
                    <span>{item.label}</span>
                  </span>
                  {active ? (
                    <span className="hidden h-2 w-2 rounded-full bg-sage laptop:inline-block" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* RIGHT COLUMN — Settings Panel Cards */}
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {/* CARD 1: PERSONAL PROFILE */}
          <section
            id="settings-profile"
            className="scroll-mt-6 flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-heading text-xl font-medium text-ink">
                Personal Profile
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile((v) => !v)}
                  className="inline-flex min-h-[40px] items-center rounded-full border border-divider bg-paper px-3.5 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
                >
                  {editingProfile ? "Done editing" : "Edit profile"}
                </button>
                <Link
                  href="/forgot-password"
                  className="inline-flex min-h-[40px] items-center rounded-full border border-divider bg-paper px-3.5 text-xs font-semibold text-ink hover:border-sage/50"
                >
                  Change password
                </Link>
              </div>
            </div>

            <div className="flex flex-col gap-4 tablet:flex-row tablet:items-center tablet:justify-between">
              <div className="flex min-w-0 flex-col gap-1.5">
                <AvatarUploader
                  userId={profile.user_id}
                  initialAvatarUrl={initialAvatarUrl}
                  initialAvatarPath={profile.avatar_path}
                  initials={getInitials(displayName, email)}
                  displayName={displayName}
                  onNotify={({ message, tone }) => show({ message, tone })}
                />
                <div className="flex flex-wrap items-center gap-2 pl-20">
                  <p className="truncate text-xs text-muted">{email ?? "Signed in"}</p>
                  {wordOfYear ? (
                    <span className="inline-flex rounded-full bg-paper px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sage-deep">
                      Word of year: {wordOfYear}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="w-full tablet:w-64">
                <TimezonePicker
                  id="settings-timezone"
                  value={timezone}
                  onChange={setTimezone}
                  error={fieldErrors.timezone}
                />
              </div>
            </div>

            {editingProfile ? (
              <div className="grid grid-cols-1 gap-4 border-t border-divider/60 pt-4 tablet:grid-cols-2">
                <Input
                  id="settings-display-name"
                  label="Display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  error={fieldErrors.display_name}
                />
                <Input
                  id="settings-word"
                  label="Word of the year"
                  value={wordOfYear}
                  onChange={(e) => setWordOfYear(e.target.value)}
                  error={fieldErrors.word_of_year}
                />
                <Input
                  id="settings-annual-theme"
                  label="Annual theme"
                  value={annualTheme}
                  onChange={(e) => setAnnualTheme(e.target.value)}
                  error={fieldErrors.annual_theme}
                />
                <Input
                  id="settings-dob"
                  type="date"
                  label="Birthday (for celebration popups)"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                />
                <Select
                  id="settings-week-start"
                  label="Week starts on"
                  value={String(weekStart)}
                  onChange={(e) => setWeekStart(Number(e.target.value))}
                  options={WEEK_START_OPTIONS.map((w) => ({
                    value: String(w.value),
                    label: w.label,
                  }))}
                />
                <Select
                  id="settings-date-format"
                  label="Date format"
                  value={dateFormat}
                  onChange={(e) => setDateFormat(e.target.value)}
                  options={DATE_FORMAT_OPTIONS.map((d) => ({
                    value: d.value,
                    label: d.label,
                  }))}
                />
                <Select
                  id="settings-priority"
                  label="Default priority"
                  value={defaultPriority}
                  onChange={(e) => setDefaultPriority(e.target.value as PriorityLevel)}
                  options={PRIORITY_ORDER.map((p) => ({
                    value: p,
                    label: PRIORITY_META[p].label,
                  }))}
                />
                <Select
                  id="settings-cal-view"
                  label="Default calendar view"
                  value={defaultCalendarView}
                  onChange={(e) => setDefaultCalendarView(e.target.value)}
                  options={CALENDAR_VIEW_OPTIONS.map((c) => ({
                    value: c.value,
                    label: c.label,
                  }))}
                />
                <label className="flex items-center gap-2.5 text-xs font-medium text-ink tablet:col-span-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={celebrationPopups}
                    onChange={(e) => setCelebrationPopups(e.target.checked)}
                    className="h-4 w-4 accent-sage-deep"
                  />
                  <span>Show festival, birthday, and milestone celebration popups</span>
                </label>
              </div>
            ) : null}
          </section>

          {/* CARD 2: BODY STATS & HEALTH BASELINE */}
          <section className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-xl font-medium text-ink">
                  Body Stats &amp; Health Baseline
                </h2>
                <p className="text-xs text-muted">
                  Feeds directly into your daily targets on /health.
                </p>
              </div>
              <span className="rounded-full bg-sage-soft px-3 py-1 tabular-nums text-[11px] font-semibold text-sage-deep">
                {healthPreview.kcal} kcal · {healthPreview.protein_g}g P / day
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 tablet:grid-cols-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="st-weight" className="text-[11px] font-medium text-muted">
                  Weight (kg)
                </label>
                <input
                  id="st-weight"
                  type="number"
                  min="30"
                  max="250"
                  step="0.5"
                  value={bodyStats.weightKg}
                  onChange={(e) =>
                    setBodyStats((p) => ({ ...p, weightKg: Number(e.target.value) || 0 }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="st-height" className="text-[11px] font-medium text-muted">
                  Height (cm)
                </label>
                <input
                  id="st-height"
                  type="number"
                  min="120"
                  max="230"
                  value={bodyStats.heightCm}
                  onChange={(e) =>
                    setBodyStats((p) => ({ ...p, heightCm: Number(e.target.value) || 0 }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="st-age" className="text-[11px] font-medium text-muted">
                  Age
                </label>
                <input
                  id="st-age"
                  type="number"
                  min="14"
                  max="95"
                  value={bodyStats.age}
                  onChange={(e) =>
                    setBodyStats((p) => ({ ...p, age: Number(e.target.value) || 0 }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="st-activity" className="text-[11px] font-medium text-muted">
                  Activity
                </label>
                <select
                  id="st-activity"
                  value={bodyStats.activity}
                  onChange={(e) =>
                    setBodyStats((p) => ({ ...p, activity: e.target.value as ActivityLevel }))
                  }
                  className={FIELD_CLASS}
                >
                  <option value="sedentary">Sedentary</option>
                  <option value="moderate">Moderate</option>
                  <option value="active">Active (4–6×/wk)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 laptop:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-muted">Goal</span>
                <div className="flex flex-wrap gap-2">
                  {([
                    { id: "bulk", label: "Bulk / Gain Muscle" },
                    { id: "maintain", label: "Maintain" },
                    { id: "cut", label: "Cut / Lean" },
                  ] as ReadonlyArray<{ id: NutritionGoalMode; label: string }>).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={bodyStats.goal === g.id}
                      onClick={() => setBodyStats((p) => ({ ...p, goal: g.id }))}
                      className={cn(
                        "min-h-[42px] rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                        bodyStats.goal === g.id
                          ? "border-transparent bg-sage-soft text-sage-deep"
                          : "border-divider bg-paper text-muted hover:text-ink",
                      )}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-muted">Diet</span>
                <div className="flex flex-wrap gap-2">
                  {([
                    { id: "vegetarian", label: "Vegetarian" },
                    { id: "non-vegetarian", label: "Non-Vegetarian" },
                    { id: "vegan", label: "Vegan" },
                  ] as ReadonlyArray<{ id: DietPreference; label: string }>).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={bodyStats.diet === d.id}
                      onClick={() => setBodyStats((p) => ({ ...p, diet: d.id }))}
                      className={cn(
                        "min-h-[42px] rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                        bodyStats.diet === d.id
                          ? "border-transparent bg-btn-primary-bg text-btn-primary-fg"
                          : "border-divider bg-paper text-muted hover:text-ink",
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted">
                  Avoided foods / allergies
                </span>
                <select
                  aria-label="Sex for BMR calculation"
                  value={bodyStats.sex}
                  onChange={(e) =>
                    setBodyStats((p) => ({ ...p, sex: e.target.value as BiologicalSex }))
                  }
                  className="rounded-lg border border-divider/60 bg-paper px-2.5 py-1 text-[11px] text-muted outline-none"
                >
                  <option value="male">Male (BMR)</option>
                  <option value="female">Female (BMR)</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {bodyStats.avoidedFoods.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      setBodyStats((p) => ({
                        ...p,
                        avoidedFoods: p.avoidedFoods.filter((t) => t !== item),
                      }))
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-danger/30 bg-danger-bg px-3 text-xs font-medium text-danger cursor-pointer"
                  >
                    <span>×</span>
                    <span className="capitalize">{item}</span>
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={avoidInput}
                  onChange={(e) => setAvoidInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddAvoid();
                    }
                  }}
                  placeholder="Add food to avoid (e.g. Paneer, Shellfish)"
                  className={FIELD_CLASS}
                />
                <button
                  type="button"
                  onClick={handleAddAvoid}
                  className="min-h-[44px] shrink-0 rounded-xl border border-divider bg-paper px-4 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
                >
                  + Add
                </button>
              </div>
            </div>
          </section>

          {/* CARD 3: APPEARANCE & THEME */}
          <section
            id="settings-appearance"
            className="scroll-mt-6 flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-heading text-xl font-medium text-ink">
                  Appearance &amp; Theme
                </h2>
                <p className="text-xs text-muted">
                  Choose a curated 3-color accent palette for your workspace.
                </p>
              </div>
            </div>

            {/* 12 Curated Luxury Three-Color Palette Cards */}
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
              {COLOUR_PALETTES.map((p) => {
                const selected = palette === p.id;
                return (
                  <TiltCard3D key={p.id} maxTilt={3.5}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setPalette(p.id);
                        applyPaletteToDocument(p.id);
                      }}
                      className={cn(
                        "group flex h-full w-full flex-col overflow-hidden rounded-xl border bg-white text-left transition-all duration-200 cursor-pointer",
                        selected
                          ? "border-primary/45 ring-2 ring-primary/40 shadow-md -translate-y-0.5"
                          : "border-divider/75 shadow-[0_2px_10px_rgba(23,32,28,0.04)] hover:-translate-y-0.5 hover:border-[var(--accent-secondary)]/60 hover:shadow-md",
                      )}
                    >
                      {/* Editorial 55% / 28% / 17% color band with subtle glass sheen */}
                      <div className="relative flex h-11 w-full overflow-hidden rounded-t-xl">
                        <span
                          className="h-full shrink-0"
                          style={{ width: "55%", backgroundColor: p.accentPrimary }}
                        />
                        <span
                          className="h-full shrink-0"
                          style={{ width: "28%", backgroundColor: p.accentSecondary }}
                        />
                        <span
                          className="h-full flex-1"
                          style={{ backgroundColor: p.accentGlow }}
                        />
                        {/* Subtle top glass highlight */}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0"
                          style={{
                            background:
                              "linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 50%, rgba(0,0,0,0.08) 100%)",
                          }}
                        />
                        {selected ? (
                          <span
                            aria-hidden="true"
                            className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-white/92 text-[10px] font-bold shadow-sm ring-1 ring-black/10 backdrop-blur-sm"
                            style={{ color: p.accentPrimary }}
                          >
                            <svg
                              viewBox="0 0 16 16"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-3 w-3"
                            >
                              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                            </svg>
                          </span>
                        ) : null}
                      </div>

                      {/* Crisp white metadata footer */}
                      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 bg-white p-3.5">
                        <span className="truncate text-xs font-semibold leading-snug text-ink">
                          {p.label}
                        </span>
                        <span
                          title={p.description}
                          className="truncate whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.08em] text-ink opacity-60"
                        >
                          {p.description}
                        </span>
                      </div>
                    </button>
                  </TiltCard3D>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 tablet:grid-cols-2">
              <Select
                id="settings-scene"
                label="Living scene"
                value={scene}
                onChange={(e) => setScene(e.target.value as UiSceneMode)}
                options={UI_SCENE_MODES.map((s) => ({
                  value: s,
                  label: SCENE_LABELS[s],
                }))}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/70 p-4">
              <div>
                <p className="text-xs font-semibold text-ink">
                  Enable 3D Year Garden animations
                </p>
                <p className="text-[11px] text-muted">
                  Turn off for calm static motion across the entire app.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={!reducedMotion}
                onClick={() => {
                  const nextReduced = !reducedMotion;
                  setReducedMotion(nextReduced);
                  applyReducedMotionToDocument(nextReduced);
                }}
                className={cn(
                  "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition cursor-pointer",
                  !reducedMotion ? "bg-btn-primary-bg" : "bg-divider",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-5 w-5 transform rounded-full bg-surface shadow transition",
                    !reducedMotion ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          </section>

          {/* CARD 4: NOTIFICATIONS */}
          <section
            id="settings-notifications"
            className="scroll-mt-[calc(1.5rem+env(safe-area-inset-top))] flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 pt-[max(1.5rem,env(safe-area-inset-top))] shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <h2 className="font-heading text-xl font-medium text-ink">
              Notifications
            </h2>
            <NotificationPreferencesPanel
              vapidPublicKey={vapidPublicKey}
              pushEnabled={pushEnabled}
              onPushChange={setPushEnabled}
              habitReminders={habitReminders}
              onHabitRemindersChange={setHabitReminders}
              taskReminders={taskReminders}
              onTaskRemindersChange={setTaskReminders}
              trackingReminders={trackingReminders}
              onTrackingRemindersChange={setTrackingReminders}
              stoppedTaskAlerts={stoppedTaskAlerts}
              onStoppedTaskAlertsChange={setStoppedTaskAlerts}
              motivationEnabled={motivationEnabled}
              onMotivationEnabledChange={setMotivationEnabled}
              motivationFrequency={motivationFrequency}
              onMotivationFrequencyChange={setMotivationFrequency}
              motivationTimes={motivationTimes}
              onMotivationTimesChange={setMotivationTimes}
              detailedPreview={detailedPreview}
              onDetailedPreviewChange={setDetailedPreview}
              quietStart={quietStart}
              onQuietStartChange={setQuietStart}
              quietEnd={quietEnd}
              onQuietEndChange={setQuietEnd}
              quietStartError={fieldErrors.quiet_start}
              quietEndError={fieldErrors.quiet_end}
            />
          </section>

          {/* CARD 5: PRIVACY & FOLDER LOCKS */}
          <section
            id="settings-privacy"
            className="scroll-mt-6 flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading text-xl font-medium text-ink">
                Privacy &amp; Folder Locks
              </h2>
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-semibold",
                  bioAvailable
                    ? "bg-sage-soft text-sage-deep"
                    : "bg-divider/55 text-muted",
                )}
              >
                {bioAvailable ? "Biometric Available" : "Password Unlock Mode"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/70 p-4">
              <div>
                <p className="text-xs font-semibold text-ink">
                  Enable Face Lock / Biometric unlock (WebAuthn)
                </p>
                <p className="text-[11px] text-muted">
                  Uses native Face ID, Windows Hello Face, or Android Biometrics when locking folders.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={faceLockDefault}
                onClick={() => setFaceLockDefault((v) => !v)}
                className={cn(
                  "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition cursor-pointer",
                  faceLockDefault ? "bg-btn-primary-bg" : "bg-divider",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-5 w-5 transform rounded-full bg-surface shadow transition",
                    faceLockDefault ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/70 p-4">
              <div>
                <p className="text-xs font-semibold text-ink">
                  Master Passcode — ••••
                </p>
                <p className="text-[11px] text-muted">
                  {lockedFolderCount}{" "}
                  {lockedFolderCount === 1 ? "folder is" : "folders are"} currently protected in Resources.
                </p>
              </div>
              <Link
                href="/resources"
                className="inline-flex min-h-[40px] items-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:border-sage/50"
              >
                Manage folder locks
              </Link>
            </div>

            <div className="flex flex-col gap-1.5 tablet:max-w-xs">
              <label htmlFor="settings-autolock" className="text-[11px] font-medium text-muted">
                Auto-Lock Timer
              </label>
              <select
                id="settings-autolock"
                value={String(autoLockMinutes)}
                onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                className={FIELD_CLASS}
              >
                <option value="5">5 minutes of inactivity</option>
                <option value="10">10 minutes of inactivity</option>
                <option value="15">15 minutes of inactivity</option>
                <option value="30">30 minutes of inactivity</option>
              </select>
            </div>
          </section>

          {/* CARD 5B: LOCATION PERMISSION */}
          <section
            id="settings-location"
            className="scroll-mt-6 flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-xl font-medium text-ink">
                  Location Permission
                </h2>
                <p className="text-xs text-muted">
                  Powers live local weather and sky ambiance inside your 3D Year Garden.
                </p>
              </div>
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-semibold",
                  locationStatus === "granted"
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
                    : locationStatus === "denied"
                      ? "bg-danger-bg text-danger ring-1 ring-danger/25"
                      : "bg-divider/55 text-muted",
                )}
              >
                {locationStatus === "granted"
                  ? "Allowed"
                  : locationStatus === "denied"
                    ? "Not allowed"
                    : "Ask every time"}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/70 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-ink">
                  {locationStatus === "granted"
                    ? "Live weather sync is active"
                    : locationStatus === "denied"
                      ? "Location access is blocked"
                      : "Allow location for live weather"}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {locationStatus === "denied"
                    ? isNativeLocationPlatform()
                      ? "To enable permanently, open Phone Settings → Apps → Aura → Permissions → Location."
                      : "To enable permanently, allow Location in your browser site settings, then tap Allow Location."
                    : locationStatus === "granted"
                      ? "You can revoke location permission anytime from your device or browser settings."
                      : "Coordinates are only used on-device to fetch local weather from Open-Meteo."}
                </p>
              </div>

              {locationStatus === "granted" ? (
                <button
                  type="button"
                  disabled={checkingLocation}
                  onClick={() => void handleRefreshLocation()}
                  className="inline-flex min-h-[40px] shrink-0 items-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink transition hover:border-sage/50 disabled:opacity-55 cursor-pointer"
                >
                  {checkingLocation ? "Checking…" : "Refresh status"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={requestingLocation}
                  onClick={() => void handleAllowLocation()}
                  className="inline-flex min-h-[40px] shrink-0 items-center rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 disabled:opacity-55 cursor-pointer"
                >
                  {requestingLocation ? "Requesting…" : "Allow Location"}
                </button>
              )}
            </div>
          </section>

          {/* CARD 5C: MICROPHONE & VOICE PERMISSIONS */}
          <section
            id="settings-permissions"
            className="scroll-mt-6 flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-xl font-medium text-ink">
                  Permissions
                </h2>
                <p className="text-xs text-muted">
                  Manage Microphone &amp; Voice access for Aura Live and voice dictation.
                </p>
              </div>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold",
                  micStatus === "granted"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : micStatus === "denied"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-amber-200 bg-amber-50 text-amber-800",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    micStatus === "granted"
                      ? "bg-emerald-500"
                      : micStatus === "denied"
                        ? "bg-rose-500"
                        : "bg-amber-500",
                  )}
                />
                {micStatus === "granted"
                  ? "Allowed"
                  : micStatus === "denied"
                    ? "Blocked"
                    : micStatus === "insecure"
                      ? "HTTPS Required"
                      : "Not Asked"}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-ink">
                  Microphone &amp; Voice
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {micStatus === "insecure"
                    ? "Microphone requires HTTPS or localhost."
                    : micStatus === "denied" || micBlockedAfterAttempt
                      ? isNativeMicPlatform()
                        ? "Open Phone Settings → Apps → Aura → Permissions → Microphone, then return here."
                        : "Click the lock/tune icon next to the URL → Microphone → Allow."
                      : micStatus === "granted"
                        ? "Microphone is ready for Aura Live voice calls and dictation."
                        : "Grant microphone access to use Aura Live voice calls and voice typing."}
                </p>
              </div>
              {micStatus === "granted" ? (
                <span className="inline-flex min-h-[36px] shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700">
                  Ready
                </span>
              ) : (
                <button
                  type="button"
                  disabled={requestingMic || micStatus === "insecure"}
                  onClick={() => void handleAllowMicrophone()}
                  className="inline-flex min-h-[40px] shrink-0 items-center rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 disabled:opacity-55 cursor-pointer"
                >
                  {requestingMic ? "Requesting…" : "Allow Microphone"}
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">
                  Enable Aura Live Voice
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Turn real-time voice conversations on or off across Aura. Saved locally on this device.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={liveVoiceEnabled}
                aria-label="Enable Aura Live Voice"
                onClick={handleToggleLiveVoice}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                  liveVoiceEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                    liveVoiceEnabled ? "translate-x-5.5" : "translate-x-1",
                  )}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">
                  Hands-free Wake Phrase
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Quick toggle synced with the Voice &amp; Wake Word card below.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={wakePhraseEnabled}
                aria-label="Hands-free Wake Phrase"
                onClick={handleToggleWakePhrase}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                  wakePhraseEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                    wakePhraseEnabled ? "translate-x-5.5" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          </section>

          <VoiceWakeWordCard
            initialSettings={initialVoiceSettings}
            displayName={profile.display_name ?? ""}
            onNotify={(message, tone) =>
              show({ message, tone: tone ?? "neutral" })
            }
          />

          {/* CARD 6: AI & CONTENT NICHE RECOMMENDATIONS */}
          <section
            id="settings-content-ai"
            className="scroll-mt-6 flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div>
              <h2 className="font-heading text-xl font-medium text-ink">
                AI &amp; Content Niche Recommendations
              </h2>
              <p className="text-xs text-muted">
                Personalize your 3D companion and smart recommendations on /content.
              </p>
            </div>

            <div className="flex flex-col gap-1.5 rounded-2xl border border-divider/60 bg-paper/55 p-4">
              <label
                htmlFor="buddy-name-input"
                className="text-xs font-semibold text-ink"
              >
                Companion / Buddy Name
              </label>
              <input
                id="buddy-name-input"
                type="text"
                value={buddyName}
                maxLength={28}
                onChange={(e) => setBuddyName(e.target.value)}
                placeholder="Aura Buddy"
                className={FIELD_CLASS}
              />
              <p className="text-[11px] text-muted">
                Saved instantly on this device (works offline). Your companion greets you and introduces itself as{" "}
                <span className="font-semibold text-ink">{buddyName}</span>.
              </p>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-divider/50 pt-3">
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-ink">
                    Buddy Color
                  </span>
                  <span className="text-[11px] text-muted">
                    {colorPreset.label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Buddy color swatches">
                  {BUDDY_COLOR_PRESETS.map((swatch) => {
                    const active = swatch.id === buddyColor;
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        onClick={() => setBuddyColor(swatch.id)}
                        aria-label={`${swatch.label} buddy color`}
                        aria-pressed={active}
                        title={swatch.label}
                        style={{ backgroundColor: swatch.hex }}
                        className={cn(
                          "h-7 w-7 rounded-full transition-transform hover:scale-110 cursor-pointer",
                          active
                            ? "ring-2 ring-ink ring-offset-2 ring-offset-paper scale-105"
                            : "ring-1 ring-black/10 opacity-85 hover:opacity-100",
                        )}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(contentTopics.length > 0
                ? contentTopics
                : ["startup", "fitness", "productivity", "habits"]
              ).map((tag) => {
                const isStored = contentTopics.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      if (isStored) {
                        setContentTopics((prev) => prev.filter((t) => t !== tag));
                      } else {
                        setContentTopics((prev) => [...prev, tag].slice(0, 8));
                      }
                    }}
                    className={cn(
                      "inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                      isStored
                        ? "border-sage-deep bg-sage-soft text-sage-deep"
                        : "border-divider bg-paper text-muted hover:text-ink",
                    )}
                  >
                    <span>#{tag.toLowerCase()}</span>
                    {isStored ? <span aria-hidden="true">×</span> : <span aria-hidden="true">+</span>}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={topicInput}
                onChange={(e) => setTopicInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddTopic();
                  }
                }}
                placeholder="Add niche (e.g. design, indie-saas)"
                className={FIELD_CLASS}
              />
              <button
                type="button"
                onClick={handleAddTopic}
                className="min-h-[44px] shrink-0 rounded-xl border border-divider bg-paper px-4 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
              >
                + Add niche
              </button>
            </div>
          </section>

          {/* CARD 7: DATA & BACKUP */}
          <section
            id="settings-data"
            className="scroll-mt-6 flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl"
          >
            <div>
              <h2 className="font-heading text-xl font-medium text-ink">
                Data &amp; Backup
              </h2>
              <p className="text-xs text-muted">
                Export your entire Aura planner history as a portable JSON file.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportData()}
                className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-paper px-5 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer disabled:opacity-55"
              >
                {exporting ? "Preparing backup…" : "Export JSON backup"}
              </button>
              <button
                type="button"
                onClick={() => void signOutAction()}
                className="inline-flex min-h-[44px] items-center rounded-full border border-danger/30 bg-danger-bg px-5 text-xs font-semibold text-danger hover:opacity-90 cursor-pointer"
              >
                Sign out of account
              </button>
            </div>
          </section>
        </div>
      </div>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </form>
  );
}
