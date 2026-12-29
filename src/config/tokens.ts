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
  | "aura"
  | "sage"
  | "matcha"
  | "bloom"
  | "ocean"
  | "berry"
  | "amber"
  | "terracotta"
  | "slate"
  | "amethyst"
  | "aegean"
  | "rosewood"
  | "olive";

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
    id: "aura",
    label: "Aura",
    description: "Cyan · Indigo · Rose",
    isDark: false,
    accentPrimary: "#6366F1",
    accentSecondary: "#38BDF8",
    accentGlow: "#EC4899",
    swatchStart: "#38BDF8",
    swatchEnd: "#EC4899",
    accent: "#6366F1",
  },
  {
    id: "sage",
    label: "Sage Garden",
    description: "Pine · Sage · Gold",
    isDark: false,
    accentPrimary: "#1E352F",
    accentSecondary: "#6C8B7D",
    accentGlow: "#C9A96E",
    swatchStart: "#1E352F",
    swatchEnd: "#C9A96E",
    accent: "#1E352F",
  },
  {
    id: "matcha",
    label: "Emerald Brass",
    description: "Emerald · Malachite · Brass",
    isDark: false,
    accentPrimary: "#0F2A22",
    accentSecondary: "#2C5E4F",
    accentGlow: "#C6A15B",
    swatchStart: "#0F2A22",
    swatchEnd: "#C6A15B",
    accent: "#0F2A22",
  },
  {
    id: "bloom",
    label: "Champagne Obsidian",
    description: "Obsidian · Slate · Champagne",
    isDark: false,
    accentPrimary: "#18181B",
    accentSecondary: "#3F3F46",
    accentGlow: "#D4B982",
    swatchStart: "#18181B",
    swatchEnd: "#D4B982",
    accent: "#18181B",
  },
  {
    id: "ocean",
    label: "Midnight Sapphire",
    description: "Navy · Sapphire · Silver",
    isDark: false,
    accentPrimary: "#0F1C2E",
    accentSecondary: "#2A4365",
    accentGlow: "#B8C5D6",
    swatchStart: "#0F1C2E",
    swatchEnd: "#B8C5D6",
    accent: "#0F1C2E",
  },
  {
    id: "berry",
    label: "Bordeaux Pearl",
    description: "Oxblood · Burgundy · Pearl",
    isDark: false,
    accentPrimary: "#3A1520",
    accentSecondary: "#722F37",
    accentGlow: "#E5D3B3",
    swatchStart: "#3A1520",
    swatchEnd: "#E5D3B3",
    accent: "#3A1520",
  },
  {
    id: "amber",
    label: "Espresso Cashmere",
    description: "Espresso · Cognac · Cream",
    isDark: false,
    accentPrimary: "#2B1D16",
    accentSecondary: "#6B4F3A",
    accentGlow: "#DFC8B0",
    swatchStart: "#2B1D16",
    swatchEnd: "#DFC8B0",
    accent: "#2B1D16",
  },
  {
    id: "terracotta",
    label: "Terracotta Bronze",
    description: "Sienna · Clay · Bronze",
    isDark: false,
    accentPrimary: "#4A251B",
    accentSecondary: "#8C4A32",
    accentGlow: "#C89D7C",
    swatchStart: "#4A251B",
    swatchEnd: "#C89D7C",
    accent: "#4A251B",
  },
  {
    id: "slate",
    label: "Nordic Alabaster",
    description: "Charcoal · Slate · Silver",
    isDark: false,
    accentPrimary: "#232B32",
    accentSecondary: "#52606D",
    accentGlow: "#CBD2D9",
    swatchStart: "#232B32",
    swatchEnd: "#CBD2D9",
    accent: "#232B32",
  },
  {
    id: "amethyst",
    label: "Imperial Amethyst",
    description: "Plum · Amethyst · Gold",
    isDark: false,
    accentPrimary: "#261838",
    accentSecondary: "#573B75",
    accentGlow: "#D8C5A0",
    swatchStart: "#261838",
    swatchEnd: "#D8C5A0",
    accent: "#261838",
  },
  {
    id: "aegean",
    label: "Aegean Marble",
    description: "Teal · Aegean · Marble",
    isDark: false,
    accentPrimary: "#0E3B43",
    accentSecondary: "#2F6F73",
    accentGlow: "#E2DDD5",
    swatchStart: "#0E3B43",
    swatchEnd: "#E2DDD5",
    accent: "#0E3B43",
  },
  {
    id: "rosewood",
    label: "Rosewood Champagne",
    description: "Rosewood · Dusty Rose · Silk",
    isDark: false,
    accentPrimary: "#4A1F2D",
    accentSecondary: "#9B5B69",
    accentGlow: "#E8D5C4",
    swatchStart: "#4A1F2D",
    swatchEnd: "#E8D5C4",
    accent: "#4A1F2D",
  },
  {
    id: "olive",
    label: "Tuscan Olive",
    description: "Olive · Cypress · Travertine",
    isDark: false,
    accentPrimary: "#2B301E",
    accentSecondary: "#5F6A42",
    accentGlow: "#D6C3A5",
    swatchStart: "#2B301E",
    swatchEnd: "#D6C3A5",
    accent: "#2B301E",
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
