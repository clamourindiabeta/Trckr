"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DailyBriefCard } from "@/components/ai/daily-brief-card";
import { ActivityHeatmap } from "@/components/progress/contribution-heatmap";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import type { UiSceneMode } from "@/config/tokens";
import type { DashboardVitalsSnapshot } from "@/lib/data/dashboard-vitals";
import type { ContributionHeatmapData } from "@/lib/data/progress-heatmap";

const DEFAULT_DASHBOARD_VITALS: DashboardVitalsSnapshot = {
  calories: 0,
  caloriesTarget: 2200,
  protein: 0,
  carbs: 0,
  fat: 0,
  waterLiters: 0,
  waterTargetLiters: 2.0,
};
import { setHabitCompletionAction } from "@/lib/data/habit-tracking-actions";
import {
  moveTaskToTodayAction,
  setTaskStatusAction,
} from "@/lib/data/task-actions";
import {
  formatDateByPattern,
  formatRelativeDayLabel,
  isOverdue,
} from "@/lib/dates";
import { PRIORITY_ORDER } from "@/lib/priority";
import { cn } from "@/lib/utils/cn";
import { normalizeClimberStyle, normalizeUiSceneMode } from "@/lib/utils/theme";
import type { DashboardData } from "@/types/dashboard";
import type { SupportedDateFormat } from "@/types/date";
import type { DailyHabitItem } from "@/types/habit-log";
import type { Todo } from "@/types/task";
import { formatGreetingLabel, getGreeting } from "./dashboard-helpers";
import { LiveClockLabel } from "./live-clock-label";
import { ProgressRing } from "./progress-ring";
import { SceneBackdrop, resolveActiveScene } from "./scene-backdrop";

export interface DashboardClientProps {
  data: DashboardData;
  greetingHour: number;
  initialDateTimeLabel: string;
  avatarUrl?: string | null;
  heatmap?: ContributionHeatmapData | null;
  vitals?: DashboardVitalsSnapshot;
}

type HabitFilter = "all" | "todo" | "done";

type ScenePresetId = "dawn" | "afternoon" | "evening" | "night";

const SCENE_OPTIONS: ReadonlyArray<{
  mode: ScenePresetId;
  label: string;
  activeColorClass: string;
}> = [
  { mode: "dawn", label: "Dawn", activeColorClass: "text-amber-500 dark:text-amber-300" },
  { mode: "afternoon", label: "Day", activeColorClass: "text-amber-500 dark:text-yellow-300" },
  { mode: "evening", label: "Dusk", activeColorClass: "text-orange-500 dark:text-orange-300" },
  { mode: "night", label: "Night", activeColorClass: "text-indigo-500 dark:text-indigo-300" },
];

function HabitCardIcon({ index }: { index: number }) {
  switch (index % 8) {
    case 0:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M12 21v-8" />
          <path d="M12 13c-4 0-6.5-2.5-6.5-6.5 4 0 6.5 2.5 6.5 6.5Z" />
          <path d="M12 11c3.5 0 6-2.5 6-6-3.5 0-6 2.5-6 6Z" />
        </svg>
      );
    case 1:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" />
        </svg>
      );
    case 2:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
        </svg>
      );
    case 3:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M12 2.7 6.3 8.4a8 8 0 1 0 11.4 0Z" />
        </svg>
      );
    case 4:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M12 3l2.2 5.6L20 10.5l-5.8 1.9L12 18l-2.2-5.6L4 10.5l5.8-1.9Z" />
        </svg>
      );
    case 5:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M20.4 4.6a5.5 5.5 0 0 0-7.8 0L12 5.2l-.6-.6a5.5 5.5 0 0 0-7.8 7.8l.6.6L12 20.8l7.8-7.8.6-.6a5.5 5.5 0 0 0 0-7.8Z" />
        </svg>
      );
    case 6:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      );
  }
}

function SceneIcon({ mode }: { mode: ScenePresetId }) {
  switch (mode) {
    case "dawn":
      // Lucide Sunrise: horizon + rising arc + upward arrow
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M12 2v8" />
          <path d="m4.93 10.93 1.41 1.41" />
          <path d="M2 18h2" />
          <path d="M20 18h2" />
          <path d="m19.07 10.93-1.41 1.41" />
          <path d="M22 22H2" />
          <path d="m8 6 4-4 4 4" />
          <path d="M16 18a4 4 0 0 0-8 0" />
        </svg>
      );
    case "afternoon":
      // Lucide Sun: full circle + 8 radial rays
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2M20 12h2m-15.66 5.66-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      );
    case "evening":
      // Lucide Sunset: horizon + setting arc + downward arrow
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M12 10V2" />
          <path d="m4.93 10.93 1.41 1.41" />
          <path d="M2 18h2" />
          <path d="M20 18h2" />
          <path d="m19.07 10.93-1.41 1.41" />
          <path d="M22 22H2" />
          <path d="m16 6-4 4-4-4" />
          <path d="M16 18a4 4 0 0 0-8 0" />
        </svg>
      );
    case "night":
      // Lucide Moon: clean curved crescent
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      );
  }
}

function FlameIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
    >
      <path d="M12 22c4.4 0 7-3 7-7 0-4.2-3.5-6.6-5.2-10.5a.4.4 0 0 0-.7 0C11.4 8.4 9 10.6 9 13.5c0 .9.3 1.7.8 2.3-1.4-.6-2.3-2-2.3-3.8 0-.4-.5-.6-.7-.3C5.6 13.2 5 14.9 5 16.5 5 19.8 8 22 12 22Z" />
    </svg>
  );
}

export function DashboardClient({
  data,
  greetingHour,
  initialDateTimeLabel,
  avatarUrl = null,
  heatmap,
  vitals = DEFAULT_DASHBOARD_VITALS,
}: DashboardClientProps) {
  const router = useRouter();
  const { openQuickAdd } = useQuickAdd();

  const [sceneMode, setSceneMode] = useState<UiSceneMode>(() =>
    normalizeUiSceneMode(
      data.profile.custom_colours?.scene_override,
      data.profile.scene,
    ),
  );
  const climberStyle = normalizeClimberStyle(
    data.profile.custom_colours?.climber_style,
  );
  const [habitFilter, setHabitFilter] = useState<HabitFilter>("all");

  const [habits, setHabits] = useState<DailyHabitItem[]>(data.habitsToday);
  const [prevHabits, setPrevHabits] = useState<DailyHabitItem[]>(data.habitsToday);
  const [tasks, setTasks] = useState<Todo[]>(data.tasksTodayAndOverdue);
  const [prevTasks, setPrevTasks] = useState<Todo[]>(data.tasksTodayAndOverdue);

  const [pendingHabits, setPendingHabits] = useState<Set<string>>(new Set());
  const [pendingTasks, setPendingTasks] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const heroRef = useRef<HTMLElement>(null);
  const [heroHeight, setHeroHeight] = useState<number>(340);

  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const sync = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) setHeroHeight(h);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (data.habitsToday !== prevHabits) {
    setPrevHabits(data.habitsToday);
    setHabits(data.habitsToday);
  }
  if (data.tasksTodayAndOverdue !== prevTasks) {
    setPrevTasks(data.tasksTodayAndOverdue);
    setTasks(data.tasksTodayAndOverdue);
  }

  const activeScene = resolveActiveScene(sceneMode, greetingHour);
  const isNightScene = activeScene === "night";
  const yearLabel = data.today.slice(0, 4);
  const dateFormat = (data.profile.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;
  const greeting = formatGreetingLabel(data.profile.display_name, greetingHour);
  const greetingSalutation = getGreeting(greetingHour);
  const displayName = data.profile.display_name?.trim() || "";

  const visibleHabits = habits.filter((item) => {
    if (habitFilter === "todo") return !item.done;
    if (habitFilter === "done") return item.done;
    return true;
  });

  const scoreDone = data.todayScore?.done ?? 0;
  const scorePlanned = data.todayScore?.planned ?? 0;
  const climberPct =
    scorePlanned > 0
      ? Math.round((scoreDone / scorePlanned) * 100)
      : data.streaks && data.streaks.currentStreak > 0
        ? Math.min(100, data.streaks.currentStreak * 10)
        : 0;

  const handleToggleHabit = async (item: DailyHabitItem) => {
    if (pendingHabits.has(item.habit.id)) return;
    const nextDone = !item.done;
    setActionError(null);
    setPendingHabits((prev) => new Set(prev).add(item.habit.id));
    setHabits((prev) =>
      prev.map((row) =>
        row.habit.id === item.habit.id ? { ...row, done: nextDone } : row,
      ),
    );

    try {
      const result = await setHabitCompletionAction({
        habitId: item.habit.id,
        localDate: data.today,
        done: nextDone,
      });
      if (!result.ok) {
        setHabits((prev) =>
          prev.map((row) => (row.habit.id === item.habit.id ? item : row)),
        );
        setActionError(result.error);
        return;
      }
      router.refresh();
    } catch {
      setHabits((prev) =>
        prev.map((row) => (row.habit.id === item.habit.id ? item : row)),
      );
      setActionError("No connection right now. Your change was not saved.");
    } finally {
      setPendingHabits((prev) => {
        const next = new Set(prev);
        next.delete(item.habit.id);
        return next;
      });
    }
  };

  const handleToggleTask = async (todo: Todo) => {
    if (pendingTasks.has(todo.id)) return;
    const nextStatus = todo.status === "done" ? "not_started" : "done";
    setActionError(null);
    setPendingTasks((prev) => new Set(prev).add(todo.id));
    setTasks((prev) =>
      prev.map((row) => (row.id === todo.id ? { ...row, status: nextStatus } : row)),
    );

    try {
      const result = await setTaskStatusAction(todo.id, nextStatus);
      if (!result.ok) {
        setTasks((prev) =>
          prev.map((row) => (row.id === todo.id ? todo : row)),
        );
        setActionError(result.error);
        return;
      }
      router.refresh();
    } catch {
      setTasks((prev) =>
        prev.map((row) => (row.id === todo.id ? todo : row)),
      );
      setActionError("No connection right now. Your change was not saved.");
    } finally {
      setPendingTasks((prev) => {
        const next = new Set(prev);
        next.delete(todo.id);
        return next;
      });
    }
  };

  const handleMoveToToday = async (todo: Todo) => {
    if (pendingTasks.has(todo.id)) return;
    setActionError(null);
    setPendingTasks((prev) => new Set(prev).add(todo.id));

    try {
      const result = await moveTaskToTodayAction(todo.id);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      router.refresh();
    } catch {
      setActionError("No connection right now. Please try again.");
    } finally {
      setPendingTasks((prev) => {
        const next = new Set(prev);
        next.delete(todo.id);
        return next;
      });
    }
  };

  return (
    <div className="flex w-full flex-col">
      {/* SINGLE FULL-BLEED HERO BACKDROP (edge-to-edge behind frosted sidebar on desktop, exact hero fit on mobile) */}
      <div
        aria-hidden="true"
        style={{ height: `${heroHeight}px` }}
        className="pointer-events-none absolute inset-x-0 top-0 z-0 min-h-[340px] overflow-hidden md:min-h-[540px] lg:min-h-[600px] xl:min-h-[620px]"
      >
        <SceneBackdrop
          scene={activeScene}
          progressPct={climberPct}
          climberStyle={climberStyle}
          avatarUrl={avatarUrl ?? null}
        />
      </div>

      {/* ATMOSPHERIC SCENE HEADER (text & pills stay locked inside main content column) */}
      <section
        ref={heroRef}
        aria-label="Daily scene and greeting"
        className="relative -mt-[62px] flex min-h-[340px] flex-col justify-between gap-5 overflow-visible bg-transparent pb-14 pt-[80px] tablet:pt-[86px] md:min-h-[540px] md:pb-16 lg:min-h-[600px] lg:pb-16 lg:pt-[96px] xl:min-h-[620px]"
      >

        {/* Row 2: matches Daily Brief / Bento Grid container edge-for-edge */}
        <div className="relative z-10 mx-auto mt-2 flex w-full max-w-[1400px] flex-1 flex-col justify-between gap-6 px-3 tablet:px-5 laptop:flex-row laptop:items-center laptop:justify-between laptop:px-6">
          {/* Upper Left: Eyebrow + 2-line Fraunces Greeting + Word of Year */}
          <div className="flex max-w-xl flex-col gap-2.5">
            <LiveClockLabel
              timeZone={data.profile.timezone || "UTC"}
              initialLabel={initialDateTimeLabel}
              className={cn(
                "tabular-nums text-[11px] font-semibold uppercase tracking-[0.18em]",
                isNightScene || activeScene === "evening"
                  ? "text-[#EDF2EE]/80"
                  : "text-[#1F3029]/65",
              )}
            />
            <h1
              aria-label={greeting}
              className={cn(
                "font-heading text-[2.15rem] font-medium leading-[1.08] tracking-tight sm:text-5xl",
                isNightScene || activeScene === "evening"
                  ? "text-[#EDF2EE]"
                  : "text-[#1F3029]",
              )}
            >
              {displayName ? (
                <>
                  <span className="block whitespace-nowrap">{greetingSalutation},</span>
                  <span className="block truncate">{displayName}</span>
                </>
              ) : (
                <span className="whitespace-nowrap">{greetingSalutation}</span>
              )}
            </h1>
            {data.profile.word_of_year ? (
              <p
                className={cn(
                  "text-sm tablet:text-[15px]",
                  isNightScene || activeScene === "evening"
                    ? "text-[#DCE6E0]/90"
                    : "text-[#24362F]/80",
                )}
              >
                My word for {yearLabel} is{" "}
                <em className="font-heading text-base font-medium italic">
                  {data.profile.word_of_year}
                </em>
              </p>
            ) : null}
          </div>

          {/* Upper Right: Clean, evenly aligned frosted status pills */}
          <div className="flex w-full flex-col items-stretch gap-2.5 sm:w-auto sm:items-start laptop:items-end">
            {/* Sub-row A: Streak + Points pills (equal height, crisp single line) */}
            <div className="flex w-full flex-nowrap items-center gap-2.5 sm:w-auto">
              <div className="inline-flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/65 bg-white/68 px-3.5 text-xs font-semibold text-ink shadow-[0_4px_18px_rgba(23,32,28,0.06)] backdrop-blur-xl sm:flex-initial">
                <FlameIcon className="h-4 w-4 shrink-0 text-[var(--accent-secondary)]" />
                <span className="tabular-nums">
                  {data.streaks ? `${data.streaks.currentStreak} day streak` : "— streak"}
                </span>
              </div>

              <div className="inline-flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/65 bg-white/68 px-3.5 text-xs font-semibold text-ink shadow-[0_4px_18px_rgba(23,32,28,0.06)] backdrop-blur-xl sm:flex-initial">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="h-4 w-4 shrink-0 text-[var(--accent-secondary)]"
                >
                  <path d="M12 2l2.9 6.2L22 9.2l-5 4.9 1.2 6.9L12 17.8 5.8 21l1.2-6.9-5-4.9 7.1-1Z" />
                </svg>
                <span className="tabular-nums">
                  {data.points
                    ? `${data.points.points} points | level ${data.points.level}`
                    : "— points"}
                </span>
              </div>
            </div>

            {/* Sub-row B: Structured progress ring + scene switcher card (stacked cleanly on mobile, inline pill on laptop) */}
            <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/65 bg-white/68 p-3 shadow-[0_4px_18px_rgba(23,32,28,0.06)] backdrop-blur-xl sm:w-auto laptop:flex-row laptop:items-center laptop:gap-1 laptop:rounded-full laptop:p-1 laptop:pl-2">
              <div className="flex items-center gap-2.5 px-0.5 laptop:pr-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <ProgressRing done={scoreDone} planned={scorePlanned} size={32} />
                </div>
                <span className="whitespace-nowrap tabular-nums text-sm font-medium text-ink laptop:text-xs laptop:font-semibold">
                  {scorePlanned > 0
                    ? `${scoreDone} of ${scorePlanned} done`
                    : "Nothing planned"}
                </span>
              </div>

              <span
                aria-hidden="true"
                className="hidden h-5 w-px bg-ink/15 laptop:inline-block"
              />

              <div
                role="group"
                aria-label="Preview scene lighting"
                className="flex items-center justify-between gap-1 border-t border-[var(--divider)]/50 pt-2 laptop:justify-start laptop:gap-0.5 laptop:border-t-0 laptop:pt-0"
              >
                <div className="flex flex-1 items-center justify-around gap-1 laptop:flex-initial laptop:justify-start laptop:gap-0.5">
                  {SCENE_OPTIONS.map((option) => {
                    const normalizedActive =
                      activeScene === "morning" ? "afternoon" : activeScene;
                    const selected = normalizedActive === option.mode;
                    return (
                      <button
                        key={option.mode}
                        type="button"
                        title={option.label}
                        aria-label={`Scene: ${option.label}`}
                        aria-pressed={selected}
                        onClick={() => setSceneMode(option.mode)}
                        className={cn(
                          "relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-medium transition-colors duration-[var(--duration-instant)] cursor-pointer",
                          selected
                            ? option.activeColorClass
                            : "text-ink/60 hover:text-ink",
                        )}
                      >
                        {selected ? (
                          <motion.span
                            layoutId="scene-active-pill"
                            transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            className="absolute inset-0 rounded-full bg-white/95 shadow-sm"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="relative z-10">
                          <SceneIcon mode={option.mode} />
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  title="Match current local time automatically"
                  aria-pressed={sceneMode === "auto"}
                  onClick={() => setSceneMode("auto")}
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center border-l border-[var(--divider)] pl-3 pr-2 text-xs font-medium transition-colors cursor-pointer",
                    sceneMode === "auto"
                      ? "font-semibold text-ink"
                      : "text-ink/60 hover:text-ink",
                  )}
                >
                  {sceneMode === "auto" ? "Auto" : "Scene"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3-ROW LIGHT BENTO GRID — Daily Brief straddles hero banner seam */}
      <div className="relative z-10 -mt-8 mx-auto flex w-full max-w-[1400px] flex-col gap-5 px-3 pb-10 md:-mt-7 lg:-mt-8 tablet:px-5 laptop:px-6">
        {actionError ? (
          <div
            role="alert"
            className="rounded-2xl border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger backdrop-blur-md"
          >
            {actionError}
          </div>
        ) : null}

        {data.errors.length > 0 ? (
          <div
            role="alert"
            className="rounded-2xl border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger backdrop-blur-md"
          >
            {data.errors.join(" ")}
          </div>
        ) : null}

        {/* Compact AI Daily Brief */}
        <DailyBriefCard />

        {/* ROW 1: Year Garden (6) | Weekly Streak (3) | Daily Vitals (3) */}
        <div className="grid grid-cols-1 gap-5 tablet:grid-cols-2 lg:grid-cols-12">
          {/* LEFT (6): Year Garden Hero Card */}
          <section
            aria-label="Year garden snapshot"
            className="flex flex-col justify-between gap-4 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 tablet:col-span-2 lg:col-span-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-heading text-xl font-medium text-ink">
                  Year Garden
                </h2>
                <p className="mt-0.5 tabular-nums text-xs text-muted">
                  12 monthly beds · {heatmap?.totalActiveDays ?? 0} days planted
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--accent-primary)]/12 px-2.5 py-1 text-[10px] font-semibold text-[var(--accent-primary)]">
                {heatmap && heatmap.totalActiveDays > 0 ? "Growing" : "Ready to plant"}
              </span>
            </div>

            {/* Clean miniature terraced garden preview illustration */}
            <div className="flex flex-col gap-4 rounded-2xl border border-[var(--divider)]/60 bg-gradient-to-br from-[#dceee0] via-[#edf5ee] to-[#f6f1e6] p-4 sm:flex-row sm:items-center">
              <svg aria-hidden="true" viewBox="0 0 132 68" className="h-[68px] w-[132px] shrink-0">
                <ellipse cx="66" cy="58" rx="60" ry="7" fill="rgba(59,98,70,0.12)" />
                <rect x="6" y="36" width="35" height="22" rx="4" fill="#6b513e" />
                <rect x="8" y="34" width="31" height="5" rx="2" fill="#82644d" />
                <rect x="48" y="29" width="36" height="29" rx="4" fill="#5e4635" />
                <rect x="50" y="27" width="32" height="5" rx="2" fill="#775a45" />
                <rect x="91" y="36" width="35" height="22" rx="4" fill="#6b513e" />
                <rect x="93" y="34" width="31" height="5" rx="2" fill="#82644d" />
                <circle cx="23.5" cy="27" r="8" fill="#5a9367" />
                <circle cx="23.5" cy="25" r="3" fill="#c9e2b3" />
                <circle cx="66" cy="19" r="10" fill="#e691aa" />
                <circle cx="66" cy="19" r="4" fill="#f7cf52" />
                <circle cx="108.5" cy="27" r="7.5" fill="#84bf6b" />
                <circle cx="108.5" cy="25" r="2.6" fill="#eef6c9" />
                <path d="M23.5 36v-6M66 30v-9M108.5 36v-6" stroke="#3f6e49" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">
                  Watch your year bloom in 3D
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  Every habit tick and finished task sprouts, buds, and flowers across 12 grounded garden beds.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end">
              <Link
                href="/year-garden"
                className="inline-flex min-h-[38px] items-center rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 active:scale-[0.97]"
              >
                Open Year Garden →
              </Link>
            </div>
          </section>

          {/* MIDDLE (3): Weekly Streak Tracker */}
          {(() => {
            const weekLabels = ["M", "T", "W", "T", "F", "S", "S"];
            const recentWeek = heatmap
              ? heatmap.weeks[heatmap.weeks.length - 1] ?? []
              : [];
            const activeInWeek = recentWeek.filter((d) => d.activityCount > 0).length;
            const pct = recentWeek.length > 0 ? Math.round((activeInWeek / 7) * 100) : 0;
            const r = 24;
            const c = 2 * Math.PI * r;
            const offset = c * (1 - pct / 100);
            return (
              <section
                aria-label="Weekly streak tracker"
                className="flex flex-col justify-between gap-4 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-heading text-xl font-medium text-ink">
                      Weekly streak
                    </h2>
                    <p className="mt-0.5 tabular-nums text-xs text-muted">
                      {data.streaks ? `${data.streaks.currentStreak}-day streak` : "0-day streak"}
                    </p>
                  </div>
                  <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
                    <svg viewBox="0 0 60 60" className="h-full w-full" aria-hidden="true">
                      <circle cx="30" cy="30" r={r} fill="none" stroke="var(--divider)" strokeWidth="5" />
                      <circle
                        cx="30"
                        cy="30"
                        r={r}
                        fill="none"
                        stroke="var(--accent-primary)"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={c}
                        strokeDashoffset={offset}
                        transform="rotate(-90 30 30)"
                      />
                    </svg>
                    <span className="tabular-nums absolute text-[11px] font-semibold text-ink">
                      {pct}%
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {weekLabels.map((lbl, i) => {
                    const done = Boolean(recentWeek[i]?.activityCount);
                    return (
                      <div key={i} className="flex flex-col items-center gap-1.5">
                        <span
                          className={cn(
                            "flex h-8 w-8 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors",
                            done
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                              : "border-[var(--divider)] bg-[var(--paper)]/70 text-muted",
                          )}
                        >
                          {done ? (
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                            </svg>
                          ) : (
                            lbl
                          )}
                        </span>
                        <span className="text-[10px] text-muted">{lbl}</span>
                      </div>
                    );
                  })}
                </div>

                <p className="text-[11px] text-muted">
                  {activeInWeek >= 5
                    ? "Strong rhythm this week."
                    : activeInWeek > 0
                      ? `${activeInWeek} of 7 active days logged.`
                      : "Tick one habit to start this week."}
                </p>
              </section>
            );
          })()}

          {/* RIGHT (3): Daily Vitals & Health Snapshot */}
          {(() => {
            const kcalPct = Math.min(100, Math.round((vitals.calories / Math.max(1, vitals.caloriesTarget)) * 100));
            const waterPct = Math.min(100, Math.round((vitals.waterLiters / Math.max(0.5, vitals.waterTargetLiters)) * 100));
            const r = 18;
            const c = 2 * Math.PI * r;
            return (
              <section
                aria-label="Daily vitals and health snapshot"
                className="flex flex-col justify-between gap-4 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-heading text-xl font-medium text-ink">
                    Daily vitals
                  </h2>
                  <Link href="/health" className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline">
                    Health →
                  </Link>
                </div>

                {/* Calories + macros */}
                <div className="flex items-center gap-3 rounded-2xl border border-[var(--divider)]/60 bg-[var(--paper)]/70 p-3">
                  <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
                    <svg viewBox="0 0 44 44" className="h-full w-full" aria-hidden="true">
                      <circle cx="22" cy="22" r={r} fill="none" stroke="var(--divider)" strokeWidth="4" />
                      <circle
                        cx="22"
                        cy="22"
                        r={r}
                        fill="none"
                        stroke="#E9A178"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={c}
                        strokeDashoffset={c * (1 - kcalPct / 100)}
                        transform="rotate(-90 22 22)"
                      />
                    </svg>
                    <span className="tabular-nums absolute text-[9px] font-semibold text-ink">
                      {kcalPct}%
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="text-xs font-semibold text-ink">{vitals.calories} kcal</span>
                      <span className="text-[10px] text-muted">/ {vitals.caloriesTarget}</span>
                    </div>
                    <p className="mt-0.5 truncate tabular-nums text-[10px] text-muted">
                      P {vitals.protein}g · C {vitals.carbs}g · F {vitals.fat}g
                    </p>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--divider)]/60">
                      <div className="h-full rounded-full bg-[#E9A178] transition-all duration-300" style={{ width: `${kcalPct}%` }} />
                    </div>
                  </div>
                </div>

                {/* Water intake */}
                <div className="flex items-center gap-3 rounded-2xl border border-[var(--divider)]/60 bg-[var(--paper)]/70 p-3">
                  <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
                    <svg viewBox="0 0 44 44" className="h-full w-full" aria-hidden="true">
                      <circle cx="22" cy="22" r={r} fill="none" stroke="var(--divider)" strokeWidth="4" />
                      <circle
                        cx="22"
                        cy="22"
                        r={r}
                        fill="none"
                        stroke="#5FA8D3"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={c}
                        strokeDashoffset={c * (1 - waterPct / 100)}
                        transform="rotate(-90 22 22)"
                      />
                    </svg>
                    <span className="tabular-nums absolute text-[9px] font-semibold text-ink">
                      {waterPct}%
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="text-xs font-semibold text-ink">Water</span>
                      <span className="text-[10px] text-muted">
                        {vitals.waterLiters.toFixed(1)} / {vitals.waterTargetLiters.toFixed(1)}L
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--divider)]/60">
                      <div className="h-full rounded-full bg-[#5FA8D3] transition-all duration-300" style={{ width: `${waterPct}%` }} />
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}
        </div>

        {/* ROW 2: Today's Habits (8) | Today's Tasks (4) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* LEFT (8): Today's Habits */}
          <section
            aria-label="Today's habits"
            className="flex flex-col gap-4 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-heading text-xl font-medium text-ink">
                  Today&apos;s habits
                </h2>
                <div
                  role="tablist"
                  aria-label="Filter today's habits"
                  className="inline-flex items-center gap-0.5 rounded-full border border-[var(--divider)]/70 bg-[var(--paper)]/75 p-0.5"
                >
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "todo", label: "To do" },
                      { id: "done", label: "Done" },
                    ] as const
                  ).map((tab) => {
                    const selected = habitFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setHabitFilter(tab.id)}
                        className={cn(
                          "relative min-h-[34px] rounded-full px-3 text-[11px] font-semibold transition-colors cursor-pointer",
                          selected ? "text-btn-primary-fg" : "text-muted hover:text-ink",
                        )}
                      >
                        {selected ? (
                          <motion.span
                            layoutId="dashboard-habit-filter"
                            transition={{ type: "spring", stiffness: 360, damping: 30 }}
                            className="absolute inset-0 rounded-full bg-[var(--accent-primary)]"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => openQuickAdd("habit")}
                  className="inline-flex min-h-[36px] items-center rounded-full bg-[var(--accent-primary)] px-3.5 text-[11px] font-semibold text-white shadow-xs transition hover:opacity-92 cursor-pointer"
                >
                  + Add habit
                </motion.button>
                <Link
                  href="/habits"
                  className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--divider)] bg-[var(--paper)]/75 px-3.5 text-[11px] font-semibold text-ink transition hover:bg-white active:scale-[0.97]"
                >
                  Edit
                </Link>
              </div>
            </div>

            {habits.length === 0 ? (
              <EmptyState
                title="No habits scheduled today"
                description="Add a daily routine to start growing your streak."
                action={
                  <Button size="sm" onClick={() => openQuickAdd("habit")}>
                    Add habit
                  </Button>
                }
              />
            ) : visibleHabits.length === 0 ? (
              <div className="rounded-2xl border border-[var(--divider)]/70 bg-[var(--paper)]/60 px-4 py-8 text-center text-xs text-muted">
                {habitFilter === "done"
                  ? "Nothing ticked yet today."
                  : "Every scheduled habit is ticked."}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {visibleHabits.slice(0, 8).map((item, idx) => {
                  const isPending = pendingHabits.has(item.habit.id);
                  const meta = data.habitMetaById[item.habit.id] ?? {
                    last7Days: [false, false, false, false, false, false, item.done],
                    streakDays: item.done ? 1 : 0,
                  };
                  const dots = meta.last7Days.slice(0, 7);
                  if (dots.length === 7) dots[6] = item.done;

                  return (
                    <motion.article
                      key={item.habit.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.32,
                        delay: Math.min(idx * 0.035, 0.2),
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className={cn(
                        `habit-pastel-${idx % 8}`,
                        "flex min-h-[132px] flex-col justify-between gap-2.5 rounded-2xl p-3.5 shadow-[var(--shadow-1)] transition-[opacity,box-shadow] hover:shadow-[var(--shadow-2)]",
                        item.done && "opacity-88",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg shadow-xs"
                          style={{
                            backgroundColor: "var(--habit-tile-bg)",
                            color: "var(--habit-accent)",
                          }}
                        >
                          <HabitCardIcon index={idx} />
                        </div>

                        <motion.button
                          whileTap={{ scale: 0.92 }}
                          type="button"
                          role="checkbox"
                          aria-checked={item.done}
                          aria-label={
                            item.done
                              ? `Undo ${item.habit.name}`
                              : `Complete ${item.habit.name}`
                          }
                          disabled={isPending}
                          onClick={() => void handleToggleHabit(item)}
                          className="flex h-9 w-9 -mr-1.5 -mt-1.5 shrink-0 items-center justify-center rounded-full cursor-pointer disabled:opacity-60"
                        >
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors"
                            style={{
                              backgroundColor: item.done
                                ? "var(--habit-check-done-bg)"
                                : "var(--habit-check-bg)",
                              borderColor: item.done
                                ? "var(--habit-check-done-bg)"
                                : "var(--habit-accent)",
                              color: item.done
                                ? "var(--habit-check-done-fg)"
                                : "var(--habit-accent)",
                            }}
                          >
                            {isPending ? (
                              <span
                                aria-hidden="true"
                                className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                              />
                            ) : item.done ? (
                              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                              </svg>
                            ) : null}
                          </span>
                        </motion.button>
                      </div>

                      <div className="min-w-0">
                        <h3
                          className={cn(
                            "truncate font-heading text-[15px] font-medium leading-tight",
                            item.done && "line-through opacity-75",
                          )}
                          style={{ color: "var(--habit-ink)" }}
                        >
                          {item.habit.name}
                        </h3>
                        <span className="text-[10px] font-medium tabular-nums" style={{ color: "var(--habit-muted)" }}>
                          {item.habit.duration_minutes
                            ? `${item.habit.duration_minutes}m`
                            : `${meta.streakDays}d streak`}
                        </span>
                      </div>

                      <div className="flex items-center gap-1" aria-label={`Last 7 days: ${dots.filter(Boolean).length} of 7 done`}>
                        {dots.map((filled, dotIdx) => (
                          <span
                            key={dotIdx}
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: filled
                                ? "var(--habit-accent)"
                                : "var(--habit-dot-empty)",
                            }}
                          />
                        ))}
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            )}
          </section>

          {/* RIGHT (4): Today's Tasks */}
          <section
            aria-label="Today's tasks"
            className="flex flex-col justify-between gap-4 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-4"
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <h2 className="font-heading text-xl font-medium text-ink">
                    Today&apos;s tasks
                  </h2>
                  <span className="tabular-nums text-xs text-muted">
                    {data.taskStats.dueTodayDone} of {data.taskStats.dueTodayTotal} done
                    {data.taskStats.overdueCount > 0
                      ? ` · ${data.taskStats.overdueCount} overdue`
                      : ""}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={() => openQuickAdd("task")}
                    className="inline-flex min-h-[34px] items-center rounded-full border border-[var(--divider)] bg-[var(--paper)]/85 px-3 text-[11px] font-semibold text-ink transition hover:border-[var(--accent-primary)] cursor-pointer"
                  >
                    + Quick task
                  </motion.button>
                  <Link
                    href="/tasks"
                    className="inline-flex min-h-[34px] items-center rounded-full px-2 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    View all
                  </Link>
                </div>
              </div>

              {tasks.length === 0 ? (
                <EmptyState
                  title="Nothing due today"
                  description="Capture a task when something needs a clear date and priority."
                />
              ) : (
                <div className="divide-y divide-[var(--divider)]/70">
                  {tasks.map((todo) => {
                    const isDone = todo.status === "done";
                    const isCancelled = todo.status === "cancelled";
                    const overdue =
                      !isDone && !isCancelled && isOverdue(todo.due_date, data.today);
                    const isPending = pendingTasks.has(todo.id);

                    return (
                      <div
                        key={todo.id}
                        className={cn(
                          "flex items-center justify-between gap-2 py-2.5 transition-opacity",
                          (isDone || isCancelled) && "opacity-65",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <motion.button
                            whileTap={{ scale: 0.92 }}
                            type="button"
                            role="checkbox"
                            aria-checked={isDone}
                            aria-label={isDone ? `Reopen ${todo.title}` : `Complete ${todo.title}`}
                            disabled={isPending}
                            onClick={() => void handleToggleTask(todo)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer disabled:opacity-50"
                          >
                            <span
                              className={cn(
                                "flex h-5 w-5 items-center justify-center rounded-full border-2 transition-colors",
                                isDone
                                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                                  : "border-sage/70 bg-surface",
                              )}
                            >
                              {isPending ? (
                                <span aria-hidden="true" className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                              ) : isDone ? (
                                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                                  <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                                </svg>
                              ) : null}
                            </span>
                          </motion.button>

                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span
                              className={cn(
                                "truncate text-xs font-medium text-ink",
                                (isDone || isCancelled) && "line-through text-muted",
                              )}
                            >
                              {todo.title}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <PriorityIndicator level={todo.priority} showBackground={false} />
                              <span className={cn("tabular-nums text-[10px]", overdue ? "font-semibold text-danger" : "text-muted")}>
                                {overdue ? "Overdue · " : ""}
                                {formatDateByPattern(todo.due_date, dateFormat)}
                                {todo.start_time ? ` · ${todo.start_time.slice(0, 5)}` : ""}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {overdue ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="rounded-full"
                              disabled={isPending}
                              onClick={() => void handleMoveToToday(todo)}
                            >
                              Today
                            </Button>
                          ) : null}
                          <Link
                            href={`/tasks/${todo.id}/edit`}
                            className="inline-flex min-h-[30px] items-center rounded-full px-2 text-[11px] font-semibold text-sage-deep transition hover:bg-sage-soft active:scale-[0.97]"
                          >
                            Edit
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              {data.upcomingTasks[0] ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--divider)]/60 bg-[var(--paper)]/70 px-3 py-2 text-[11px]">
                  <span className="truncate text-muted">
                    Next: <strong className="font-semibold text-ink">{data.upcomingTasks[0].title}</strong>
                  </span>
                  <span className="shrink-0 tabular-nums text-muted">
                    {formatRelativeDayLabel(data.upcomingTasks[0].due_date, data.today)}
                  </span>
                </div>
              ) : null}

              <Link
                href="/calendar"
                className="flex items-center justify-between rounded-xl border border-[var(--divider)]/60 bg-[var(--paper)]/55 px-3 py-2 text-[11px] font-medium text-muted transition hover:border-[var(--accent-primary)]/40 hover:text-ink"
              >
                <span>
                  Next 7 days · {data.taskStats.upcomingCount} scheduled
                </span>
                <span className="font-semibold text-[var(--accent-primary)]">
                  View calendar →
                </span>
              </Link>
            </div>
          </section>
        </div>

        {/* ROW 3: Activity Matrix (8) | By Priority (4) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8">
            {heatmap ? <ActivityHeatmap data={heatmap} compact /> : null}
          </div>

          <section
            aria-label="Open tasks by priority"
            className="flex flex-col justify-between gap-4 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5 lg:col-span-4"
          >
            <div className="flex flex-col gap-3">
              <h2 className="font-heading text-xl font-medium text-ink">
                By priority
              </h2>
              <div className="grid grid-cols-2 gap-3">
                {PRIORITY_ORDER.map((level, pIdx) => (
                  <motion.div
                    key={level}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: pIdx * 0.035,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--divider)]/65 bg-[var(--paper)]/75 p-3.5"
                  >
                    <PriorityIndicator level={level} showBackground={false} />
                    <span className="tabular-nums font-heading text-2xl font-medium leading-none text-ink">
                      {data.taskStats.byPriority[level]}
                    </span>
                  </motion.div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
