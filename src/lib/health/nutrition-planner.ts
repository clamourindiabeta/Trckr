export type ActivityLevel = "sedentary" | "moderate" | "active";
export type NutritionGoalMode = "bulk" | "maintain" | "cut";
export type DietPreference = "vegetarian" | "non-vegetarian" | "vegan";
export type BiologicalSex = "male" | "female";

export interface BodyStatsProfile {
  weightKg: number;
  heightCm: number;
  age: number;
  sex: BiologicalSex;
  activity: ActivityLevel;
  goal: NutritionGoalMode;
  diet: DietPreference;
  avoidedFoods: string[];
}

export const DEFAULT_BODY_STATS: BodyStatsProfile = {
  weightKg: 68,
  heightCm: 175,
  age: 24,
  sex: "male",
  activity: "moderate",
  goal: "maintain",
  diet: "vegetarian",
  avoidedFoods: [],
};

export interface CalculatedNutritionTargets {
  bmr: number;
  baseTdee: number;
  workoutBurnToday: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
  weeklyWorkouts: number;
}

const ACTIVITY_MULTIPLIERS: Readonly<Record<ActivityLevel, number>> = {
  sedentary: 1.2,
  moderate: 1.45,
  active: 1.68,
};

const GOAL_KCAL_DELTA: Readonly<Record<NutritionGoalMode, number>> = {
  bulk: 300,
  maintain: 0,
  cut: -400,
};

const PROTEIN_PER_KG: Readonly<Record<NutritionGoalMode, number>> = {
  bulk: 2.0,
  maintain: 1.7,
  cut: 2.1,
};

export function sanitizeAvoidedFoods(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().toLowerCase();
    if (!cleaned || cleaned.length > 32 || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 20) break;
  }
  return out;
}

export function parseStoredBodyStats(
  raw: unknown,
  fallbackWeightKg?: number | null,
): BodyStatsProfile {
  const safeFallbackWeight =
    typeof fallbackWeightKg === "number" &&
    Number.isFinite(fallbackWeightKg) &&
    fallbackWeightKg > 20 &&
    fallbackWeightKg < 300
      ? fallbackWeightKg
      : DEFAULT_BODY_STATS.weightKg;

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_BODY_STATS, weightKg: safeFallbackWeight };
  }
  const o = raw as Record<string, unknown>;
  const weightKg = Number(o.weightKg);
  const heightCm = Number(o.heightCm);
  const age = Number(o.age);

  return {
    weightKg:
      Number.isFinite(weightKg) && weightKg > 20 && weightKg < 300
        ? Math.round(weightKg * 10) / 10
        : safeFallbackWeight,
    heightCm:
      Number.isFinite(heightCm) && heightCm >= 110 && heightCm <= 240
        ? Math.round(heightCm)
        : DEFAULT_BODY_STATS.heightCm,
    age:
      Number.isFinite(age) && age >= 12 && age <= 100
        ? Math.round(age)
        : DEFAULT_BODY_STATS.age,
    sex: o.sex === "female" ? "female" : "male",
    activity:
      o.activity === "sedentary" || o.activity === "active" || o.activity === "moderate"
        ? o.activity
        : "moderate",
    goal:
      o.goal === "bulk" || o.goal === "cut" || o.goal === "maintain"
        ? o.goal
        : "maintain",
    diet:
      o.diet === "non-vegetarian" || o.diet === "vegan" || o.diet === "vegetarian"
        ? o.diet
        : "vegetarian",
    avoidedFoods: sanitizeAvoidedFoods(o.avoidedFoods),
  };
}

/**
 * Computes BMR (Mifflin-St Jeor), TDEE + today's workout burn, and daily macro targets.
 */
