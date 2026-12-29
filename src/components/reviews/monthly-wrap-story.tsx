"use client";

import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { formatCurrencyAmount } from "@/lib/validations/finances";
import { cn } from "@/lib/utils/cn";
import type { MonthlyResetData } from "@/types/review";

export interface MonthlyWrapStoryProps {
  open: boolean;
  data: MonthlyResetData;
  monthLabel: string;
  rating?: number;
  onClose: () => void;
  onToast?: (message: string, tone?: "success" | "error" | "neutral") => void;
}

const SLIDE_COUNT = 8;
const SLIDE_DURATION_MS = 5600;

interface SlideTheme {
  bg: string;
  orbA: string;
  orbB: string;
  orbC: string;
  accent: string;
}

const SLIDE_THEMES: ReadonlyArray<SlideTheme> = [
  {
    bg: "linear-gradient(145deg, #1E1B4B 0%, #312E81 48%, #701A75 100%)",
    orbA: "rgba(56, 189, 248, 0.36)",
    orbB: "rgba(168, 85, 247, 0.42)",
    orbC: "rgba(236, 72, 153, 0.32)",
    accent: "#38BDF8",
  },
  {
    bg: "linear-gradient(145deg, #064E3B 0%, #0F766E 52%, #1E293B 100%)",
    orbA: "rgba(52, 211, 153, 0.36)",
    orbB: "rgba(45, 212, 191, 0.32)",
    orbC: "rgba(250, 204, 21, 0.2)",
    accent: "#6EE7B7",
  },
  {
    bg: "linear-gradient(145deg, #451A03 0%, #9A3412 52%, #881337 100%)",
    orbA: "rgba(251, 191, 36, 0.36)",
    orbB: "rgba(251, 113, 133, 0.32)",
    orbC: "rgba(249, 115, 22, 0.3)",
    accent: "#FCD34D",
  },
  {
    bg: "linear-gradient(145deg, #0F172A 0%, #1D4ED8 54%, #4338CA 100%)",
    orbA: "rgba(96, 165, 250, 0.36)",
    orbB: "rgba(129, 140, 248, 0.35)",
    orbC: "rgba(56, 189, 248, 0.28)",
    accent: "#93C5FD",
  },
  {
    bg: "linear-gradient(145deg, #052E16 0%, #166534 50%, #115E59 100%)",
    orbA: "rgba(134, 239, 172, 0.32)",
    orbB: "rgba(45, 212, 191, 0.3)",
    orbC: "rgba(253, 224, 71, 0.2)",
    accent: "#86EFAC",
  },
  {
    bg: "linear-gradient(145deg, #18181B 0%, #3F3F46 48%, #78350F 100%)",
    orbA: "rgba(212, 185, 130, 0.36)",
    orbB: "rgba(251, 191, 36, 0.24)",
    orbC: "rgba(148, 163, 184, 0.28)",
    accent: "#E5C98B",
  },
  {
    bg: "linear-gradient(145deg, #2E1065 0%, #581C87 50%, #9D174D 100%)",
    orbA: "rgba(216, 180, 254, 0.36)",
    orbB: "rgba(244, 114, 182, 0.34)",
    orbC: "rgba(99, 102, 241, 0.32)",
    accent: "#F0ABFC",
  },
  {
    bg: "linear-gradient(145deg, #0F172A 0%, #312E81 48%, #831843 100%)",
    orbA: "rgba(56, 189, 248, 0.34)",
    orbB: "rgba(167, 139, 250, 0.36)",
    orbC: "rgba(244, 114, 182, 0.34)",
    accent: "#FDE68A",
  },
];

const CONFETTI_BURST: ReadonlyArray<{ left: string; dx: number; delay: number; color: string }> = [
  { left: "10%", dx: -36, delay: 0.05, color: "#FDE68A" },
  { left: "20%", dx: 24, delay: 0.12, color: "#6EE7B7" },
  { left: "32%", dx: -18, delay: 0.18, color: "#F9A8D4" },
  { left: "44%", dx: 30, delay: 0.08, color: "#93C5FD" },
  { left: "56%", dx: -26, delay: 0.15, color: "#FCD34D" },
  { left: "68%", dx: 20, delay: 0.22, color: "#C4B5FD" },
  { left: "78%", dx: -22, delay: 0.1, color: "#6EE7B7" },
  { left: "90%", dx: 18, delay: 0.16, color: "#FDE68A" },
];

