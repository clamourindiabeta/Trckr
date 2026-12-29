"use client";

import { useEffect } from "react";
import type { ColourPaletteId, ThemeMode } from "@/config/tokens";
import {
  applyPaletteToDocument,
  applyReducedMotionToDocument,
  applyThemeToDocument,
} from "@/lib/utils/theme";

export interface ThemeSyncProps {
  theme: ThemeMode;
  palette: ColourPaletteId;
  reducedMotion: boolean;
}

export function ThemeSync({ theme, palette, reducedMotion }: ThemeSyncProps) {
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    applyPaletteToDocument(palette);
  }, [palette]);

  useEffect(() => {
    applyReducedMotionToDocument(reducedMotion);
  }, [reducedMotion]);

  return null;
}
