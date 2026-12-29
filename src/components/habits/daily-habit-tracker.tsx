"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/shared/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { setHabitCompletionAction } from "@/lib/data/habit-tracking-actions";
import {
  addDays,
  formatDateByPattern,
  formatDateDisplay,
  formatRelativeDayLabel,
  isFutureDate,
  isValidCalendarDate,
} from "@/lib/dates";
import { cn } from "@/lib/utils/cn";
import { formatHabitScheduleSummary } from "@/lib/validations/habit";
import type { CalendarDate, SupportedDateFormat } from "@/types/date";
import type { Habit } from "@/types/habit";
import type { DailyHabitItem } from "@/types/habit-log";

export interface HabitsViewProps {
  selectedDate: CalendarDate;
  today: CalendarDate;
  dateFormat: SupportedDateFormat;
  dailyItems: DailyHabitItem[];
  allHabits: Habit[];
  usingFallback: boolean;
  dailyError: string | null;
  listError: string | null;
  justSaved: boolean;
}

export function HabitsView({
  selectedDate,
  today,
  dateFormat,
  dailyItems,
  allHabits,
  usingFallback,
  dailyError,
  listError,
  justSaved,
}: HabitsViewProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();
  const savedToastRef = useRef(false);

  useEffect(() => {
    if (justSaved && !savedToastRef.current) {
      savedToastRef.current = true;
      show({ message: "Habit saved", tone: "success", durationMs: 3200 });
    }
  }, [justSaved, show]);
  const [activeTab, setActiveTab] = useState("daily");
  const [items, setItems] = useState<DailyHabitItem[]>(dailyItems);
  const [prevDailyItems, setPrevDailyItems] = useState<DailyHabitItem[]>(dailyItems);
  const [prevDate, setPrevDate] = useState<CalendarDate>(selectedDate);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastCompletedId, setLastCompletedId] = useState<string | null>(null);

  if (dailyItems !== prevDailyItems || selectedDate !== prevDate) {
    setPrevDailyItems(dailyItems);
    setPrevDate(selectedDate);
    setItems(dailyItems);
    setActionError(null);
  }

  const isLockedFuture = isFutureDate(selectedDate, today);
  const completedCount = items.filter((item) => item.done).length;

  const navigateToDate = (nextDate: CalendarDate | null) => {
    if (!nextDate) return;
    router.push(`/habits?date=${nextDate}`);
  };

  const handleToggle = async (item: DailyHabitItem) => {
    if (isLockedFuture || pendingIds.has(item.habit.id)) return;

    const nextDone = !item.done;
    setActionError(null);
    setLastCompletedId(null);

    // Optimistic update for instant response; rolls back if the server rejects it.
    setPendingIds((prev) => new Set(prev).add(item.habit.id));
    setItems((prev) =>
      prev.map((row) =>
        row.habit.id === item.habit.id
          ? { ...row, done: nextDone, completedAt: nextDone ? new Date().toISOString() : null }
          : row,
      ),
    );

    try {
      const result = await setHabitCompletionAction({
        habitId: item.habit.id,
        localDate: selectedDate,
        done: nextDone,
      });

      if (!result.ok) {
        setItems((prev) =>
          prev.map((row) =>
            row.habit.id === item.habit.id ? item : row,
          ),
        );
        setActionError(result.error);
        return;
      }

      setItems((prev) =>
        prev.map((row) =>
          row.habit.id === item.habit.id
            ? { ...row, done: result.done, completedAt: result.completedAt }
            : row,
        ),
      );
      if (result.done) {
        setLastCompletedId(item.habit.id);
      }
    } catch {
      setItems((prev) =>
        prev.map((row) =>
          row.habit.id === item.habit.id ? item : row,
        ),
      );
      setActionError("No connection right now. Your change was not saved — please try again.");
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.habit.id);
        return next;
      });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
      <Tabs
        ariaLabel="Habit views"
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: "daily", label: "Daily tracking" },
          { id: "all", label: `All habits (${allHabits.length})` },
        ]}
      />

      <TabPanel id="daily" activeId={activeTab} className="flex flex-col gap-5">
        {usingFallback ? (
          <div
            role="status"
            className="rounded-[var(--radius-input)] border border-mist/40 bg-mist-soft px-4 py-3 text-xs text-ink"
          >
            Using direct schedule calculation because <code>public.habits_due(date)</code> is not installed in Supabase yet. Run <code>supabase/extra.sql</code> in the SQL Editor when ready.
          </div>
        ) : null}

        {/* Date navigation */}
        <Card padding="sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <IconButton
                aria-label="Previous day"
                variant="secondary"
                onClick={() => navigateToDate(addDays(selectedDate, -1))}
                icon={
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M12.5 5L7.5 10L12.5 15" />
                  </svg>
                }
              />
              <IconButton
                aria-label="Next day"
                variant="secondary"
                onClick={() => navigateToDate(addDays(selectedDate, 1))}
                icon={
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M7.5 5L12.5 10L7.5 15" />
                  </svg>
                }
              />
              <div className="ml-2 flex flex-col">
                <span className="font-heading text-lg font-medium leading-tight text-ink">
                  {formatRelativeDayLabel(selectedDate, today)}
                </span>
                <span className="tabular-nums text-xs text-muted">
                  {formatDateDisplay(selectedDate, "medium")}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Select date"
                value={selectedDate}
                onChange={(e) => {
                  const next = e.target.value;
                  if (isValidCalendarDate(next)) {
                    navigateToDate(next as CalendarDate);
                  }
                }}
                className="min-h-[44px] rounded-[var(--radius-input)] border border-divider bg-surface px-3 text-sm text-ink"
              />
              {selectedDate !== today ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigateToDate(today)}
                >
                  Today
                </Button>
              ) : null}
            </div>
          </div>
        </Card>

        {isLockedFuture ? (
          <div
            role="status"
            className="rounded-[var(--radius-input)] border border-divider bg-surface-raised px-4 py-3 text-sm text-muted"
          >
            Future dates are locked. You can preview scheduled habits, and tick them when the day arrives.
          </div>
        ) : null}

        {actionError ? (
          <div
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
          >
            {actionError}
          </div>
        ) : null}

        {dailyError ? (
          <div
            role="alert"
            className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
          >
            {dailyError}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No habits scheduled for this day"
            description="Choose another date or add a habit scheduled for this day."
            action={
              <Link
                href="/habits/new"
                className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
              >
                Add habit
              </Link>
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="tabular-nums">
                {completedCount} of {items.length} done
              </span>
              {lastCompletedId ? (
                <span role="status" className="font-medium text-success">
                  Saved
                </span>
              ) : null}
            </div>

            <div className="divide-y divide-divider rounded-[var(--radius-card)] border border-divider bg-surface">
              {items.map((item) => {
                const isPending = pendingIds.has(item.habit.id);
                return (
                  <div
                    key={item.habit.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-4 py-3 transition-opacity duration-[var(--duration-quick)]",
                      item.done && "opacity-75",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={item.done}
                        aria-label={
                          item.done
                            ? `Mark ${item.habit.name} as not done`
                            : `Mark ${item.habit.name} as done`
                        }
                        disabled={isLockedFuture || isPending}
                        onClick={() => handleToggle(item)}
                        className={cn(
                          "flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full border-2 transition-[background-color,border-color,transform] duration-[var(--duration-quick)] ease-[var(--ease-enter)]",
                            item.done
                              ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                              : "border-sage/70 bg-surface",
                          )}
                        >
                          {isPending ? (
                            <span
                              aria-hidden="true"
                              className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                            />
                          ) : item.done ? (
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 16 16"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-3.5 w-3.5"
                            >
                              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                            </svg>
                          ) : null}
                        </span>
                      </button>

                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span
                          className={cn(
                            "truncate text-sm font-medium text-ink",
                            item.done && "line-through text-muted",
                          )}
                        >
                          {item.habit.name}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <PriorityIndicator level={item.habit.priority} showBackground={false} />
                          <span className="text-xs text-muted">
                            {formatHabitScheduleSummary(item.habit)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <Link
                      href={`/habits/${item.habit.id}/edit`}
                      className="inline-flex min-h-[44px] shrink-0 items-center rounded-[var(--radius-input)] px-3 text-sm font-medium text-sage-deep hover:bg-sage-soft"
                    >
                      Edit
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </TabPanel>

      <TabPanel id="all" activeId={activeTab} className="flex flex-col gap-5">
        {listError ? (
          <div
            role="alert"
            className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
          >
            {listError}
          </div>
        ) : allHabits.length === 0 ? (
          <EmptyState
            title="Add your first habit"
            description="Start small with one daily or weekday routine you want to keep steady."
            action={
              <Link
                href="/habits/new"
                className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
              >
                Add habit
              </Link>
            }
          />
        ) : (
          <div className="grid gap-3 tablet:grid-cols-2 laptop:grid-cols-3">
            {allHabits.map((habit) => (
              <Card key={habit.id} padding="md" className="flex flex-col justify-between gap-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-heading text-lg font-medium leading-snug text-ink">
                      {habit.name}
                    </h2>
                    <PriorityIndicator level={habit.priority} />
                  </div>

                  {habit.description ? (
                    <p className="text-sm text-muted">{habit.description}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Badge tone="neutral">
                      {formatHabitScheduleSummary(habit)}
                    </Badge>
                    {habit.category ? (
                      <Badge tone="mist">{habit.category}</Badge>
                    ) : null}
                    {habit.status !== "active" ? (
                      <Badge tone="warning">{habit.status}</Badge>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-divider pt-3">
                  <span className="tabular-nums text-xs text-muted">
                    Starts {formatDateByPattern(habit.start_date, dateFormat)}
                  </span>
                  <Link
                    href={`/habits/${habit.id}/edit`}
                    className="inline-flex min-h-[44px] items-center rounded-[var(--radius-input)] px-3 text-sm font-medium text-sage-deep hover:bg-sage-soft"
                  >
                    Edit
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </TabPanel>
    </div>
  );
}
