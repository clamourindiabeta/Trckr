"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import type { PriorityLevel } from "@/config/tokens";
import {
  createTaskAction,
  deleteTaskAction,
  moveTaskToTodayAction,
  restoreTaskAction,
  scheduleTaskAction,
  setTaskStatusAction,
} from "@/lib/data/task-actions";
import { addDays } from "@/lib/dates";
import { formatDaySwitcherLabel } from "@/lib/tasks/timeline";
import { cn } from "@/lib/utils/cn";
import type { CalendarDate, SupportedDateFormat } from "@/types/date";
import type { Todo } from "@/types/task";
import { TasksListClient } from "./tasks-list-client";
import { TasksTimelineWorkspace } from "./tasks-timeline-workspace";

export interface TasksPageClientProps {
  initialTodos: Todo[];
  today: CalendarDate;
  selectedDate: CalendarDate;
  timeZone: string;
  dateFormat: SupportedDateFormat;
  defaultPriority: PriorityLevel;
  error: string | null;
  justSaved: boolean;
}

export function TasksPageClient({
  initialTodos,
  today,
  selectedDate,
  timeZone,
  dateFormat,
  defaultPriority,
  error,
  justSaved,
}: TasksPageClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();

  const [viewMode, setViewMode] = useState<"timeline" | "list">("timeline");
  const [todos, setTodos] = useState<Todo[]>(initialTodos);
  const [prevInitial, setPrevInitial] = useState<Todo[]>(initialTodos);
  const [actionError, setActionError] = useState<string | null>(null);
  const savedToastRef = useRef(false);

  useEffect(() => {
    if (justSaved && !savedToastRef.current) {
      savedToastRef.current = true;
      show({ message: "Task saved", tone: "success", durationMs: 3200 });
    }
  }, [justSaved, show]);

  if (initialTodos !== prevInitial) {
    setPrevInitial(initialTodos);
    setTodos(initialTodos);
  }

  const navigateDate = (nextDate: CalendarDate | null) => {
    if (!nextDate) return;
    router.push(`/tasks?date=${nextDate}`);
  };

  const handleToggleDone = async (todo: Todo) => {
    const nextStatus = todo.status === "done" ? "not_started" : "done";
    const previous = todo;
    setActionError(null);
    setTodos((prev) =>
      prev.map((row) => (row.id === todo.id ? { ...row, status: nextStatus } : row)),
    );
    const result = await setTaskStatusAction(todo.id, nextStatus);
    if (!result.ok) {
      setTodos((prev) => prev.map((row) => (row.id === todo.id ? previous : row)));
      show({ message: result.error, tone: "error" });
      return;
    }
    setTodos((prev) =>
      prev.map((row) => (row.id === todo.id ? result.todo : row)),
    );
  };

  const handleSchedule = async (
    todo: Todo,
    patch: {
      due_date?: CalendarDate;
      start_time?: string | null;
      duration_minutes?: number | null;
    },
    options?: { toastLabel?: string; offerUndo?: boolean },
  ) => {
    const previous = todo;
    setActionError(null);
    setTodos((prev) =>
      prev.map((row) =>
        row.id === todo.id
          ? {
              ...row,
              due_date: patch.due_date ?? row.due_date,
              start_time:
                patch.start_time !== undefined ? patch.start_time : row.start_time,
              duration_minutes:
                patch.duration_minutes !== undefined
                  ? patch.duration_minutes
                  : row.duration_minutes,
            }
          : row,
      ),
    );

    const result = await scheduleTaskAction(todo.id, patch);
    if (!result.ok) {
      setTodos((prev) => prev.map((row) => (row.id === todo.id ? previous : row)));
      show({ message: result.error, tone: "error" });
      return;
    }

    setTodos((prev) =>
      prev.map((row) => (row.id === todo.id ? result.todo : row)),
    );

    if (options?.toastLabel) {
      show({
        message: options.toastLabel,
        tone: options.offerUndo ? "neutral" : "success",
        ...(options.offerUndo
          ? {
              actionLabel: "Undo",
              durationMs: 6000,
              onAction: () => {
                void handleSchedule(result.todo, {
                  due_date: previous.due_date,
                  start_time: previous.start_time,
                  duration_minutes: previous.duration_minutes,
                });
              },
            }
          : {}),
      });
    }
  };

  const handleQuickCreate = async (
    title: string,
    dueDate: CalendarDate,
  ): Promise<boolean> => {
    setActionError(null);
    const result = await createTaskAction({
      title,
      notes: "",
      category: "",
      due_date: dueDate,
      start_time: "",
      duration_minutes: "",
      priority: defaultPriority,
      status: "not_started",
    });
    if (!result.ok) {
      show({ message: result.error, tone: "error" });
      return false;
    }
    setTodos((prev) => [...prev, result.todo]);
    show({ message: `Added "${result.todo.title}".`, tone: "success" });
    router.refresh();
    return true;
  };

  const handleMoveToToday = async (todo: Todo) => {
    const previous = todo;
    setTodos((prev) =>
      prev.map((row) => (row.id === todo.id ? { ...row, due_date: today } : row)),
    );
    const result = await moveTaskToTodayAction(todo.id);
    if (!result.ok) {
      setTodos((prev) => prev.map((row) => (row.id === todo.id ? previous : row)));
      show({ message: result.error, tone: "error" });
      return;
    }
    setTodos((prev) =>
      prev.map((row) => (row.id === todo.id ? result.todo : row)),
    );
    show({ message: `Moved "${todo.title}" to today.`, tone: "success" });
  };

  const handleDelete = async (todo: Todo) => {
    const previousList = todos;
    setTodos((prev) => prev.filter((row) => row.id !== todo.id));
    const result = await deleteTaskAction(todo.id);
    if (!result.ok) {
      setTodos(previousList);
      show({ message: result.error, tone: "error" });
      return;
    }
    show({
      message: `Deleted "${todo.title}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreTaskAction(todo.id).then((restored) => {
          if (restored.ok) {
            setTodos((prev) => [...prev, restored.todo]);
          }
        });
      },
    });
  };

  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* Main header: Fraunces h1 + Day Switcher pill + Timeline/List toggle + Add task */}
      <header className="flex flex-col gap-4 tablet:flex-row tablet:items-center tablet:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-4xl">
            Tasks
          </h1>

          {/* Day Switcher pill */}
          <div className="inline-flex min-h-[44px] flex-wrap items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-1.5 py-1 shadow-[var(--shadow-1)] backdrop-blur-xl">
            <IconButton
              aria-label="Previous day"
              variant="ghost"
              onClick={() => navigateDate(addDays(selectedDate, -1))}
              className="rounded-full"
              icon={
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M12.5 5L7.5 10L12.5 15" />
                </svg>
              }
            />
            {selectedDate !== today ? (
              <button
                type="button"
                onClick={() => navigateDate(today)}
                className="min-h-[44px] rounded-full px-3 text-xs font-semibold text-sage-deep hover:bg-sage-soft cursor-pointer"
              >
                Today
              </button>
            ) : null}
            <label className="relative inline-flex min-h-[44px] items-center rounded-full px-3 text-xs font-semibold text-ink tabular-nums hover:bg-divider/35 cursor-pointer">
              <span>{formatDaySwitcherLabel(selectedDate)}</span>
              <input
                type="date"
                aria-label="Pick date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) navigateDate(e.target.value as CalendarDate);
                }}
                className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
              />
            </label>
            <IconButton
              aria-label="Next day"
              variant="ghost"
              onClick={() => navigateDate(addDays(selectedDate, 1))}
              className="rounded-full"
              icon={
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M7.5 5L12.5 10L7.5 15" />
                </svg>
              }
            />
          </div>
        </div>

        <div className="flex w-full flex-nowrap items-center justify-between gap-2 tablet:w-auto tablet:justify-end">
          {/* Timeline | List segmented pill toggle */}
          <div
            role="group"
            aria-label="Tasks view mode"
            className="inline-flex shrink-0 flex-nowrap rounded-full bg-divider/45 p-1"
          >
            {(
              [
                { id: "timeline", label: "Timeline" },
                { id: "list", label: "List" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={viewMode === opt.id}
                onClick={() => setViewMode(opt.id)}
                className={cn(
                  "min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition sm:min-h-[44px] sm:px-4 cursor-pointer",
                  viewMode === opt.id
                    ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Link
            href={`/tasks/new?date=${selectedDate}`}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-btn-primary-bg px-4 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover sm:min-h-[44px] sm:px-5 sm:text-sm"
          >
            Add task
          </Link>
        </div>
      </header>

      {error || actionError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {error ?? actionError}
        </div>
      ) : null}

      {viewMode === "timeline" ? (
        <TasksTimelineWorkspace
          todos={todos}
          today={today}
          selectedDate={selectedDate}
          timeZone={timeZone}
          dateFormat={dateFormat}
          defaultPriority={defaultPriority}
          onToggleDone={handleToggleDone}
          onSchedule={handleSchedule}
          onQuickCreate={handleQuickCreate}
          onMoveToToday={handleMoveToToday}
          onDelete={handleDelete}
        />
      ) : (
        <TasksListClient
          initialTodos={todos}
          today={today}
          dateFormat={dateFormat}
          error={null}
          justSaved={false}
        />
      )}

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
