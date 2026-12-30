"use client";

import { useEffect } from "react";
import type { ColourPaletteId, ThemeMode } from "@/config/tokens";
import { CHAT_THEME_STORAGE_KEY } from "@/lib/ai/chat-i18n";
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
    try {
      const saved = window.localStorage.getItem(CHAT_THEME_STORAGE_KEY);
      if (saved === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
        document.documentElement.classList.add("dark");
        document.documentElement.style.backgroundColor = "#0F1115";
        return;
      }
    } catch {
      // Ignore storage access errors.
    }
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
