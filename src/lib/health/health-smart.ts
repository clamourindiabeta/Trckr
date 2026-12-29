import type { HealthLog, WaterUnit, WorkoutLog } from "@/types/health";

export interface MealEntry {
  id: string;
  label: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
  source: "ai" | "local" | "manual";
}

export interface NutritionTargets {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  weeklyWorkouts: number;
}

export const DEFAULT_NUTRITION_TARGETS: NutritionTargets = {
  kcal: 2400,
  protein_g: 110,
  carbs_g: 280,
  weeklyWorkouts: 3,
};

export interface WorkoutBreakdownItem {
  exercise: string;
  minutes: number;
  kcal: number;
}

export interface ParsedWorkoutResult {
  summary: string;
  estimated_minutes: number;
  estimated_kcal: number;
  confidence: "high" | "medium" | "low";
  breakdown: WorkoutBreakdownItem[];
}

export interface StoredWorkoutDetail {
  summary: string;
  breakdown: WorkoutBreakdownItem[];
}

export interface StructuredMealNotesPayload {
  version: 1;
  targets: NutritionTargets;
  meals: MealEntry[];
  workoutCalories: Record<string, number>;
  workoutDetails?: Record<string, StoredWorkoutDetail>;
  rawNote?: string;
}

export const WORKOUT_TYPES: ReadonlyArray<string> = [
  "Gym",
  "Walk",
  "Run",
  "Yoga",
  "Cycle",
  "Swim",
  "Other",
];

export const WORKOUT_DURATIONS: ReadonlyArray<number> = [15, 30, 45, 60, 90];

const KCAL_PER_MIN: Readonly<Record<string, number>> = {
  gym: 5,
  walk: 4,
  run: 9.5,
  yoga: 3,
  cycle: 7.5,
  swim: 8,
  other: 4.5,
};

export function estimateWorkoutCalories(
  workoutType: string,
  durationMinutes: number,
): number {
  const rate = KCAL_PER_MIN[workoutType.trim().toLowerCase()] ?? 4.5;
  return Math.max(0, Math.round(rate * Math.max(0, durationMinutes)));
}

/** Parses `health_logs.meal_notes` safely; preserves legacy plain text without data loss. */
export function parseMealNotesPayload(
  raw: string | null | undefined,
): StructuredMealNotesPayload {
  if (!raw || !raw.trim()) {
    return {
      version: 1,
      targets: { ...DEFAULT_NUTRITION_TARGETS },
      meals: [],
      workoutCalories: {},
    };
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<StructuredMealNotesPayload>;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.meals)) {
        const t = parsed.targets;
        return {
          version: 1,
          targets: {
            kcal:
              t && Number.isFinite(t.kcal) && t.kcal > 0
                ? Math.round(t.kcal)
                : DEFAULT_NUTRITION_TARGETS.kcal,
            protein_g:
              t && Number.isFinite(t.protein_g) && t.protein_g > 0
                ? Math.round(t.protein_g)
                : DEFAULT_NUTRITION_TARGETS.protein_g,
            carbs_g:
              t && Number.isFinite(t.carbs_g) && t.carbs_g > 0
                ? Math.round(t.carbs_g)
                : DEFAULT_NUTRITION_TARGETS.carbs_g,
            weeklyWorkouts:
              t && Number.isFinite(t.weeklyWorkouts) && t.weeklyWorkouts > 0
                ? Math.round(t.weeklyWorkouts)
                : DEFAULT_NUTRITION_TARGETS.weeklyWorkouts,
          },
          meals: parsed.meals
            .filter((m): m is MealEntry => Boolean(m && typeof m.label === "string"))
            .map((m, idx) => ({
              id: typeof m.id === "string" && m.id ? m.id : `meal-${idx}`,
              label: m.label.slice(0, 180),
              kcal: Math.max(0, Math.round(Number(m.kcal) || 0)),
              protein_g: Math.max(0, Math.round((Number(m.protein_g) || 0) * 10) / 10),
              carbs_g: Math.max(0, Math.round((Number(m.carbs_g) || 0) * 10) / 10),
              fats_g: Math.max(0, Math.round((Number(m.fats_g) || 0) * 10) / 10),
              source:
                m.source === "ai" || m.source === "local" || m.source === "manual"
                  ? m.source
                  : "manual",
            })),
          workoutCalories:
            parsed.workoutCalories && typeof parsed.workoutCalories === "object"
              ? parsed.workoutCalories
              : {},
          ...(parsed.workoutDetails && typeof parsed.workoutDetails === "object"
            ? { workoutDetails: parsed.workoutDetails }
            : {}),
          ...(typeof parsed.rawNote === "string" ? { rawNote: parsed.rawNote } : {}),
        };
      }
    } catch {
      // Fall through to legacy plain-text wrapper.
    }
  }

  return {
    version: 1,
    targets: { ...DEFAULT_NUTRITION_TARGETS },
    meals: [],
    workoutCalories: {},
    rawNote: trimmed,
  };
}

