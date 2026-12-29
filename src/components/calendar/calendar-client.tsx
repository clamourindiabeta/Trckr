"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Card } from "@/components/shared/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  buildMonthGridDays,
  getOrderedWeekdayLabels,
} from "@/lib/calendar/helpers";
import type { CalendarData } from "@/lib/data/calendar";
import {
  deleteCalendarEventAction,
  restoreCalendarEventAction,
} from "@/lib/data/calendar-actions";
import {
  formatDateByPattern,
  formatDateDisplay,
  getWeekRange,
  eachDayInRange,
  isOverdue,
  toCalendarDateParts,
} from "@/lib/dates";
import {
  FESTIVAL_TRADITION_LABELS,
  getFestivalsForDate,
  type Festival,
  type FestivalFilter,
} from "@/lib/dates/festivals";
import type { PriorityLevel } from "@/lib/priority";
import { cn } from "@/lib/utils/cn";
import { CALENDAR_KIND_LABELS } from "@/lib/validations/calendar";
import type {
  CalendarEvent,
  CalendarEventDisplayItem,
  CalendarViewMode,
} from "@/types/calendar";
import type { CalendarDate, SupportedDateFormat, WeekStart } from "@/types/date";
import type { Todo } from "@/types/task";
import { EventFormDialog } from "./event-form-dialog";
import { SeasonalCalendarBanner } from "./seasonal-calendar-banner";

export interface CalendarClientProps {
  data: CalendarData;
  anchorDate: CalendarDate;
  today: CalendarDate;
  view: CalendarViewMode;
  weekStart: WeekStart;
  dateFormat: SupportedDateFormat;
  timeZone: string;
  defaultPriority: PriorityLevel;
}

