import {
  CLIMBER_STYLES,
  PRIORITY_ORDER,
  UI_SCENE_MODES,
  type ClimberStyle,
  type PriorityLevel,
  type ThemeMode,
  type UiSceneMode,
} from "@/config/tokens";
import { isColourPaletteId, isThemeMode } from "@/lib/utils/theme";
import {
  validateDisplayName,
  validateTimezone,
  validateWeekStart,
  validateWordOfYear,
} from "@/lib/validations/onboarding";

export const DATE_FORMAT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "DD/MM/YYYY", label: "DD/MM/YYYY (e.g. 29/12/2026)" },
  { value: "MM/DD/YYYY", label: "MM/DD/YYYY (e.g. 12/29/2026)" },
  { value: "YYYY-MM-DD", label: "YYYY-MM-DD (e.g. 2026-12-29)" },
];

export const CALENDAR_VIEW_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
  { value: "agenda", label: "Agenda" },
];

export interface ProfileSettingsInput {
  display_name: string;
  word_of_year: string;
  annual_theme: string;
  theme: string;
  palette?: string;
  reduced_motion: boolean;
  scene: string;
  climber_style?: string;
  date_of_birth?: string;
  celebration_popups?: boolean;
  timezone: string;
  week_start: number;
  date_format: string;
  default_priority: string;
  default_calendar_view: string;
  push_enabled?: boolean;
  habit_reminders?: boolean;
  task_reminders?: boolean;
  tracking_reminders?: boolean;
  stopped_task_alerts?: boolean;
  motivation_enabled?: boolean;
  motivation_frequency?: 2 | 3;
  motivation_times?: string[];
  detailed_preview: boolean;
  quiet_start: string;
  quiet_end: string;
}

export interface ProfileSettingsErrors {
  display_name?: string;
  word_of_year?: string;
  annual_theme?: string;
  theme?: string;
  palette?: string;
  scene?: string;
  climber_style?: string;
  date_of_birth?: string;
  timezone?: string;
  week_start?: string;
  date_format?: string;
  default_priority?: string;
  default_calendar_view?: string;
  quiet_start?: string;
  quiet_end?: string;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isPriorityLevel(value: string): value is PriorityLevel {
  return (PRIORITY_ORDER as ReadonlyArray<string>).includes(value);
}

export function isSceneMode(value: string): value is UiSceneMode {
  return (UI_SCENE_MODES as ReadonlyArray<string>).includes(value);
}

export function isClimberStyle(value: string): value is ClimberStyle {
  return (CLIMBER_STYLES as ReadonlyArray<string>).includes(value);
}

export function isThemeModeValue(value: string): value is ThemeMode {
  return isThemeMode(value);
}

export function validateProfileSettings(
  input: ProfileSettingsInput,
): ProfileSettingsErrors {
  const errors: ProfileSettingsErrors = {};

  const nameError = validateDisplayName(input.display_name);
  if (nameError) errors.display_name = nameError;

  const wordError = validateWordOfYear(input.word_of_year);
  if (wordError) errors.word_of_year = wordError;

  if (input.annual_theme.trim().length > 100) {
    errors.annual_theme = "Annual theme must be 100 characters or fewer.";
  }

  if (!isThemeModeValue(input.theme)) {
    errors.theme = "Choose Light, Dark, or System.";
  }

  if (!isSceneMode(input.scene)) {
    errors.scene = "Choose a valid scene option.";
  }

  if (input.palette !== undefined && !isColourPaletteId(input.palette)) {
    errors.palette = "Choose a valid colour theme.";
  }

  if (input.climber_style !== undefined && !isClimberStyle(input.climber_style)) {
    errors.climber_style = "Choose Drawn climber or My photo.";
  }

  const tzError = validateTimezone(input.timezone);
  if (tzError) errors.timezone = tzError;

  const weekError = validateWeekStart(input.week_start);
  if (weekError) errors.week_start = weekError;

  if (!DATE_FORMAT_OPTIONS.some((opt) => opt.value === input.date_format)) {
    errors.date_format = "Choose a supported date format.";
  }

  if (!isPriorityLevel(input.default_priority)) {
    errors.default_priority = "Choose a valid default priority.";
  }

  if (!CALENDAR_VIEW_OPTIONS.some((opt) => opt.value === input.default_calendar_view)) {
    errors.default_calendar_view = "Choose a supported calendar view.";
  }

  if (input.quiet_start.trim().length > 0 && !TIME_PATTERN.test(input.quiet_start.trim())) {
    errors.quiet_start = "Use 24-hour HH:MM format.";
  }

  if (input.quiet_end.trim().length > 0 && !TIME_PATTERN.test(input.quiet_end.trim())) {
    errors.quiet_end = "Use 24-hour HH:MM format.";
  }

  return errors;
}
