"use client";

import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { SceneBackdrop, resolveActiveScene } from "@/components/dashboard/scene-backdrop";
import type { StrictThemeMode } from "@/config/tokens";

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
}: EditorialBackdropProps) {
  const prefersReduced = useReducedMotion();

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 120, damping: 28 });
  const springY = useSpring(rawY, { stiffness: 120, damping: 28 });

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

  const scene = resolveActiveScene("auto", 8);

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
        className="pointer-events-none fixed inset-0 z-[1] bg-gradient-to-t from-white/15 via-transparent to-white/10"
      />

      {/* Whisper-subtle paper-grain overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[2] opacity-[0.03] mix-blend-multiply"
        style={{ backgroundImage: GRAIN_SVG_URI, backgroundSize: "200px 200px" }}
      />

      {/* Main foreground layer */}
      <main className="relative z-10 flex min-h-[100svh] w-full flex-col justify-center px-4 py-14 tablet:px-8 laptop:px-14">
        {children}
      </main>
    </div>
  );
}