export function calculateNutritionTargets(
  stats: BodyStatsProfile,
  workoutBurnToday = 0,
): CalculatedNutritionTargets {
  const safeWeight = Math.max(30, Math.min(250, stats.weightKg || 68));
  const safeHeight = Math.max(120, Math.min(230, stats.heightCm || 175));
  const safeAge = Math.max(14, Math.min(95, stats.age || 24));
  const sexOffset = stats.sex === "female" ? -161 : 5;

  const bmr = Math.round(10 * safeWeight + 6.25 * safeHeight - 5 * safeAge + sexOffset);
  const baseTdee = Math.round(bmr * ACTIVITY_MULTIPLIERS[stats.activity]);
  const safeBurn = Math.max(0, Math.round(workoutBurnToday));
  const rawKcal = baseTdee + safeBurn + GOAL_KCAL_DELTA[stats.goal];
  const kcal = Math.max(1200, Math.min(6000, Math.round(rawKcal / 10) * 10));

  const protein_g = Math.max(55, Math.min(280, Math.round(safeWeight * PROTEIN_PER_KG[stats.goal])));
  const fats_g = Math.max(35, Math.round((kcal * 0.25) / 9));
  const carbs_g = Math.max(60, Math.round((kcal - protein_g * 4 - fats_g * 9) / 4));

  const weeklyWorkouts =
    stats.activity === "active" ? 5 : stats.activity === "moderate" ? 3 : 2;

  return {
    bmr,
    baseTdee,
    workoutBurnToday: safeBurn,
    kcal,
    protein_g,
    carbs_g,
    fats_g,
    weeklyWorkouts,
  };
}

export interface NutrientGapSummary {
  remainingKcal: number;
  remainingProtein: number;
  remainingCarbs: number;
  remainingFats: number;
  isShort: boolean;
  summaryBadge: string;
}

export function calculateNutrientGaps(
  eaten: { kcal: number; protein_g: number; carbs_g: number; fats_g: number },
  targets: { kcal: number; protein_g: number; carbs_g: number; fats_g: number },
): NutrientGapSummary {
  const remainingKcal = Math.max(0, Math.round(targets.kcal - eaten.kcal));
  const remainingProtein = Math.max(0, Math.round(targets.protein_g - eaten.protein_g));
  const remainingCarbs = Math.max(0, Math.round(targets.carbs_g - eaten.carbs_g));
  const remainingFats = Math.max(0, Math.round(targets.fats_g - eaten.fats_g));
  const isShort = remainingKcal > 80 || remainingProtein > 8;

  const parts: string[] = [];
  if (remainingProtein > 0) parts.push(`${remainingProtein}g protein`);
  if (remainingKcal > 0) parts.push(`${remainingKcal} kcal`);
  const summaryBadge =
    parts.length > 0 ? `Short by ${parts.join(" · ")}` : "All daily targets met";

  return {
    remainingKcal,
    remainingProtein,
    remainingCarbs,
    remainingFats,
    isShort,
    summaryBadge,
  };
}

export interface QuickGapSuggestion {
  title: string;
  macrosText: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
}

function isAvoided(text: string, avoidedFoods: ReadonlyArray<string>): boolean {
  const lower = text.toLowerCase();
  return avoidedFoods.some((bad) => {
    const clean = bad.trim().toLowerCase();
    return clean.length > 0 && lower.includes(clean);
  });
}

const GAP_SUGGESTION_POOL: ReadonlyArray<
  QuickGapSuggestion & { diets: ReadonlyArray<DietPreference> }
> = [
  {
    title: "1 scoop whey protein + 1 banana",
    macrosText: "225 kcal · 25g P · 30g C · 2g F",
    kcal: 225,
    protein_g: 25,
    carbs_g: 30,
    fats_g: 2,
    diets: ["vegetarian", "non-vegetarian"],
  },
  {
    title: "100g tofu bhurji + 2 rotis",
    macrosText: "340 kcal · 20g P · 42g C · 10g F",
    kcal: 340,
    protein_g: 20,
    carbs_g: 42,
    fats_g: 10,
    diets: ["vegetarian", "non-vegetarian", "vegan"],
  },
  {
    title: "50g boiled soy chunks stir-fry",
    macrosText: "215 kcal · 26g P · 18g C · 4g F",
    kcal: 215,
    protein_g: 26,
    carbs_g: 18,
    fats_g: 4,
    diets: ["vegetarian", "non-vegetarian", "vegan"],
  },
  {
    title: "100g roasted chana + peanut butter toast",
    macrosText: "390 kcal · 21g P · 48g C · 12g F",
    kcal: 390,
    protein_g: 21,
    carbs_g: 48,
    fats_g: 12,
    diets: ["vegetarian", "non-vegetarian", "vegan"],
  },
  {
    title: "1 bowl curd + 1 tbsp roasted flax + oats",
    macrosText: "290 kcal · 13g P · 38g C · 9g F",
    kcal: 290,
    protein_g: 13,
    carbs_g: 38,
    fats_g: 9,
    diets: ["vegetarian", "non-vegetarian"],
  },
  {
    title: "3 boiled eggs + 2 whole wheat toast",
    macrosText: "390 kcal · 25g P · 30g C · 18g F",
    kcal: 390,
    protein_g: 25,
    carbs_g: 30,
    fats_g: 18,
    diets: ["non-vegetarian"],
  },
  {
    title: "100g paneer tikka wrap",
    macrosText: "380 kcal · 21g P · 26g C · 21g F",
    kcal: 380,
    protein_g: 21,
    carbs_g: 26,
    fats_g: 21,
    diets: ["vegetarian", "non-vegetarian"],
  },
];

