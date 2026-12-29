"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  addWorkoutAction,
  deleteWorkoutAction,
  restoreWorkoutAction,
  updateHealthTargetsAction,
  updateStepsTargetAction,
  upsertHealthFieldAction,
} from "@/lib/data/health-actions";
import {
  addDays,
  formatDateByPattern,
  formatRelativeDayLabel,
} from "@/lib/dates";
import {
  buildHealthMonitorNote,
  calculateWeightedHealthScore,
  estimateWorkoutCalories,
  parseMealNotesPayload,
  serializeMealNotesPayload,
  sumMealTotals,
  totalWorkoutCaloriesForDay,
  waterToMl,
  WORKOUT_DURATIONS,
  WORKOUT_TYPES,
  type MealEntry,
  type NutritionTargets,
  type ParsedWorkoutResult,
  type StructuredMealNotesPayload,
} from "@/lib/health/health-smart";
import { cn } from "@/lib/utils/cn";
import type { SupportedDateFormat } from "@/types/date";
import type { HealthLog, HealthPageData, WorkoutLog } from "@/types/health";
import {
  SleepArcDialCard,
  StepsRingCard,
  WaterGlassBottleCard,
  WeeklyTestTubeChartCard,
} from "./health-widgets";
import { NutritionPlannerCard } from "./nutrition-planner-card";

export interface HealthClientProps {
  data: HealthPageData;
  dateFormat: SupportedDateFormat;
}

const WEEKDAY_SHORT_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function weekdayShortFromDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  return WEEKDAY_SHORT_LABEL[d.getUTCDay()] ?? dateStr.slice(5);
}

