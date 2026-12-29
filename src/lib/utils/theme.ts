import {
  CLIMBER_STYLES,
  COLOUR_PALETTES,
  PALETTE_STORAGE_KEY,
  REDUCED_MOTION_STORAGE_KEY,
  THEME_STORAGE_KEY,
  UI_SCENE_MODES,
  type ClimberStyle,
  type ColourPaletteId,
  type SceneMode,
  type StrictThemeMode,
  type ThemeMode,
  type UiSceneMode,
} from "@/config/tokens";

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

/** Application is locked strictly to Light mode regardless of stored/OS value. */
export function normalizeThemeMode(_value: unknown): StrictThemeMode {
  void _value;
  return "light";
}

export function isColourPaletteId(value: unknown): value is ColourPaletteId {
  return (
    typeof value === "string" &&
    COLOUR_PALETTES.some((palette) => palette.id === value)
  );
}

/** Maps legacy 7-palette IDs gracefully into our 8 three-color palettes. */
const LEGACY_PALETTE_MAP: Readonly<Record<string, ColourPaletteId>> = {
  peach: "terracotta",
  mist: "ocean",
  lavender: "bloom",
  mint: "matcha",
  sand: "amber",
  night: "sage",
};

export function normalizeColourPalette(
  rawPalette: unknown,
  _fallbackTheme?: ThemeMode,
): ColourPaletteId {
  void _fallbackTheme;
  if (isColourPaletteId(rawPalette)) return rawPalette;
  if (typeof rawPalette === "string" && rawPalette in LEGACY_PALETTE_MAP) {
    return LEGACY_PALETTE_MAP[rawPalette]!;
  }
  return "aura";
}

export function isUiSceneMode(value: unknown): value is UiSceneMode {
  return (
    typeof value === "string" &&
    (UI_SCENE_MODES as ReadonlyArray<string>).includes(value)
  );
}

export function normalizeUiSceneMode(
  sceneOverride: unknown,
  dbScene?: SceneMode | null,
): UiSceneMode {
  if (isUiSceneMode(sceneOverride)) return sceneOverride;
  if (dbScene && isUiSceneMode(dbScene)) return dbScene;
  return "auto";
}

/** Maps a UI scene mode to the exact DB CHECK values on `profiles.scene`. */
export function toDbSceneMode(uiScene: UiSceneMode): SceneMode {
  return uiScene === "dawn" ? "morning" : uiScene;
}

export function normalizeClimberStyle(value: unknown): ClimberStyle {
  return typeof value === "string" &&
    (CLIMBER_STYLES as ReadonlyArray<string>).includes(value)
    ? (value as ClimberStyle)
    : "drawn";
}

export function applyThemeToDocument(_theme?: ThemeMode): void {
  void _theme;
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", "light");
  document.documentElement.classList.remove("dark");
  document.documentElement.style.backgroundColor = "";
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
  } catch {
    // Storage may be unavailable in restricted browsing contexts.
  }
}

export function applyPaletteToDocument(palette: ColourPaletteId): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-palette", palette);
  try {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, palette);
  } catch {
    // Storage may be unavailable in restricted browsing contexts.
  }
}

export function applyReducedMotionToDocument(enabled: boolean): void {
  if (typeof document === "undefined") return;
  if (enabled) {
    document.documentElement.setAttribute("data-reduced-motion", "true");
  } else {
    document.documentElement.removeAttribute("data-reduced-motion");
  }
  try {
    window.localStorage.setItem(
      REDUCED_MOTION_STORAGE_KEY,
      enabled ? "true" : "false",
    );
  } catch {
    // Storage may be unavailable in restricted browsing contexts.
  }
}

/** Strict 2-mode toggle: Light <-> Dark. */
export function nextThemeMode(_current: ThemeMode): StrictThemeMode {
  void _current;
  return "light";
}