export function CalendarClient({
  data,
  anchorDate,
  today,
  view,
  weekStart,
  dateFormat,
  timeZone,
  defaultPriority,
}: CalendarClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();
  const [selectedDate, setSelectedDate] = useState<CalendarDate>(anchorDate);
  const [prevAnchor, setPrevAnchor] = useState<CalendarDate>(anchorDate);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [showFestivals, setShowFestivals] = useState(true);
  const [festivalFilter, setFestivalFilter] = useState<FestivalFilter>("all");

  if (anchorDate !== prevAnchor) {
    setPrevAnchor(anchorDate);
    setSelectedDate(anchorDate);
  }

  const parts = toCalendarDateParts(anchorDate) ?? { year: 2026, month: 12, day: 29 };
  const weekdayLabels = useMemo(() => getOrderedWeekdayLabels(weekStart), [weekStart]);
  const monthCells = useMemo(
    () => buildMonthGridDays(parts.year, parts.month, weekStart),
    [parts.year, parts.month, weekStart],
  );
  const weekDays = useMemo(() => {
    const r = getWeekRange(anchorDate, weekStart);
    return r ? eachDayInRange(r) : [anchorDate];
  }, [anchorDate, weekStart]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventDisplayItem[]>();
    for (const item of data.events) {
      const list = map.get(item.localDate) ?? [];
      list.push(item);
      map.set(item.localDate, list);
    }
    return map;
  }, [data.events]);

  const todosByDate = useMemo(() => {
    const map = new Map<string, Todo[]>();
    for (const todo of data.todos) {
      const list = map.get(todo.due_date) ?? [];
      list.push(todo);
      map.set(todo.due_date, list);
    }
    return map;
  }, [data.todos]);

  const navigate = (nextDate: CalendarDate, nextView: CalendarViewMode = view) => {
    router.push(`/calendar?date=${nextDate}&view=${nextView}`);
  };

  const openCreateDialog = (date: CalendarDate) => {
    setSelectedDate(date);
    setEditingEvent(null);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const openEditDialog = (event: CalendarEvent) => {
    setEditingEvent(event);
    setDialogKey((k) => k + 1);
    setDialogOpen(true);
  };

  const handleDeleteEvent = async (event: CalendarEvent) => {
    setDialogOpen(false);
    const res = await deleteCalendarEventAction(event.id);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Deleted "${event.title}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreCalendarEventAction(event.id).then((r) => {
          if (r.ok) router.refresh();
        });
      },
    });
    router.refresh();
  };

  const renderDayItems = (date: CalendarDate) => {
    const dayEvents = eventsByDate.get(date) ?? [];
    const dayTodos = todosByDate.get(date) ?? [];
    const dayFestivals: Festival[] = showFestivals
      ? getFestivalsForDate(date, festivalFilter)
      : [];
    const habitCount = data.habitCountsByDate[date] ?? 0;

    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col">
            <h2 className="font-heading text-xl font-medium text-ink">
              {formatDateDisplay(date, "long")}
            </h2>
            <span className="tabular-nums text-xs text-muted">
              {dayFestivals.length > 0
                ? `${dayFestivals.length} festival${dayFestivals.length === 1 ? "" : "s"} · `
                : ""}
              {dayEvents.length} event{dayEvents.length === 1 ? "" : "s"} ·{" "}
              {dayTodos.length} task{dayTodos.length === 1 ? "" : "s"}
              {habitCount > 0 ? ` · ${habitCount} habit${habitCount === 1 ? "" : "s"} due` : ""}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {habitCount > 0 ? (
              <Link
                href={`/habits?date=${date}`}
                className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface-raised"
              >
                Open habits
              </Link>
            ) : null}
            <Button size="sm" onClick={() => openCreateDialog(date)}>
              Add event
            </Button>
          </div>
        </div>

        {/* Read-only Hindu & Jain festival banners */}
        {dayFestivals.length > 0 ? (
          <div className="flex flex-col gap-2" aria-label="Festivals on this day">
            {dayFestivals.map((fest) => (
              <div
                key={`${fest.date}-${fest.name}`}
                className="flex flex-col gap-1 rounded-[20px] border border-apricot/40 bg-apricot-soft/45 px-4 py-3.5 shadow-[var(--shadow-1)] backdrop-blur-xl"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-heading text-lg font-medium leading-snug text-ink">
                    {fest.name}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-apricot/50 bg-surface/80 px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                    {FESTIVAL_TRADITION_LABELS[fest.tradition]}
                  </span>
                </div>
                {fest.note ? (
                  <p className="text-xs leading-relaxed text-muted">{fest.note}</p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {dayEvents.length === 0 && dayTodos.length === 0 ? (
          dayFestivals.length === 0 ? (
            <EmptyState
              title="Nothing scheduled"
              description="Add an event for this day or check your habits."
            />
          ) : (
            <p className="rounded-2xl border border-dashed border-divider bg-bg/45 px-4 py-4 text-center text-xs text-muted">
              No personal events or tasks scheduled on this day.
            </p>
          )
        ) : (
          <div className="divide-y divide-divider rounded-[var(--radius-card)] border border-divider bg-surface">
            {dayEvents.map((item) => (
              <button
                key={item.event.id}
                type="button"
                onClick={() => openEditDialog(item.event)}
                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-raised cursor-pointer"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={cn(
                      "truncate text-sm font-medium text-ink",
                      (item.event.status === "done" || item.event.status === "cancelled") &&
                        "line-through text-muted",
                    )}
                  >
                    {item.event.title}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="mist">{CALENDAR_KIND_LABELS[item.event.kind]}</Badge>
                    <span className="tabular-nums text-xs text-muted">
                      {item.timeLabel}
                    </span>
                    {item.event.location ? (
                      <span className="truncate text-xs text-muted">
                        · {item.event.location}
                      </span>
                    ) : null}
                  </div>
                </div>
                <PriorityIndicator level={item.event.priority} />
              </button>
            ))}

            {dayTodos.map((todo) => {
              const isDone = todo.status === "done";
              const overdue =
                !isDone && todo.status !== "cancelled" && isOverdue(todo.due_date, today);
              return (
                <Link
                  key={todo.id}
                  href={`/tasks/${todo.id}/edit`}
                  className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className={cn(
                        "truncate text-sm font-medium text-ink",
                        isDone && "line-through text-muted",
                      )}
                    >
                      {todo.title}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="sage">Task</Badge>
                      <span
                        className={cn(
                          "tabular-nums text-xs",
                          overdue ? "font-semibold text-danger" : "text-muted",
                        )}
                      >
                        {overdue ? "Overdue · " : ""}
                        {todo.start_time ? todo.start_time.slice(0, 5) : "Anytime"}
                      </span>
                    </div>
                  </div>
                  <PriorityIndicator level={todo.priority} />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <SeasonalCalendarBanner
        anchorDate={anchorDate}
        today={today}
        year={parts.year}
        month={parts.month}
        view={view}
        selectedDate={selectedDate}
        events={data.events}
        showFestivals={showFestivals}
        festivalFilter={festivalFilter}
        onNavigate={navigate}
        onAddEvent={openCreateDialog}
        onToggleFestivals={() => setShowFestivals((prev) => !prev)}
        onChangeFestivalFilter={setFestivalFilter}
      />

      {data.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* MONTH VIEW (Stacked on phone, side-by-side grid + day list on laptop) */}
      {view === "month" ? (
        <div className="grid gap-6 laptop:grid-cols-3">
          <div className="overflow-x-auto rounded-[var(--radius-card)] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-2">
            <div className="min-w-[336px]">
            <div className="grid grid-cols-7 border-b border-divider bg-surface-raised/80">
              {weekdayLabels.map((label) => (
                <div
                  key={label}
                  className="py-2.5 text-center text-xs font-medium text-muted"
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-divider">
              {monthCells.map((cell) => {
                const cellParts = toCalendarDateParts(cell);
                const inMonth = cellParts?.month === parts.month;
                const isTodayCell = cell === today;
                const isSelected = cell === selectedDate;
                const cellEvents = eventsByDate.get(cell) ?? [];
                const cellTodos = todosByDate.get(cell) ?? [];
                const cellFestivals = showFestivals
                  ? getFestivalsForDate(cell, festivalFilter)
                  : [];
                const habitCount = data.habitCountsByDate[cell] ?? 0;
                const hasAny =
                  cellFestivals.length > 0 ||
                  cellEvents.length > 0 ||
                  cellTodos.length > 0 ||
                  habitCount > 0;

                return (
                  <button
                    key={cell}
                    type="button"
                    onClick={() => setSelectedDate(cell)}
                    title={
                      cellFestivals.length > 0
                        ? cellFestivals.map((f) => f.name).join(" · ")
                        : undefined
                    }
                    aria-label={`${formatDateDisplay(cell, "long")}: ${cellFestivals.length} festivals, ${cellEvents.length} events, ${cellTodos.length} tasks`}
                    aria-pressed={isSelected}
                    className={cn(
                      "flex min-h-[58px] flex-col items-center gap-1 p-1.5 text-left transition-colors tablet:min-h-[104px] tablet:items-stretch tablet:p-2 cursor-pointer",
                      !inMonth && "bg-bg/60 text-muted/70",
                      isSelected && "bg-sage-soft/60",
                      !isSelected && "hover:bg-surface-raised/70",
                    )}
                  >
                    <div className="flex w-full items-center justify-center tablet:justify-between">
                      <span
                        className={cn(
                          "inline-flex h-7 w-7 items-center justify-center rounded-full tabular-nums text-xs font-semibold",
                          isTodayCell
                            ? "bg-btn-primary-bg text-btn-primary-fg"
                            : isSelected
                              ? "bg-surface text-sage-deep"
                              : "text-ink",
                          !inMonth && !isTodayCell && "text-muted/70",
                        )}
                      >
                        {cellParts?.day}
                      </span>
                      {cellFestivals.length > 0 ? (
                        <span
                          aria-hidden="true"
                          className="hidden h-2 w-2 rounded-full bg-[#D9822B] tablet:inline-block"
                        />
                      ) : null}
                    </div>

                    {/* Phone: clean dots inside month cells (warm amber dot for festivals) */}
                    {hasAny ? (
                      <div className="flex items-center gap-1 tablet:hidden">
                        {cellFestivals.length > 0 ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#D9822B]" />
                        ) : null}
                        {cellEvents.length > 0 ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-mist" />
                        ) : null}
                        {cellTodos.length > 0 ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-sage-deep" />
                        ) : null}
                        {habitCount > 0 ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-apricot" />
                        ) : null}
                      </div>
                    ) : null}

                    {/* Tablet/Laptop: festival, event & task strips */}
                    <div className="hidden flex-col gap-0.5 tablet:flex">
                      {cellFestivals.slice(0, 1).map((fest) => (
                        <span
                          key={`${fest.date}-${fest.name}`}
                          className="truncate rounded-[6px] border border-apricot/40 bg-apricot-soft/70 px-1.5 py-0.5 text-[11px] font-semibold text-ink"
                        >
                          {fest.name}
                        </span>
                      ))}
                      {cellEvents.slice(0, 2).map((item) => (
                        <span
                          key={item.event.id}
                          className="truncate rounded-[6px] bg-mist-soft px-1.5 py-0.5 text-[11px] font-medium text-ink"
                        >
                          {item.event.title}
                        </span>
                      ))}
                      {cellTodos.slice(0, cellFestivals.length > 0 ? 1 : 2).map((todo) => (
                        <span
                          key={todo.id}
                          className={cn(
                            "truncate rounded-[6px] bg-sage-soft px-1.5 py-0.5 text-[11px] font-medium text-ink",
                            todo.status === "done" && "line-through opacity-60",
                          )}
                        >
                          {todo.title}
                        </span>
                      ))}
                      {cellFestivals.length + cellEvents.length + cellTodos.length > 4 ? (
                        <span className="px-1 text-[10px] text-muted">
                          +{cellFestivals.length + cellEvents.length + cellTodos.length - 4} more
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
            </div>
          </div>

          {/* Selected day details: below on phone, beside on laptop */}
          <div className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl">
            {renderDayItems(selectedDate)}
          </div>
        </div>
      ) : null}

      {/* WEEK VIEW */}
      {view === "week" ? (
        <div className="grid grid-cols-1 gap-3 tablet:grid-cols-2 laptop:grid-cols-7">
          {weekDays.map((day) => {
            const dayEvents = eventsByDate.get(day) ?? [];
            const dayTodos = todosByDate.get(day) ?? [];
            const habitCount = data.habitCountsByDate[day] ?? 0;
            const isTodayCell = day === today;

            return (
              <Card
                key={day}
                padding="sm"
                className={cn(
                  "flex min-h-[160px] flex-col gap-2",
                  isTodayCell && "border-sage-deep",
                )}
              >
                <div className="flex items-center justify-between border-b border-divider pb-2">
                  <button
                    type="button"
                    onClick={() => navigate(day, "day")}
                    className="min-h-[44px] text-left text-xs font-semibold text-ink hover:underline cursor-pointer"
                  >
                    {formatDateDisplay(day, "weekday")}
                  </button>
                  {habitCount > 0 ? (
                    <Badge tone="apricot">{habitCount}h</Badge>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  {(showFestivals ? getFestivalsForDate(day, festivalFilter) : []).map(
                    (fest) => (
                      <div
                        key={`${fest.date}-${fest.name}`}
                        className="rounded-[8px] border border-apricot/40 bg-apricot-soft/70 px-2 py-1.5 text-xs font-semibold text-ink"
                      >
                        <span className="block truncate">{fest.name}</span>
                        <span className="text-[10px] font-medium text-muted">
                          {FESTIVAL_TRADITION_LABELS[fest.tradition]}
                        </span>
                      </div>
                    ),
                  )}
                  {dayEvents.map((item) => (
                    <button
                      key={item.event.id}
                      type="button"
                      onClick={() => openEditDialog(item.event)}
                      className="rounded-[8px] bg-mist-soft px-2 py-1.5 text-left text-xs font-medium text-ink hover:opacity-85 cursor-pointer"
                    >
                      <span className="block truncate">{item.event.title}</span>
                      <span className="tabular-nums text-[10px] text-muted">
                        {item.timeLabel}
                      </span>
                    </button>
                  ))}
                  {dayTodos.map((todo) => (
                    <Link
                      key={todo.id}
                      href={`/tasks/${todo.id}/edit`}
                      className={cn(
                        "rounded-[8px] bg-sage-soft px-2 py-1.5 text-xs font-medium text-ink hover:opacity-85",
                        todo.status === "done" && "line-through opacity-60",
                      )}
                    >
                      <span className="block truncate">{todo.title}</span>
                    </Link>
                  ))}
                  {dayEvents.length === 0 && dayTodos.length === 0 ? (
                    <span className="text-xs text-muted">Clear day</span>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}

      {/* DAY VIEW */}
      {view === "day" ? renderDayItems(anchorDate) : null}

      {/* AGENDA VIEW */}
      {view === "agenda" ? (
        <div className="flex flex-col gap-4">
          {data.events.length === 0 && data.todos.length === 0 ? (
            <EmptyState
              title="No upcoming items"
              description="Your next 30 days are open. Add an event or task anytime."
            />
          ) : (
            <div className="divide-y divide-divider rounded-[var(--radius-card)] border border-divider bg-surface">
              {data.events.map((item) => (
                <button
                  key={item.event.id}
                  type="button"
                  onClick={() => openEditDialog(item.event)}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-raised cursor-pointer"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium text-ink">
                      {item.event.title}
                    </span>
                    <span className="tabular-nums text-xs text-muted">
                      {formatDateByPattern(item.localDate, dateFormat)} · {item.timeLabel}
                    </span>
                  </div>
                  <PriorityIndicator level={item.event.priority} />
                </button>
              ))}
              {data.todos.map((todo) => (
                <Link
                  key={todo.id}
                  href={`/tasks/${todo.id}/edit`}
                  className="flex min-h-[56px] items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised"
                >
                  <div className="flex min-w-0 flex-col">
                    <span
                      className={cn(
                        "truncate text-sm font-medium text-ink",
                        todo.status === "done" && "line-through text-muted",
                      )}
                    >
                      {todo.title}
                    </span>
                    <span className="tabular-nums text-xs text-muted">
                      Task · {formatDateByPattern(todo.due_date, dateFormat)}
                    </span>
                  </div>
                  <PriorityIndicator level={todo.priority} />
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <EventFormDialog
        key={dialogKey}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSaved={(message) => {
          show({ message, tone: "success" });
          router.refresh();
        }}
        onDelete={(event) => void handleDeleteEvent(event)}
        defaultDate={selectedDate}
        defaultTimeZone={timeZone}
        defaultPriority={defaultPriority}
        editingEvent={editingEvent}
      />

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