export function buildQuickGapSuggestions(
  gaps: NutrientGapSummary,
  diet: DietPreference,
  avoidedFoods: ReadonlyArray<string>,
): QuickGapSuggestion[] {
  if (!gaps.isShort) return [];
  const eligible = GAP_SUGGESTION_POOL.filter(
    (s) => s.diets.includes(diet) && !isAvoided(s.title, avoidedFoods),
  );
  // Prioritize higher-protein picks when protein shortfall is notable.
  const sorted = [...eligible].sort((a, b) =>
    gaps.remainingProtein >= 20 ? b.protein_g - a.protein_g : b.kcal - a.kcal,
  );
  return sorted.slice(0, 3).map(({ title, macrosText, kcal, protein_g, carbs_g, fats_g }) => ({
    title,
    macrosText,
    kcal,
    protein_g,
    carbs_g,
    fats_g,
  }));
}

export interface CustomRecommendationRequest {
  remaining_kcal: number;
  remaining_protein_g: number;
  remaining_carbs_g: number;
  remaining_fats_g: number;
  diet: DietPreference;
  avoided_foods: string[];
  available_items_text: string;
}

export interface CustomRecommendationResponse {
  coveredMacros: {
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fats_g: number;
  };
  mealTitle: string;
  portionPlan: string[];
  budgetAddOns: string[];
  summaryNote: string;
  provider: "local" | "gemini" | "openai";
}

interface StapleEntry {
  pattern: RegExp;
  label: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fats_g: number;
  unitHint: string;
}

const STAPLE_DICTIONARY: ReadonlyArray<StapleEntry> = [
  { pattern: /\broti|chapati|phulka/i, label: "Roti", kcal: 105, protein_g: 3, carbs_g: 20, fats_g: 1, unitHint: "roti" },
  { pattern: /\bdaal|dal|lentil/i, label: "Daal", kcal: 160, protein_g: 9, carbs_g: 24, fats_g: 3, unitHint: "bowl" },
  { pattern: /\brice|chawal/i, label: "Rice", kcal: 200, protein_g: 4, carbs_g: 44, fats_g: 0.5, unitHint: "bowl" },
  { pattern: /\bprotein\s*powder|whey|protein/i, label: "Protein powder", kcal: 120, protein_g: 24, carbs_g: 3, fats_g: 1.5, unitHint: "scoop" },
  { pattern: /\bbanana/i, label: "Banana", kcal: 105, protein_g: 1.3, carbs_g: 27, fats_g: 0.3, unitHint: "medium" },
  { pattern: /\boats/i, label: "Oats", kcal: 190, protein_g: 6.5, carbs_g: 32, fats_g: 3.5, unitHint: "50g bowl" },
  { pattern: /\bmilk/i, label: "Milk", kcal: 150, protein_g: 8, carbs_g: 12, fats_g: 8, unitHint: "glass" },
  { pattern: /\bpeanut\s*butter|\bpb\b/i, label: "Peanut butter", kcal: 95, protein_g: 4, carbs_g: 3.5, fats_g: 8, unitHint: "tbsp" },
  { pattern: /\bcurd|dahi|yogurt/i, label: "Curd", kcal: 100, protein_g: 5, carbs_g: 8, fats_g: 5, unitHint: "bowl" },
  { pattern: /\bpaneer/i, label: "Paneer", kcal: 265, protein_g: 18, carbs_g: 4, fats_g: 20, unitHint: "100g" },
  { pattern: /\btofu/i, label: "Tofu", kcal: 145, protein_g: 16, carbs_g: 4, fats_g: 8, unitHint: "100g" },
  { pattern: /\bsoy|soya/i, label: "Soy chunks", kcal: 170, protein_g: 26, carbs_g: 16, fats_g: 0.5, unitHint: "50g dry" },
  { pattern: /\begg/i, label: "Egg", kcal: 78, protein_g: 6.3, carbs_g: 0.6, fats_g: 5.3, unitHint: "egg" },
  { pattern: /\bchana|chickpea|sprout/i, label: "Chana / sprouts", kcal: 180, protein_g: 10, carbs_g: 28, fats_g: 3, unitHint: "bowl" },
  { pattern: /\bchicken/i, label: "Chicken breast", kcal: 165, protein_g: 31, carbs_g: 0, fats_g: 3.6, unitHint: "100g" },
  { pattern: /\bbread|toast/i, label: "Bread slice", kcal: 80, protein_g: 3, carbs_g: 15, fats_g: 1, unitHint: "slice" },
];