interface WrapPersona {
  title: string;
  tagline: string;
  badge: string;
}

function computeWrapPersona(data: MonthlyResetData): WrapPersona {
  const habitPct = Math.round(data.averagePct ?? 0);
  const longestStreak = data.streaks?.bestStreak ?? data.streaks?.currentStreak ?? 0;
  const workouts = data.healthSummary.workoutsCount;
  const savings = data.financeSummary.netSavings;
  const tasksDone = data.taskSummary.done;

  if (habitPct >= 80 || longestStreak >= 21) {
    return {
      title: "Consistency Architect",
      tagline: "You built calm, repeatable systems that carried you through the month.",
      badge: "Top Rhythm",
    };
  }
  if (workouts >= 12 || data.healthSummary.totalSteps >= 180_000) {
    return {
      title: "The Energy Builder",
      tagline: "Movement and vitality anchored your momentum day after day.",
      badge: "Active Force",
    };
  }
  if (tasksDone >= 25) {
    return {
      title: "The Sprinter",
      tagline: "You cleared lists with sharp focus and kept goals moving forward.",
      badge: "High Output",
    };
  }
  if (savings > 0 && data.financeSummary.income > 0) {
    return {
      title: "Calm Strategist",
      tagline: "You balanced intention, discipline, and smart choices all month long.",
      badge: "Balanced Mind",
    };
  }
  return {
    title: "The Dawn Builder",
    tagline: "Every quiet check-in planted seeds for an even stronger next chapter.",
    badge: "Rising Streak",
  };
}

function CountUpNumber({
  target,
  decimals = 0,
  suffix = "",
  prefix = "",
  formatLocale = false,
  className,
}: {
  target: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  formatLocale?: boolean;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const motionVal = useMotionValue(prefersReduced ? target : 0);
  const formatted = useTransform(motionVal, (latest) => {
    const val = decimals > 0 ? latest.toFixed(decimals) : String(Math.round(latest));
    const display =
      formatLocale && decimals === 0 ? Math.round(latest).toLocaleString() : val;
    return `${prefix}${display}${suffix}`;
  });

  useEffect(() => {
    if (prefersReduced) {
      motionVal.set(target);
      return;
    }
    motionVal.set(0);
    const controls = animate(motionVal, target, {
      duration: 1.05,
      ease: [0.22, 1, 0.36, 1],
    });
    return () => controls.stop();
  }, [motionVal, target, prefersReduced]);

  return <motion.span className={className}>{formatted}</motion.span>;
}

function ConfettiBurst({ active }: { active: boolean }) {
  const prefersReduced = useReducedMotion();
  if (!active || prefersReduced) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-56 overflow-hidden"
    >
      {CONFETTI_BURST.map((p, idx) => (
        <motion.span
          key={idx}
          initial={{ y: -12, x: 0, opacity: 0, rotate: 0 }}
          animate={{
            y: [0, 180],
            x: [0, p.dx],
            opacity: [0, 1, 0.8, 0],
            rotate: [0, idx % 2 === 0 ? 220 : -220],
          }}
          transition={{ duration: 1.8, delay: p.delay, ease: "easeOut" }}
          className="absolute top-0 h-3 w-2 rounded-xs"
          style={{ left: p.left, backgroundColor: p.color }}
        />
      ))}
    </div>
  );
}