export function serializeMealNotesPayload(
  payload: StructuredMealNotesPayload,
): string {
  return JSON.stringify(payload);
}

/** Converts stored `water_value` + `water_unit` into millilitres for consistent display. */
export function waterToMl(value: number | null, unit: WaterUnit): number {
  if (value === null || !Number.isFinite(value) || value <= 0) return 0;
  return unit === "ml" ? Math.round(value) : Math.round(value * 250);
}

export interface HealthScoreBreakdown {
  score: number;
  label: string;
  mealsPct: number;
  workoutsPct: number;
  sleepPct: number;
  waterPct: number;
  stepsPct: number;
}

/**
 * Priority-weighted Health Score (never all-or-nothing failure):
 * - Meals (40%): kcal & protein vs target
 * - Workouts (25%): weekly workouts vs goal (or workout logged today)
 * - Sleep (20%): sleep_hours vs target (default 8h)
 * - Water (10%): water vs target (default 8 glasses = 2,000 ml)
 * - Steps (5%): steps vs target (default 8,000)
 */
export function calculateWeightedHealthScore(params: {
  log: HealthLog | null;
  waterTargetGlasses: number;
  stepsTarget: number;
  sleepTargetHours: number;
  mealsTotals: { kcal: number; protein_g: number };
  nutritionTargets: NutritionTargets;
  workoutsThisWeekCount: number;
}): HealthScoreBreakdown {
  const clampPct = (val: number) => Math.max(0, Math.min(100, val));

  const kcalPct = clampPct(
    (params.mealsTotals.kcal / Math.max(1, params.nutritionTargets.kcal)) * 100,
  );
  const proteinPct = clampPct(
    (params.mealsTotals.protein_g /
      Math.max(1, params.nutritionTargets.protein_g)) *
      100,
  );
  const mealsPct = Math.round((kcalPct + proteinPct) / 2);

  const workoutsPct = Math.round(
    clampPct(
      (params.workoutsThisWeekCount /
        Math.max(1, params.nutritionTargets.weeklyWorkouts)) *
        100,
    ),
  );

  const sleepVal = params.log?.sleep_hours ?? 0;
  const sleepPct = Math.round(
    clampPct((sleepVal / Math.max(1, params.sleepTargetHours)) * 100),
  );

  const waterMl = waterToMl(
    params.log?.water_value ?? null,
    params.log?.water_unit ?? "glass",
  );
  const waterGoalMl = Math.max(1, params.waterTargetGlasses) * 250;
  const waterPct = Math.round(clampPct((waterMl / waterGoalMl) * 100));

  const stepsPct = Math.round(
    clampPct(((params.log?.steps ?? 0) / Math.max(1, params.stepsTarget)) * 100),
  );

  const score = Math.round(
    mealsPct * 0.4 +
      workoutsPct * 0.25 +
      sleepPct * 0.2 +
      waterPct * 0.1 +
      stepsPct * 0.05,
  );

  const label =
    score >= 85
      ? "On track"
      : score >= 65
        ? "Solid day — rest is part of the plan"
        : score >= 35
          ? "Steady progress"
          : "Gentle start";

  return {
    score,
    label,
    mealsPct,
    workoutsPct,
    sleepPct,
    waterPct,
    stepsPct,
  };
}

export function sumMealTotals(meals: ReadonlyArray<MealEntry>): {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
} {
  let kcal = 0;
  let protein_g = 0;
  let carbs_g = 0;
  let fats_g = 0;
  for (const m of meals) {
    kcal += m.kcal;
    protein_g += m.protein_g;
    carbs_g += m.carbs_g;
    fats_g += m.fats_g;
  }
  return {
    kcal: Math.round(kcal),
    protein_g: Math.round(protein_g * 10) / 10,
    carbs_g: Math.round(carbs_g * 10) / 10,
    fats_g: Math.round(fats_g * 10) / 10,
  };
}

