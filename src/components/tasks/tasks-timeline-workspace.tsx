"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { PRIORITY_META, type PriorityLevel } from "@/config/tokens";
import {
  computeTimelineLayouts,
  DEFAULT_BLOCK_DURATION_MIN,
  formatHourLabel,
  getCurrentMinutesInTimeZone,
  HOUR_HEIGHT_PX,
  MAX_DAY_MINUTES,
  minutesToTimeString,
  parseTimeToMinutes,
  clampDurationMinutes,
  yOffsetToSnappedMinutes,
} from "@/lib/tasks/timeline";
import { cn } from "@/lib/utils/cn";
import { formatDateByPattern } from "@/lib/dates";
import { sortTodos } from "@/lib/validations/task";
import type { CalendarDate, SupportedDateFormat } from "@/types/date";
import type { Todo } from "@/types/task";

export interface TasksTimelineWorkspaceProps {
  todos: Todo[];
  today: CalendarDate;
  selectedDate: CalendarDate;
  timeZone: string;
  dateFormat: SupportedDateFormat;
  defaultPriority: PriorityLevel;
  onToggleDone: (todo: Todo) => Promise<void>;
  onSchedule: (
    todo: Todo,
    patch: {
      due_date?: CalendarDate;
      start_time?: string | null;
      duration_minutes?: number | null;
    },
    options?: { toastLabel?: string; offerUndo?: boolean },
  ) => Promise<void>;
  onQuickCreate: (title: string, dueDate: CalendarDate) => Promise<boolean>;
  onMoveToToday: (todo: Todo) => Promise<void>;
  onDelete: (todo: Todo) => Promise<void>;
}

interface TaskTimeSheetProps {
  todo: Todo | null;
  onClose: () => void;
  onSave: (
    todo: Todo,
    patch: {
      due_date: CalendarDate;
      start_time: string | null;
      duration_minutes: number | null;
    },
  ) => Promise<void>;
  onToggleDone: (todo: Todo) => Promise<void>;
  onUnschedule: (todo: Todo) => Promise<void>;
  onDelete: (todo: Todo) => Promise<void>;
}