function exportSummaryPng(
  data: MonthlyResetData,
  monthLabel: string,
  persona: WrapPersona,
): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(false);
        return;
      }

      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
      bg.addColorStop(0, "#0F172A");
      bg.addColorStop(0.5, "#312E81");
      bg.addColorStop(1, "#831843");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1920);

      // Ambient glow blobs
      const glow = ctx.createRadialGradient(220, 320, 40, 220, 320, 460);
      glow.addColorStop(0, "rgba(56, 189, 248, 0.35)");
      glow.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 1080, 1920);

      const glow2 = ctx.createRadialGradient(860, 1480, 40, 860, 1480, 500);
      glow2.addColorStop(0, "rgba(236, 72, 153, 0.32)");
      glow2.addColorStop(1, "rgba(236, 72, 153, 0)");
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, 1080, 1920);

      // Branding & header
      ctx.fillStyle = "rgba(255,255,255,0.72)";
      ctx.font = "600 30px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("AURA · MONTHLY WRAP", 540, 240);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "600 84px Georgia, serif";
      ctx.fillText(monthLabel, 540, 360);

      ctx.fillStyle = "#FDE68A";
      ctx.font = "600 44px Georgia, serif";
      ctx.fillText(persona.title, 540, 445);

      // 4 Stat Cards
      const habitScore = data.averagePct !== null ? `${Math.round(data.averagePct)}%` : "—";
      const stats = [
        { label: "HABIT SCORE", value: habitScore },
        { label: "TASKS DONE", value: `${data.taskSummary.done}/${data.taskSummary.total}` },
        { label: "WORKOUTS", value: `${data.healthSummary.workoutsCount}` },
        {
          label: "NET SAVINGS",
          value: formatCurrencyAmount(data.financeSummary.netSavings, data.financeSummary.currency),
        },
      ];

      const startX = 110;
      const startY = 580;
      const cardW = 410;
      const cardH = 300;
      const gap = 40;

      stats.forEach((stat, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = startX + col * (cardW + gap);
        const y = startY + row * (cardH + gap);

        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 36);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.2)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.font = "600 24px system-ui, -apple-system, sans-serif";
        ctx.fillText(stat.label, x + cardW / 2, y + 100);

        ctx.fillStyle = "#FFFFFF";
        ctx.font = "600 66px Georgia, serif";
        ctx.fillText(stat.value, x + cardW / 2, y + 195);
      });

      // Top habit footer highlight
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.beginPath();
      ctx.roundRect(110, 1290, 860, 220, 36);
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.72)";
      ctx.font = "600 24px system-ui, -apple-system, sans-serif";
      ctx.fillText("LONGEST STREAK", 540, 1365);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "600 58px Georgia, serif";
      const streak = data.streaks?.bestStreak ?? data.streaks?.currentStreak ?? 0;
      ctx.fillText(`${streak} days`, 540, 1445);

      ctx.fillStyle = "rgba(255,255,255,0.65)";
      ctx.font = "500 28px system-ui, -apple-system, sans-serif";
      ctx.fillText("Shape your entire year from one quiet space.", 540, 1740);

      const url = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = `aura-wrap-${monthLabel.toLowerCase().replace(/\s+/g, "-")}.png`;
      link.href = url;
      link.click();
      resolve(true);
    } catch {
      resolve(false);
    }
  });
}