export function totalWorkoutCaloriesForDay(
  workouts: ReadonlyArray<WorkoutLog>,
  storedCalories: Record<string, number>,
): number {
  let sum = 0;
  for (const w of workouts) {
    const manual = storedCalories[w.id];
    sum +=
      typeof manual === "number" && Number.isFinite(manual) && manual >= 0
        ? Math.round(manual)
        : estimateWorkoutCalories(w.workout_type, w.duration_minutes);
  }
  return sum;
}

export function buildHealthMonitorNote(params: {
  kcalEaten: number;
  proteinEaten: number;
  workoutKcalBurnt: number;
  targets: NutritionTargets;
}): string {
  if (params.kcalEaten === 0 && params.proteinEaten === 0) {
    return "Log your first meal above to see live calorie and protein pace.";
  }
  const netKcal = params.kcalEaten - params.workoutKcalBurnt;
  const remaining = Math.round(params.targets.kcal - netKcal);
  const kcalPart =
    remaining > 0
      ? `${remaining} kcal remaining to hit today's target (after ${params.workoutKcalBurnt} kcal workout burn)`
      : `Target reached (+${Math.abs(remaining)} kcal net surplus)`;

  const proteinPart =
    params.proteinEaten >= params.targets.protein_g
      ? "Protein on track"
      : `${Math.round(params.targets.protein_g - params.proteinEaten)}g protein to go`;

  return `${kcalPart} · ${proteinPart}`;
}

interface FoodDictItem {
  pattern: RegExp;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
}

const LOCAL_FOOD_DICT: ReadonlyArray<FoodDictItem> = [
  { pattern: /\broti|chapati|phulka/i, kcal: 105, protein_g: 3, carbs_g: 20, fats_g: 1 },
  { pattern: /\bdaal|dal|lentil/i, kcal: 160, protein_g: 9, carbs_g: 24, fats_g: 3 },
  { pattern: /\brice|chawal/i, kcal: 200, protein_g: 4, carbs_g: 44, fats_g: 0.5 },
  { pattern: /\bprotein|whey|yeast|naturaltein/i, kcal: 120, protein_g: 24, carbs_g: 3, fats_g: 1.5 },
  { pattern: /\bbanana\s*shake/i, kcal: 280, protein_g: 9, carbs_g: 46, fats_g: 7 },
  { pattern: /\bbanana/i, kcal: 105, protein_g: 1.3, carbs_g: 27, fats_g: 0.3 },
  { pattern: /\bpaneer/i, kcal: 265, protein_g: 18, carbs_g: 4, fats_g: 20 },
  { pattern: /\boats/i, kcal: 190, protein_g: 6.5, carbs_g: 32, fats_g: 3.5 },
  { pattern: /\bmilk/i, kcal: 150, protein_g: 8, carbs_g: 12, fats_g: 8 },
  { pattern: /\begg/i, kcal: 78, protein_g: 6.3, carbs_g: 0.6, fats_g: 5.3 },
  { pattern: /\bcurd|dahi|yogurt/i, kcal: 100, protein_g: 5, carbs_g: 8, fats_g: 5 },
  { pattern: /\bpeanut\s*butter/i, kcal: 95, protein_g: 4, carbs_g: 3.5, fats_g: 8 },
  { pattern: /\bidli/i, kcal: 58, protein_g: 2, carbs_g: 12, fats_g: 0.4 },
  { pattern: /\bdosa/i, kcal: 168, protein_g: 4, carbs_g: 28, fats_g: 4 },
  { pattern: /\bsabzi|curry|veg/i, kcal: 140, protein_g: 4, carbs_g: 14, fats_g: 7 },
];

