export type ThemeMode = "light" | "dark" | "system";

export type StrictThemeMode = "light" | "dark";

export type PriorityLevel = "critical" | "high" | "normal" | "low";

export type PriorityIconKey = "diamond" | "triangle" | "circle" | "circle-hollow";

export type SceneMode = "auto" | "morning" | "afternoon" | "evening" | "night";

/** Full UI scene list including `dawn` (persisted via `custom_colours.scene_override`). */
export type UiSceneMode =
  | "auto"
  | "morning"
  | "dawn"
  | "afternoon"
  | "evening"
  | "night";

export type ColourPaletteId =
  | "sage"
  | "bloom"
  | "terracotta"
  | "ocean"
  | "matcha"
  | "amber"
  | "slate"
  | "berry";

export type ClimberStyle = "drawn" | "photo";

export interface ColourPaletteMeta {
  id: ColourPaletteId;
  label: string;
  description: string;
  isDark: boolean;
  /** Primary accent hex (buttons, active pills, rings). */
  accentPrimary: string;
  /** Secondary accent hex (soft borders, secondary fills, charts). */
  accentSecondary: string;
  /** Luminous glow accent hex (highlights, badges, 3D lighting). */
  accentGlow: string;
  swatchStart: string;
  swatchEnd: string;
  accent: string;
}

export interface PriorityMeta {
  level: PriorityLevel;
  label: string;
  description: string;
  rank: number;
  icon: PriorityIconKey;
  colorVar: string;
  bgVar: string;
}

/** UI offers strictly 2 modes: Light and Dark (DB CHECK still supports legacy 'system'). */
export const THEME_MODES: ReadonlyArray<StrictThemeMode> = ["light", "dark"];

/** Exact DB CHECK constraint values for `profiles.scene`. */
export const SCENE_MODES: ReadonlyArray<SceneMode> = [
  "auto",
  "morning",
  "afternoon",
  "evening",
  "night",
];

export const UI_SCENE_MODES: ReadonlyArray<UiSceneMode> = [
  "auto",
  "morning",
  "dawn",
  "afternoon",
  "evening",
  "night",
];

export const CLIMBER_STYLES: ReadonlyArray<ClimberStyle> = ["drawn", "photo"];

export const COLOUR_PALETTES: ReadonlyArray<ColourPaletteMeta> = [
  {
    id: "sage",
    label: "Sage Garden",
    description: "Deep sage, mist leaf & warm gold",
    isDark: false,
    accentPrimary: "#3F6254",
    accentSecondary: "#8AB09E",
    accentGlow: "#E6C280",
    swatchStart: "#3F6254",
    swatchEnd: "#E6C280",
    accent: "#3F6254",
  },
  {
    id: "bloom",
    label: "Midnight Bloom",
    description: "Twilight indigo, lavender & petal pink",
    isDark: false,
    accentPrimary: "#5B4FCF",
    accentSecondary: "#A78BFA",
    accentGlow: "#F4A6C1",
    swatchStart: "#5B4FCF",
    swatchEnd: "#F4A6C1",
    accent: "#5B4FCF",
  },
  {
    id: "terracotta",
    label: "Terracotta Sun",
    description: "Clay, warm peach & sunlit sand",
    isDark: false,
    accentPrimary: "#C2593F",
    accentSecondary: "#E89B74",
    accentGlow: "#F3D39C",
    swatchStart: "#C2593F",
    swatchEnd: "#F3D39C",
    accent: "#C2593F",
  },
  {
    id: "ocean",
    label: "Ocean Glass",
    description: "Deep tide, seafoam & pearl mist",
    isDark: false,
    accentPrimary: "#1F6E8C",
    accentSecondary: "#5FB3C6",
    accentGlow: "#BFE8E4",
    swatchStart: "#1F6E8C",
    swatchEnd: "#BFE8E4",
    accent: "#1F6E8C",
  },
  {
    id: "matcha",
    label: "Matcha Cream",
    description: "Matcha leaf, sprout & morning dew",
    isDark: false,
    accentPrimary: "#52734D",
    accentSecondary: "#91C788",
    accentGlow: "#DDFFBC",
    swatchStart: "#52734D",
    swatchEnd: "#DDFFBC",
    accent: "#52734D",
  },
  {
    id: "amber",
    label: "Amber Dusk",
    description: "Amber glow, honey & soft lantern",
    isDark: false,
    accentPrimary: "#B45309",
    accentSecondary: "#F59E0B",
    accentGlow: "#FDE68A",
    swatchStart: "#B45309",
    swatchEnd: "#FDE68A",
    accent: "#B45309",
  },
  {
    id: "slate",
    label: "Nordic Slate",
    description: "Deep slate, steel & calm frost",
    isDark: false,
    accentPrimary: "#334155",
    accentSecondary: "#64748B",
    accentGlow: "#94A3B8",
    swatchStart: "#334155",
    swatchEnd: "#94A3B8",
    accent: "#334155",
  },
  {
    id: "berry",
    label: "Berry Velvet",
    description: "Plum velvet, rose & soft blush",
    isDark: false,
    accentPrimary: "#831843",
    accentSecondary: "#DB2777",
    accentGlow: "#FBCFE8",
    swatchStart: "#831843",
    swatchEnd: "#FBCFE8",
    accent: "#831843",
  },
];

export const PRIORITY_ORDER: ReadonlyArray<PriorityLevel> = [
  "critical",
  "high",
  "normal",
  "low",
];

export const PRIORITY_META: Readonly<Record<PriorityLevel, PriorityMeta>> = {
  critical: {
    level: "critical",
    label: "Critical",
    description: "Must happen. Use rarely.",
    rank: 0,
    icon: "diamond",
    colorVar: "var(--priority-critical)",
    bgVar: "var(--priority-critical-bg)",
  },
  high: {
    level: "high",
    label: "High",
    description: "Important today.",
    rank: 1,
    icon: "triangle",
    colorVar: "var(--priority-high)",
    bgVar: "var(--priority-high-bg)",
  },
  normal: {
    level: "normal",
    label: "Normal",
    description: "Default priority.",
    rank: 2,
    icon: "circle",
    colorVar: "var(--priority-normal)",
    bgVar: "var(--priority-normal-bg)",
  },
  low: {
    level: "low",
    label: "Low",
    description: "Nice to do.",
    rank: 3,
    icon: "circle-hollow",
    colorVar: "var(--priority-low)",
    bgVar: "var(--priority-low-bg)",
  },
};

export const BREAKPOINTS = {
  mobileMin: 320,
  tablet: 600,
  laptop: 1024,
  wide: 1440,
  contentMax: 1360,
} as const;

export const TOUCH_TARGET_PX = 44;

export const THEME_STORAGE_KEY = "trckr-theme";
export const PALETTE_STORAGE_KEY = "trckr-palette";
export const REDUCED_MOTION_STORAGE_KEY = "trckr-reduced-motion";