function TaskTimeSheet({
  todo,
  onClose,
  onSave,
  onToggleDone,
  onUnschedule,
  onDelete,
}: TaskTimeSheetProps) {
  const [prevId, setPrevId] = useState<string | null>(todo?.id ?? null);
  const [dueDate, setDueDate] = useState<string>(todo?.due_date ?? "");
  const [startTime, setStartTime] = useState<string>(
    todo?.start_time ? todo.start_time.slice(0, 5) : "",
  );
  const [duration, setDuration] = useState<string>(
    todo?.duration_minutes ? String(todo.duration_minutes) : "60",
  );
  const [saving, setSaving] = useState(false);

  if ((todo?.id ?? null) !== prevId) {
    setPrevId(todo?.id ?? null);
    setDueDate(todo?.due_date ?? "");
    setStartTime(todo?.start_time ? todo.start_time.slice(0, 5) : "");
    setDuration(todo?.duration_minutes ? String(todo.duration_minutes) : "60");
  }

  if (!todo) return null;
  const isDone = todo.status === "done";

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving || !dueDate) return;
    setSaving(true);
    try {
      const parsedDur = startTime.trim()
        ? Math.max(15, Math.min(1440, Math.round(Number(duration) || 60)))
        : duration.trim()
          ? Math.max(1, Math.min(1440, Math.round(Number(duration) || 60)))
          : null;
      await onSave(todo, {
        due_date: dueDate as CalendarDate,
        start_time: startTime.trim() ? `${startTime.trim().slice(0, 5)}:00` : null,
        duration_minutes: parsedDur,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={Boolean(todo)}
      onClose={() => {
        if (!saving) onClose();
      }}
      variant="dialog"
      title={todo.title}
      description="Adjust date, start time, or duration."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityIndicator level={todo.priority} />
          {todo.category ? (
            <span className="rounded-full bg-divider/45 px-2.5 py-1 text-xs font-medium text-muted">
              {todo.category}
            </span>
          ) : null}
        </div>

        <Input
          id="sheet-due-date"
          type="date"
          label="Due date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          disabled={saving}
          required
        />

        <div className="grid grid-cols-2 gap-3">
          <Input
            id="sheet-start-time"
            type="time"
            label="Start time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            disabled={saving}
          />
          <Input
            id="sheet-duration"
            type="number"
            min={15}
            max={1440}
            step={15}
            label="Duration (min)"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            disabled={saving}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider/70 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => {
                void onToggleDone(todo).then(onClose);
              }}
            >
              {isDone ? "Reopen" : "Mark done"}
            </Button>
            {todo.start_time ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  void onUnschedule(todo).then(onClose);
                }}
              >
                Unschedule
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => {
                void onDelete(todo).then(onClose);
              }}
              className="text-danger hover:bg-danger-bg"
            >
              Delete
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/tasks/${todo.id}/edit`}
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-xs font-medium text-muted hover:text-ink"
            >
              Full edit
            </Link>
            <Button type="submit" size="sm" loading={saving}>
              Save
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function TasksTimelineWorkspace({
  todos,
  today,
  selectedDate,
  timeZone,
  dateFormat,
  defaultPriority,
  onToggleDone,
  onSchedule,
  onQuickCreate,
  onMoveToToday,
  onDelete,
}: TasksTimelineWorkspaceProps) {
  const { openQuickAdd } = useQuickAdd();
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const didAutoScrollRef = useRef<string | null>(null);

  const [inlineTitle, setInlineTitle] = useState("");
  const [inlineCreating, setInlineCreating] = useState(false);
  const [overdueExpanded, setOverdueExpanded] = useState(true);
  const [selectedTodo, setSelectedTodo] = useState<Todo | null>(null);

  // Drag & resize visual states
  const [draggingTodoId, setDraggingTodoId] = useState<string | null>(null);
  const [hoverMinutes, setHoverMinutes] = useState<number | null>(null);
  const [overInbox, setOverInbox] = useState(false);
  const [resizingState, setResizingState] = useState<{
    todoId: string;
    durationMinutes: number;
  } | null>(null);
  const resizingRef = useRef<{
    todo: Todo;
    startY: number;
    initialDuration: number;
    startMinutes: number;
    latestDuration: number;
  } | null>(null);

  // Live current time indicator (updates every 60s)
  const [nowMinutes, setNowMinutes] = useState(() =>
    getCurrentMinutesInTimeZone(timeZone),
  );
  useEffect(() => {
    const id = setInterval(() => {
      setNowMinutes(getCurrentMinutesInTimeZone(timeZone));
    }, 60_000);
    return () => clearInterval(id);
  }, [timeZone]);

  // Smooth auto-scroll on initial load / date switch so users land at current hour or 08:00.
  useEffect(() => {
    if (didAutoScrollRef.current === selectedDate) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    didAutoScrollRef.current = selectedDate;
    const targetHour =
      selectedDate === today
        ? Math.max(0, Math.floor(getCurrentMinutesInTimeZone(timeZone) / 60) - 1)
        : 7;
    scroller.scrollTo({
      top: targetHour * HOUR_HEIGHT_PX,
      behavior: "smooth",
    });
  }, [selectedDate, today, timeZone]);

  const sortedDayTodos = useMemo(
    () =>
      sortTodos(
        todos.filter(
          (t) => t.due_date === selectedDate && t.status !== "cancelled",
        ),
        today,
      ),
    [todos, selectedDate, today],
  );

  const unscheduledDayTodos = useMemo(
    () => sortedDayTodos.filter((t) => !t.start_time),
    [sortedDayTodos],
  );

  const scheduledDayTodos = useMemo(
    () => sortedDayTodos.filter((t) => Boolean(t.start_time)),
    [sortedDayTodos],
  );

  const overdueTodos = useMemo(
    () =>
      sortTodos(
        todos.filter(
          (t) =>
            t.due_date < today &&
            t.due_date !== selectedDate &&
            t.status !== "done" &&
            t.status !== "cancelled",
        ),
        today,
      ),
    [todos, today, selectedDate],
  );

  const layouts = useMemo(
    () => computeTimelineLayouts(scheduledDayTodos),
    [scheduledDayTodos],
  );

  const handleInlineSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = inlineTitle.trim();
    if (!title || inlineCreating) return;
    setInlineCreating(true);
    try {
      const ok = await onQuickCreate(title, selectedDate);
      if (ok) setInlineTitle("");
    } finally {
      setInlineCreating(false);
    }
  };

  // Drag handlers
  const handleDragStart = (e: DragEvent<HTMLElement>, todo: Todo) => {
    e.dataTransfer.setData("text/plain", todo.id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingTodoId(todo.id);
  };

  const handleDragEnd = () => {
    setDraggingTodoId(null);
    setHoverMinutes(null);
    setOverInbox(false);
  };

  const getMinutesFromDragEvent = (e: DragEvent<HTMLDivElement>): number => {
    const grid = gridRef.current;
    if (!grid) return 9 * 60;
    const rect = grid.getBoundingClientRect();
    const offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    return yOffsetToSnappedMinutes(offsetY, HOUR_HEIGHT_PX, 30);
  };

  const handleTimelineDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setHoverMinutes(getMinutesFromDragEvent(e));
  };

  const handleTimelineDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const todoId = e.dataTransfer.getData("text/plain") || draggingTodoId;
    const dropMinutes = getMinutesFromDragEvent(e);
    setDraggingTodoId(null);
    setHoverMinutes(null);
    if (!todoId) return;

    const target = todos.find((t) => t.id === todoId);
    if (!target) return;

    const nextTime = `${minutesToTimeString(dropMinutes)}:00`;
    const nextDuration =
      target.duration_minutes && target.duration_minutes > 0
        ? target.duration_minutes
        : DEFAULT_BLOCK_DURATION_MIN;

    void onSchedule(
      target,
      {
        due_date: selectedDate,
        start_time: nextTime,
        duration_minutes: nextDuration,
      },
      { toastLabel: `Scheduled "${target.title}" at ${nextTime.slice(0, 5)}.` },
    );
  };

  const handleInboxDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOverInbox(true);
  };

  const handleInboxDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const todoId = e.dataTransfer.getData("text/plain") || draggingTodoId;
    setDraggingTodoId(null);
    setHoverMinutes(null);
    setOverInbox(false);
    if (!todoId) return;

    const target = todos.find((t) => t.id === todoId);
    if (!target || !target.start_time) return;

    void onSchedule(
      target,
      { start_time: null },
      { toastLabel: `Moved "${target.title}" to unscheduled.`, offerUndo: true },
    );
  };

  // Bottom-edge resize handlers (pointer events)
  const handleResizePointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    todo: Todo,
    startMinutes: number,
    initialDuration: number,
  ) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizingRef.current = {
      todo,
      startY: e.clientY,
      initialDuration,
      startMinutes,
      latestDuration: initialDuration,
    };
    setResizingState({ todoId: todo.id, durationMinutes: initialDuration });
  };

  const handleResizePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const active = resizingRef.current;
    if (!active) return;
    e.stopPropagation();
    const deltaY = e.clientY - active.startY;
    const deltaMinutes = (deltaY / HOUR_HEIGHT_PX) * 60;
    const nextDuration = clampDurationMinutes(
      active.initialDuration + deltaMinutes,
      active.startMinutes,
      15,
    );
    active.latestDuration = nextDuration;
    setResizingState({ todoId: active.todo.id, durationMinutes: nextDuration });
  };

  const handleResizePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const active = resizingRef.current;
    if (!active) return;
    e.stopPropagation();
    resizingRef.current = null;
    setResizingState(null);
    if (active.latestDuration !== active.initialDuration) {
      void onSchedule(
        active.todo,
        { duration_minutes: active.latestDuration },
        { toastLabel: `Updated duration to ${active.latestDuration} min.` },
      );
    }
  };

  const handleEmptySlotClick = (hour: number, halfOffset: 0 | 30) => {
    const startTime = minutesToTimeString(hour * 60 + halfOffset);
    openQuickAdd("task", {
      dueDate: selectedDate,
      startTime,
      durationMinutes: DEFAULT_BLOCK_DURATION_MIN,
    });
  };

  const totalTimelineHeight = HOURS.length * HOUR_HEIGHT_PX;
  const nowTopPx = (nowMinutes / 60) * HOUR_HEIGHT_PX;
  const activeDragTodo = draggingTodoId
    ? todos.find((t) => t.id === draggingTodoId) ?? null
    : null;
  const ghostDuration =
    activeDragTodo?.duration_minutes && activeDragTodo.duration_minutes > 0
      ? activeDragTodo.duration_minutes
      : DEFAULT_BLOCK_DURATION_MIN;

  return (
    <div className="grid gap-5 laptop:grid-cols-3">
      {/* LEFT PANEL: Unscheduled / Inbox Queue */}
      <aside
        aria-label="Unscheduled tasks"
        onDragOver={handleInboxDragOver}
        onDragLeave={() => setOverInbox(false)}
        onDrop={handleInboxDrop}
        className={cn(
          "flex flex-col gap-4 rounded-[24px] border bg-[var(--glass-bg-strong)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl transition-colors",
          overInbox ? "border-sage bg-sage-soft/40" : "border-[var(--glass-border)]",
          "laptop:max-h-[78svh] laptop:overflow-y-auto",
        )}
      >
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <h2 className="whitespace-nowrap font-heading text-xl font-medium text-ink">
              Unscheduled
            </h2>
            <span className="shrink-0 tabular-nums rounded-full bg-divider/50 px-2.5 py-0.5 text-xs font-semibold text-muted">
              {unscheduledDayTodos.length}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            Drag any task onto the timeline, or drop back here to unschedule.
          </p>
        </div>

        {/* Inline Quick Add inside the Inbox panel */}
        <form onSubmit={handleInlineSubmit} className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Quick add unscheduled task"
            placeholder="+ Quick add task"
            value={inlineTitle}
            onChange={(e) => setInlineTitle(e.target.value)}
            disabled={inlineCreating}
            className="min-h-[44px] flex-1 rounded-xl border border-transparent bg-bg px-3.5 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15"
          />
          <Button
            type="submit"
            size="sm"
            loading={inlineCreating}
            disabled={!inlineTitle.trim()}
          >
            Add
          </Button>
        </form>

        {/* Unscheduled cards for selected date */}
        {unscheduledDayTodos.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-divider bg-bg/45 px-4 py-5 text-center text-xs text-muted">
            Nothing unscheduled for {formatDateByPattern(selectedDate, dateFormat)}.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {unscheduledDayTodos.map((todo) => {
              const isDone = todo.status === "done";
              return (
                <article
                  key={todo.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, todo)}
                  onDragEnd={handleDragEnd}
                  className={cn(
                    "group flex items-start gap-2 rounded-2xl border border-divider/80 bg-surface px-3 py-2.5 shadow-[var(--shadow-1)] transition hover:border-sage/50 cursor-grab active:cursor-grabbing",
                    draggingTodoId === todo.id && "opacity-45",
                    isDone && "opacity-65",
                  )}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isDone}
                    aria-label={
                      isDone ? `Reopen ${todo.title}` : `Mark ${todo.title} done`
                    }
                    onClick={() => void onToggleDone(todo)}
                    className="flex h-[44px] w-[36px] shrink-0 items-center justify-center rounded-full cursor-pointer"
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded-full border-2 transition",
                        isDone
                          ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                          : "border-sage/70 bg-surface",
                      )}
                    >
                      {isDone ? (
                        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                          <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                        </svg>
                      ) : null}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedTodo(todo)}
                    className="flex min-w-0 flex-1 flex-col gap-1.5 py-1 text-left cursor-pointer"
                  >
                    <span
                      className={cn(
                        "font-heading text-[15px] font-medium leading-snug text-ink",
                        isDone && "line-through text-muted",
                      )}
                    >
                      {todo.title}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PriorityIndicator level={todo.priority} />
                      {todo.duration_minutes ? (
                        <span className="tabular-nums rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium text-muted">
                          {todo.duration_minutes}m
                        </span>
                      ) : null}
                    </div>
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {/* Collapsible Overdue Section */}
        {overdueTodos.length > 0 ? (
          <div className="mt-1 border-t border-divider/70 pt-3">
            <button
              type="button"
              onClick={() => setOverdueExpanded((v) => !v)}
              aria-expanded={overdueExpanded}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-1 text-left text-xs font-semibold text-danger hover:bg-danger-bg/50 cursor-pointer"
            >
              <span>Overdue ({overdueTodos.length})</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={cn(
                  "h-4 w-4 transition-transform",
                  overdueExpanded && "rotate-180",
                )}
              >
                <path d="M6 8l4 4 4-4" />
              </svg>
            </button>

            {overdueExpanded ? (
              <div className="mt-2 flex flex-col gap-2">
                {overdueTodos.map((todo) => (
                  <article
                    key={todo.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, todo)}
                    onDragEnd={handleDragEnd}
                    className="flex flex-col gap-2 rounded-2xl border border-danger/25 bg-danger-bg/35 p-3 cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedTodo(todo)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="font-heading text-sm font-medium text-ink">
                          {todo.title}
                        </p>
                        <p className="tabular-nums text-[11px] text-danger">
                          Due {formatDateByPattern(todo.due_date, dateFormat)}
                        </p>
                      </button>
                      <PriorityIndicator level={todo.priority} showBackground={false} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {todo.duration_minutes ? (
                        <span className="tabular-nums text-[11px] text-muted">
                          {todo.duration_minutes}m
                        </span>
                      ) : (
                        <span />
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void onMoveToToday(todo)}
                      >
                        Move to today
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </aside>

      {/* RIGHT PANEL: Interactive 24-Hour Timeline */}
      <section
        aria-label="24-hour day timeline"
        className="flex flex-col overflow-hidden rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-2"
      >
        <div className="flex flex-col border-b border-divider/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="whitespace-nowrap font-heading text-lg font-medium text-ink">
              Day timeline
            </h2>
            <span className="shrink-0 whitespace-nowrap tabular-nums rounded-full bg-divider/45 px-3 py-1 text-xs font-medium text-muted">
              {scheduledDayTodos.length} scheduled
            </span>
          </div>
          <p className="mt-1 text-xs text-muted sm:mt-0 sm:text-[11px]">
            Click any slot to add · Drag edge to resize
          </p>
        </div>

        <div
          ref={scrollRef}
          className="relative max-h-[72svh] overflow-y-auto overflow-x-hidden overscroll-contain px-2 py-3 tablet:px-4"
        >
          <div
            className="relative flex w-full"
            style={{ height: `${totalTimelineHeight}px` }}
          >
            {/* Hour label gutter */}
            <div className="relative w-12 shrink-0 select-none pr-2 tablet:w-14" aria-hidden="true">
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className="absolute right-2 text-[11px] font-medium tabular-nums text-muted"
                  style={{
                    top: `${hour * HOUR_HEIGHT_PX - 7}px`,
                  }}
                >
                  {formatHourLabel(hour)}
                </div>
              ))}
            </div>

            {/* Droppable 24-hour grid track */}
            <div
              ref={gridRef}
              onDragOver={handleTimelineDragOver}
              onDragLeave={() => setHoverMinutes(null)}
              onDrop={handleTimelineDrop}
              className="relative min-w-0 flex-1 border-l border-divider/70"
            >
              {/* Hourly + half-hour clickable slots */}
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className="absolute inset-x-0 border-t border-divider/75"
                  style={{
                    top: `${hour * HOUR_HEIGHT_PX}px`,
                    height: `${HOUR_HEIGHT_PX}px`,
                  }}
                >
                  <button
                    type="button"
                    aria-label={`Add task at ${formatHourLabel(hour)}`}
                    onClick={() => handleEmptySlotClick(hour, 0)}
                    className="block h-1/2 w-full cursor-pointer transition-colors hover:bg-sage-soft/35"
                  />
                  <button
                    type="button"
                    aria-label={`Add task at ${String(hour).padStart(2, "0")}:30`}
                    onClick={() => handleEmptySlotClick(hour, 30)}
                    className="block h-1/2 w-full cursor-pointer border-t border-dashed border-divider/50 transition-colors hover:bg-sage-soft/35"
                  />
                </div>
              ))}

              {/* Drop snap ghost preview */}
              {hoverMinutes !== null && draggingTodoId ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1.5 z-10 rounded-xl border-2 border-dashed border-sage bg-sage-soft/60 px-3 py-1"
                  style={{
                    top: `${(hoverMinutes / 60) * HOUR_HEIGHT_PX}px`,
                    height: `${Math.max(
                      24,
                      (Math.min(MAX_DAY_MINUTES - hoverMinutes, ghostDuration) / 60) *
                        HOUR_HEIGHT_PX,
                    )}px`,
                  }}
                >
                  <span className="tabular-nums text-[11px] font-semibold text-sage-deep">
                    {minutesToTimeString(hoverMinutes)}
                  </span>
                </div>
              ) : null}

              {/* Live current-time indicator (today only) */}
              {selectedDate === today ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                  style={{ top: `${nowTopPx}px` }}
                >
                  <span className="-ml-1.5 h-3 w-3 rounded-full bg-apricot shadow-sm ring-2 ring-surface" />
                  <div className="h-[2px] flex-1 bg-apricot" />
                </div>
              ) : null}

              {/* Scheduled Task Blocks */}
              {layouts.map((layout) => {
                const { todo, startMinutes, lane, totalLanes } = layout;
                const activeDuration =
                  resizingState?.todoId === todo.id
                    ? resizingState.durationMinutes
                    : layout.durationMinutes;
                const topPx = (startMinutes / 60) * HOUR_HEIGHT_PX;
                const heightPx = Math.max(
                  34,
                  (activeDuration / 60) * HOUR_HEIGHT_PX,
                );
                const widthPct = 100 / totalLanes;
                const leftPct = lane * widthPct;
                const meta = PRIORITY_META[todo.priority] ?? PRIORITY_META[defaultPriority];
                const isDone = todo.status === "done";
                const isCompact = heightPx < 54;

                return (
                  <div
                    key={todo.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, todo)}
                    onDragEnd={handleDragEnd}
                    className={cn(
                      "group absolute z-10 flex flex-col overflow-hidden rounded-xl border border-l-[4px] border-divider/60 shadow-[var(--shadow-1)] backdrop-blur-sm transition-opacity cursor-grab active:cursor-grabbing",
                      draggingTodoId === todo.id && "opacity-40",
                      isDone && "opacity-65",
                    )}
                    style={{
                      top: `${topPx + 1}px`,
                      height: `${heightPx - 2}px`,
                      left: `calc(${leftPct}% + 4px)`,
                      width: `calc(${widthPct}% - 8px)`,
                      backgroundColor: meta.bgVar,
                      borderLeftColor: meta.colorVar,
                    }}
                  >
                    <div
                      className={cn(
                        "flex min-h-0 flex-1 gap-1.5 px-2.5",
                        isCompact ? "items-center py-0.5" : "items-start py-1.5",
                      )}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        aria-label={
                          isDone ? `Reopen ${todo.title}` : `Mark ${todo.title} done`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          void onToggleDone(todo);
                        }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full cursor-pointer"
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 items-center justify-center rounded-full border-2",
                            isDone
                              ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                              : "border-current bg-surface/80",
                          )}
                          style={!isDone ? { color: meta.colorVar } : undefined}
                        >
                          {isDone ? (
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="h-2.5 w-2.5">
                              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                            </svg>
                          ) : null}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTodo(todo);
                        }}
                        className={cn(
                          "flex min-w-0 flex-1 text-left cursor-pointer",
                          isCompact
                            ? "items-center justify-between gap-2"
                            : "flex-col gap-0.5",
                        )}
                      >
                        <span
                          className={cn(
                            "truncate text-xs font-semibold leading-tight text-ink tablet:text-[13px]",
                            isDone && "line-through text-muted",
                          )}
                        >
                          {todo.title}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="tabular-nums text-[11px] font-medium text-muted">
                            {minutesToTimeString(startMinutes)} · {activeDuration}m
                          </span>
                          {!isCompact ? (
                            <PriorityIndicator
                              level={todo.priority}
                              showBackground={false}
                              className="text-[11px]"
                            />
                          ) : null}
                        </div>
                      </button>
                    </div>

                    {/* Bottom-edge resize handle */}
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label={`Resize duration for ${todo.title}`}
                      onPointerDown={(e) =>
                        handleResizePointerDown(
                          e,
                          todo,
                          parseTimeToMinutes(todo.start_time) ?? startMinutes,
                          activeDuration,
                        )
                      }
                      onPointerMove={handleResizePointerMove}
                      onPointerUp={handleResizePointerUp}
                      className="flex h-2.5 w-full shrink-0 cursor-ns-resize items-center justify-center touch-none hover:bg-ink/10"
                    >
                      <span className="h-0.5 w-8 rounded-full bg-ink/25 group-hover:bg-ink/50" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <TaskTimeSheet
        todo={selectedTodo}
        onClose={() => setSelectedTodo(null)}
        onSave={(todo, patch) =>
          onSchedule(todo, patch, {
            toastLabel: patch.start_time
              ? `Saved "${todo.title}" at ${patch.start_time.slice(0, 5)}.`
              : `Moved "${todo.title}" to unscheduled.`,
          })
        }
        onToggleDone={onToggleDone}
        onUnschedule={(todo) =>
          onSchedule(
            todo,
            { start_time: null },
            { toastLabel: `Moved "${todo.title}" to unscheduled.`, offerUndo: true },
          )
        }
        onDelete={onDelete}
      />
    </div>
  );
}