/** Clean local fallback macro estimator when no AI key is configured. */
export function parseMealLocally(text: string): MealEntry {
  const parts = text
    .split(/[,+&]|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean);

  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fats = 0;

  for (const part of parts) {
    const qtyMatch = /^(\d+(?:\.\d+)?)\s*(?:tsp|tbsp|cup|cups|bowl|bowls|glass|glasses|x)?\s*/i.exec(part);
    const rawQty = qtyMatch ? Number(qtyMatch[1]) : 1;
    // Scale protein powders modestly per scoop/tsp when user writes "5 tsp"
    const isTsp = /tsp/i.test(part);
    const qty = isTsp ? Math.max(0.5, rawQty * 0.25) : Math.max(0.5, Math.min(20, rawQty));

    const match = LOCAL_FOOD_DICT.find((item) => item.pattern.test(part));
    if (match) {
      kcal += match.kcal * qty;
      protein += match.protein_g * qty;
      carbs += match.carbs_g * qty;
      fats += match.fats_g * qty;
    }
  }

  if (kcal === 0) {
    // Reasonable single-serving fallback so user can immediately edit inline.
    kcal = 220;
    protein = 8;
    carbs = 28;
    fats = 8;
  }

  return {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: text.trim().slice(0, 140),
    kcal: Math.round(kcal),
    protein_g: Math.round(protein * 10) / 10,
    carbs_g: Math.round(carbs * 10) / 10,
    fats_g: Math.round(fats * 10) / 10,
    source: "local",
  };
}

function kcalFromMet(met: number, weightKg: number, minutes: number): number {
  const safeWeight = Number.isFinite(weightKg) && weightKg > 20 ? weightKg : 68;
  return Math.max(1, Math.round(met * safeWeight * (Math.max(1, minutes) / 60)));
}

