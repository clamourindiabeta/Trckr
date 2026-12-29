"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  createStarterHabitsAction,
  deleteHabitAction,
} from "@/lib/data/habit-actions";
import type { HabitsPageStats } from "@/lib/data/habit-tracking";
import { setHabitCompletionAction } from "@/lib/data/habit-tracking-actions";
import {
  addDays,
  formatDateByPattern,
  formatRelativeDayLabel,
  isFutureDate,
} from "@/lib/dates";
import {
  getPastelCardStyle,
  resolveHabitIconKey,
} from "@/lib/habits/visuals";
import { cn } from "@/lib/utils/cn";
import { formatHabitScheduleSummary } from "@/lib/validations/habit";
import type { CalendarDate, SupportedDateFormat } from "@/types/date";
import type { Habit } from "@/types/habit";
import type { DailyHabitItem } from "@/types/habit-log";
import { HabitIcon } from "./habit-icon";

export interface HabitsRedesignClientProps {
  selectedDate: CalendarDate;
  today: CalendarDate;
  dateFormat: SupportedDateFormat;
  dailyItems: DailyHabitItem[];
  allHabits: Habit[];
  stats: HabitsPageStats;
  usingFallback: boolean;
  dailyError: string | null;
  listError: string | null;
  justSaved: boolean;
  justDeleted?: boolean;
}

type HabitsTab = "today" | "grid" | "manage";

const WEEKDAY_HEADER = ["M", "T", "W", "T", "F", "S", "S"];

function shortDayChip(dateStr: CalendarDate): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
}