/** Local deterministic fallback engine for "What I Have" recommendations. */
export function recommendFromAvailableItems(
  req: CustomRecommendationRequest,
): CustomRecommendationResponse {
  const segments = req.available_items_text
    .split(/[,+&;\n]|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fats = 0;
  const portionPlan: string[] = [];

  for (const seg of segments) {
    if (isAvoided(seg, req.avoided_foods)) continue;
    const qtyMatch = /^(\d+(?:\.\d+)?)/.exec(seg);
    const qty = qtyMatch ? Math.max(0.5, Math.min(12, Number(qtyMatch[1]))) : 1;
    const match = STAPLE_DICTIONARY.find((s) => s.pattern.test(seg));
    if (!match) continue;

    kcal += match.kcal * qty;
    protein += match.protein_g * qty;
    carbs += match.carbs_g * qty;
    fats += match.fats_g * qty;

    portionPlan.push(
      `${qty} × ${match.label} (${match.unitHint}) — ~${Math.round(match.kcal * qty)} kcal, ${Math.round(match.protein_g * qty)}g P`,
    );
  }

  // Cap overly huge default inputs gently in the recommendation note
  if (kcal === 0) {
    kcal = 280;
    protein = 12;
    carbs = 38;
    fats = 8;
    portionPlan.push("Start with a balanced serving of what you listed and adjust macros inline after logging.");
  }

  const coveredMacros = {
    kcal: Math.round(kcal),
    protein_g: Math.round(protein * 10) / 10,
    carbs_g: Math.round(carbs * 10) / 10,
    fats_g: Math.round(fats * 10) / 10,
  };

  const budgetAddOns: string[] = [];
  const stillShortProtein = req.remaining_protein_g - coveredMacros.protein_g;
  const stillShortKcal = req.remaining_kcal - coveredMacros.kcal;

  if (stillShortProtein > 8 || stillShortKcal > 150) {
    const candidates = [
      {
        text: "50g boiled soy chunks (+26g protein, budget-friendly)",
        diets: ["vegetarian", "non-vegetarian", "vegan"] as DietPreference[],
      },
      {
        text: "100g roasted chana or moong sprouts (+10g protein, low cost)",
        diets: ["vegetarian", "non-vegetarian", "vegan"] as DietPreference[],
      },
      {
        text: "2–3 boiled eggs (+13–19g protein)",
        diets: ["non-vegetarian"] as DietPreference[],
      },
      {
        text: "1 bowl thick curd / dahi (+5g protein, easy digestion)",
        diets: ["vegetarian", "non-vegetarian"] as DietPreference[],
      },
    ];
    for (const c of candidates) {
      if (c.diets.includes(req.diet) && !isAvoided(c.text, req.avoided_foods)) {
        budgetAddOns.push(c.text);
        if (budgetAddOns.length >= 2) break;
      }
    }
  }

  const summaryNote =
    stillShortProtein <= 5 && stillShortKcal <= 100
      ? "Great match — this combination closes your remaining daily target cleanly."
      : `Covers ~${coveredMacros.kcal} kcal & ${coveredMacros.protein_g}g protein${
          stillShortProtein > 5
            ? ` (about ${Math.round(stillShortProtein)}g protein still short)`
            : ""
        }.`;

  return {
    coveredMacros,
    mealTitle: `Custom meal: ${req.available_items_text.trim().slice(0, 64)}`,
    portionPlan: portionPlan.slice(0, 6),
    budgetAddOns,
    summaryNote,
    provider: "local",
  };
}