function extractInlineMinutes(segment: string): number | null {
  const hrMatch = /(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours)\b/i.exec(segment);
  if (hrMatch) return Math.round(Number(hrMatch[1]) * 60);
  const minMatch = /(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/i.exec(segment);
  if (minMatch) return Math.round(Number(minMatch[1]));
  return null;
}

interface WorkoutPatternRule {
  pattern: RegExp;
  label: string;
  met: number;
  kind: "cardio" | "strength";
}

const WORKOUT_PATTERN_RULES: ReadonlyArray<WorkoutPatternRule> = [
  { pattern: /\bincline\s*(?:tm|treadmill|walk)|incline\s*walk/i, label: "Incline Treadmill Walk", met: 5.5, kind: "cardio" },
  { pattern: /\btreadmill|\btm\b|\brun(?:ning)?\b|\bjog/i, label: "Running / Treadmill", met: 8.5, kind: "cardio" },
  { pattern: /\bcycl(?:e|ing)|\bbike|\bspin/i, label: "Cycling", met: 7.0, kind: "cardio" },
  { pattern: /\bwalk(?:ing)?\b/i, label: "Brisk Walk", met: 3.8, kind: "cardio" },
  { pattern: /\bswim(?:ming)?\b/i, label: "Swimming", met: 7.5, kind: "cardio" },
  { pattern: /\bstair(?:s|master)?\b/i, label: "Stair Climber", met: 8.0, kind: "cardio" },
  { pattern: /\bpush\s*day|chest\s*(?:&|and|\+)?\s*tri/i, label: "Push Day (Chest, Shoulders & Triceps)", met: 4.8, kind: "strength" },
  { pattern: /\bpull\s*day|back\s*(?:&|and|\+)?\s*bi/i, label: "Pull Day (Back & Biceps)", met: 4.8, kind: "strength" },
  { pattern: /\bleg\s*day|\blegs\b|\bsquat|\brdl\b|\bdeadlift/i, label: "Lower Body & Compound Lifts", met: 5.5, kind: "strength" },
  { pattern: /\bupper\s*body|bro\s*split|full\s*body/i, label: "Resistance Training", met: 4.8, kind: "strength" },
  { pattern: /\bbp\b|\bbench|\bdb\s*press|\bchest/i, label: "Bench / Chest Press Work", met: 4.6, kind: "strength" },
  { pattern: /\blat\s*pull(?:dwn|down)?|\brow(?:s)?\b|\bback\b/i, label: "Back & Pulling Accessories", met: 4.6, kind: "strength" },
  { pattern: /\bshoulder|\bohp\b|\blateral/i, label: "Shoulder Accessories", met: 4.2, kind: "strength" },
  { pattern: /\barm(?:s)?\b|\bbicep|\btricep|\bcurl/i, label: "Arms & Isolation Work", met: 3.8, kind: "strength" },
  { pattern: /\babs\b|\bcore|\bplank/i, label: "Core & Abs", met: 3.8, kind: "strength" },
  { pattern: /\byoga|\bstretch|\bmobility/i, label: "Mobility & Stretching", met: 2.8, kind: "cardio" },
  { pattern: /\bweight(?:s)?|\blift|\bgym/i, label: "Strength Training", met: 4.6, kind: "strength" },
];

/**
 * Clean local fallback parser for casual gym descriptions, splits, typos, and mixed cardio.
 * Computes realistic MET * bodyWeightKg * (minutes / 60) estimates.
 */
export function parseWorkoutLocally(
  rawText: string,
  fallbackMinutes = 45,
  bodyWeightKg = 68,
): ParsedWorkoutResult {
  const text = rawText.trim();
  const safeFallback = Math.max(10, Math.min(240, Math.round(fallbackMinutes || 45)));
  const isHeavy = /\bheavy|intense|hard|pr\b|max|failure/i.test(text);
  const isLight = /\blight|easy|chill|deload|recovery/i.test(text);
  const intensityFactor = isHeavy ? 1.18 : isLight ? 0.82 : 1.0;

  const segments = text
    .split(/[,+&;]|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const items: Array<{ exercise: string; minutes: number | null; met: number }> = [];
  const seenLabels = new Set<string>();

  for (const seg of segments) {
    const segMin = extractInlineMinutes(seg);
    const rule = WORKOUT_PATTERN_RULES.find((r) => r.pattern.test(seg));
    if (rule) {
      const label = rule.label;
      if (!seenLabels.has(label) || segMin !== null) {
        seenLabels.add(label);
        items.push({
          exercise: label,
          minutes: segMin,
          met: rule.met * intensityFactor,
        });
      }
    } else if (segMin !== null) {
      items.push({
        exercise: seg.replace(/\d+(?:\.\d+)?\s*(?:hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi, "").trim() || "Mixed Exercise",
        minutes: segMin,
        met: 4.5 * intensityFactor,
      });
    }
  }

  if (items.length === 0) {
    const met = 4.6 * intensityFactor;
    const totalMin = extractInlineMinutes(text) ?? safeFallback;
    const kcal = kcalFromMet(met, bodyWeightKg, totalMin);
    return {
      summary: text.slice(0, 60) || "Gym Session",
      estimated_minutes: totalMin,
      estimated_kcal: kcal,
      confidence: "low",
      breakdown: [{ exercise: isHeavy ? "Heavy Strength Training" : isLight ? "Light Strength Training" : "General Gym Session", minutes: totalMin, kcal }],
    };
  }

  const explicitTotal = items.reduce((sum, i) => sum + (i.minutes ?? 0), 0);
  const globalInline = extractInlineMinutes(text);
  const targetTotal =
    explicitTotal > 0 && items.every((i) => i.minutes !== null)
      ? explicitTotal
      : globalInline && globalInline > explicitTotal
        ? globalInline
        : Math.max(safeFallback, explicitTotal + items.filter((i) => i.minutes === null).length * 15);

  const missingCount = items.filter((i) => i.minutes === null).length;
  const remaining = Math.max(0, targetTotal - explicitTotal);
  const defaultSlice = missingCount > 0 ? Math.max(5, Math.round(remaining / missingCount)) : 0;

  const breakdown: WorkoutBreakdownItem[] = items.map((item) => {
    const mins = item.minutes ?? defaultSlice;
    return {
      exercise: item.exercise,
      minutes: mins,
      kcal: kcalFromMet(item.met, bodyWeightKg, mins),
    };
  });

  const estimated_minutes = breakdown.reduce((s, b) => s + b.minutes, 0);
  const estimated_kcal = breakdown.reduce((s, b) => s + b.kcal, 0);

  let summary = breakdown[0]!.exercise;
  if (/\bpush\s*day/i.test(text)) summary = "Push Day (Chest & Triceps)";
  else if (/\bpull\s*day/i.test(text)) summary = "Pull Day (Back & Biceps)";
  else if (/\bleg\s*day/i.test(text)) summary = "Leg Day";
  else if (/\bupper\s*body/i.test(text)) summary = "Upper Body Session";
  else if (/\bfull\s*body/i.test(text)) summary = "Full Body Session";
  else if (breakdown.length > 1) summary = `${breakdown[0]!.exercise} + ${breakdown.length - 1} more`;

  return {
    summary,
    estimated_minutes,
    estimated_kcal,
    confidence: items.length >= 2 || explicitTotal > 0 ? "medium" : "low",
    breakdown,
  };
}
