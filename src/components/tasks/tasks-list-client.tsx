"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  deleteTaskAction,
  moveTaskToTodayAction,
  restoreTaskAction,
  setTaskStatusAction,
} from "@/lib/data/task-actions";
import { formatDateByPattern, isOverdue } from "@/lib/dates";
import { cn } from "@/lib/utils/cn";
import { TODO_STATUS_LABELS, sortTodos } from "@/lib/validations/task";
import type { CalendarDate, SupportedDateFormat } from "@/types/date";
import type { Todo } from "@/types/task";

export interface TasksListClientProps {
  initialTodos: Todo[];
  today: CalendarDate;
  dateFormat: SupportedDateFormat;
  error: string | null;
  justSaved: boolean;
}

export function TasksListClient({
  initialTodos,
  today,
  dateFormat,
  error,
  justSaved,
}: TasksListClientProps) {
  const { toasts, show, dismiss } = useToast();
  const [activeTab, setActiveTab] = useState("open");
  const [todos, setTodos] = useState<Todo[]>(initialTodos);
  const [prevInitial, setPrevInitial] = useState<Todo[]>(initialTodos);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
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

  const sorted = sortTodos(todos, today);
  const openTodos = sorted.filter(
    (t) => t.status !== "done" && t.status !== "cancelled",
  );
  const doneTodos = sorted.filter(
    (t) => t.status === "done" || t.status === "cancelled",
  );

  const runMutation = async (todoId: string, fn: () => Promise<void>) => {
    if (pendingIds.has(todoId)) return;
    setActionError(null);
    setPendingIds((prev) => new Set(prev).add(todoId));
    try {
      await fn();
    } catch {
      setActionError("No connection right now. Please try again.");
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(todoId);
        return next;
      });
    }
  };

  const handleToggleDone = async (todo: Todo) => {
    const nextStatus = todo.status === "done" ? "not_started" : "done";
    const previous = todo;
    setTodos((prev) =>
      prev.map((row) => (row.id === todo.id ? { ...row, status: nextStatus } : row)),
    );

    await runMutation(todo.id, async () => {
      const result = await setTaskStatusAction(todo.id, nextStatus);
      if (!result.ok) {
        setTodos((prev) => prev.map((row) => (row.id === todo.id ? previous : row)));
        setActionError(result.error);
        return;
      }
      setTodos((prev) =>
        prev.map((row) => (row.id === todo.id ? result.todo : row)),
      );
    });
  };

  const handleMoveToToday = async (todo: Todo) => {
    await runMutation(todo.id, async () => {
      const result = await moveTaskToTodayAction(todo.id);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      setTodos((prev) =>
        prev.map((row) => (row.id === todo.id ? result.todo : row)),
      );
      show({ message: `Moved "${todo.title}" to today.`, tone: "success" });
    });
  };

  const handleDelete = async (todo: Todo) => {
    await runMutation(todo.id, async () => {
      const result = await deleteTaskAction(todo.id);
      if (!result.ok) {
        setActionError(result.error);
        return;
      }
      setTodos((prev) => prev.filter((row) => row.id !== todo.id));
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
    });
  };

  const renderList = (rows: Todo[], emptyTitle: string, emptyDescription: string) => {
    if (rows.length === 0) {
      return (
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          action={
            <Link
              href="/tasks/new"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
            >
              Add task
            </Link>
          }
        />
      );
    }

    return (
      <div className="divide-y divide-divider rounded-[var(--radius-card)] border border-divider bg-surface">
        {rows.map((todo) => {
          const isDone = todo.status === "done";
          const isCancelled = todo.status === "cancelled";
          const overdue =
            !isDone && !isCancelled && isOverdue(todo.due_date, today);
          const isPending = pendingIds.has(todo.id);

          return (
            <div
              key={todo.id}
              className={cn(
                "flex flex-col gap-2 px-4 py-3 transition-opacity duration-[var(--duration-quick)] tablet:flex-row tablet:items-center tablet:justify-between",
                (isDone || isCancelled) && "opacity-75",
              )}
            >
              <div className="flex min-w-0 items-start gap-3 tablet:items-center">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isDone}
                  aria-label={
                    isDone
                      ? `Reopen ${todo.title}`
                      : `Mark ${todo.title} as done`
                  }
                  disabled={isPending}
                  onClick={() => void handleToggleDone(todo)}
                  className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 items-center justify-center rounded-full border-2 transition-[background-color,border-color] duration-[var(--duration-quick)]",
                      isDone
                        ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                        : "border-sage/70 bg-surface",
                    )}
                  >
                    {isPending ? (
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                      />
                    ) : isDone ? (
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

                <div className="flex min-w-0 flex-col gap-1">
                  <span
                    className={cn(
                      "text-sm font-medium text-ink",
                      (isDone || isCancelled) && "line-through text-muted",
                    )}
                  >
                    {todo.title}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <PriorityIndicator level={todo.priority} showBackground={false} />
                    <span
                      className={cn(
                        "tabular-nums text-xs",
                        overdue ? "font-semibold text-danger" : "text-muted",
                      )}
                    >
                      {overdue ? "Overdue · " : ""}
                      {formatDateByPattern(todo.due_date, dateFormat)}
                      {todo.start_time ? ` · ${todo.start_time.slice(0, 5)}` : ""}
                    </span>
                    {todo.category ? <Badge tone="mist">{todo.category}</Badge> : null}
                    {todo.status !== "not_started" && todo.status !== "done" ? (
                      <Badge tone={todo.status === "cancelled" ? "neutral" : "sage"}>
                        {TODO_STATUS_LABELS[todo.status]}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1 pl-[56px] tablet:pl-0">
                {overdue ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isPending}
                    onClick={() => void handleMoveToToday(todo)}
                  >
                    Move to today
                  </Button>
                ) : null}
                <Link
                  href={`/tasks/${todo.id}/edit`}
                  className="inline-flex min-h-[44px] items-center rounded-[var(--radius-input)] px-3 text-sm font-medium text-sage-deep hover:bg-sage-soft"
                >
                  Edit
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isPending}
                  onClick={() => void handleDelete(todo)}
                  className="text-danger hover:bg-danger-bg"
                >
                  Delete
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {error || actionError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {error ?? actionError}
        </div>
      ) : null}

      <Tabs
        ariaLabel="Task views"
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: "open", label: `Open (${openTodos.length})` },
          { id: "done", label: `Completed (${doneTodos.length})` },
          { id: "all", label: `All (${sorted.length})` },
        ]}
      />

      <TabPanel id="open" activeId={activeTab}>
        {renderList(
          openTodos,
          "No open tasks",
          "Add a task when something needs a clear date and priority.",
        )}
      </TabPanel>

      <TabPanel id="done" activeId={activeTab}>
        {renderList(
          doneTodos,
          "No completed tasks yet",
          "Tick off a task to keep track of what you finished.",
        )}
      </TabPanel>

      <TabPanel id="all" activeId={activeTab}>
        {renderList(
          sorted,
          "Add your first task",
          "Capture anything with a date, optional time, and priority.",
        )}
      </TabPanel>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