export function HabitsRedesignClient({
  selectedDate,
  today,
  dateFormat,
  dailyItems,
  allHabits,
  stats,
  usingFallback,
  dailyError,
  listError,
  justSaved,
  justDeleted = false,
}: HabitsRedesignClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();

  const [activeTab, setActiveTab] = useState<HabitsTab>("today");
  const [habitsList, setHabitsList] = useState<Habit[]>(allHabits);
  const [items, setItems] = useState<DailyHabitItem[]>(dailyItems);
  const [doneMap, setDoneMap] = useState<Record<string, Record<string, boolean>>>(
    stats.doneByHabitDate,
  );
  const [habitStreaks, setHabitStreaks] = useState<Record<string, number>>(
    stats.habitStreaks,
  );
  const [prevKey, setPrevKey] = useState(`${selectedDate}|${dailyItems.length}`);
  const [prevStatsRef, setPrevStatsRef] = useState(stats);
  const [prevAllHabitsRef, setPrevAllHabitsRef] = useState(allHabits);
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set());
  const [poppingId, setPoppingId] = useState<string | null>(null);
  const [addingStarters, setAddingStarters] = useState(false);
  const [habitToDelete, setHabitToDelete] = useState<Habit | null>(null);
  const [deletingHabitId, setDeletingHabitId] = useState<string | null>(null);
  const savedToastShownRef = useRef(false);
  const deletedToastShownRef = useRef(false);

  // Trigger luxury floating toast once for ?saved=1 instead of a clunky layout-shifting inline banner.
  useEffect(() => {
    if (justSaved && !savedToastShownRef.current) {
      savedToastShownRef.current = true;
      show({ message: "Habit saved", tone: "success", durationMs: 3200 });
    }
  }, [justSaved, show]);

  useEffect(() => {
    if (justDeleted && !deletedToastShownRef.current) {
      deletedToastShownRef.current = true;
      show({ message: "Habit deleted", tone: "success", durationMs: 3200 });
    }
  }, [justDeleted, show]);

  // Keep developer RPC fallback quiet in production UI.
  useEffect(() => {
    if (usingFallback && process.env.NODE_ENV !== "production") {
      console.warn(
        "[habits] public.habits_due RPC not yet installed — showing schedule-derived habits.",
      );
    }
  }, [usingFallback]);

  if (
    stats !== prevStatsRef ||
    allHabits !== prevAllHabitsRef ||
    `${selectedDate}|${dailyItems.length}` !== prevKey
  ) {
    setPrevStatsRef(stats);
    setPrevAllHabitsRef(allHabits);
    setPrevKey(`${selectedDate}|${dailyItems.length}`);
    setHabitsList(allHabits);
    setItems(dailyItems);
    setDoneMap(stats.doneByHabitDate);
    setHabitStreaks(stats.habitStreaks);
  }

  const isLockedFuture = isFutureDate(selectedDate, today);
  const completedCount = items.filter((i) => i.done).length;
  const totalCount = items.length;
  const remainingCount = Math.max(0, totalCount - completedCount);
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const pointsToday = completedCount * 10;

  const navigateToDate = (nextDate: CalendarDate | null) => {
    if (!nextDate) return;
    router.push(`/habits?date=${nextDate}`);
  };

  const handleToggleDate = async (
    habit: Habit,
    targetDate: CalendarDate,
    nextDone: boolean,
  ) => {
    if (isFutureDate(targetDate, today)) return;
    const key = `${habit.id}:${targetDate}`;
    if (pendingKeys.has(key)) return;

    const prevItems = items;
    const prevDoneMap = doneMap;
    const prevStreaks = habitStreaks;

    setPendingKeys((s) => new Set(s).add(key));
    setDoneMap((prev) => ({
      ...prev,
      [habit.id]: {
        ...(prev[habit.id] ?? {}),
        [targetDate]: nextDone,
      },
    }));

    if (targetDate === selectedDate) {
      setItems((prev) =>
        prev.map((row) =>
          row.habit.id === habit.id
            ? {
                ...row,
                done: nextDone,
                completedAt: nextDone ? new Date().toISOString() : null,
              }
            : row,
        ),
      );
      setHabitStreaks((prev) => ({
        ...prev,
        [habit.id]: Math.max(0, (prev[habit.id] ?? 0) + (nextDone ? 1 : -1)),
      }));
      if (nextDone) {
        setPoppingId(habit.id);
        setTimeout(() => {
          setPoppingId((cur) => (cur === habit.id ? null : cur));
        }, 700);
      }
    }

    try {
      const result = await setHabitCompletionAction({
        habitId: habit.id,
        localDate: targetDate,
        done: nextDone,
      });

      if (!result.ok) {
        setItems(prevItems);
        setDoneMap(prevDoneMap);
        setHabitStreaks(prevStreaks);
        show({ message: result.error, tone: "error" });
        return;
      }

      if (targetDate === selectedDate) {
        setItems((prev) =>
          prev.map((row) =>
            row.habit.id === habit.id
              ? { ...row, done: result.done, completedAt: result.completedAt }
              : row,
          ),
        );
      }
      router.refresh();
    } catch {
      setItems(prevItems);
      setDoneMap(prevDoneMap);
      setHabitStreaks(prevStreaks);
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setPendingKeys((s) => {
        const next = new Set(s);
        next.delete(key);
        return next;
      });
    }
  };

  const handleAddStarterHabits = async () => {
    if (addingStarters) return;
    setAddingStarters(true);
    try {
      const res = await createStarterHabitsAction();
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      show({
        message:
          res.count > 0
            ? `Added ${res.count} starter habits.`
            : "Starter habits are already on your list.",
        tone: "success",
      });
      router.refresh();
    } finally {
      setAddingStarters(false);
    }
  };

  const handleConfirmDelete = async () => {
    const target = habitToDelete;
    if (!target || deletingHabitId) return;

    const prevHabits = habitsList;
    const prevItems = items;
    const prevDoneMap = doneMap;
    const prevStreaks = habitStreaks;

    setDeletingHabitId(target.id);
    setHabitToDelete(null);

    // Optimistically remove from Manage, Today, and 7-Day Grid immediately.
    setHabitsList((prev) => prev.filter((h) => h.id !== target.id));
    setItems((prev) => prev.filter((row) => row.habit.id !== target.id));
    setDoneMap((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    setHabitStreaks((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });

    try {
      const result = await deleteHabitAction(target.id);
      if (!result.ok) {
        setHabitsList(prevHabits);
        setItems(prevItems);
        setDoneMap(prevDoneMap);
        setHabitStreaks(prevStreaks);
        show({ message: result.error, tone: "error" });
        return;
      }
      show({ message: `Deleted "${target.name}".`, tone: "success" });
      router.refresh();
    } catch {
      setHabitsList(prevHabits);
      setItems(prevItems);
      setDoneMap(prevDoneMap);
      setHabitStreaks(prevStreaks);
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setDeletingHabitId(null);
    }
  };

  const activeHabits = useMemo(
    () => habitsList.filter((h) => h.status === "active"),
    [habitsList],
  );

  // Progress ring math
  const r = 28;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - progressPct / 100);

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Layered frosted-glass botanical header */}
      <header
        className="relative overflow-hidden rounded-[28px] border border-white/60 bg-[var(--card)]/72 px-6 py-6 shadow-[0_8px_32px_rgba(0,0,0,0.06)] backdrop-blur-2xl dark:border-white/10 tablet:px-8 tablet:py-7"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 92% 18%, color-mix(in srgb, var(--accent-glow) 30%, transparent) 0%, transparent 56%)",
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 920 140"
          preserveAspectRatio="xMaxYMax slice"
          className="pointer-events-none absolute inset-y-0 right-0 h-full w-full opacity-45 tablet:w-3/4"
        >
          <path
            d="M220 140 Q380 42 540 92 T920 52 L920 140 Z"
            fill="var(--mist)"
            fillOpacity="0.32"
          />
          <path
            d="M320 140 Q490 66 660 104 T920 74 L920 140 Z"
            fill="var(--accent-secondary)"
            fillOpacity="0.28"
          />
          {/* Floating translucent botanical leaves & dew motes */}
          <path
            d="M780 68 C786 42 812 34 824 44 C820 62 798 76 780 68 Z"
            fill="var(--accent-primary)"
            fillOpacity="0.28"
          />
          <path
            d="M846 84 C854 68 874 64 882 72 C878 86 860 92 846 84 Z"
            fill="var(--accent-primary)"
            fillOpacity="0.22"
          />
          <circle cx="742" cy="40" r="3" fill="var(--accent-glow)" fillOpacity="0.7" />
          <circle cx="812" cy="24" r="2.2" fill="var(--accent-glow)" fillOpacity="0.6" />
          <circle cx="868" cy="48" r="2.5" fill="var(--accent-secondary)" fillOpacity="0.55" />
        </svg>

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-4xl">
              Habits
            </h1>
            <p className="text-sm text-muted">
              Build calm routines that grow your streak.
            </p>
          </div>

          <motion.div whileTap={{ scale: 0.97 }}>
            <Link
              href="/habits/new"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_6px_18px_rgba(23,32,28,0.12)] transition hover:opacity-93"
            >
              + Add habit
            </Link>
          </motion.div>
        </div>
      </header>

      {dailyError || listError ? (
        <div
          role="alert"
          className="rounded-2xl border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {dailyError ?? listError}
        </div>
      ) : null}

      {/* MOMENTUM STRIP — Floating translucent glass bar */}
      <section
        aria-label="Daily momentum"
        className="flex flex-col gap-4 rounded-[24px] border border-white/60 bg-[var(--card)]/70 px-5 py-4 shadow-[0_4px_24px_rgba(0,0,0,0.04)] backdrop-blur-xl dark:border-white/10 tablet:px-6"
      >

        <div className="flex flex-col gap-4 laptop:flex-row laptop:items-center laptop:justify-between">
          {/* Left: Progress ring */}
          <div className="flex items-center gap-3.5">
            <div className="relative flex h-[68px] w-[68px] shrink-0 items-center justify-center">
              <svg viewBox="0 0 68 68" className="h-full w-full" aria-hidden="true">
                <circle
                  cx="34"
                  cy="34"
                  r={r}
                  fill="none"
                  stroke="var(--divider)"
                  strokeWidth="6"
                />
                <circle
                  cx="34"
                  cy="34"
                  r={r}
                  fill="none"
                  stroke="var(--sage-deep)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={offset}
                  transform="rotate(-90 34 34)"
                  className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
                />
              </svg>
              <span className="tabular-nums absolute font-heading text-base font-medium text-ink">
                {progressPct}%
              </span>
            </div>
            <div className="flex flex-col">
              <span className="tabular-nums text-sm font-semibold text-ink">
                {completedCount} of {totalCount} done
              </span>
              <span className="tabular-nums text-xs text-muted">
                {progressPct}% completed
              </span>
            </div>
          </div>

          {/* Middle: Inline tabular stats with crisp monochrome icons */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-divider/60 py-2.5 text-xs font-medium text-ink laptop:border-y-0 laptop:py-0">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-apricot">
                <path d="M12 2c.5 3.5-2.5 5-2.5 8.5a4.5 4.5 0 0 0 9 0C18.5 7 15 4.5 12 2Z" />
                <path d="M8.5 14.5A3.5 3.5 0 0 0 12 22a6 6 0 0 0 6-6" />
              </svg>
              <span>{stats.currentStreak} day streak</span>
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-[#C9A045]">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span>Best: {stats.bestStreak} days</span>
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums text-sage-deep">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" />
              </svg>
              <span>+{pointsToday} pts today</span>
            </span>
          </div>

          {/* Right: Date switcher + Today | 7-Day Grid | Manage pills */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex min-h-[44px] items-center gap-0.5 rounded-full border border-divider bg-surface px-1 shadow-[var(--shadow-1)]">
              <IconButton
                aria-label="Previous day"
                variant="ghost"
                onClick={() => navigateToDate(addDays(selectedDate, -1))}
                className="rounded-full"
                icon={
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M12.5 5L7.5 10L12.5 15" />
                  </svg>
                }
              />
              <span className="inline-flex items-center gap-1.5 px-1.5 text-xs font-semibold tabular-nums text-ink">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-muted">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
                {formatRelativeDayLabel(selectedDate, today)} · {shortDayChip(selectedDate)}
              </span>
              <IconButton
                aria-label="Next day"
                variant="ghost"
                onClick={() => navigateToDate(addDays(selectedDate, 1))}
                className="rounded-full"
                icon={
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M7.5 5L12.5 10L7.5 15" />
                  </svg>
                }
              />
            </div>

            <div
              role="tablist"
              aria-label="Habits view"
              className="inline-flex items-center rounded-full bg-divider/45 p-1"
            >
              {(
                [
                  { id: "today", label: "Today" },
                  { id: "grid", label: "7-Day Grid" },
                  { id: "manage", label: "Manage" },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "relative min-h-[44px] rounded-full px-3.5 text-xs font-semibold transition cursor-pointer",
                      selected ? "text-white" : "text-muted hover:text-ink",
                    )}
                  >
                    {selected ? (
                      <motion.span
                        layoutId="habits-view-pill"
                        transition={{ type: "spring", stiffness: 380, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-[var(--accent-primary)] shadow-xs"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* EMPTY STATE (No habits exist yet) */}
      {habitsList.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-6 py-12 text-center shadow-[var(--shadow-1)] backdrop-blur-xl">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sage-soft text-sage-deep">
            <HabitIcon icon="leaf" className="h-8 w-8" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-2xl font-medium text-ink">
              Start your calm routine
            </h2>
            <p className="max-w-md text-sm text-muted">
              Add your own habit or preload 8 thoughtful starter habits in one tap.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button
              loading={addingStarters}
              onClick={() => void handleAddStarterHabits()}
              className="rounded-full"
            >
              Add starter habits
            </Button>
            <Link
              href="/habits/new"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-divider bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-raised"
            >
              Create custom habit
            </Link>
          </div>
        </div>
      ) : null}

      {/* TAB 1: TODAY'S PASTEL CARD GRID */}
      {habitsList.length > 0 && activeTab === "today" ? (
        <div className="flex flex-col gap-4">
          {items.length === 0 ? (
            <div className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-6 py-10 text-center text-sm text-muted backdrop-blur-xl">
              Nothing scheduled for {formatRelativeDayLabel(selectedDate, today)}. Enjoy the calm!
            </div>
          ) : (
            <div className="grid gap-4 tablet:grid-cols-2 laptop:grid-cols-4">
              {items.map((item, idx) => {
                const { habit, done } = item;
                const style = getPastelCardStyle(idx);
                const iconKey = resolveHabitIconKey(habit.name, habit.category);
                const streak = habitStreaks[habit.id] ?? (done ? 1 : 0);
                const habitDoneDates = doneMap[habit.id] ?? {};
                const isPopping = poppingId === habit.id;
                const isPending = pendingKeys.has(`${habit.id}:${selectedDate}`);

                return (
                  <article
                    key={habit.id}
                    className={cn(
                      "relative flex min-h-[188px] flex-col justify-between gap-4 overflow-hidden rounded-[24px] border border-white/60 p-4 shadow-[0_4px_24px_rgba(0,0,0,0.05)] backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(0,0,0,0.08)] dark:border-white/12 motion-reduce:transition-none",
                      style.lightClass,
                      isPopping && "scale-[1.02] motion-reduce:scale-100",
                    )}
                  >
                    {/* Floating +10 points badge on tick */}
                    {isPopping ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-2 right-4 z-10 animate-bounce rounded-full bg-btn-primary-bg px-2.5 py-0.5 text-xs font-bold text-btn-primary-fg shadow-md motion-reduce:hidden"
                      >
                        +10
                      </span>
                    ) : null}

                    {/* Top row: white icon tile + top-right check button */}
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className={cn(
                          "flex h-11 w-11 items-center justify-center rounded-xl bg-surface/90 shadow-[var(--shadow-1)]",
                          style.iconColorClass,
                        )}
                      >
                        <HabitIcon icon={iconKey} className="h-5 w-5" />
                      </div>

                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={done}
                        aria-label={
                          done ? `Undo ${habit.name}` : `Mark ${habit.name} done`
                        }
                        disabled={isLockedFuture || isPending}
                        onClick={() => void handleToggleDate(habit, selectedDate, !done)}
                        className="flex h-[44px] w-[44px] items-center justify-center rounded-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span
                          className={cn(
                            "flex h-8 w-8 items-center justify-center rounded-full transition-all duration-200 motion-reduce:transition-none",
                            done
                              ? "bg-surface text-sage-deep shadow-[var(--shadow-1)]"
                              : "border-2 border-ink/25 bg-surface/45 hover:bg-surface/80",
                          )}
                        >
                          {done ? (
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                            </svg>
                          ) : null}
                        </span>
                      </button>
                    </div>

                    {/* Title in Fraunces serif */}
                    <div className="flex flex-col gap-1">
                      <Link
                        href={`/habits/${habit.id}/edit`}
                        className={cn(
                          "font-heading text-xl font-medium leading-snug text-ink hover:underline",
                          done && "opacity-80",
                        )}
                      >
                        {habit.name}
                      </Link>
                      {habit.duration_minutes ? (
                        <span className="tabular-nums text-[11px] font-medium text-ink/65">
                          {habit.duration_minutes} min
                        </span>
                      ) : null}
                    </div>

                    {/* Bottom row: streak + PriorityChip | 7-dot weekly completion strip */}
                    <div className="flex flex-wrap items-end justify-between gap-2 pt-1">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex items-center gap-1 tabular-nums text-[11px] font-semibold text-ink/80">
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 text-[#B86A3B]">
                            <path d="M12 2c.5 3.5-2.5 5-2.5 8.5a4.5 4.5 0 0 0 9 0C18.5 7 15 4.5 12 2Z" />
                          </svg>
                          {streak} {streak === 1 ? "day" : "days"}
                        </span>
                        <PriorityIndicator level={habit.priority} showBackground={false} className="text-[11px]" />
                      </div>

                      <div
                        className="flex items-center gap-1"
                        aria-label={`Last 7 days for ${habit.name}`}
                      >
                        {stats.last7Days.map((day) => {
                          const isDayDone =
                            day === selectedDate
                              ? done
                              : Boolean(habitDoneDates[day]);
                          return (
                            <span
                              key={day}
                              title={`${day}: ${isDayDone ? "Done" : "Open"}`}
                              className={cn(
                                "h-2 w-2 rounded-full transition-colors",
                                isDayDone
                                  ? "bg-ink/75"
                                  : "bg-surface/65 ring-1 ring-ink/15",
                              )}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Delicate frosted encouragement footer pill */}
          {items.length > 0 ? (
            <div className="mx-auto inline-flex w-fit items-center gap-2.5 rounded-full border border-white/60 bg-[var(--card)]/72 px-5 py-2.5 text-center text-xs font-medium text-muted shadow-[0_4px_18px_rgba(0,0,0,0.04)] backdrop-blur-xl dark:border-white/10">
              <HabitIcon icon="leaf" className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span>
                {remainingCount > 0
                  ? `${remainingCount} ${remainingCount === 1 ? "habit" : "habits"} remaining to secure today's streak · every tick takes you higher`
                  : "All due habits complete for this day — your streak is glowing."}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: 7-DAY GRID MATRIX */}
      {habitsList.length > 0 && activeTab === "grid" ? (
        <section
          aria-label="7-day habit grid"
          className="overflow-x-auto rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl"
        >
          <table className="w-full min-w-[540px] border-separate border-spacing-y-2 text-sm">
            <thead>
              <tr>
                <th className="pb-2 text-left text-xs font-semibold uppercase tracking-wider text-muted">
                  Habit
                </th>
                {stats.weekGridDays.map((day, idx) => (
                  <th
                    key={day}
                    className={cn(
                      "pb-2 text-center text-xs font-semibold",
                      day === today ? "text-sage-deep" : "text-muted",
                    )}
                  >
                    <span className="block">{WEEKDAY_HEADER[idx]}</span>
                    <span className="tabular-nums text-[10px] font-normal">
                      {day.slice(8)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeHabits.map((habit) => {
                const habitDoneDates = doneMap[habit.id] ?? {};
                return (
                  <tr key={habit.id} className="bg-surface/70">
                    <td className="rounded-l-xl px-3 py-2 font-medium text-ink">
                      <Link href={`/habits/${habit.id}/edit`} className="hover:underline">
                        {habit.name}
                      </Link>
                    </td>
                    {stats.weekGridDays.map((day, colIdx) => {
                      const future = isFutureDate(day, today);
                      const checked = Boolean(habitDoneDates[day]);
                      const busy = pendingKeys.has(`${habit.id}:${day}`);
                      return (
                        <td
                          key={day}
                          className={cn(
                            "px-1 py-1.5 text-center",
                            colIdx === stats.weekGridDays.length - 1 && "rounded-r-xl",
                          )}
                        >
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-label={`${habit.name} on ${day}`}
                            disabled={future || busy}
                            onClick={() =>
                              void handleToggleDate(habit, day, !checked)
                            }
                            className={cn(
                              "inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl transition cursor-pointer",
                              future
                                ? "cursor-not-allowed opacity-35"
                                : "hover:bg-sage-soft/60",
                            )}
                          >
                            <span
                              className={cn(
                                "flex h-6 w-6 items-center justify-center rounded-lg border-2 transition",
                                checked
                                  ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                                  : future
                                    ? "border-divider/60 bg-bg/40"
                                    : "border-sage/60 bg-surface",
                              )}
                            >
                              {checked ? (
                                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                  <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                                </svg>
                              ) : null}
                            </span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* TAB 3: MANAGE VIEW */}
      {habitsList.length > 0 && activeTab === "manage" ? (
        <section
          aria-label="Manage all habits"
          className="divide-y divide-divider rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] shadow-[var(--shadow-1)] backdrop-blur-xl"
        >
          {habitsList.map((habit) => (
            <div
              key={habit.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-heading text-lg font-medium text-ink">
                    {habit.name}
                  </span>
                  {habit.status !== "active" ? (
                    <span className="rounded-full bg-divider/55 px-2 py-0.5 text-[11px] font-medium text-muted">
                      {habit.status}
                    </span>
                  ) : null}
                  {habit.goal_id ? (
                    <span className="rounded-full bg-sage-soft px-2 py-0.5 text-[11px] font-medium text-sage-deep">
                      Linked to goal
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted">
                  <span>{formatHabitScheduleSummary(habit)}</span>
                  <PriorityIndicator level={habit.priority} showBackground={false} />
                  <span className="tabular-nums">
                    From {formatDateByPattern(habit.start_date, dateFormat)}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href={`/habits/${habit.id}/edit`}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface-raised"
                >
                  Edit
                </Link>
                <button
                  type="button"
                  aria-label={`Delete ${habit.name}`}
                  title={`Delete ${habit.name}`}
                  disabled={deletingHabitId === habit.id}
                  onClick={() => setHabitToDelete(habit)}
                  className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full border border-divider bg-surface text-muted transition hover:border-danger/40 hover:bg-danger-bg hover:text-danger disabled:opacity-50 cursor-pointer"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <Dialog
        open={Boolean(habitToDelete)}
        onClose={() => {
          if (!deletingHabitId) setHabitToDelete(null);
        }}
        title="Delete habit?"
        description={
          habitToDelete
            ? `Permanently delete "${habitToDelete.name}" and all of its check-in history? This cannot be undone.`
            : "Permanently delete this habit?"
        }
      >
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={Boolean(deletingHabitId)}
            onClick={() => setHabitToDelete(null)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            loading={Boolean(deletingHabitId)}
            onClick={() => void handleConfirmDelete()}
          >
            Delete habit
          </Button>
        </div>
      </Dialog>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