export function MonthlyWrapStory({
  open,
  data,
  monthLabel,
  onClose,
  onToast,
}: MonthlyWrapStoryProps) {
  const prefersReduced = useReducedMotion();
  const [slideIndex, setSlideIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [savingImage, setSavingImage] = useState(false);

  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const progressRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);

  const shortMonth = monthLabel.split(" ")[0] ?? monthLabel;
  const persona = useMemo(() => computeWrapPersona(data), [data]);
  const theme = SLIDE_THEMES[slideIndex] ?? SLIDE_THEMES[0]!;

  const habitScore = data.averagePct !== null ? Math.round(data.averagePct) : 0;
  const longestStreak = data.streaks?.bestStreak ?? data.streaks?.currentStreak ?? 0;
  const currentStreak = data.streaks?.currentStreak ?? 0;
  const achievedGoals = data.goals.filter(
    (g) => g.status === "completed" || g.health === "done",
  ).length;
  const savingsRate =
    data.financeSummary.income > 0
      ? Math.max(
          -100,
          Math.round((data.financeSummary.netSavings / data.financeSummary.income) * 100),
        )
      : 0;

  const goToSlide = useCallback((nextIdx: number, dir: 1 | -1) => {
    const clamped = Math.max(0, Math.min(SLIDE_COUNT - 1, nextIdx));
    setDirection(dir);
    setSlideIndex(clamped);
    progressRef.current = 0;
    setProgressPct(0);
    lastFrameRef.current = null;
  }, []);

  const handleNext = useCallback(() => {
    if (slideIndex < SLIDE_COUNT - 1) {
      goToSlide(slideIndex + 1, 1);
    } else {
      onClose();
    }
  }, [slideIndex, goToSlide, onClose]);

  const handlePrev = useCallback(() => {
    if (slideIndex > 0) {
      goToSlide(slideIndex - 1, -1);
    } else {
      progressRef.current = 0;
      setProgressPct(0);
    }
  }, [slideIndex, goToSlide]);

  const handleReplay = () => {
    setPaused(false);
    goToSlide(0, -1);
  };

  // Reset to slide 0 whenever opened.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => {
      setSlideIndex(0);
      setDirection(1);
      setPaused(false);
      progressRef.current = 0;
      setProgressPct(0);
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Auto-advance timer (pauses cleanly when holding or manually paused or on final summary slide).
  useEffect(() => {
    if (!open || paused || holding || slideIndex === SLIDE_COUNT - 1) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const delta = now - lastFrameRef.current;
      lastFrameRef.current = now;

      progressRef.current = Math.min(100, progressRef.current + (delta / SLIDE_DURATION_MS) * 100);
      setProgressPct(progressRef.current);

      if (progressRef.current >= 100) {
        lastFrameRef.current = null;
        goToSlide(slideIndex + 1, 1);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, paused, holding, slideIndex, goToSlide]);

  // Keyboard navigation (Escape, ArrowLeft, ArrowRight, Space)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight") {
        handleNext();
      } else if (e.key === "ArrowLeft") {
        handlePrev();
      } else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, handleNext, handlePrev, onClose]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a")) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, time: performance.now() };
    setHolding(true);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    setHolding(false);
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const elapsed = performance.now() - start.time;

    // Horizontal swipe gesture
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) handleNext();
      else handlePrev();
      return;
    }

    // Quick tap left/right third (ignore press-and-hold pauses > 300ms)
    if (elapsed < 300 && Math.hypot(dx, dy) < 16) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      if (relX < 0.34) {
        handlePrev();
      } else if (relX > 0.66) {
        handleNext();
      }
    }
  };

  const handleSaveImage = async () => {
    if (savingImage) return;
    setSavingImage(true);
    const ok = await exportSummaryPng(data, monthLabel, persona);
    setSavingImage(false);
    onToast?.(
      ok ? "Saved Wrap image!" : "Could not export image in this browser.",
      ok ? "success" : "error",
    );
  };

  if (!open) return null;

  const ringR = 76;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - Math.max(0, Math.min(100, habitScore)) / 100);

  const financeMax = Math.max(1, data.financeSummary.income, data.financeSummary.expense);
  const incomePct = Math.round((data.financeSummary.income / financeMax) * 100);
  const expensePct = Math.round((data.financeSummary.expense / financeMax) * 100);

  const taskCompletionPct =
    data.taskSummary.total > 0
      ? Math.round((data.taskSummary.done / data.taskSummary.total) * 100)
      : 0;

  return (
    <AnimatePresence>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${monthLabel} Monthly Wrap Story`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25 }}
        className="fixed inset-0 z-50 flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-slate-950"
      >
        {/* Full-screen ambient blurred backdrop behind story frame on desktop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-55 blur-3xl transition-[background] duration-700"
          style={{ background: theme.bg }}
        />

        {/* Mobile-story-ratio frame */}
        <div
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            setHolding(false);
            swipeStartRef.current = null;
          }}
          className="relative flex h-full w-full max-w-md flex-col justify-between overflow-hidden text-white select-none sm:my-4 sm:h-[calc(100dvh-2rem)] sm:max-h-[860px] sm:rounded-[32px] sm:border sm:border-white/20 sm:shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
          style={{ background: theme.bg }}
        >
          {/* Slowly drifting ambient mesh orbs */}
          {!prefersReduced ? (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <motion.div
                className="absolute -left-20 -top-16 h-72 w-72 rounded-full blur-3xl"
                style={{ backgroundColor: theme.orbA }}
                animate={{ x: [0, 34, 0], y: [0, 28, 0], scale: [1, 1.12, 1] }}
                transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.div
                className="absolute -right-16 top-1/3 h-80 w-80 rounded-full blur-3xl"
                style={{ backgroundColor: theme.orbB }}
                animate={{ x: [0, -30, 0], y: [0, -24, 0], scale: [1, 1.08, 1] }}
                transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.div
                className="absolute -bottom-20 left-1/4 h-72 w-72 rounded-full blur-3xl"
                style={{ backgroundColor: theme.orbC }}
                animate={{ x: [0, 24, 0], y: [0, -22, 0], scale: [1, 1.15, 1] }}
                transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }}
              />
            </div>
          ) : null}

          <ConfettiBurst active={slideIndex === 2 || slideIndex === 7} />

          {/* Top segmented progress bar + controls */}
          <div className="relative z-20 flex flex-col gap-3 px-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-5 sm:pt-4">
            <div className="flex items-center gap-1" role="progressbar" aria-valuenow={slideIndex + 1} aria-valuemin={1} aria-valuemax={SLIDE_COUNT}>
              {Array.from({ length: SLIDE_COUNT }).map((_, i) => {
                const fillPct =
                  i < slideIndex ? 100 : i === slideIndex ? progressPct : 0;
                return (
                  <div
                    key={i}
                    className="h-1 flex-1 overflow-hidden rounded-full bg-white/25"
                  >
                    <div
                      className="h-full rounded-full bg-white transition-[width] duration-75 ease-linear"
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/80">
                Aura · {shortMonth} Wrap
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={paused ? "Resume story" : "Pause story"}
                  onClick={() => setPaused((p) => !p)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/25 text-white/90 backdrop-blur-md transition hover:bg-black/40 cursor-pointer"
                >
                  {paused ? (
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                      <path d="M4.5 2.8v10.4L13 8 4.5 2.8Z" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
                      <rect x="4" y="3" width="2.8" height="10" rx="1" />
                      <rect x="9.2" y="3" width="2.8" height="10" rx="1" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Close Monthly Wrap"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/25 text-white/90 backdrop-blur-md transition hover:bg-black/40 cursor-pointer"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
                    <path d="M5 5l10 10M15 5L5 15" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Animated Slide Content */}
          <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-center px-6 py-4">
            <AnimatePresence mode="wait" custom={direction}>
              <motion.div
                key={slideIndex}
                custom={direction}
                initial={
                  prefersReduced
                    ? { opacity: 0 }
                    : { opacity: 0, x: direction * 28, scale: 0.96 }
                }
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={
                  prefersReduced
                    ? { opacity: 0 }
                    : { opacity: 0, x: direction * -28, scale: 0.96 }
                }
                transition={{ type: "spring", stiffness: 260, damping: 28 }}
                className="flex flex-col items-center text-center"
              >
                {/* SLIDE 0: INTRO */}
                {slideIndex === 0 ? (
                  <div className="flex flex-col items-center gap-4">
                    <motion.span
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.1 }}
                      className="inline-flex rounded-full border border-white/25 bg-white/12 px-4 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/90 backdrop-blur-md"
                    >
                      {monthLabel}
                    </motion.span>
                    <motion.h2
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.2 }}
                      className="font-heading text-4xl font-medium leading-[1.08] tracking-tight sm:text-5xl"
                    >
                      Your {shortMonth} Wrap
                    </motion.h2>
                    <motion.p
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.32 }}
                      className="max-w-xs text-sm leading-relaxed text-white/80 sm:text-base"
                    >
                      Ready to see how you showed up, what grew, and what you conquered?
                    </motion.p>
                  </div>
                ) : null}

                {/* SLIDE 1: MOMENTUM & CONSISTENCY SCORE */}
                {slideIndex === 1 ? (
                  <div className="flex flex-col items-center gap-5">
                    <motion.span
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75"
                    >
                      Momentum &amp; Consistency
                    </motion.span>

                    <div className="relative flex h-48 w-48 items-center justify-center">
                      <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" aria-hidden="true">
                        <circle
                          cx="90"
                          cy="90"
                          r={ringR}
                          fill="none"
                          stroke="rgba(255,255,255,0.18)"
                          strokeWidth="12"
                        />
                        <motion.circle
                          cx="90"
                          cy="90"
                          r={ringR}
                          fill="none"
                          stroke={theme.accent}
                          strokeWidth="12"
                          strokeLinecap="round"
                          strokeDasharray={ringCirc}
                          initial={{ strokeDashoffset: ringCirc }}
                          animate={{ strokeDashoffset: ringOffset }}
                          transition={{ duration: prefersReduced ? 0 : 1.15, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </svg>
                      <CountUpNumber
                        target={habitScore}
                        suffix="%"
                        className="absolute font-heading text-5xl font-medium tabular-nums sm:text-6xl"
                      />
                    </div>

                    <motion.p
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.25 }}
                      className="max-w-xs text-sm text-white/85"
                    >
                      {data.completedItems} of {data.plannedItems} planned habit check-ins completed this month.
                    </motion.p>
                  </div>
                ) : null}

                {/* SLIDE 2: TOP HABIT / LONGEST STREAK */}
                {slideIndex === 2 ? (
                  <div className="flex w-full flex-col items-center gap-4">
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75">
                      Top Habit &amp; Streak
                    </span>
                    <motion.div
                      initial={{ scale: 0.7, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: "spring", stiffness: 300, damping: 20 }}
                      className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/25 bg-white/15 shadow-lg backdrop-blur-md"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-8 w-8 text-amber-300">
                        <path d="M12 2c.5 3.5-2.5 5-2.5 8.5a4.5 4.5 0 0 0 9 0C18.5 7 15 4.5 12 2Z" />
                        <path d="M8.5 14.5A3.5 3.5 0 0 0 12 22a6 6 0 0 0 6-6" />
                      </svg>
                    </motion.div>

                    <h2 className="break-words font-heading text-3xl font-medium leading-tight sm:text-4xl">
                      {data.strongestHabit?.name ?? "Building momentum"}
                    </h2>

                    {data.strongestHabit ? (
                      <p className="text-sm text-white/85">
                        {Math.round(data.strongestHabit.percentage ?? 0)}% consistency · {data.strongestHabit.doneDays}/{data.strongestHabit.dueDays} days
                      </p>
                    ) : (
                      <p className="text-sm text-white/80">
                        Check off your first habit streak to unlock your #1 routine.
                      </p>
                    )}

                    <div className="mt-2 flex items-center gap-3 rounded-2xl border border-white/20 bg-white/12 px-5 py-3 backdrop-blur-md">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
                          Longest streak
                        </p>
                        <CountUpNumber
                          target={longestStreak}
                          suffix=" days"
                          className="font-heading text-2xl font-medium tabular-nums"
                        />
                      </div>
                      <div className="h-8 w-px bg-white/20" />
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
                          Current
                        </p>
                        <CountUpNumber
                          target={currentStreak}
                          suffix=" days"
                          className="font-heading text-2xl font-medium tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* SLIDE 3: TASKS CRUSHED */}
                {slideIndex === 3 ? (
                  <div className="flex w-full flex-col items-center gap-5">
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75">
                      Tasks &amp; Goals Crushed
                    </span>
                    <div className="flex flex-col items-center gap-1">
                      <CountUpNumber
                        target={data.taskSummary.done}
                        className="font-heading text-6xl font-medium tabular-nums sm:text-7xl"
                      />
                      <p className="text-sm text-white/80">
                        of {data.taskSummary.total} tasks completed
                      </p>
                    </div>

                    <div className="flex w-full flex-col gap-3 rounded-2xl border border-white/20 bg-white/10 p-4 text-left backdrop-blur-md">
                      <div>
                        <div className="mb-1 flex justify-between text-xs text-white/80">
                          <span>Task completion</span>
                          <span className="tabular-nums font-semibold">{taskCompletionPct}%</span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${taskCompletionPct}%` }}
                            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full bg-sky-300"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-xs text-white/80">
                          <span>Goals achieved</span>
                          <span className="tabular-nums font-semibold">
                            {achievedGoals}/{data.goals.length}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{
                              width: `${
                                data.goals.length > 0
                                  ? Math.round((achievedGoals / data.goals.length) * 100)
                                  : 0
                              }%`,
                            }}
                            transition={{ duration: 0.9, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full bg-indigo-300"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* SLIDE 4: HEALTH & ENERGY */}
                {slideIndex === 4 ? (
                  <div className="flex w-full flex-col items-center gap-4">
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75">
                      Health &amp; Energy
                    </span>
                    <CountUpNumber
                      target={data.healthSummary.workoutsCount}
                      className="font-heading text-6xl font-medium tabular-nums sm:text-7xl"
                    />
                    <p className="text-sm text-white/85">
                      workouts logged (goal: {data.healthSummary.workoutsGoalMonthly})
                    </p>

                    <div className="mt-2 grid w-full grid-cols-3 gap-2.5">
                      <div className="rounded-2xl border border-white/20 bg-white/12 p-3 backdrop-blur-md">
                        <p className="font-heading text-xl font-medium tabular-nums">
                          {Math.round(data.healthSummary.totalSteps / 1000)}k
                        </p>
                        <p className="text-[10px] uppercase tracking-wider text-white/70">
                          Steps
                        </p>
                      </div>
                      <div className="rounded-2xl border border-white/20 bg-white/12 p-3 backdrop-blur-md">
                        <p className="font-heading text-xl font-medium tabular-nums">
                          {data.healthSummary.avgSleepHours !== null
                            ? `${data.healthSummary.avgSleepHours}h`
                            : "—"}
                        </p>
                        <p className="text-[10px] uppercase tracking-wider text-white/70">
                          Sleep avg
                        </p>
                      </div>
                      <div className="rounded-2xl border border-white/20 bg-white/12 p-3 backdrop-blur-md">
                        <p className="font-heading text-xl font-medium tabular-nums">
                          {data.healthSummary.waterTargetDaysHit}d
                        </p>
                        <p className="text-[10px] uppercase tracking-wider text-white/70">
                          Hydrated
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* SLIDE 5: FINANCE SNAPSHOT */}
                {slideIndex === 5 ? (
                  <div className="flex w-full flex-col items-center gap-5">
                    <span className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75">
                      Finance Snapshot
                    </span>
                    <div className="flex flex-col items-center gap-1">
                      <p className="font-heading text-4xl font-medium tabular-nums sm:text-5xl">
                        {formatCurrencyAmount(
                          data.financeSummary.netSavings,
                          data.financeSummary.currency,
                        )}
                      </p>
                      <p className="text-sm text-white/80">
                        Net savings{data.financeSummary.income > 0 ? ` · ${savingsRate}% rate` : ""}
                      </p>
                    </div>

                    <div className="flex w-full flex-col gap-3 rounded-2xl border border-white/20 bg-white/10 p-4 text-left backdrop-blur-md">
                      <div>
                        <div className="mb-1 flex justify-between text-xs text-white/85">
                          <span>Income</span>
                          <span className="tabular-nums font-semibold">
                            {formatCurrencyAmount(
                              data.financeSummary.income,
                              data.financeSummary.currency,
                            )}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${incomePct}%` }}
                            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full bg-emerald-300"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-xs text-white/85">
                          <span>Spending</span>
                          <span className="tabular-nums font-semibold">
                            {formatCurrencyAmount(
                              data.financeSummary.expense,
                              data.financeSummary.currency,
                            )}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${expensePct}%` }}
                            transition={{ duration: 0.85, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full bg-amber-300"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* SLIDE 6: AURA PERSONA */}
                {slideIndex === 6 ? (
                  <div className="flex flex-col items-center gap-4">
                    <span className="inline-flex rounded-full border border-white/25 bg-white/12 px-3.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/90">
                      {persona.badge}
                    </span>
                    <p className="text-xs font-medium uppercase tracking-widest text-white/70">
                      Your {shortMonth} Aura Persona
                    </p>
                    <h2 className="font-heading text-4xl font-medium leading-tight tracking-tight text-[#FCE7F3] sm:text-5xl">
                      {persona.title}
                    </h2>
                    <p className="max-w-xs text-sm leading-relaxed text-white/85">
                      {persona.tagline}
                    </p>
                    <span className="mt-1 rounded-full bg-white/15 px-4 py-1.5 text-xs font-semibold tabular-nums backdrop-blur-md">
                      {(data.points?.points ?? 0).toLocaleString()} total Aura pts
                    </span>
                  </div>
                ) : null}

                {/* SLIDE 7: FINAL SHAREABLE SUMMARY CARD */}
                {slideIndex === 7 ? (
                  <div className="flex w-full flex-col items-center gap-4">
                    <div className="flex w-full flex-col gap-4 rounded-3xl border border-white/25 bg-white/12 p-5 text-center shadow-xl backdrop-blur-xl">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/70">
                          Aura · {monthLabel}
                        </p>
                        <h2 className="mt-1 font-heading text-2xl font-medium text-[#FDE68A]">
                          {persona.title}
                        </h2>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-2xl bg-white/12 p-3">
                          <p className="font-heading text-2xl font-medium tabular-nums">
                            {data.averagePct !== null ? `${habitScore}%` : "—"}
                          </p>
                          <p className="text-[10px] uppercase tracking-wider text-white/70">
                            Habit score
                          </p>
                        </div>
                        <div className="rounded-2xl bg-white/12 p-3">
                          <p className="font-heading text-2xl font-medium tabular-nums">
                            {data.taskSummary.done}
                          </p>
                          <p className="text-[10px] uppercase tracking-wider text-white/70">
                            Tasks done
                          </p>
                        </div>
                        <div className="rounded-2xl bg-white/12 p-3">
                          <p className="font-heading text-2xl font-medium tabular-nums">
                            {data.healthSummary.workoutsCount}
                          </p>
                          <p className="text-[10px] uppercase tracking-wider text-white/70">
                            Workouts
                          </p>
                        </div>
                        <div className="rounded-2xl bg-white/12 p-3">
                          <p className="whitespace-nowrap font-heading text-xl font-medium tabular-nums">
                            {formatCurrencyAmount(
                              data.financeSummary.netSavings,
                              data.financeSummary.currency,
                            )}
                          </p>
                          <p className="text-[10px] uppercase tracking-wider text-white/70">
                            Net savings
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex w-full flex-col gap-2.5 sm:flex-row">
                      <button
                        type="button"
                        disabled={savingImage}
                        onClick={() => void handleSaveImage()}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-slate-900 shadow-md transition hover:bg-white/92 disabled:opacity-60 cursor-pointer"
                      >
                        {savingImage ? "Saving…" : "Save Image"}
                      </button>
                      <button
                        type="button"
                        onClick={handleReplay}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-white/30 bg-white/12 px-5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/22 cursor-pointer"
                      >
                        Replay Wrap
                      </button>
                    </div>
                  </div>
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Subtle tap hint footer */}
          <div
            className={cn(
              "relative z-20 flex items-center justify-between px-6 pb-[calc(1rem+env(safe-area-inset-bottom))] text-[11px] font-medium text-white/55 sm:pb-5",
              slideIndex === SLIDE_COUNT - 1 && "opacity-0 pointer-events-none",
            )}
          >
            <span>← Prev</span>
            <span>{holding || paused ? "Paused" : "Hold to pause"}</span>
            <span>Next →</span>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
