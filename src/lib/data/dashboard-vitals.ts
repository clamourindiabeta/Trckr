import { createClient } from "@/lib/data/supabase/server";
import {
  parseMealNotesPayload,
  sumMealTotals,
  waterToMl,
} from "@/lib/health/health-smart";
import {
  calculateNutritionTargets,
  parseStoredBodyStats,
} from "@/lib/health/nutrition-planner";
import type { CalendarDate } from "@/types/date";
import type { WaterUnit } from "@/types/health";

export interface DashboardVitalsSnapshot {
  calories: number;
  caloriesTarget: number;
  protein: number;
  carbs: number;
  fat: number;
  waterLiters: number;
  waterTargetLiters: number;
}

export const EMPTY_DASHBOARD_VITALS: DashboardVitalsSnapshot = {
  calories: 0,
  caloriesTarget: 2200,
  protein: 0,
  carbs: 0,
  fat: 0,
  waterLiters: 0,
  waterTargetLiters: 2.0,
};

export async function getDashboardVitalsData(
  today: CalendarDate,
): Promise<DashboardVitalsSnapshot> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return EMPTY_DASHBOARD_VITALS;

    const [profileRes, logRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("custom_colours")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("health_logs")
        .select("water_value,water_unit,meal_notes,weight")
        .eq("user_id", user.id)
        .eq("local_date", today)
        .is("deleted_at", null)
        .maybeSingle(),
    ]);

    const customColours =
      profileRes.data?.custom_colours &&
      typeof profileRes.data.custom_colours === "object" &&
      !Array.isArray(profileRes.data.custom_colours)
        ? (profileRes.data.custom_colours as Record<string, unknown>)
        : {};

    const bodyStats = parseStoredBodyStats(
      customColours.nutrition_body_stats,
      typeof logRes.data?.weight === "number" ? logRes.data.weight : null,
    );
    const targets = calculateNutritionTargets(bodyStats, 0);

    const parsedMeals = parseMealNotesPayload(logRes.data?.meal_notes ?? null);
    const macros = sumMealTotals(parsedMeals.meals);

    const unit: WaterUnit =
      logRes.data?.water_unit === "ml" ? "ml" : "glass";
    const rawWater =
      typeof logRes.data?.water_value === "number"
        ? logRes.data.water_value
        : logRes.data?.water_value
          ? Number(logRes.data.water_value)
          : null;
    const waterMl = waterToMl(rawWater, unit);

    return {
      calories: Math.round(macros.kcal),
      caloriesTarget: Math.round(targets.kcal || 2200),
      protein: Math.round(macros.protein_g),
      carbs: Math.round(macros.carbs_g),
      fat: Math.round(macros.fats_g),
      waterLiters: Math.round((waterMl / 1000) * 10) / 10,
      waterTargetLiters: 2.0,
    };
  } catch {
    return EMPTY_DASHBOARD_VITALS;
  }
}