export function HealthClient({ data, dateFormat }: HealthClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();

  const initialPayload = useMemo(
    () => parseMealNotesPayload(data.log?.meal_notes),
    [data.log?.meal_notes],
  );

  // Track date switches cleanly without effect-induced resets while typing.
  const [prevDate, setPrevDate] = useState(data.selectedDate);
  const [waterMl, setWaterMl] = useState(() =>
    data.log ? waterToMl(data.log.water_value, data.log.water_unit) : 0,
  );
  const [sleepHours, setSleepHours] = useState<number>(data.log?.sleep_hours ?? 0);
  const [steps, setSteps] = useState<number>(data.log?.steps ?? 0);
  const [weightText, setWeightText] = useState(
    data.log?.weight !== null && data.log?.weight !== undefined
      ? String(data.log.weight)
      : "",
  );
  const [payload, setPayload] = useState<StructuredMealNotesPayload>(initialPayload);
  const [workouts, setWorkouts] = useState<WorkoutLog[]>(data.workouts);
  const [recentWorkouts, setRecentWorkouts] = useState<WorkoutLog[]>(
    data.recentWorkouts,
  );

  // Keep refs for debounced sleep saves and rollback.
  const sleepSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedSleepRef = useRef<number>(data.log?.sleep_hours ?? 0);

  // Score breakdown toggle
  const [showScoreBreakdown, setShowScoreBreakdown] = useState(false);

  // Workout composer state
  const [selectedWorkoutType, setSelectedWorkoutType] = useState<string>("Gym");
  const [selectedDuration, setSelectedDuration] = useState<number>(45);
  const [customKcalText, setCustomKcalText] = useState<string>(() =>
    String(estimateWorkoutCalories("Gym", 45)),
  );
  const [kcalManuallyEdited, setKcalManuallyEdited] = useState(false);
  const [addingWorkout, setAddingWorkout] = useState(false);
  const [workoutText, setWorkoutText] = useState("");
  const [parsingWorkout, setParsingWorkout] = useState(false);
  const [parsedWorkout, setParsedWorkout] = useState<ParsedWorkoutResult | null>(null);
  const [workoutParseError, setWorkoutParseError] = useState<string | null>(null);

  // Meals composer state
  const [mealInput, setMealInput] = useState("");
  const [parsingMeal, setParsingMeal] = useState(false);
  const [mealError, setMealError] = useState<string | null>(null);

  // Inline meal edit state
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editKcal, setEditKcal] = useState("");
  const [editProtein, setEditProtein] = useState("");
  const [editCarbs, setEditCarbs] = useState("");
  const [editFats, setEditFats] = useState("");

  // Targets dialogs
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [liveStepsTarget, setLiveStepsTarget] = useState(data.targets.steps_target);
  const [prevPropStepsTarget, setPrevPropStepsTarget] = useState(
    data.targets.steps_target,
  );
  const [waterTarget, setWaterTarget] = useState(String(data.targets.water_target));
  const [stepsTarget, setStepsTarget] = useState(String(data.targets.steps_target));
  if (data.targets.steps_target !== prevPropStepsTarget) {
    setPrevPropStepsTarget(data.targets.steps_target);
    setLiveStepsTarget(data.targets.steps_target);
    setStepsTarget(String(data.targets.steps_target));
  }
  const [sleepTarget, setSleepTarget] = useState(
    data.targets.sleep_target !== null ? String(data.targets.sleep_target) : "",
  );
  const [targetsError, setTargetsError] = useState<string | null>(null);
  const [savingTargets, setSavingTargets] = useState(false);

  const [nutritionOpen, setNutritionOpen] = useState(false);
  const [kcalTargetDraft, setKcalTargetDraft] = useState(
    String(initialPayload.targets.kcal),
  );
  const [proteinTargetDraft, setProteinTargetDraft] = useState(
    String(initialPayload.targets.protein_g),
  );
  const [carbsTargetDraft, setCarbsTargetDraft] = useState(
    String(initialPayload.targets.carbs_g),
  );
  const [weeklyWorkoutsDraft, setWeeklyWorkoutsDraft] = useState(
    String(initialPayload.targets.weeklyWorkouts),
  );
  const [nutritionError, setNutritionError] = useState<string | null>(null);

  // Weight save indicator
  const [savingWeight, setSavingWeight] = useState(false);

  if (data.selectedDate !== prevDate) {
    setPrevDate(data.selectedDate);
    setWaterMl(data.log ? waterToMl(data.log.water_value, data.log.water_unit) : 0);
    setSleepHours(data.log?.sleep_hours ?? 0);
    setSteps(data.log?.steps ?? 0);
    setWeightText(
      data.log?.weight !== null && data.log?.weight !== undefined
        ? String(data.log.weight)
        : "",
    );
    setPayload(parseMealNotesPayload(data.log?.meal_notes));
    setWorkouts(data.workouts);
    setRecentWorkouts(data.recentWorkouts);
    setEditingMealId(null);
    setMealError(null);
  }

  useEffect(() => {
    lastSavedSleepRef.current = data.log?.sleep_hours ?? 0;
  }, [data.selectedDate, data.log?.sleep_hours]);

  useEffect(() => {
    return () => {
      if (sleepSaveTimerRef.current) clearTimeout(sleepSaveTimerRef.current);
    };
  }, []);

  const sleepGoalHours = data.targets.sleep_target ?? 8;

  const navigateDate = (nextDate: string | null) => {
    if (!nextDate) return;
    router.push(`/health?date=${nextDate}`);
  };

  // Build optimistic current-day log for score and test-tube chart.
  const optimisticLog: HealthLog = useMemo(
    () => ({
      id: data.log?.id ?? "optimistic",
      user_id: data.log?.user_id ?? "",
      local_date: data.selectedDate,
      water_value: waterMl,
      water_unit: "ml",
      sleep_hours: sleepHours > 0 ? sleepHours : null,
      steps,
      meal_notes: data.log?.meal_notes ?? null,
      weight: weightText.trim() ? Number(weightText) || null : null,
      created_at: data.log?.created_at ?? "",
      updated_at: data.log?.updated_at ?? "",
      deleted_at: null,
      version: data.log?.version ?? 1,
    }),
    [data.log, data.selectedDate, waterMl, sleepHours, steps, weightText],
  );

  const liveRecentLogs = useMemo(() => {
    const filtered = data.recentLogs.filter((l) => l.local_date !== data.selectedDate);
    return [...filtered, optimisticLog];
  }, [data.recentLogs, data.selectedDate, optimisticLog]);

  const mealTotals = useMemo(() => sumMealTotals(payload.meals), [payload.meals]);

  const todayWorkoutKcal = useMemo(
    () => totalWorkoutCaloriesForDay(workouts, payload.workoutCalories),
    [workouts, payload.workoutCalories],
  );

  const scoreInfo = useMemo(
    () =>
      calculateWeightedHealthScore({
        log: optimisticLog,
        waterTargetGlasses: data.targets.water_target,
        stepsTarget: liveStepsTarget,
        sleepTargetHours: sleepGoalHours,
        mealsTotals: { kcal: mealTotals.kcal, protein_g: mealTotals.protein_g },
        nutritionTargets: payload.targets,
        workoutsThisWeekCount: recentWorkouts.length,
      }),
    [
      optimisticLog,
      data.targets.water_target,
      liveStepsTarget,
      sleepGoalHours,
      mealTotals.kcal,
      mealTotals.protein_g,
      payload.targets,
      recentWorkouts.length,
    ],
  );

  const healthMonitorSentence = useMemo(
    () =>
      buildHealthMonitorNote({
        kcalEaten: mealTotals.kcal,
        proteinEaten: mealTotals.protein_g,
        workoutKcalBurnt: todayWorkoutKcal,
        targets: payload.targets,
      }),
    [mealTotals.kcal, mealTotals.protein_g, todayWorkoutKcal, payload.targets],
  );

  // Optimistic handlers
  const handleChangeWater = async (
    nextMl: number,
    preferredUnit: "glass" | "ml",
  ) => {
    const prev = waterMl;
    setWaterMl(nextMl);
    const valueToStore =
      preferredUnit === "ml" ? Math.round(nextMl) : Math.round((nextMl / 250) * 100) / 100;
    const res = await upsertHealthFieldAction({
      local_date: data.selectedDate,
      water_value: valueToStore,
      water_unit: preferredUnit,
    });
    if (!res.ok) {
      setWaterMl(prev);
      show({ message: res.error, tone: "error" });
    }
  };

  const handleChangeSleep = (nextHours: number) => {
    setSleepHours(nextHours);
    if (sleepSaveTimerRef.current) clearTimeout(sleepSaveTimerRef.current);
    sleepSaveTimerRef.current = setTimeout(() => {
      const rollbackVal = lastSavedSleepRef.current;
      void upsertHealthFieldAction({
        local_date: data.selectedDate,
        sleep_hours: nextHours > 0 ? nextHours : null,
      }).then((res) => {
        if (!res.ok) {
          setSleepHours(rollbackVal);
          show({ message: res.error, tone: "error" });
          return;
        }
        lastSavedSleepRef.current = nextHours;
      });
    }, 280);
  };

  const handleChangeSteps = async (nextSteps: number) => {
    const prev = steps;
    setSteps(nextSteps);
    const res = await upsertHealthFieldAction({
      local_date: data.selectedDate,
      steps: nextSteps,
    });
    if (!res.ok) {
      setSteps(prev);
      show({ message: res.error, tone: "error" });
    }
  };

  const handleSetStepsGoal = async (nextGoal: number) => {
    if (!Number.isInteger(nextGoal) || nextGoal <= 0 || nextGoal > 100_000) {
      return;
    }
    const prev = liveStepsTarget;
    setLiveStepsTarget(nextGoal);
    setStepsTarget(String(nextGoal));
    const res = await updateStepsTargetAction(nextGoal);
    if (!res.ok) {
      setLiveStepsTarget(prev);
      setStepsTarget(String(prev));
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Step goal updated to ${nextGoal.toLocaleString()}`,
      tone: "success",
    });
    router.refresh();
  };

  const persistPayload = async (
    nextPayload: StructuredMealNotesPayload,
    prevPayload: StructuredMealNotesPayload,
    successMsg?: string,
  ): Promise<boolean> => {
    setPayload(nextPayload);
    const res = await upsertHealthFieldAction({
      local_date: data.selectedDate,
      meal_notes: serializeMealNotesPayload(nextPayload),
    });
    if (!res.ok) {
      setPayload(prevPayload);
      show({ message: res.error, tone: "error" });
      return false;
    }
    if (successMsg) show({ message: successMsg, tone: "success" });
    return true;
  };

  // Workout handlers
  const handleSelectWorkoutType = (type: string) => {
    setSelectedWorkoutType(type);
    if (!kcalManuallyEdited) {
      setCustomKcalText(String(estimateWorkoutCalories(type, selectedDuration)));
    }
  };

  const handleSelectDuration = (mins: number) => {
    setSelectedDuration(mins);
    if (!kcalManuallyEdited) {
      setCustomKcalText(String(estimateWorkoutCalories(selectedWorkoutType, mins)));
    }
  };

  const handleCalculateWorkout = async () => {
    const raw = workoutText.trim();
    if (!raw || parsingWorkout) return;
    setWorkoutParseError(null);
    setParsingWorkout(true);
    try {
      const weightNum = Number(weightText.trim());
      const res = await fetch("/api/health/parse-workout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: raw,
          durationMinutes: selectedDuration,
          bodyWeightKg: Number.isFinite(weightNum) && weightNum > 20 ? weightNum : undefined,
        }),
      });
      const json = (await res.json()) as ParsedWorkoutResult & {
        provider?: string;
        error?: string;
      };
      if (!res.ok || !json.breakdown) {
        setWorkoutParseError(json.error ?? "Could not calculate workout right now.");
        return;
      }
      setParsedWorkout(json);
      setCustomKcalText(String(json.estimated_kcal));
      setKcalManuallyEdited(true);
      setSelectedDuration(json.estimated_minutes);
      show({
        message:
          json.provider === "local"
            ? `Estimated ${json.estimated_kcal} kcal locally — edit anytime.`
            : `Calculated ${json.estimated_kcal} kcal for "${json.summary}".`,
        tone: "success",
      });
    } catch {
      setWorkoutParseError("No connection right now. Please try again.");
    } finally {
      setParsingWorkout(false);
    }
  };

  const handleLogWorkout = async () => {
    if (addingWorkout) return;
    setAddingWorkout(true);
    try {
      const kcalNum = Math.max(
        0,
        Math.round(
          Number(customKcalText) ||
            estimateWorkoutCalories(selectedWorkoutType, selectedDuration),
        ),
      );
      const res = await addWorkoutAction({
        local_date: data.selectedDate,
        workout_type: selectedWorkoutType,
        duration_minutes: String(selectedDuration),
      });
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      setWorkouts((prev) => [res.workout, ...prev]);
      setRecentWorkouts((prev) => [res.workout, ...prev]);
      setKcalManuallyEdited(false);

      const nextPayload: StructuredMealNotesPayload = {
        ...payload,
        workoutCalories: {
          ...payload.workoutCalories,
          [res.workout.id]: kcalNum,
        },
        ...(parsedWorkout
          ? {
              workoutDetails: {
                ...(payload.workoutDetails ?? {}),
                [res.workout.id]: {
                  summary: parsedWorkout.summary,
                  breakdown: parsedWorkout.breakdown,
                },
              },
            }
          : {}),
      };
      const saved = await persistPayload(
        nextPayload,
        payload,
        `Logged ${res.workout.workout_type} · ${res.workout.duration_minutes}m · ${kcalNum} kcal`,
      );
      if (saved) {
        setWorkoutText("");
        setParsedWorkout(null);
        setWorkoutParseError(null);
      }
    } finally {
      setAddingWorkout(false);
    }
  };

  const handleDeleteWorkout = async (workout: WorkoutLog) => {
    const prevWorkouts = workouts;
    const prevRecent = recentWorkouts;
    setWorkouts((list) => list.filter((w) => w.id !== workout.id));
    setRecentWorkouts((list) => list.filter((w) => w.id !== workout.id));

    const res = await deleteWorkoutAction(workout.id);
    if (!res.ok) {
      setWorkouts(prevWorkouts);
      setRecentWorkouts(prevRecent);
      show({ message: res.error, tone: "error" });
      return;
    }

    show({
      message: `Removed "${workout.workout_type}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreWorkoutAction(workout.id).then((r) => {
          if (r.ok) {
            if (r.workout.local_date === data.selectedDate) {
              setWorkouts((list) => [r.workout, ...list]);
            }
            setRecentWorkouts((list) => [r.workout, ...list]);
            router.refresh();
          }
        });
      },
    });
  };

  // Meal handlers
  const handleAddMeal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = mealInput.trim();
    if (!text || parsingMeal) return;
    setMealError(null);
    setParsingMeal(true);
    try {
      const response = await fetch("/api/health/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const json = (await response.json()) as {
        meal?: MealEntry;
        provider?: string;
        error?: string;
      };
      if (!response.ok || !json.meal) {
        setMealError(json.error ?? "Could not calculate macros right now.");
        return;
      }

      const nextPayload: StructuredMealNotesPayload = {
        ...payload,
        meals: [...payload.meals, json.meal],
      };
      const saved = await persistPayload(
        nextPayload,
        payload,
        json.provider === "local"
          ? "Added using local estimate — tap Edit to adjust."
          : "Added meal macros.",
      );
      if (saved) setMealInput("");
    } catch {
      setMealError("No connection right now. Please try again.");
    } finally {
      setParsingMeal(false);
    }
  };

  const beginEditMeal = (meal: MealEntry) => {
    setEditingMealId(meal.id);
    setEditLabel(meal.label);
    setEditKcal(String(meal.kcal));
    setEditProtein(String(meal.protein_g));
    setEditCarbs(String(meal.carbs_g));
    setEditFats(String(meal.fats_g));
  };

  const handleSaveMealEdit = async () => {
    if (!editingMealId) return;
    const label = editLabel.trim();
    if (!label) return;
    const updatedMeal: MealEntry = {
      id: editingMealId,
      label: label.slice(0, 140),
      kcal: Math.max(0, Math.round(Number(editKcal) || 0)),
      protein_g: Math.max(0, Math.round((Number(editProtein) || 0) * 10) / 10),
      carbs_g: Math.max(0, Math.round((Number(editCarbs) || 0) * 10) / 10),
      fats_g: Math.max(0, Math.round((Number(editFats) || 0) * 10) / 10),
      source: "manual",
    };
    const nextPayload: StructuredMealNotesPayload = {
      ...payload,
      meals: payload.meals.map((m) => (m.id === editingMealId ? updatedMeal : m)),
    };
    const ok = await persistPayload(nextPayload, payload, "Meal updated.");
    if (ok) setEditingMealId(null);
  };

  const handleDeleteMeal = async (meal: MealEntry) => {
    const prevPayload = payload;
    const nextPayload: StructuredMealNotesPayload = {
      ...payload,
      meals: payload.meals.filter((m) => m.id !== meal.id),
    };
    const ok = await persistPayload(nextPayload, prevPayload);
    if (!ok) return;
    show({
      message: `Removed "${meal.label}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void persistPayload(prevPayload, nextPayload, "Meal restored.");
      },
    });
  };

  const handleSaveWeight = async () => {
    if (savingWeight) return;
    const trimmed = weightText.trim();
    if (trimmed !== "") {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 500) {
        show({ message: "Enter a valid weight greater than 0.", tone: "error" });
        return;
      }
    }
    setSavingWeight(true);
    try {
      const res = await upsertHealthFieldAction({
        local_date: data.selectedDate,
        weight: trimmed === "" ? null : Number(trimmed),
      });
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      show({ message: "Weight saved.", tone: "success" });
    } finally {
      setSavingWeight(false);
    }
  };

  const handleSaveTargets = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingTargets) return;
    setTargetsError(null);
    setSavingTargets(true);
    try {
      const res = await updateHealthTargetsAction({
        water_target: waterTarget,
        steps_target: stepsTarget,
        sleep_target: sleepTarget,
      });
      if (!res.ok) {
        setTargetsError(res.error);
        return;
      }
      setTargetsOpen(false);
      setLiveStepsTarget(res.targets.steps_target);
      show({ message: "Daily targets updated.", tone: "success" });
      router.refresh();
    } finally {
      setSavingTargets(false);
    }
  };

  const handleSaveNutritionTargets = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const kcal = Math.round(Number(kcalTargetDraft));
    const protein_g = Math.round(Number(proteinTargetDraft));
    const carbs_g = Math.round(Number(carbsTargetDraft));
    const weeklyWorkouts = Math.round(Number(weeklyWorkoutsDraft));
    if (
      !Number.isFinite(kcal) ||
      kcal < 500 ||
      kcal > 10000 ||
      !Number.isFinite(protein_g) ||
      protein_g < 10 ||
      protein_g > 500 ||
      !Number.isFinite(carbs_g) ||
      carbs_g < 10 ||
      carbs_g > 1000 ||
      !Number.isFinite(weeklyWorkouts) ||
      weeklyWorkouts < 1 ||
      weeklyWorkouts > 21
    ) {
      setNutritionError("Enter realistic positive daily and weekly targets.");
      return;
    }
    const nextTargets: NutritionTargets = {
      kcal,
      protein_g,
      carbs_g,
      weeklyWorkouts,
    };
    const nextPayload: StructuredMealNotesPayload = {
      ...payload,
      targets: nextTargets,
    };
    const ok = await persistPayload(nextPayload, payload, "Nutrition goals saved.");
    if (ok) {
      setNutritionOpen(false);
      setNutritionError(null);
    }
  };

  const netKcal = Math.max(0, mealTotals.kcal - todayWorkoutKcal);
  const weeklyWorkoutGoal = Math.max(1, payload.targets.weeklyWorkouts);
  const weeklyRingPct = Math.min(
    100,
    (recentWorkouts.length / weeklyWorkoutGoal) * 100,
  );
  const weeklyRingRadius = 26;
  const weeklyRingCirc = 2 * Math.PI * weeklyRingRadius;
  const weeklyRingOffset = weeklyRingCirc * (1 - weeklyRingPct / 100);

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Subtle atmospheric mountain header with Health title + live Priority-Weighted Score */}
      <header className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-6 py-6 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-8 tablet:py-7">
        {/* Pastel mountain silhouette peek (decorative) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 900 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-35"
        >
          <path
            d="M0 120 L0 74 Q140 28 290 66 T610 52 T900 72 L900 120 Z"
            fill="var(--mist)"
            fillOpacity="0.4"
          />
          <path
            d="M0 120 L0 88 Q180 54 360 84 T720 68 L900 84 L900 120 Z"
            fill="var(--sage)"
            fillOpacity="0.28"
          />
        </svg>

        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-4xl">
              Health
            </h1>
            <p className="text-sm text-muted">
              Calm daily tracking for hydration, rest, movement, and nutrition.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowScoreBreakdown((prev) => !prev)}
            aria-expanded={showScoreBreakdown}
            className="inline-flex min-h-[44px] flex-wrap items-center gap-2.5 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-4 py-2 text-left shadow-[var(--shadow-1)] backdrop-blur-md transition hover:border-sage/50 cursor-pointer"
          >
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-sage-deep" aria-hidden="true" />
            <span className="tabular-nums font-heading text-lg font-medium leading-none text-ink">
              {scoreInfo.score}%
            </span>
            <span className="text-xs font-medium text-muted">
              {scoreInfo.label}
            </span>
          </button>
        </div>

        {showScoreBreakdown ? (
          <div className="relative mt-4 grid grid-cols-2 gap-2 rounded-2xl border border-divider/60 bg-[var(--glass-bg-strong)] p-3 text-xs tablet:grid-cols-5">
            {[
              { label: "Meals (40%)", value: scoreInfo.mealsPct },
              { label: "Workouts (25%)", value: scoreInfo.workoutsPct },
              { label: "Sleep (20%)", value: scoreInfo.sleepPct },
              { label: "Water (10%)", value: scoreInfo.waterPct },
              { label: "Steps (5%)", value: scoreInfo.stepsPct },
            ].map((item) => (
              <div key={item.label} className="flex flex-col gap-0.5">
                <span className="text-muted">{item.label}</span>
                <span className="tabular-nums font-semibold text-ink">{item.value}%</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Compact date navigation bar */}
        <div className="relative mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <IconButton
              aria-label="Previous day"
              variant="secondary"
              onClick={() => navigateDate(addDays(data.selectedDate, -1))}
              icon={
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M12.5 5L7.5 10L12.5 15" />
                </svg>
              }
            />
            <span className="tabular-nums px-1 text-sm font-semibold text-ink">
              {formatRelativeDayLabel(data.selectedDate, data.today)} ·{" "}
              {formatDateByPattern(data.selectedDate, dateFormat)}
            </span>
            <IconButton
              aria-label="Next day"
              variant="secondary"
              onClick={() => navigateDate(addDays(data.selectedDate, 1))}
              icon={
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M7.5 5L12.5 10L7.5 15" />
                </svg>
              }
            />
            {data.selectedDate !== data.today ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigateDate(data.today)}
              >
                Today
              </Button>
            ) : null}
          </div>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setWaterTarget(String(data.targets.water_target));
              setStepsTarget(String(liveStepsTarget));
              setSleepTarget(
                data.targets.sleep_target !== null
                  ? String(data.targets.sleep_target)
                  : "",
              );
              setTargetsError(null);
              setTargetsOpen(true);
            }}
          >
            Edit targets
          </Button>
        </div>
      </header>

      {data.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* ROW 1: Water | Sleep | This Week Test-Tube Chart */}
      <section
        aria-label="Core daily vitals"
        className="grid gap-5 tablet:grid-cols-2 laptop:grid-cols-3"
      >
        <WaterGlassBottleCard
          waterMl={waterMl}
          targetGlasses={data.targets.water_target}
          onChangeMl={(nextMl, unit) => void handleChangeWater(nextMl, unit)}
        />
        <SleepArcDialCard
          sleepHours={sleepHours}
          goalHours={sleepGoalHours}
          onChangeSleep={handleChangeSleep}
        />
        <div className="tablet:col-span-2 laptop:col-span-1">
          <WeeklyTestTubeChartCard
            recentDays={data.recentDays}
            recentLogs={liveRecentLogs}
            sleepGoalHours={sleepGoalHours}
            waterGoalGlasses={data.targets.water_target}
          />
        </div>
      </section>

      {/* ROW 2: Steps Ring (1/3) | Smart Workouts & Calorie Summary (2/3) */}
      <section
        aria-label="Movement and workouts"
        className="grid gap-5 laptop:grid-cols-3"
      >
        <StepsRingCard
          steps={steps}
          target={liveStepsTarget}
          onChangeSteps={(next) => void handleChangeSteps(next)}
          onSetGoal={(nextGoal) => void handleSetStepsGoal(nextGoal)}
        />

        <article className="flex h-full flex-col justify-between gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-2 tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="relative flex h-[64px] w-[64px] shrink-0 items-center justify-center">
                <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
                  <circle
                    cx="32"
                    cy="32"
                    r={weeklyRingRadius}
                    fill="none"
                    stroke="var(--divider)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r={weeklyRingRadius}
                    fill="none"
                    stroke="var(--apricot)"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={weeklyRingCirc}
                    strokeDashoffset={weeklyRingOffset}
                    transform="rotate(-90 32 32)"
                    className="transition-[stroke-dashoffset] duration-300"
                  />
                </svg>
                <span className="tabular-nums absolute font-heading text-lg font-medium text-ink">
                  {recentWorkouts.length}
                </span>
              </div>
              <div className="flex flex-col">
                <h2 className="font-heading text-xl font-medium text-ink">
                  Workouts
                </h2>
                <span className="tabular-nums text-xs text-muted">
                  {recentWorkouts.length} of {weeklyWorkoutGoal} this week
                </span>
              </div>
            </div>

            <div className="inline-flex min-h-[40px] items-center rounded-full border border-divider/70 bg-bg/70 px-3.5 text-xs font-semibold text-ink tabular-nums">
              {todayWorkoutKcal} kcal burnt today
            </div>
          </div>

          {/* Exercise type selector */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Activity
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Workout type">
              {WORKOUT_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={selectedWorkoutType === type}
                  onClick={() => handleSelectWorkoutType(type)}
                  className={cn(
                    "min-h-[44px] rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                    selectedWorkoutType === type
                      ? "border-sage-deep bg-sage-soft text-ink"
                      : "border-divider bg-surface text-muted hover:text-ink",
                  )}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          {/* Duration selector + auto-estimated kcal + Log button */}
          <div className="flex flex-col gap-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Duration &amp; estimated burn
            </span>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Workout duration">
              {WORKOUT_DURATIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  aria-pressed={selectedDuration === mins}
                  onClick={() => handleSelectDuration(mins)}
                  className={cn(
                    "min-h-[44px] rounded-full border px-3.5 text-xs font-semibold tabular-nums transition cursor-pointer",
                    selectedDuration === mins
                      ? "border-sage-deep bg-sage-soft text-ink"
                      : "border-divider bg-surface text-muted hover:text-ink",
                  )}
                >
                  {mins}m
                </button>
              ))}
            </div>

            {/* Free-text smart workout parser for Gym / Other */}
            {selectedWorkoutType === "Gym" || selectedWorkoutType === "Other" ? (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-divider/60 bg-[var(--paper)]/65 p-3">
                <div className="flex flex-col gap-2 tablet:flex-row tablet:items-end">
                  <div className="min-w-0 flex-1">
                    <Input
                      id="workout-describe-input"
                      label="Describe your workout (optional)"
                      placeholder="e.g. chest & tri, bench 3x10, 15m incline walk or push day heavy ~1hr"
                      value={workoutText}
                      onChange={(e) => setWorkoutText(e.target.value)}
                      error={workoutParseError ?? undefined}
                      disabled={parsingWorkout || addingWorkout}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    loading={parsingWorkout}
                    disabled={!workoutText.trim() || addingWorkout}
                    onClick={() => void handleCalculateWorkout()}
                    className="rounded-full"
                  >
                    {parsingWorkout ? "Calculating…" : "Calculate"}
                  </Button>
                </div>

                {parsedWorkout ? (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-divider/60 bg-surface/75 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {parsedWorkout.summary}
                      </span>
                      <span className="rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sage-deep">
                        {parsedWorkout.confidence} confidence · {parsedWorkout.estimated_minutes}m
                      </span>
                    </div>
                    <ul className="divide-y divide-divider/55">
                      {parsedWorkout.breakdown.map((b, i) => (
                        <li
                          key={`${b.exercise}-${i}`}
                          className="flex items-center justify-between gap-2 py-1 text-muted"
                        >
                          <span className="truncate text-ink">{b.exercise}</span>
                          <span className="shrink-0 tabular-nums">
                            {b.minutes}m · {b.kcal} kcal
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex items-center justify-between border-t border-divider/60 pt-1.5 font-semibold text-ink tabular-nums">
                      <span>Estimated total</span>
                      <span>{parsedWorkout.estimated_kcal} kcal</span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-end gap-3 pt-1">
              <div className="w-36">
                <Input
                  id="workout-kcal-estimate"
                  type="number"
                  min={0}
                  max={5000}
                  step={1}
                  label="Est. kcal burnt"
                  value={customKcalText}
                  onChange={(e) => {
                    setKcalManuallyEdited(true);
                    setCustomKcalText(e.target.value);
                  }}
                  disabled={addingWorkout}
                />
              </div>
              <Button
                type="button"
                onClick={() => void handleLogWorkout()}
                loading={addingWorkout}
              >
                Log workout
              </Button>
            </div>
          </div>

          {/* Logged workout chips */}
          <div className="flex flex-col gap-2 border-t border-divider/70 pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Recent sessions (7 days)
            </span>
            {recentWorkouts.length === 0 ? (
              <p className="text-xs text-muted">
                No workouts logged in this 7-day window yet.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {recentWorkouts.slice(0, 10).map((w) => {
                  const kcal =
                    payload.workoutCalories[w.id] ??
                    estimateWorkoutCalories(w.workout_type, w.duration_minutes);
                  const isToday = w.local_date === data.selectedDate;
                  return (
                    <span
                      key={w.id}
                      className={cn(
                        "inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-xs",
                        isToday
                          ? "border-apricot/45 bg-apricot-soft text-ink"
                          : "border-divider bg-bg/70 text-muted",
                      )}
                    >
                      <span className="tabular-nums font-medium">
                        {weekdayShortFromDate(w.local_date)} · {w.workout_type} {w.duration_minutes}m · {kcal} kcal
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${w.workout_type}`}
                        onClick={() => void handleDeleteWorkout(w)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted transition hover:bg-divider/50 hover:text-ink cursor-pointer"
                      >
                        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3.5 w-3.5">
                          <path d="M4 4l8 8M12 4l-8 8" />
                        </svg>
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </article>
      </section>

      {/* ROW 3: Full-Width Smart Meals & Nutrition Card */}
      <section aria-label="Meals and nutrition">
        <article className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-6 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-heading text-2xl font-medium text-ink">
                Meals &amp; nutrition
              </h2>
              <p className="text-xs text-muted">
                Describe what you ate in plain language — macros calculate server-side and stay editable.
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setKcalTargetDraft(String(payload.targets.kcal));
                setProteinTargetDraft(String(payload.targets.protein_g));
                setCarbsTargetDraft(String(payload.targets.carbs_g));
                setWeeklyWorkoutsDraft(String(payload.targets.weeklyWorkouts));
                setNutritionError(null);
                setNutritionOpen(true);
              }}
            >
              Edit goals
            </Button>
          </div>

          {/* Plain-language smart meal composer */}
          <form onSubmit={handleAddMeal} className="flex flex-col gap-2 tablet:flex-row tablet:items-end">
            <div className="flex-1">
              <Input
                id="smart-meal-input"
                label="Add a meal"
                placeholder="e.g. 2 roti, bowl of daal, 1 banana, 1 scoop protein"
                value={mealInput}
                onChange={(e) => setMealInput(e.target.value)}
                error={mealError ?? undefined}
                disabled={parsingMeal}
              />
            </div>
            <Button type="submit" loading={parsingMeal} disabled={!mealInput.trim()}>
              {parsingMeal ? "Calculating…" : "Add & calculate"}
            </Button>
          </form>

          {/* Live nutrition progress bars */}
          <div className="grid gap-4 rounded-2xl border border-divider/60 bg-bg/55 p-4 tablet:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">Calories (net)</span>
                <span className="tabular-nums text-muted">
                  {netKcal} / {payload.targets.kcal} kcal
                </span>
              </div>
              <ProgressBar
                value={netKcal}
                max={payload.targets.kcal}
                label="Net calories toward daily target"
              />
              <span className="tabular-nums text-[11px] text-muted">
                {mealTotals.kcal} eaten − {todayWorkoutKcal} workout burn
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">Protein</span>
                <span className="tabular-nums text-muted">
                  {mealTotals.protein_g}g / {payload.targets.protein_g}g
                </span>
              </div>
              <ProgressBar
                value={mealTotals.protein_g}
                max={payload.targets.protein_g}
                label="Protein toward daily target"
              />
              <span className="tabular-nums text-[11px] text-muted">
                {mealTotals.fats_g}g fats logged
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">Carbs</span>
                <span className="tabular-nums text-muted">
                  {mealTotals.carbs_g}g / {payload.targets.carbs_g}g
                </span>
              </div>
              <ProgressBar
                value={mealTotals.carbs_g}
                max={payload.targets.carbs_g}
                label="Carbohydrates toward daily target"
              />
              <span className="tabular-nums text-[11px] text-muted">
                {payload.meals.length} {payload.meals.length === 1 ? "meal" : "meals"} logged
              </span>
            </div>
          </div>

          {/* Calm Health Monitor sentence */}
          <p className="rounded-xl border border-sage/25 bg-sage-soft/60 px-4 py-2.5 text-xs font-medium text-ink">
            {healthMonitorSentence}
          </p>

          {/* Body Stats Calculator, Nutrient Gap Tracker & Custom "What I Have" Engine */}
          <NutritionPlannerCard
            initialStats={data.bodyStats}
            currentWeightKg={Number(weightText) > 20 ? Number(weightText) : data.log?.weight ?? null}
            workoutKcalToday={todayWorkoutKcal}
            mealTotals={mealTotals}
            onApplyTargets={async (nextTargets) =>
              persistPayload({ ...payload, targets: nextTargets }, payload)
            }
            onLogMeal={async (meal) =>
              persistPayload(
                { ...payload, meals: [...payload.meals, meal] },
                payload,
              )
            }
            onNotify={(message, tone = "success") => show({ message, tone })}
          />

          {/* Meal rows */}
          {payload.meals.length > 0 ? (
            <ul className="divide-y divide-divider/70 border-y border-divider/70">
              {payload.meals.map((meal) => {
                const isEditing = editingMealId === meal.id;
                return (
                  <li key={meal.id} className="py-3">
                    {isEditing ? (
                      <div className="flex flex-col gap-3">
                        <Input
                          id={`edit-label-${meal.id}`}
                          label="Meal"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                        />
                        <div className="grid grid-cols-2 gap-2 tablet:grid-cols-4">
                          <Input
                            id={`edit-kcal-${meal.id}`}
                            type="number"
                            label="kcal"
                            value={editKcal}
                            onChange={(e) => setEditKcal(e.target.value)}
                          />
                          <Input
                            id={`edit-protein-${meal.id}`}
                            type="number"
                            step="0.1"
                            label="Protein (g)"
                            value={editProtein}
                            onChange={(e) => setEditProtein(e.target.value)}
                          />
                          <Input
                            id={`edit-carbs-${meal.id}`}
                            type="number"
                            step="0.1"
                            label="Carbs (g)"
                            value={editCarbs}
                            onChange={(e) => setEditCarbs(e.target.value)}
                          />
                          <Input
                            id={`edit-fats-${meal.id}`}
                            type="number"
                            step="0.1"
                            label="Fats (g)"
                            value={editFats}
                            onChange={(e) => setEditFats(e.target.value)}
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setEditingMealId(null)}
                          >
                            Cancel
                          </Button>
                          <Button size="sm" onClick={() => void handleSaveMealEdit()}>
                            Save meal
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium text-ink">
                              {meal.label}
                            </span>
                            <span className="rounded-full bg-divider/45 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                              {meal.source === "ai"
                                ? "AI"
                                : meal.source === "local"
                                  ? "Estimate"
                                  : "Edited"}
                            </span>
                          </div>
                          <span className="tabular-nums text-xs text-muted">
                            {meal.kcal} kcal · {meal.protein_g}g P · {meal.carbs_g}g C · {meal.fats_g}g F
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => beginEditMeal(meal)}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleDeleteMeal(meal)}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {/* Legacy plain-text note preservation */}
          {payload.rawNote ? (
            <div className="rounded-xl border border-divider/70 bg-bg/50 px-3.5 py-2.5 text-xs text-muted">
              <span className="font-semibold text-ink">Previous note: </span>
              {payload.rawNote}
            </div>
          ) : null}
        </article>
      </section>

      {/* Compact footer row: Weight + Linked Health Habits & Goals */}
      <section
        aria-label="Weight and linked health items"
        className="grid gap-5 tablet:grid-cols-2 laptop:grid-cols-3"
      >
        <div className="flex flex-col gap-3 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 py-4 shadow-[var(--shadow-1)] backdrop-blur-xl">
          <h2 className="font-heading text-lg font-medium text-ink">Weight</h2>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                id="health-weight-footer"
                type="number"
                min="0.1"
                step="any"
                label="Optional (kg)"
                placeholder="e.g. 68.5"
                value={weightText}
                onChange={(e) => setWeightText(e.target.value)}
                disabled={savingWeight}
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              loading={savingWeight}
              onClick={() => void handleSaveWeight()}
            >
              Save
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 py-4 shadow-[var(--shadow-1)] backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-medium text-ink">
              Health habits
            </h2>
            <Link href="/habits" className="text-xs font-medium text-sage-deep hover:underline">
              Track
            </Link>
          </div>
          {data.healthHabits.length === 0 ? (
            <p className="text-xs text-muted">
              Tag a habit with &ldquo;Health&rdquo; or &ldquo;Fitness&rdquo; to see it here.
            </p>
          ) : (
            <ul className="divide-y divide-divider/60 text-sm">
              {data.healthHabits.slice(0, 3).map((h) => (
                <li key={h.id} className="flex items-center justify-between py-1.5">
                  <Link href={`/habits/${h.id}/edit`} className="truncate font-medium text-ink hover:underline">
                    {h.name}
                  </Link>
                  <span className="text-xs text-muted">{h.schedule_type}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-2.5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 py-4 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:col-span-2 laptop:col-span-1">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-medium text-ink">
              Health goals
            </h2>
            <Link href="/goals" className="text-xs font-medium text-sage-deep hover:underline">
              Goals
            </Link>
          </div>
          {data.healthGoals.length === 0 ? (
            <p className="text-xs text-muted">
              Create a health or fitness goal to monitor progress here.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {data.healthGoals.slice(0, 3).map((g) => (
                <div key={g.id} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="truncate font-medium text-ink">{g.title}</span>
                    <span className="tabular-nums text-muted">{Math.round(g.percentage)}%</span>
                  </div>
                  <ProgressBar value={g.percentage} max={100} label={`${g.title} progress`} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <p className="text-center text-xs text-muted">
        All values are saved privately to your account. Automatic watch or phone sync is not part of this web version.
      </p>

      {/* Daily targets dialog (profiles.water_target, steps_target, sleep_target) */}
      <Dialog
        open={targetsOpen}
        onClose={() => {
          if (!savingTargets) setTargetsOpen(false);
        }}
        variant="dialog"
        title="Daily health targets"
        description="Customize your water, steps, and sleep goals."
      >
        <form onSubmit={handleSaveTargets} className="flex flex-col gap-4">
          {targetsError ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {targetsError}
            </p>
          ) : null}
          <Input
            id="target-water"
            type="number"
            min={1}
            max={50}
            step={1}
            label="Water target (250 ml glasses)"
            value={waterTarget}
            onChange={(e) => setWaterTarget(e.target.value)}
            disabled={savingTargets}
            required
          />
          <Input
            id="target-steps"
            type="number"
            min={1}
            max={100000}
            step={1}
            label="Steps target"
            value={stepsTarget}
            onChange={(e) => setStepsTarget(e.target.value)}
            disabled={savingTargets}
            required
          />
          <Input
            id="target-sleep"
            type="number"
            min={0}
            max={24}
            step={0.5}
            label="Sleep target (hours, optional)"
            value={sleepTarget}
            onChange={(e) => setSleepTarget(e.target.value)}
            disabled={savingTargets}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setTargetsOpen(false)} disabled={savingTargets}>
              Cancel
            </Button>
            <Button type="submit" loading={savingTargets}>
              Save targets
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Nutrition & weekly workouts target dialog (persisted in meal_notes JSON) */}
      <Dialog
        open={nutritionOpen}
        onClose={() => setNutritionOpen(false)}
        variant="dialog"
        title="Nutrition & workout goals"
        description="Set your daily macro targets and weekly workout goal."
      >
        <form onSubmit={handleSaveNutritionTargets} className="flex flex-col gap-4">
          {nutritionError ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {nutritionError}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="goal-kcal"
              type="number"
              min={500}
              max={10000}
              label="Daily kcal"
              value={kcalTargetDraft}
              onChange={(e) => setKcalTargetDraft(e.target.value)}
              required
            />
            <Input
              id="goal-protein"
              type="number"
              min={10}
              max={500}
              label="Protein (g)"
              value={proteinTargetDraft}
              onChange={(e) => setProteinTargetDraft(e.target.value)}
              required
            />
            <Input
              id="goal-carbs"
              type="number"
              min={10}
              max={1000}
              label="Carbs (g)"
              value={carbsTargetDraft}
              onChange={(e) => setCarbsTargetDraft(e.target.value)}
              required
            />
            <Input
              id="goal-weekly-workouts"
              type="number"
              min={1}
              max={21}
              label="Workouts / week"
              value={weeklyWorkoutsDraft}
              onChange={(e) => setWeeklyWorkoutsDraft(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setNutritionOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save goals</Button>
          </div>
        </form>
      </Dialog>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
