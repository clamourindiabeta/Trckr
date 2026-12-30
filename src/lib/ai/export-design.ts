// Shared Design Protocol config for BOTH PDF and PPT exports.
// Single source of truth for themes, colors, fonts, type scale, margins, and alignment helpers.
// The AI never chooses colors, fonts, or positions — template code owns them completely.

export const EXPORT_THEME_IDS = ["classic", "fresh", "warm"] as const;
export type ExportThemeId = (typeof EXPORT_THEME_IDS)[number];

export const DEFAULT_EXPORT_THEME: ExportThemeId = "classic";
export const EXPORT_THEME_STORAGE_KEY = "aura-export-theme-v1";

export type RgbTuple = readonly [number, number, number];

export interface ExportTheme {
  id: ExportThemeId;
  label: string;
  bestFor: string;
  accentHex: string;
  accentRgb: RgbTuple;
  tintHex: string;
  tintRgb: RgbTuple;
  textHex: string;
  textRgb: RgbTuple;
  mutedHex: string;
  mutedRgb: RgbTuple;
  borderHex: string;
  borderRgb: RgbTuple;
  headingFont: "Noto Serif" | "Noto Sans";
  bodyFont: "Noto Sans";
  headingFontKey: "NotoSerif" | "NotoSans";
  bodyFontKey: "NotoSans";
}

export const EXPORT_THEMES: Readonly<Record<ExportThemeId, ExportTheme>> = {
  classic: {
    id: "classic",
    label: "Classic",
    bestFor: "Reports, letters",
    accentHex: "#1F3A5F",
    accentRgb: [31, 58, 95],
    tintHex: "#EEF2F7",
    tintRgb: [238, 242, 247],
    textHex: "#1F2328",
    textRgb: [31, 35, 40],
    mutedHex: "#4B5563",
    mutedRgb: [75, 85, 99],
    borderHex: "#CBD5E1",
    borderRgb: [203, 213, 225],
    headingFont: "Noto Serif",
    bodyFont: "Noto Sans",
    headingFontKey: "NotoSerif",
    bodyFontKey: "NotoSans",
  },
  fresh: {
    id: "fresh",
    label: "Fresh",
    bestFor: "Schedules, plans",
    accentHex: "#1E5945",
    accentRgb: [30, 89, 69],
    tintHex: "#EDF5F1",
    tintRgb: [237, 245, 241],
    textHex: "#202624",
    textRgb: [32, 38, 36],
    mutedHex: "#4B5563",
    mutedRgb: [75, 85, 99],
    borderHex: "#C7D7D0",
    borderRgb: [199, 215, 208],
    headingFont: "Noto Sans",
    bodyFont: "Noto Sans",
    headingFontKey: "NotoSans",
    bodyFontKey: "NotoSans",
  },
  warm: {
    id: "warm",
    label: "Warm",
    bestFor: "Notes, personal documents",
    accentHex: "#9C4A2F",
    accentRgb: [156, 74, 47],
    tintHex: "#FAF1EC",
    tintRgb: [250, 241, 236],
    textHex: "#2B2522",
    textRgb: [43, 37, 34],
    mutedHex: "#574C47",
    mutedRgb: [87, 76, 71],
    borderHex: "#DECBC2",
    borderRgb: [222, 203, 194],
    headingFont: "Noto Serif",
    bodyFont: "Noto Sans",
    headingFontKey: "NotoSerif",
    bodyFontKey: "NotoSans",
  },
};

export const EXPORT_THEME_LIST: ReadonlyArray<ExportTheme> = [
  EXPORT_THEMES.classic,
  EXPORT_THEMES.fresh,
  EXPORT_THEMES.warm,
];

// Shared typography & spacing rules (steps of 4 pt; PDF A4 18 mm margins; PPT 16:9 0.5 in margins).
export const PDF_DESIGN = {
  marginMm: 18,
  titlePt: 22,
  headingPt: 14,
  bodyPt: 10.5,
  tablePt: 9.5,
  metaPt: 9.5,
  pageNumberPt: 8.5,
  spaceStepPt: 4,
} as const;

export const PPT_DESIGN = {
  slideW: 10,
  slideH: 5.625,
  marginIn: 0.5,
  titleSlidePt: 40,
  slideTitlePt: 30,
  bodyPt: 20,
  tablePt: 14,
  bigNumberPt: 64,
} as const;

export function normalizeExportTheme(raw: unknown): ExportThemeId {
  if (raw === "classic" || raw === "fresh" || raw === "warm") {
    return raw;
  }
  return DEFAULT_EXPORT_THEME;
}

export function getExportTheme(themeId?: ExportThemeId | string | null): ExportTheme {
  return EXPORT_THEMES[normalizeExportTheme(themeId)];
}

/**
 * Strips leading '#' from a hex color for libraries like PptxGenJS.
 */
export function stripHash(hex: string): string {
  return hex.replace(/^#/, "");
}

/**
 * Detects pure numeric / currency / percentage cells so tables right-align numbers consistently.
 * Excludes clock times like "09:00 AM" or date ranges like "2026-12-31".
 */
const NUMERIC_CELL_RE =
  /^[+-]?(?:₹|\$|€|£|INR\s*)?\d{1,3}(?:,\d{2,3})*(?:\.\d+)?(?:\s*%)?$|^[+-]?(?:₹|\$|€|£)?\d+(?:\.\d+)?(?:\s*%)?$/i;

export function isNumericCell(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned) return false;
  return NUMERIC_CELL_RE.test(cleaned);
}

/**
 * Relative luminance (0..1) per WCAG 2.1 — also matches grayscale printing lightness check.
 */
export function relativeLuminance(rgb: RgbTuple): number {
  const channels = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

/**
 * Computes contrast ratio (1..21) between two RGB colors for B&W print readability checks.
 */
export function contrastRatio(a: RgbTuple, b: RgbTuple): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function readStoredExportTheme(): ExportThemeId {
  if (typeof window === "undefined") return DEFAULT_EXPORT_THEME;
  try {
    return normalizeExportTheme(window.localStorage.getItem(EXPORT_THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_EXPORT_THEME;
  }
}

export function writeStoredExportTheme(themeId: ExportThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EXPORT_THEME_STORAGE_KEY, themeId);
  } catch {
    // Ignore storage access errors.
  }
}
