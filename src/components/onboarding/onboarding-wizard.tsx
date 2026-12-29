"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { EditorialBackdrop } from "@/components/auth/editorial-backdrop";
import {
  COLOUR_PALETTES,
  type ColourPaletteId,
  type StrictThemeMode,
} from "@/config/tokens";
import { completeFiveStepOnboardingAction } from "@/lib/data/onboarding-actions";
import type { DietPreference, NutritionGoalMode } from "@/lib/health/nutrition-planner";
import {
  FOCUS_AREA_OPTIONS,
  QUIET_HOURS_PRESETS,
  WORD_OF_YEAR_SUGGESTIONS,
  type FocusAreaId,
} from "@/lib/onboarding/starters";
import { cn } from "@/lib/utils/cn";
import {
  applyPaletteToDocument,
  applyThemeToDocument,
  normalizeColourPalette,
} from "@/lib/utils/theme";
import { validateDisplayName, validateWordOfYear } from "@/lib/validations/onboarding";
import type { UserProfile } from "@/types/profile";

export interface OnboardingWizardProps {
  initialProfile: UserProfile | null;
}

const TOTAL_STEPS = 5;

const FIELD_CLASS =
  "w-full min-h-[46px] rounded-xl border border-[var(--divider)] bg-[var(--paper)]/85 px-3.5 text-sm text-ink placeholder:text-muted/70 outline-none transition duration-200 focus:border-[var(--accent-primary)] focus:bg-[var(--card)] focus:ring-4 focus:ring-[var(--accent-primary)]/14 disabled:cursor-not-allowed disabled:opacity-55";

function subscribeNoop() {
  return () => {};
}

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function getServerTimezone(): string {
  return "UTC";
}

