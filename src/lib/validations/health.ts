import { isValidCalendarDate } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";
import type {
  HealthAverages,
  HealthLog,
  HealthLogFormInput,
  HealthTargets,
  WaterUnit,
  WorkoutLog,
} from "@/types/health";

export const WATER_UNITS: ReadonlyArray<WaterUnit> = ["glass", "ml"];

export interface HealthFieldErrors {
  water_value?: string;
  water_unit?: string;
  sleep_hours?: string;
  steps?: string;
  meal_notes?: string;
  weight?: string;
}

export interface NormalizedHealthLogWrite {
  local_date: CalendarDate;
  water_value: number | null;
  water_unit: WaterUnit;
  sleep_hours: number | null;
  steps: number | null;
  meal_notes: string | null;
  weight: number | null;
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

export function isWaterUnit(value: string): value is WaterUnit {
  return (WATER_UNITS as ReadonlyArray<string>).includes(value);
}

export function validateHealthLogInput(input: HealthLogFormInput): {
  error: string | null;
  fieldErrors: HealthFieldErrors;
  normalized: NormalizedHealthLogWrite | null;
} {
  const fieldErrors: HealthFieldErrors = {};

  if (!isValidCalendarDate(input.local_date.trim())) {
    return { error: "Select a valid date.", fieldErrors, normalized: null };
  }

  const unit = input.water_unit.trim();
  if (!isWaterUnit(unit)) {
    fieldErrors.water_unit = "Choose glass or ml.";
  }

  let waterValue: number | null = null;
  if (input.water_value.trim() !== "") {
    const parsed = Number(input.water_value.trim());
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 20_000) {
      fieldErrors.water_value = "Enter a valid non-negative water amount.";
    } else {
      waterValue = parsed;
    }
  }

  let sleepHours: number | null = null;
  if (input.sleep_hours.trim() !== "") {
    const parsed = Number(input.sleep_hours.trim());
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
      fieldErrors.sleep_hours = "Sleep must be between 0 and 24 hours.";
    } else {
      sleepHours = Math.round(parsed * 100) / 100;
    }
  }

  let steps: number | null = null;
  if (input.steps.trim() !== "") {
    const parsed = Number(input.steps.trim());
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 250_000) {
      fieldErrors.steps = "Enter a whole number of steps (0 or higher).";
    } else {
      steps = parsed;
    }
  }

  let weight: number | null = null;
  if (input.weight.trim() !== "") {
    const parsed = Number(input.weight.trim());
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 500) {
      fieldErrors.weight = "Weight must be greater than 0.";
    } else {
      weight = Math.round(parsed * 100) / 100;
    }
  }

  const mealNotes = input.meal_notes.trim() || null;
  if (mealNotes && mealNotes.length > 2000) {
    fieldErrors.meal_notes = "Meal notes must be 2,000 characters or fewer.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      error: "Please fix the highlighted fields and try again.",
      fieldErrors,
      normalized: null,
    };
  }

  return {
    error: null,
    fieldErrors,
    normalized: {
      local_date: input.local_date.trim() as CalendarDate,
      water_value: waterValue,
      water_unit: unit as WaterUnit,
      sleep_hours: sleepHours,
      steps,
      meal_notes: mealNotes,
      weight,
    },
  };
}

export function validateWorkoutInput(input: {
  local_date: string;
  workout_type: string;
  duration_minutes: string;
}): {
  error: string | null;
  normalized: { local_date: CalendarDate; workout_type: string; duration_minutes: number } | null;
} {
  if (!isValidCalendarDate(input.local_date.trim())) {
    return { error: "Select a valid date.", normalized: null };
  }
  const type = input.workout_type.trim();
  if (!type) return { error: "Enter a workout type (e.g. Walk, Run, Yoga).", normalized: null };
  if (type.length > 80) {
    return { error: "Workout type must be 80 characters or fewer.", normalized: null };
  }
  const duration = Number(input.duration_minutes.trim());
  if (!Number.isInteger(duration) || duration <= 0 || duration > 1440) {
    return { error: "Duration must be a whole number of minutes (1–1,440).", normalized: null };
  }
  return {
    error: null,
    normalized: {
      local_date: input.local_date.trim() as CalendarDate,
      workout_type: type,
      duration_minutes: duration,
    },
  };
}

export function validateHealthTargets(input: {
  water_target: string;
  steps_target: string;
  sleep_target: string;
}): { error: string | null; normalized: HealthTargets | null } {
  const water = Number(input.water_target.trim());
  if (!Number.isInteger(water) || water <= 0 || water > 50) {
    return { error: "Water target must be a whole number between 1 and 50 glasses.", normalized: null };
  }
  const steps = Number(input.steps_target.trim());
  if (!Number.isInteger(steps) || steps <= 0 || steps > 100_000) {
    return { error: "Steps target must be a whole number greater than 0.", normalized: null };
  }
  let sleep: number | null = null;
  if (input.sleep_target.trim() !== "") {
    const parsed = Number(input.sleep_target.trim());
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
      return { error: "Sleep target must be between 0 and 24 hours.", normalized: null };
    }
    sleep = Math.round(parsed * 100) / 100;
  }
  return {
    error: null,
    normalized: {
      water_target: water,
      steps_target: steps,
      sleep_target: sleep,
    },
  };
}

/**
 * Computes 7-day averages following docs/spec.txt §9.10:
 * empty / null days are NEVER counted as zero.
 */
export function calculateHealthAverages(
  logs: ReadonlyArray<HealthLog>,
  workouts: ReadonlyArray<WorkoutLog>,
): HealthAverages {
  let waterSum = 0;
  let waterDays = 0;
  let sleepSum = 0;
  let sleepDays = 0;
  let stepsSum = 0;
  let stepsDays = 0;

  for (const log of logs) {
    if (log.water_value !== null && log.water_unit === "glass") {
      waterSum += log.water_value;
      waterDays += 1;
    }
    if (log.sleep_hours !== null) {
      sleepSum += log.sleep_hours;
      sleepDays += 1;
    }
    if (log.steps !== null) {
      stepsSum += log.steps;
      stepsDays += 1;
    }
  }

  let totalWorkoutMinutes = 0;
  for (const w of workouts) {
    totalWorkoutMinutes += w.duration_minutes;
  }

  return {
    avgWaterGlasses: waterDays === 0 ? null : roundOne(waterSum / waterDays),
    waterDaysLogged: waterDays,
    avgSleepHours: sleepDays === 0 ? null : roundOne(sleepSum / sleepDays),
    sleepDaysLogged: sleepDays,
    avgSteps: stepsDays === 0 ? null : Math.round(stepsSum / stepsDays),
    stepsDaysLogged: stepsDays,
    totalWorkoutMinutes,
    workoutCount: workouts.length,
  };
}

export function isHealthCategory(category: string | null | undefined): boolean {
  if (!category) return false;
  return /health|fitness|wellness|sleep|water|hydration|workout|exercise|nutrition|run|walk|gym|yoga/i.test(
    category,
  );
}

export function mapHealthDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to update this health record.";
  }
  if (normalized.includes("sleep_hours")) {
    return "Sleep must be between 0 and 24 hours.";
  }
  if (normalized.includes("weight")) {
    return "Weight must be greater than 0.";
  }
  return "Could not save health data right now. Please try again.";
}
