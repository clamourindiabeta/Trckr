"use client";

import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { SceneBackdrop, resolveActiveScene } from "@/components/dashboard/scene-backdrop";
import type { StrictThemeMode } from "@/config/tokens";
import { applyThemeToDocument } from "@/lib/utils/theme";

export interface EditorialBackdropProps {
  children: ReactNode;
  initialTheme?: StrictThemeMode;
  onThemeChange?: (theme: StrictThemeMode) => void;
  showThemeToggle?: boolean;
}

const GRAIN_SVG_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")";

export function EditorialBackdrop({
  children,
  initialTheme = "light",
  onThemeChange,
  showThemeToggle = true,
}: EditorialBackdropProps) {
  const prefersReduced = useReducedMotion();
  const [theme, setTheme] = useState<StrictThemeMode>(initialTheme);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 120, damping: 28 });
  const springY = useSpring(rawY, { stiffness: 120, damping: 28 });

  useEffect(() => {
    const sync = () => {
      const attr = document.documentElement.getAttribute("data-theme");
      if (attr === "dark" || attr === "light") {
        setTheme(attr);
      }
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (prefersReduced) return;
    const isFinePointer = window.matchMedia?.("(pointer: fine)").matches;
    if (!isFinePointer) return;

    const handleMove = (e: MouseEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2; // -1..1
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      rawX.set(Math.max(-6, Math.min(6, nx * -6)));
      rawY.set(Math.max(-6, Math.min(6, ny * -6)));
    };
    window.addEventListener("mousemove", handleMove, { passive: true });
    return () => window.removeEventListener("mousemove", handleMove);
  }, [prefersReduced, rawX, rawY]);

  const handleToggleTheme = () => {
    const next: StrictThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyThemeToDocument(next);
    onThemeChange?.(next);
  };

  const scene =
    theme === "dark"
      ? "night"
      : resolveActiveScene("auto", 8);

  return (
    <div className="relative flex min-h-[100svh] w-full flex-col overflow-x-clip bg-bg text-ink transition-colors duration-300">
      {/* Full-bleed alpine backdrop rendered razor-sharp with subtle mouse parallax */}
      <motion.div
        aria-hidden="true"
        initial={prefersReduced ? false : { opacity: 0.92 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        style={prefersReduced ? undefined : { x: springX, y: springY }}
        className="pointer-events-none fixed inset-0 z-0"
      >
        <SceneBackdrop scene={scene} progressPct={42} climberStyle="drawn" />
      </motion.div>

      {/* Crisp vignette scrim (NO full-screen blur so mountain, moon, and stars stay razor-sharp) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-t from-white/15 via-transparent to-white/10 transition-colors duration-300 dark:from-black/30 dark:via-transparent dark:to-black/15"
      />

      {/* Whisper-subtle paper-grain overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[2] opacity-[0.03] mix-blend-multiply dark:mix-blend-screen"
        style={{ backgroundImage: GRAIN_SVG_URI, backgroundSize: "200px 200px" }}
      />

      {/* Minimal corner Light / Dark pill */}
      {showThemeToggle ? (
        <div className="fixed right-4 top-4 z-30">
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/70 bg-white/65 px-3.5 text-xs font-semibold text-ink shadow-[0_6px_20px_rgba(20,30,25,0.1)] backdrop-blur-xl transition hover:bg-white/80 active:scale-[0.98] dark:border-white/15 dark:bg-[#0F1714]/55 dark:text-[#EDF2EE] dark:hover:bg-[#0F1714]/75 cursor-pointer"
          >
            {theme === "dark" ? (
              <>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3.5 w-3.5">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />
                </svg>
                <span>Dark</span>
              </>
            ) : (
              <>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3.5 w-3.5">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
                <span>Light</span>
              </>
            )}
          </button>
        </div>
      ) : null}

      {/* Main foreground layer */}
      <main className="relative z-10 flex min-h-[100svh] w-full flex-col justify-center px-4 py-14 tablet:px-8 laptop:px-14">
        {children}
      </main>
    </div>
  );
}