export function OnboardingWizard({ initialProfile }: OnboardingWizardProps) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();
  const browserTimezone = useSyncExternalStore(
    subscribeNoop,
    getBrowserTimezone,
    getServerTimezone,
  );

  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState(1);

  // Step 1: Identity & Intention
  const [displayName, setDisplayName] = useState(initialProfile?.display_name ?? "");
  const [wordOfYear, setWordOfYear] = useState(initialProfile?.word_of_year ?? "");

  // Step 2: Workspace Vibe
  const [theme, setTheme] = useState<StrictThemeMode>(
    initialProfile?.theme === "dark" ? "dark" : "light",
  );
  const [palette, setPalette] = useState<ColourPaletteId>(() =>
    normalizeColourPalette(initialProfile?.custom_colours?.palette, initialProfile?.theme),
  );

  // Step 3: Focus Areas
  const [focusAreas, setFocusAreas] = useState<FocusAreaId[]>(["fitness", "career"]);

  // Step 4: Health Baseline (Optional)
  const [weightKg, setWeightKg] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [healthGoal, setHealthGoal] = useState<NutritionGoalMode>("maintain");
  const [diet, setDiet] = useState<DietPreference>("vegetarian");
  const [avoidedInput, setAvoidedInput] = useState("");
  const [avoidedFoods, setAvoidedFoods] = useState<string[]>([]);
  const [skippedHealth, setSkippedHealth] = useState(false);

  // Step 5: Living Dashboard Permissions
  const [weatherSync, setWeatherSync] = useState(false);
  const [weatherStatus, setWeatherStatus] = useState<string | null>(null);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [reminderStatus, setReminderStatus] = useState<string | null>(null);
  const [quietPresetId, setQuietPresetId] = useState("late");

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const goToStep = (next: number) => {
    setError(null);
    setDirection(next >= step ? 1 : -1);
    setStep(Math.max(1, Math.min(TOTAL_STEPS, next)));
  };

  const handleBack = () => {
    if (saving || step <= 1) return;
    goToStep(step - 1);
  };

  const handleAdvance = () => {
    if (saving) return;
    setError(null);
    if (step === 1) {
      const nameErr = validateDisplayName(displayName);
      if (nameErr) {
        setError(nameErr);
        return;
      }
      const wordErr = validateWordOfYear(wordOfYear);
      if (wordErr) {
        setError(wordErr);
        return;
      }
    }
    if (step < TOTAL_STEPS) {
      goToStep(step + 1);
    }
  };

  const handleSelectTheme = (next: StrictThemeMode) => {
    setTheme(next);
    applyThemeToDocument(next);
    applyPaletteToDocument(palette);
  };

  const handleSelectPalette = (next: ColourPaletteId) => {
    setPalette(next);
    applyPaletteToDocument(next);
  };

  const toggleFocusArea = (id: FocusAreaId) => {
    setFocusAreas((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const addAvoidedFood = () => {
    const clean = avoidedInput.trim();
    if (!clean) return;
    if (!avoidedFoods.some((f) => f.toLowerCase() === clean.toLowerCase())) {
      setAvoidedFoods((prev) => [...prev.slice(0, 11), clean]);
    }
    setAvoidedInput("");
  };

  const handleToggleWeather = () => {
    const next = !weatherSync;
    setWeatherSync(next);
    setWeatherStatus(null);
    if (next && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        () => setWeatherStatus("Location enabled for live sky & weather."),
        () => {
          setWeatherSync(false);
          setWeatherStatus("Location declined — you can still pick weather manually.");
        },
        { timeout: 6000 },
      );
    }
  };

  const handleToggleReminders = async () => {
    const next = !remindersEnabled;
    setReminderStatus(null);
    if (next && typeof window !== "undefined" && "Notification" in window) {
      try {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          setRemindersEnabled(true);
          setReminderStatus("Reminders enabled.");
        } else {
          setRemindersEnabled(false);
          setReminderStatus("Notification permission blocked in browser.");
        }
        return;
      } catch {
        setRemindersEnabled(false);
        return;
      }
    }
    setRemindersEnabled(next);
  };

  const handleFinish = async () => {
    if (saving) return;
    const nameErr = validateDisplayName(displayName);
    if (nameErr) {
      setError(nameErr);
      goToStep(1);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const quiet = QUIET_HOURS_PRESETS.find((q) => q.id === quietPresetId);
      const res = await completeFiveStepOnboardingAction({
        display_name: displayName,
        word_of_year: wordOfYear,
        timezone: browserTimezone,
        theme,
        palette,
        focus_areas: focusAreas,
        skip_health: skippedHealth,
        health: {
          weightKg,
          heightCm,
          goal: healthGoal,
          diet,
          avoidedFoods,
        },
        weather_sync_enabled: weatherSync,
        reminders_enabled: remindersEnabled,
        quiet_start: quiet?.start ?? "",
        quiet_end: quiet?.end ?? "",
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      applyThemeToDocument(theme);
      applyPaletteToDocument(palette);
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      console.error("[onboarding] finish failed", err);
      setError(
        err instanceof Error ? err.message : "Could not finish setup. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  // Keyboard navigation: Esc returns to previous step, Enter advances (except on tag input or textarea).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && step > 1 && !saving) {
        e.preventDefault();
        goToStep(step - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const progressPct = (step / TOTAL_STEPS) * 100;

  return (
    <EditorialBackdrop initialTheme={theme} onThemeChange={handleSelectTheme}>
      <div className="mx-auto flex w-full max-w-[540px] flex-col">
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="relative overflow-hidden rounded-[24px] border border-white/50 bg-[var(--card)]/78 shadow-[0_18px_52px_rgba(23,32,28,0.14)] backdrop-blur-2xl transition-colors duration-300 dark:border-white/10 dark:shadow-[0_22px_60px_rgba(0,0,0,0.45)]"
        >
          {/* Razor-thin liquid progress hairline across the top edge */}
          <div className="h-[3px] w-full bg-[var(--divider)]/70">
            <motion.div
              className="h-full bg-[var(--accent-primary)]"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={{ type: "spring", stiffness: 180, damping: 26 }}
            />
          </div>

          <div className="p-6 tablet:p-8">
            {/* Step eyebrow */}
            <div className="mb-5 flex items-center justify-between gap-3">
              <span className="font-heading text-base font-medium tracking-tight text-ink">
                trckr
              </span>
              <span className="tabular-nums text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                Step {step} of {TOTAL_STEPS}
              </span>
            </div>

            {error ? (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-xs font-medium text-danger"
              >
                {error}
              </div>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (step < TOTAL_STEPS) handleAdvance();
                else void handleFinish();
              }}
            >
              <AnimatePresence mode="wait" custom={direction}>
                <motion.div
                  key={step}
                  initial={prefersReduced ? false : { opacity: 0, x: direction * 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="flex min-h-[260px] flex-col gap-5"
                >
                  {step === 1 ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <h1 className="font-heading text-[28px] font-medium leading-[1.12] tracking-tight text-ink">
                          What should we call you, and what&apos;s your word for 2027?
                        </h1>
                        <p className="text-sm text-muted">
                          This greets you on your morning canvas each day.
                        </p>
                      </div>

                      <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="ob-name" className="text-xs font-medium text-muted">
                            Display name
                          </label>
                          <input
                            id="ob-name"
                            type="text"
                            autoComplete="name"
                            placeholder="Your name"
                            value={displayName}
                            onChange={(e) => {
                              setDisplayName(e.target.value);
                              if (error) setError(null);
                            }}
                            className={FIELD_CLASS}
                            autoFocus
                          />
                        </div>

                        <div className="flex flex-col gap-2">
                          <label htmlFor="ob-word" className="text-xs font-medium text-muted">
                            Word for 2027 (optional)
                          </label>
                          <input
                            id="ob-word"
                            type="text"
                            placeholder="e.g. Productive"
                            value={wordOfYear}
                            onChange={(e) => {
                              setWordOfYear(e.target.value);
                              if (error) setError(null);
                            }}
                            className={FIELD_CLASS}
                          />
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {WORD_OF_YEAR_SUGGESTIONS.map((word) => (
                              <button
                                key={word}
                                type="button"
                                onClick={() => setWordOfYear(word)}
                                className={cn(
                                  "min-h-[38px] rounded-full border px-3.5 text-xs font-medium transition cursor-pointer",
                                  wordOfYear === word
                                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-ink"
                                    : "border-[var(--divider)] bg-[var(--paper)]/70 text-muted hover:text-ink",
                                )}
                              >
                                {word}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  ) : null}

                  {step === 2 ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <h1 className="font-heading text-[28px] font-medium leading-[1.12] tracking-tight text-ink">
                          Pick your lighting and palette.
                        </h1>
                        <p className="text-sm text-muted">
                          Tap any swatch to preview it live across this card.
                        </p>
                      </div>

                      {/* Strict 2-button Light | Dark toggle */}
                      <div
                        role="group"
                        aria-label="Theme mode"
                        className="inline-flex w-full rounded-full border border-[var(--divider)] bg-[var(--paper)]/80 p-1"
                      >
                        {(["light", "dark"] as const).map((mode) => {
                          const active = theme === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleSelectTheme(mode)}
                              className={cn(
                                "min-h-[44px] flex-1 rounded-full text-sm font-semibold capitalize transition cursor-pointer",
                                active
                                  ? "bg-[var(--card)] text-ink shadow-sm"
                                  : "text-muted hover:text-ink",
                              )}
                            >
                              {mode}
                            </button>
                          );
                        })}
                      </div>

                      {/* 8 three-color palette swatches */}
                      <div className="grid grid-cols-2 gap-2.5 tablet:grid-cols-4">
                        {COLOUR_PALETTES.map((item) => {
                          const active = palette === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleSelectPalette(item.id)}
                              className={cn(
                                "flex min-h-[72px] flex-col items-start justify-between gap-2 rounded-2xl border p-3 text-left transition cursor-pointer",
                                active
                                  ? "border-[var(--accent-primary)] bg-[var(--card)] shadow-sm ring-2 ring-[var(--accent-primary)]/18"
                                  : "border-[var(--divider)] bg-[var(--paper)]/65 hover:border-[var(--accent-secondary)]",
                              )}
                            >
                              <span className="flex items-center -space-x-1.5" aria-hidden="true">
                                <span
                                  className="h-5 w-5 rounded-full border border-white/80"
                                  style={{ backgroundColor: item.accentPrimary }}
                                />
                                <span
                                  className="h-5 w-5 rounded-full border border-white/80"
                                  style={{ backgroundColor: item.accentSecondary }}
                                />
                                <span
                                  className="h-5 w-5 rounded-full border border-white/80"
                                  style={{ backgroundColor: item.accentGlow }}
                                />
                              </span>
                              <span className="w-full truncate text-[11px] font-semibold text-ink">
                                {item.label.split(" ")[0]}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : null}

                  {step === 3 ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <h1 className="font-heading text-[28px] font-medium leading-[1.12] tracking-tight text-ink">
                          What are you putting energy into right now?
                        </h1>
                        <p className="text-sm text-muted">
                          Pick a few areas and we&apos;ll seed gentle starter habits and goals.
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2.5">
                        {FOCUS_AREA_OPTIONS.map((opt) => {
                          const selected = focusAreas.includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => toggleFocusArea(opt.id)}
                              className={cn(
                                "min-h-[44px] rounded-full border px-4 text-sm font-medium transition active:scale-[0.98] cursor-pointer",
                                selected
                                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white shadow-sm"
                                  : "border-[var(--divider)] bg-[var(--paper)]/75 text-ink hover:border-[var(--accent-secondary)]",
                              )}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : null}

                  {step === 4 ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <h1 className="font-heading text-[28px] font-medium leading-[1.12] tracking-tight text-ink">
                          Want rough daily nutrition &amp; fitness targets?
                        </h1>
                        <p className="text-sm text-muted">
                          Optional — pre-fills your Health planner. You can skip or edit anytime.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="ob-weight" className="text-xs font-medium text-muted">
                            Weight (kg)
                          </label>
                          <input
                            id="ob-weight"
                            type="number"
                            inputMode="decimal"
                            min={25}
                            max={300}
                            placeholder="68"
                            value={weightKg}
                            onChange={(e) => {
                              setWeightKg(e.target.value);
                              setSkippedHealth(false);
                            }}
                            className={FIELD_CLASS}
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="ob-height" className="text-xs font-medium text-muted">
                            Height (cm)
                          </label>
                          <input
                            id="ob-height"
                            type="number"
                            inputMode="decimal"
                            min={100}
                            max={250}
                            placeholder="175"
                            value={heightCm}
                            onChange={(e) => {
                              setHeightCm(e.target.value);
                              setSkippedHealth(false);
                            }}
                            className={FIELD_CLASS}
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted">Goal</span>
                        <div className="flex flex-wrap gap-2">
                          {([
                            { id: "bulk", label: "Bulk" },
                            { id: "maintain", label: "Maintain" },
                            { id: "cut", label: "Cut" },
                          ] as const).map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              aria-pressed={healthGoal === g.id}
                              onClick={() => {
                                setHealthGoal(g.id);
                                setSkippedHealth(false);
                              }}
                              className={cn(
                                "min-h-[42px] flex-1 rounded-full border px-3 text-xs font-semibold transition cursor-pointer",
                                healthGoal === g.id
                                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                                  : "border-[var(--divider)] bg-[var(--paper)]/75 text-ink",
                              )}
                            >
                              {g.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted">Diet</span>
                        <div className="flex flex-wrap gap-2">
                          {([
                            { id: "vegetarian", label: "Vegetarian" },
                            { id: "non-vegetarian", label: "Non-Veg" },
                            { id: "vegan", label: "Vegan" },
                          ] as const).map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              aria-pressed={diet === d.id}
                              onClick={() => {
                                setDiet(d.id);
                                setSkippedHealth(false);
                              }}
                              className={cn(
                                "min-h-[42px] flex-1 rounded-full border px-3 text-xs font-semibold transition cursor-pointer",
                                diet === d.id
                                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                                  : "border-[var(--divider)] bg-[var(--paper)]/75 text-ink",
                              )}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="ob-avoid" className="text-xs font-medium text-muted">
                          Foods to avoid (optional)
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="ob-avoid"
                            type="text"
                            placeholder="e.g. paneer, mushrooms"
                            value={avoidedInput}
                            onChange={(e) => setAvoidedInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addAvoidedFood();
                              }
                            }}
                            className={FIELD_CLASS}
                          />
                          <button
                            type="button"
                            onClick={addAvoidedFood}
                            className="min-h-[46px] shrink-0 rounded-xl border border-[var(--divider)] bg-[var(--card)] px-4 text-xs font-semibold text-ink hover:border-[var(--accent-primary)] cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                        {avoidedFoods.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {avoidedFoods.map((food) => (
                              <button
                                key={food}
                                type="button"
                                onClick={() =>
                                  setAvoidedFoods((prev) => prev.filter((f) => f !== food))
                                }
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--divider)] bg-[var(--paper)] px-2.5 text-xs text-ink cursor-pointer"
                              >
                                <span>{food}</span>
                                <span aria-hidden="true" className="text-muted">×</span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}

                  {step === 5 ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <h1 className="font-heading text-[28px] font-medium leading-[1.12] tracking-tight text-ink">
                          Optional extras to bring it to life.
                        </h1>
                        <p className="text-sm text-muted">
                          You can adjust both anytime from Settings.
                        </p>
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-4 rounded-2xl border border-[var(--divider)] bg-[var(--paper)]/75 p-4">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-sm font-semibold text-ink">
                              Local weather &amp; sky sync
                            </span>
                            <span className="text-xs leading-relaxed text-muted">
                              Matches your 3D Year Garden and Calendar lighting to local conditions via Open-Meteo.
                            </span>
                            {weatherStatus ? (
                              <span className="mt-1 text-[11px] font-medium text-[var(--accent-primary)]">
                                {weatherStatus}
                              </span>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={weatherSync}
                            onClick={handleToggleWeather}
                            className={cn(
                              "relative h-[30px] w-[52px] shrink-0 rounded-full transition-colors duration-200 cursor-pointer",
                              weatherSync ? "bg-[var(--accent-primary)]" : "bg-[var(--divider)]",
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "block h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                                weatherSync ? "translate-x-[25px]" : "translate-x-[3px]",
                              )}
                            />
                          </button>
                        </div>

                        <div className="flex flex-col gap-3 rounded-2xl border border-[var(--divider)] bg-[var(--paper)]/75 p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-sm font-semibold text-ink">
                                Background reminders
                              </span>
                              <span className="text-xs leading-relaxed text-muted">
                                Gentle habit and task nudges delivered via Web Push.
                              </span>
                              {reminderStatus ? (
                                <span className="mt-1 text-[11px] font-medium text-[var(--accent-primary)]">
                                  {reminderStatus}
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={remindersEnabled}
                              onClick={() => void handleToggleReminders()}
                              className={cn(
                                "relative h-[30px] w-[52px] shrink-0 rounded-full transition-colors duration-200 cursor-pointer",
                                remindersEnabled ? "bg-[var(--accent-primary)]" : "bg-[var(--divider)]",
                              )}
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "block h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                                  remindersEnabled ? "translate-x-[25px]" : "translate-x-[3px]",
                                )}
                              />
                            </button>
                          </div>

                          {remindersEnabled ? (
                            <div className="flex flex-col gap-1.5 border-t border-[var(--divider)]/70 pt-3">
                              <label htmlFor="ob-quiet" className="text-xs font-medium text-muted">
                                Quiet hours
                              </label>
                              <select
                                id="ob-quiet"
                                value={quietPresetId}
                                onChange={(e) => setQuietPresetId(e.target.value)}
                                className={FIELD_CLASS}
                              >
                                {QUIET_HOURS_PRESETS.map((q) => (
                                  <option key={q.id} value={q.id}>
                                    {q.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </>
                  ) : null}
                </motion.div>
              </AnimatePresence>

              {/* Footer Controls */}
              <div className="mt-6 flex items-center justify-between gap-3 border-t border-[var(--divider)] pt-5">
                <div className="flex items-center gap-2">
                  {step > 1 ? (
                    <button
                      type="button"
                      onClick={handleBack}
                      disabled={saving}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--divider)] bg-[var(--paper)]/70 px-4 text-sm font-medium text-ink transition hover:bg-[var(--card)] cursor-pointer disabled:opacity-55"
                    >
                      Back
                    </button>
                  ) : null}

                  {step === 3 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFocusAreas([]);
                        goToStep(4);
                      }}
                      className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-muted hover:text-ink cursor-pointer"
                    >
                      Skip for now
                    </button>
                  ) : null}

                  {step === 4 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSkippedHealth(true);
                        goToStep(5);
                      }}
                      className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-muted hover:text-ink cursor-pointer"
                    >
                      Skip for now
                    </button>
                  ) : null}
                </div>

                {step < TOTAL_STEPS ? (
                  <motion.button
                    type="submit"
                    disabled={saving}
                    whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                    transition={{ type: "spring", stiffness: 260, damping: 24 }}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-6 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition hover:opacity-93 cursor-pointer disabled:opacity-60"
                  >
                    Continue
                  </motion.button>
                ) : (
                  <motion.button
                    type="submit"
                    disabled={saving}
                    whileTap={prefersReduced ? undefined : { scale: 0.985 }}
                    transition={{ type: "spring", stiffness: 260, damping: 24 }}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-6 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition hover:opacity-93 cursor-pointer disabled:opacity-60"
                  >
                    {saving ? "Entering…" : "Enter trckr →"}
                  </motion.button>
                )}
              </div>
            </form>
          </div>
        </motion.div>
      </div>
    </EditorialBackdrop>
  );
}
