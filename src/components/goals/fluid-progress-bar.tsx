"use client";

import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils/cn";

export interface FluidProgressBarProps {
  percentage: number;
  label?: string;
  height?: "sm" | "md" | "lg";
  showBubble?: boolean;
  bubbleText?: string;
  className?: string;
}

/**
 * Luxury multi-tonal liquid-glass progress bar animated with `framer-motion`
 * using the active 3-color palette (`--accent-primary`, `--accent-secondary`, `--accent-glow`).
 */
export function FluidProgressBar({
  percentage,
  label,
  height = "md",
  showBubble = false,
  bubbleText,
  className,
}: FluidProgressBarProps) {
  const prefersReduced = useReducedMotion();
  const safePct = Math.max(0, Math.min(100, Math.round(Number.isFinite(percentage) ? percentage : 0)));

  const trackHeight =
    height === "lg" ? "h-4" : height === "sm" ? "h-2" : "h-2.5";

  return (
    <div className={cn("relative w-full", showBubble && "pt-8", className)}>
      {showBubble ? (
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { left: "0%", opacity: 0 }}
          animate={
            prefersReduced
              ? { left: `${safePct}%`, opacity: 1 }
              : {
                  left: `${safePct}%`,
                  opacity: 1,
                  y: [-1.5, 1.5, -1.5],
                }
          }
          transition={{
            left: { duration: 1.1, ease: [0.16, 1, 0.3, 1] },
            opacity: { duration: 0.35 },
            y: { duration: 3.4, repeat: Infinity, ease: "easeInOut" },
          }}
          style={{ transform: "translateX(-50%)" }}
          className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--card)]/95 px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--ink)] shadow-[var(--shadow-2)] backdrop-blur-md"
        >
          {bubbleText ?? `${safePct}%`}
        </motion.div>
      ) : null}

      <div
        role="progressbar"
        aria-label={label ?? "Progress"}
        aria-valuenow={safePct}
        aria-valuemin={0}
        aria-valuemax={100}
        className={cn(
          "relative w-full overflow-hidden rounded-full border border-[var(--divider)]/70 bg-[var(--paper)]/85 shadow-inner",
          trackHeight,
        )}
      >
        <motion.div
          initial={prefersReduced ? { width: `${safePct}%` } : { width: "0%" }}
          animate={{ width: `${safePct}%` }}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { duration: 1.1, ease: [0.16, 1, 0.3, 1] }
          }
          className="relative h-full rounded-full"
          style={{
            background:
              "linear-gradient(90deg, var(--accent-primary) 0%, var(--accent-secondary) 58%, var(--accent-glow) 100%)",
            boxShadow: "0 0 18px color-mix(in srgb, var(--accent-glow) 45%, transparent)",
          }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[45%] rounded-full bg-white/30"
          />
        </motion.div>
      </div>
    </div>
  );
}
