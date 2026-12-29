"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ProgressBar } from "@/components/ui/progress-bar";
import { saveBodyStatsAction } from "@/lib/data/health-actions";
import {
  DEFAULT_BODY_STATS,
  buildQuickGapSuggestions,
  calculateNutrientGaps,
  calculateNutritionTargets,
  type ActivityLevel,
  type BiologicalSex,
  type BodyStatsProfile,
  type CustomRecommendationResponse,
  type DietPreference,
  type NutritionGoalMode,
} from "@/lib/health/nutrition-planner";
import type { MealEntry, NutritionTargets } from "@/lib/health/health-smart";
import { cn } from "@/lib/utils/cn";

const FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-divider/70 bg-paper px-3 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15";

export interface NutritionPlannerCardProps {
  initialStats?: BodyStatsProfile;
  currentWeightKg: number | null;
  workoutKcalToday: number;
  mealTotals: { kcal: number; protein_g: number; carbs_g: number; fats_g: number };
  onApplyTargets: (targets: NutritionTargets) => Promise<boolean>;
  onLogMeal: (meal: MealEntry) => Promise<boolean>;
  onNotify: (message: string, tone?: "success" | "error" | "neutral") => void;
}

export function NutritionPlannerCard({
  initialStats,
  currentWeightKg,
  workoutKcalToday,
  mealTotals,
  onApplyTargets,
  onLogMeal,
  onNotify,
}: NutritionPlannerCardProps) {
  const [stats, setStats] = useState<BodyStatsProfile>(() => ({
    ...(initialStats ?? DEFAULT_BODY_STATS),
    weightKg:
      currentWeightKg && currentWeightKg > 20
        ? currentWeightKg
        : initialStats?.weightKg ?? DEFAULT_BODY_STATS.weightKg,
  }));
  const [calcOpen, setCalcOpen] = useState(false);
  const [avoidInput, setAvoidInput] = useState("");
  const [savingStats, setSavingStats] = useState(false);

  // "What I Have" recommendation state
  const [availableText, setAvailableText] = useState("");
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [recResult, setRecResult] = useState<CustomRecommendationResponse | null>(null);
  const [loggingRec, setLoggingRec] = useState(false);

  const calculated = useMemo(
    () => calculateNutritionTargets(stats, workoutKcalToday),
    [stats, workoutKcalToday],
  );

  const gaps = useMemo(
    () =>
      calculateNutrientGaps(mealTotals, {
        kcal: calculated.kcal,
        protein_g: calculated.protein_g,
        carbs_g: calculated.carbs_g,
        fats_g: calculated.fats_g,
      }),
    [mealTotals, calculated],
  );

  const quickSuggestions = useMemo(
    () => buildQuickGapSuggestions(gaps, stats.diet, stats.avoidedFoods),
    [gaps, stats.diet, stats.avoidedFoods],
  );

  const addAvoidTag = () => {
    const cleaned = avoidInput.trim().toLowerCase();
    if (!cleaned || cleaned.length > 32) return;
    if (stats.avoidedFoods.includes(cleaned)) {
      setAvoidInput("");
      return;
    }
    setStats((prev) => ({
      ...prev,
      avoidedFoods: [...prev.avoidedFoods, cleaned].slice(0, 20),
    }));
    setAvoidInput("");
  };

  const removeAvoidTag = (tag: string) => {
    setStats((prev) => ({
      ...prev,
      avoidedFoods: prev.avoidedFoods.filter((t) => t !== tag),
    }));
  };

  const handleSaveAndApply = async () => {
    if (savingStats) return;
    setSavingStats(true);
    try {
      const savedStats = await saveBodyStatsAction(stats);
      if (!savedStats.ok) {
        onNotify(savedStats.error, "error");
        return;
      }
      const applied = await onApplyTargets({
        kcal: calculated.kcal,
        protein_g: calculated.protein_g,
        carbs_g: calculated.carbs_g,
        weeklyWorkouts: calculated.weeklyWorkouts,
      });
      if (applied) {
        setCalcOpen(false);
        onNotify(
          `Targets updated: ${calculated.kcal} kcal · ${calculated.protein_g}g protein.`,
          "success",
        );
      }
    } finally {
      setSavingStats(false);
    }
  };

  const handleGetSuggestions = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = availableText.trim();
    if (!text || recLoading) return;
    setRecError(null);
    setRecLoading(true);
    try {
      const res = await fetch("/api/health/nutrition-recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remaining_kcal: gaps.remainingKcal,
          remaining_protein_g: gaps.remainingProtein,
          remaining_carbs_g: gaps.remainingCarbs,
          remaining_fats_g: gaps.remainingFats,
          diet: stats.diet,
          avoided_foods: stats.avoidedFoods,
          available_items_text: text,
        }),
      });
      const json = (await res.json()) as CustomRecommendationResponse & { error?: string };
      if (!res.ok || !json.coveredMacros) {
        setRecError(json.error ?? "Could not generate suggestions right now.");
        return;
      }
      setRecResult(json);
    } catch {
      setRecError("No connection right now. Please try again.");
    } finally {
      setRecLoading(false);
    }
  };

  const handleLogMeal = async (meal: {
    label: string;
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fats_g: number;
    source: "ai" | "local";
  }) => {
    if (loggingRec) return;
    setLoggingRec(true);
    try {
      const ok = await onLogMeal({
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...meal,
      });
      if (ok) {
        setRecResult(null);
        setAvailableText("");
        onNotify(`Logged "${meal.label}".`, "success");
      }
    } finally {
      setLoggingRec(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 1. COLLAPSIBLE BODY STATS & TARGET CALCULATOR */}
      <div className="rounded-2xl border border-divider/70 bg-paper/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-heading text-lg font-medium text-ink">
              Body stats &amp; target calculator
            </h3>
            <p className="tabular-nums text-xs text-muted">
              BMR {calculated.bmr} · TDEE {calculated.baseTdee} + {calculated.workoutBurnToday} workout burn ={" "}
              <span className="font-semibold text-ink">{calculated.kcal} kcal</span>
            </p>
          </div>
          <button
            type="button"
            aria-expanded={calcOpen}
            onClick={() => setCalcOpen((v) => !v)}
            className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
          >
            {calcOpen ? "Hide calculator" : "Edit stats & goals"}
          </button>
        </div>

        {calcOpen ? (
          <div className="mt-4 flex flex-col gap-4 border-t border-divider/60 pt-4">
            <div className="grid grid-cols-2 gap-3 tablet:grid-cols-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="bs-weight" className="text-[11px] font-medium text-muted">
                  Weight (kg)
                </label>
                <input
                  id="bs-weight"
                  type="number"
                  min="30"
                  max="250"
                  step="0.5"
                  value={stats.weightKg}
                  onChange={(e) =>
                    setStats((p) => ({ ...p, weightKg: Number(e.target.value) || 0 }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="bs-height" className="text-[11px] font-medium text-muted">
                  Height (cm)
                </label>
                <input
                  id="bs-height"
                  type="number"
                  min="120"
                  max="230"
                  value={stats.heightCm}
                  onChange={(e) =>
                    setStats((p) => ({ ...p, heightCm: Number(e.target.value) || 0 }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="bs-age" className="text-[11px] font-medium text-muted">
                  Age
                </label>
                <input
                  id="bs-age"
                  type="number"
                  min="14"
                  max="95"
                  value={stats.age}
                  onChange={(e) =>
                    setStats((p) => ({ ...p, age: Number(e.target.value) || 0 }))
                  }
                  className={FIELD_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="bs-sex" className="text-[11px] font-medium text-muted">
                  Sex (BMR)
                </label>
                <select
                  id="bs-sex"
                  value={stats.sex}
                  onChange={(e) =>
                    setStats((p) => ({ ...p, sex: e.target.value as BiologicalSex }))
                  }
                  className={FIELD_CLASS}
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
            </div>

            {/* Activity level */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-muted">Activity level</span>
              <div className="flex flex-wrap gap-2">
                {([
                  { id: "sedentary", label: "Sedentary" },
                  { id: "moderate", label: "Moderate" },
                  { id: "active", label: "Active / Gym 4–6×" },
                ] as ReadonlyArray<{ id: ActivityLevel; label: string }>).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={stats.activity === a.id}
                    onClick={() => setStats((p) => ({ ...p, activity: a.id }))}
                    className={cn(
                      "min-h-[44px] rounded-full border px-4 text-xs font-semibold transition cursor-pointer",
                      stats.activity === a.id
                        ? "border-transparent bg-btn-primary-bg text-btn-primary-fg"
                        : "border-divider bg-surface text-ink hover:border-sage/50",
                    )}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Goal pills + Diet preference */}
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
                      aria-pressed={stats.goal === g.id}
                      onClick={() => setStats((p) => ({ ...p, goal: g.id }))}
                      className={cn(
                        "min-h-[44px] rounded-full border px-4 text-xs font-semibold transition cursor-pointer",
                        stats.goal === g.id
                          ? "border-transparent bg-btn-primary-bg text-btn-primary-fg"
                          : "border-divider bg-surface text-ink hover:border-sage/50",
                      )}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-muted">Diet preference</span>
                <div className="flex flex-wrap gap-2">
                  {([
                    { id: "vegetarian", label: "Vegetarian" },
                    { id: "non-vegetarian", label: "Non-Vegetarian" },
                    { id: "vegan", label: "Vegan" },
                  ] as ReadonlyArray<{ id: DietPreference; label: string }>).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={stats.diet === d.id}
                      onClick={() => setStats((p) => ({ ...p, diet: d.id }))}
                      className={cn(
                        "min-h-[44px] rounded-full border px-4 text-xs font-semibold transition cursor-pointer",
                        stats.diet === d.id
                          ? "border-sage-deep bg-sage-soft text-sage-deep"
                          : "border-divider bg-surface text-ink hover:border-sage/50",
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Foods to avoid tags */}
            <div className="flex flex-col gap-2">
              <label htmlFor="bs-avoid" className="text-[11px] font-medium text-muted">
                Foods to avoid (optional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {stats.avoidedFoods.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeAvoidTag(tag)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-danger/30 bg-danger-bg px-3 text-xs font-medium text-danger cursor-pointer"
                  >
                    <span>{tag}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  id="bs-avoid"
                  type="text"
                  value={avoidInput}
                  onChange={(e) => setAvoidInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addAvoidTag();
                    }
                  }}
                  placeholder="e.g. paneer, mushrooms"
                  className={FIELD_CLASS}
                />
                <button
                  type="button"
                  onClick={addAvoidTag}
                  className="min-h-[44px] shrink-0 rounded-xl border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider/60 pt-3">
              <p className="tabular-nums text-xs text-muted">
                Target:{" "}
                <strong className="text-ink">{calculated.kcal} kcal</strong> ·{" "}
                <strong className="text-ink">{calculated.protein_g}g P</strong> ·{" "}
                <strong className="text-ink">{calculated.carbs_g}g C</strong> ·{" "}
                <strong className="text-ink">{calculated.fats_g}g F</strong>
              </p>
              <button
                type="button"
                disabled={savingStats}
                onClick={() => void handleSaveAndApply()}
                className="min-h-[44px] rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
              >
                {savingStats ? "Saving…" : "Save & apply targets"}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* 2. NUTRIENT GAP TRACKER */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/70 bg-paper/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-heading text-lg font-medium text-ink">
            Nutrient gap tracker
          </h3>
          <span
            className={cn(
              "inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold tabular-nums",
              gaps.isShort
                ? "border border-[var(--gold-border)] bg-[var(--gold-surface)] text-[var(--gold-text)]"
                : "bg-sage-soft text-sage-deep",
            )}
          >
            {gaps.summaryBadge}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 tablet:grid-cols-2 laptop:grid-cols-4">
          {([
            { label: "Calories", val: mealTotals.kcal, max: calculated.kcal, unit: "kcal" },
            { label: "Protein", val: mealTotals.protein_g, max: calculated.protein_g, unit: "g" },
            { label: "Carbs", val: mealTotals.carbs_g, max: calculated.carbs_g, unit: "g" },
            { label: "Fats", val: mealTotals.fats_g, max: calculated.fats_g, unit: "g" },
          ] as const).map((item) => (
            <div key={item.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">{item.label}</span>
                <span className="tabular-nums text-muted">
                  {Math.round(item.val)} / {item.max} {item.unit}
                </span>
              </div>
              <ProgressBar value={item.val} max={item.max} label={`${item.label} progress`} />
            </div>
          ))}
        </div>

        {quickSuggestions.length > 0 ? (
          <div className="mt-1 flex flex-col gap-2 border-t border-divider/60 pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Fill the gap ({stats.diet})
            </span>
            <div className="grid grid-cols-1 gap-2 laptop:grid-cols-3">
              {quickSuggestions.map((s) => (
                <button
                  key={s.title}
                  type="button"
                  disabled={loggingRec}
                  onClick={() =>
                    void handleLogMeal({
                      label: s.title,
                      kcal: s.kcal,
                      protein_g: s.protein_g,
                      carbs_g: s.carbs_g,
                      fats_g: s.fats_g,
                      source: "local",
                    })
                  }
                  className="flex min-h-[44px] flex-col items-start gap-0.5 rounded-xl border border-divider/70 bg-surface px-3.5 py-2.5 text-left transition hover:border-sage/50 cursor-pointer"
                >
                  <span className="text-xs font-semibold text-ink">{s.title}</span>
                  <span className="tabular-nums text-[11px] text-muted">{s.macrosText} · Tap to log</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* 3. CUSTOM "WHAT I HAVE" RECOMMENDATION ENGINE */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/70 bg-paper/70 p-4">
        <div>
          <h3 className="font-heading text-lg font-medium text-ink">
            What I have right now
          </h3>
          <p className="text-xs text-muted">
            Type whatever is in your kitchen and we&apos;ll shape portions to close today&apos;s gap.
          </p>
        </div>

        <form onSubmit={handleGetSuggestions} className="flex flex-col gap-2 tablet:flex-row">
          <label htmlFor="what-i-have-input" className="sr-only">
            Foods you currently have
          </label>
          <input
            id="what-i-have-input"
            type="text"
            value={availableText}
            onChange={(e) => setAvailableText(e.target.value)}
            placeholder="Type what you have (e.g. '6 rotis, daal, rice, banana, protein powder')"
            className={cn(FIELD_CLASS, "flex-1")}
          />
          <button
            type="submit"
            disabled={recLoading || !availableText.trim()}
            className="min-h-[44px] shrink-0 rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-55"
          >
            {recLoading ? "Thinking…" : "Get suggestions"}
          </button>
        </form>

        {recError ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {recError}
          </p>
        ) : null}

        {recResult ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-sage/35 bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="font-heading text-base font-medium text-ink">
                  {recResult.mealTitle}
                </h4>
                <p className="tabular-nums text-xs text-muted">
                  ~{recResult.coveredMacros.kcal} kcal · {recResult.coveredMacros.protein_g}g P ·{" "}
                  {recResult.coveredMacros.carbs_g}g C · {recResult.coveredMacros.fats_g}g F
                </p>
              </div>
              <button
                type="button"
                disabled={loggingRec}
                onClick={() =>
                  void handleLogMeal({
                    label: recResult.mealTitle,
                    kcal: recResult.coveredMacros.kcal,
                    protein_g: recResult.coveredMacros.protein_g,
                    carbs_g: recResult.coveredMacros.carbs_g,
                    fats_g: recResult.coveredMacros.fats_g,
                    source: recResult.provider === "local" ? "local" : "ai",
                  })
                }
                className="min-h-[44px] rounded-full bg-btn-primary-bg px-4 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
              >
                {loggingRec ? "Logging…" : "Log this meal"}
              </button>
            </div>

            {recResult.portionPlan.length > 0 ? (
              <ul className="flex flex-col gap-1 text-xs text-ink">
                {recResult.portionPlan.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sage" aria-hidden="true" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {recResult.budgetAddOns.length > 0 ? (
              <div className="rounded-xl border border-divider/60 bg-paper/70 px-3 py-2 text-xs text-muted">
                <strong className="text-ink">Budget add-ons: </strong>
                {recResult.budgetAddOns.join(" · ")}
              </div>
            ) : null}

            {recResult.summaryNote ? (
              <p className="text-xs font-medium text-sage-deep">{recResult.summaryNote}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
