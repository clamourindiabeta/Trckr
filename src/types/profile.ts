import type {
  ClimberStyle,
  ColourPaletteId,
  PriorityLevel,
  SceneMode,
  ThemeMode,
  UiSceneMode,
} from "@/config/tokens";

export type MotivationFrequency = 2 | 3;

export interface NotificationPreferences {
  push?: boolean;
  detailed_preview?: boolean;
  habit_reminders?: boolean;
  task_reminders?: boolean;
  tracking_reminders?: boolean;
  stopped_task_alerts?: boolean;
  motivation_enabled?: boolean;
  motivation_frequency?: MotivationFrequency;
  motivation_times?: string[];
}

export interface ProfileCustomColours {
  palette?: ColourPaletteId;
  scene_override?: UiSceneMode;
  climber_style?: ClimberStyle;
  date_of_birth?: string | null;
  celebration_popups?: boolean;
  [key: string]: unknown;
}

export interface UserProfile {
  user_id: string;
  display_name: string | null;
  avatar_path: string | null;
  word_of_year: string | null;
  annual_theme: string | null;
  theme: ThemeMode;
  custom_colours: ProfileCustomColours | null;
  timezone: string;
  week_start: number;
  date_format: string;
  reduced_motion: boolean;
  default_priority: PriorityLevel;
  default_calendar_view: string;
  scene: SceneMode;
  notification_preferences: NotificationPreferences;
  quiet_start: string | null;
  quiet_end: string | null;
  onboarded_at: string | null;
}

export const PROFILE_SELECT_COLUMNS = [
  "user_id",
  "display_name",
  "avatar_path",
  "word_of_year",
  "annual_theme",
  "theme",
  "custom_colours",
  "timezone",
  "week_start",
  "date_format",
  "reduced_motion",
  "default_priority",
  "default_calendar_view",
  "scene",
  "notification_preferences",
  "quiet_start",
  "quiet_end",
  "onboarded_at",
].join(",");
