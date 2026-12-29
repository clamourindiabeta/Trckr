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

/** Normalizes any stored value strictly onto the 2-mode UI (`light` | `dark`). */
export function normalizeThemeMode(value: unknown): StrictThemeMode {
  if (value === "dark") return "dark";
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
  return "sage";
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

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const resolved: StrictThemeMode = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.backgroundColor =
    resolved === "dark" ? "#17201C" : "";
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, resolved);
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
export function nextThemeMode(current: ThemeMode): StrictThemeMode {
  return current === "dark" ? "light" : "dark";
}
