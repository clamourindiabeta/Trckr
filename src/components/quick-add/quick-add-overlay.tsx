"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { createHabitAction } from "@/lib/data/habit-actions";
import { createTaskAction } from "@/lib/data/task-actions";
import {
  PRIORITY_META,
  PRIORITY_ORDER,
  type PriorityIconKey,
  type PriorityLevel,
} from "@/lib/priority";
import { cn } from "@/lib/utils/cn";
import {
  HABIT_WEEKDAYS,
  validateHabitInput,
  type HabitFieldErrors,
} from "@/lib/validations/habit";
import { isGenuineNetworkError, validateTaskInput, type TodoFieldErrors } from "@/lib/validations/task";
import type { CalendarDate } from "@/types/date";
import type { HabitScheduleType } from "@/types/habit";
import {
  buildQuickHabitInput,
  buildQuickTaskInput,
  type QuickAddMode,
} from "./quick-add-helpers";

export interface QuickAddOverlayProps {
  open: boolean;
  mode: QuickAddMode;
  onModeChange: (mode: QuickAddMode) => void;
  onClose: () => void;
  onOpenBigWin?: () => void;
  onSuccess: (message: string) => void;
  defaultDate: CalendarDate;
  defaultPriority: PriorityLevel;
  prefill?: {
    dueDate?: CalendarDate;
    startTime?: string;
    durationMinutes?: number;
  };
}

const SOFT_FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-transparent bg-bg px-3.5 text-sm text-ink placeholder:text-muted/70 outline-none transition duration-[var(--duration-quick)] focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55";

const ERROR_FIELD_CLASS =
  "border-danger/60 focus:border-danger focus:ring-danger/15";

function PriorityPillIcon({ icon }: { icon: PriorityIconKey }) {
  switch (icon) {
    case "diamond":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
          <path d="M6 1L11 6L6 11L1 6Z" />
        </svg>
      );
    case "triangle":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
          <path d="M6 1.5L11 10H1Z" />
        </svg>
      );
    case "circle":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
          <circle cx="6" cy="6" r="4" />
        </svg>
      );
    case "circle-hollow":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="none">
          <circle cx="6" cy="6" r="3.5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
  }
}

interface PriorityPillGroupProps {
  labelId: string;
  value: PriorityLevel;
  onChange: (level: PriorityLevel) => void;
  disabled?: boolean;
}

function PriorityPillGroup({
  labelId,
  value,
  onChange,
  disabled,
}: PriorityPillGroupProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span id={labelId} className="text-xs font-medium text-muted">
        Priority
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="grid grid-cols-2 gap-1.5 tablet:grid-cols-4"
      >
        {PRIORITY_ORDER.map((level) => {
          const meta = PRIORITY_META[level];
          const selected = value === level;
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(level)}
              style={
                selected
                  ? {
                      color: meta.colorVar,
                      backgroundColor: meta.bgVar,
                      borderColor: meta.colorVar,
                    }
                  : { color: meta.colorVar }
              }
              className={cn(
                "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold outline-none transition duration-[var(--duration-quick)] cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 disabled:cursor-not-allowed disabled:opacity-55",
                selected
                  ? "shadow-[var(--shadow-1)]"
                  : "border-transparent bg-bg hover:bg-divider/40",
              )}
            >
              <PriorityPillIcon icon={meta.icon} />
              <span>{meta.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function QuickAddOverlay({
  open,
  mode,
  onModeChange,
  onClose,
  onOpenBigWin,
  onSuccess,
  defaultDate,
  defaultPriority,
  prefill,
}: QuickAddOverlayProps) {
  const router = useRouter();
  const inFlightRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const taskPriorityLabelId = useId();
  const habitPriorityLabelId = useId();

  // Task state
  const [wasOpen, setWasOpen] = useState(open);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDueDate, setTaskDueDate] = useState<string>(prefill?.dueDate ?? defaultDate);
  const [taskStartTime, setTaskStartTime] = useState<string>(prefill?.startTime ?? "");
  const [taskDuration, setTaskDuration] = useState<string>(
    prefill?.durationMinutes ? String(prefill.durationMinutes) : "",
  );
  const [taskPriority, setTaskPriority] = useState<PriorityLevel>(defaultPriority);
  const [taskErrors, setTaskErrors] = useState<TodoFieldErrors>({});

  // Habit state
  const [habitName, setHabitName] = useState("");
  const [habitSchedule, setHabitSchedule] = useState<HabitScheduleType>("daily");
  const [habitWeekdays, setHabitWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [habitInterval, setHabitInterval] = useState("2");
  const [habitPriority, setHabitPriority] = useState<PriorityLevel>(defaultPriority);
  const [habitErrors, setHabitErrors] = useState<HabitFieldErrors>({});

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [smartInput, setSmartInput] = useState("");
  const [parsingSmart, setParsingSmart] = useState(false);

  const handleSmartParse = async () => {
    const phrase = smartInput.trim();
    if (!phrase || parsingSmart || submitting) return;
    setParsingSmart(true);
    setFormError(null);
    try {
      const res = await fetch("/api/ai/parse-task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: phrase }),
      });
      const json = (await res.json()) as {
        task?: {
          title: string;
          due_date: string;
          start_time: string;
          priority: PriorityLevel;
        };
        error?: string;
      };
      if (!res.ok || !json.task) {
        setFormError(json.error || "Could not parse that task phrase.");
        return;
      }
      setTaskTitle(json.task.title);
      setTaskDueDate(json.task.due_date);
      setTaskStartTime(json.task.start_time || "");
      setTaskPriority(json.task.priority);
      setTaskErrors({});
      setSmartInput("");
    } catch {
      setFormError("Could not reach the task parser right now.");
    } finally {
      setParsingSmart(false);
    }
  };

  // Sync prefill strictly on closed -> open transitions so typing never resets focus/state.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTaskDueDate(prefill?.dueDate ?? defaultDate);
      setTaskStartTime(prefill?.startTime ?? "");
      setTaskDuration(
        prefill?.durationMinutes ? String(prefill.durationMinutes) : "",
      );
      setTaskErrors({});
      setFormError(null);
    }
  }

  const resetForms = () => {
    setTaskTitle("");
    setTaskDueDate(defaultDate);
    setTaskStartTime("");
    setTaskDuration("");
    setTaskPriority(defaultPriority);
    setTaskErrors({});
    setHabitName("");
    setHabitSchedule("daily");
    setHabitWeekdays([1, 2, 3, 4, 5]);
    setHabitInterval("2");
    setHabitPriority(defaultPriority);
    setHabitErrors({});
    setFormError(null);
  };

  const handleClose = () => {
    if (submitting) return;
    setFormError(null);
    onClose();
  };

  useFocusTrap(open, panelRef, handleClose);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const toggleWeekday = (dayValue: number) => {
    setHabitWeekdays((prev) =>
      prev.includes(dayValue)
        ? prev.filter((d) => d !== dayValue)
        : [...prev, dayValue].sort((a, b) => a - b),
    );
    if (habitErrors.weekdays) {
      setHabitErrors((prev) => ({ ...prev, weekdays: undefined }));
    }
  };

  const handleTaskSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current || submitting) return;

    const payload = buildQuickTaskInput({
      title: taskTitle,
      dueDate: taskDueDate,
      priority: taskPriority,
      startTime: taskStartTime,
      durationMinutes: taskDuration,
    });
    const { errors, normalized } = validateTaskInput(payload);
    setTaskErrors(errors);
    setFormError(null);
    if (!normalized) return;

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const result = await createTaskAction(payload);
      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setTaskErrors(result.fieldErrors);
        return;
      }
      resetForms();
      onClose();
      onSuccess(`Added task "${result.todo.title}".`);
      router.refresh();
    } catch (err) {
      console.error("[QuickAdd] Task submit error", err);
      if (isGenuineNetworkError(err)) {
        setFormError("No connection right now. Your text is still here — please try again.");
      } else {
        setFormError(
          err instanceof Error && err.message.trim()
            ? err.message
            : "Could not add this task right now. Please try again.",
        );
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleHabitSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current || submitting) return;

    const payload = buildQuickHabitInput({
      name: habitName,
      startDate: defaultDate,
      scheduleType: habitSchedule,
      weekdays: habitWeekdays,
      intervalDays: habitInterval,
      priority: habitPriority,
    });
    const { errors, normalized } = validateHabitInput(payload);
    setHabitErrors(errors);
    setFormError(null);
    if (!normalized) return;

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const result = await createHabitAction(payload);
      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setHabitErrors(result.fieldErrors);
        return;
      }
      resetForms();
      onClose();
      onSuccess(`Added habit "${result.habit.name}".`);
      router.refresh();
    } catch (err) {
      console.error("[QuickAdd] Task submit error", err);
      if (isGenuineNetworkError(err)) {
        setFormError("No connection right now. Your text is still here — please try again.");
      } else {
        setFormError(
          err instanceof Error && err.message.trim()
            ? err.message
            : "Could not add this task right now. Please try again.",
        );
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 backdrop-blur-sm tablet:items-center tablet:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="max-h-[90dvh] w-full overflow-y-auto rounded-t-[28px] border border-divider/60 bg-surface p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-ink shadow-xl shadow-[var(--shadow-3)] outline-none transition-transform duration-[var(--duration-standard)] ease-[var(--ease-enter)] sm:max-w-lg tablet:rounded-[28px] tablet:p-7"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2
              id={titleId}
              className="font-heading text-[24px] font-medium leading-tight tracking-tight text-ink"
            >
              Quick add
            </h2>
            <p id={descId} className="text-xs leading-relaxed text-muted">
              Add a task or habit in seconds. Press N anytime on laptop.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            disabled={submitting}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-muted outline-none transition duration-[var(--duration-instant)] hover:bg-divider/40 hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path
                d="M5 5L15 15M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-5">
          {/* Pill segmented switcher */}
          <div
            role="tablist"
            aria-label="Quick add item type"
            className="grid grid-cols-2 rounded-full bg-divider/40 p-1"
          >
            {(["task", "habit"] as const).map((item) => {
              const selected = mode === item;
              return (
                <button
                  key={item}
                  id={`quick-add-tab-${item}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`quick-add-panel-${item}`}
                  onClick={() => {
                    setFormError(null);
                    onModeChange(item);
                  }}
                  className={cn(
                    "min-h-[44px] rounded-full text-sm font-semibold outline-none transition duration-[var(--duration-quick)] cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15",
                    selected
                      ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {item === "task" ? "Task" : "Habit"}
                </button>
              );
            })}
          </div>

          {formError ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
            >
              {formError}
            </div>
          ) : null}

          {/* TASK PANEL */}
          {mode === "task" ? (
            <div
              id="quick-add-panel-task"
              role="tabpanel"
              aria-labelledby="quick-add-tab-task"
            >
              <form onSubmit={handleTaskSubmit} noValidate className="flex flex-col gap-4">
                {/* Natural language AI Quick Parse */}
                <div className="flex items-center gap-2 rounded-xl border border-divider/60 bg-bg/75 p-1.5 pl-3">
                  <input
                    type="text"
                    placeholder="Try: Submit lab report tomorrow 5pm high priority"
                    aria-label="Describe task in natural language"
                    value={smartInput}
                    disabled={submitting || parsingSmart}
                    onChange={(e) => setSmartInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && smartInput.trim()) {
                        e.preventDefault();
                        void handleSmartParse();
                      }
                    }}
                    className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-muted/70 outline-none"
                  />
                  <button
                    type="button"
                    disabled={!smartInput.trim() || submitting || parsingSmart}
                    onClick={() => void handleSmartParse()}
                    className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-white transition hover:opacity-92 disabled:opacity-45 cursor-pointer"
                  >
                    {parsingSmart ? (
                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    ) : (
                      "Parse"
                    )}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="quick-task-title" className="text-xs font-medium text-muted">
                    Task title
                  </label>
                  <input
                    id="quick-task-title"
                    type="text"
                    placeholder="Morning walk"
                    value={taskTitle}
                    onChange={(e) => {
                      setTaskTitle(e.target.value);
                      if (taskErrors.title) {
                        setTaskErrors((prev) => ({ ...prev, title: undefined }));
                      }
                    }}
                    aria-invalid={taskErrors.title ? true : undefined}
                    disabled={submitting}
                    required
                    className={cn(SOFT_FIELD_CLASS, taskErrors.title && ERROR_FIELD_CLASS)}
                  />
                  {taskErrors.title ? (
                    <p role="alert" className="text-xs font-medium text-danger">
                      {taskErrors.title}
                    </p>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-3 tablet:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="quick-task-date" className="text-xs font-medium text-muted">
                      Due date
                    </label>
                    <input
                      id="quick-task-date"
                      type="date"
                      value={taskDueDate}
                      onChange={(e) => setTaskDueDate(e.target.value)}
                      aria-invalid={taskErrors.due_date ? true : undefined}
                      disabled={submitting}
                      required
                      className={cn(SOFT_FIELD_CLASS, taskErrors.due_date && ERROR_FIELD_CLASS)}
                    />
                    {taskErrors.due_date ? (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {taskErrors.due_date}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="quick-task-time" className="text-xs font-medium text-muted">
                      Start time (optional)
                    </label>
                    <input
                      id="quick-task-time"
                      type="time"
                      value={taskStartTime}
                      onChange={(e) => setTaskStartTime(e.target.value)}
                      disabled={submitting}
                      className={SOFT_FIELD_CLASS}
                    />
                  </div>
                </div>

                <PriorityPillGroup
                  labelId={taskPriorityLabelId}
                  value={taskPriority}
                  onChange={setTaskPriority}
                  disabled={submitting}
                />

                <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-divider/60 pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/tasks/new"
                      onClick={handleClose}
                      className="inline-flex min-h-[44px] items-center text-sm font-medium text-muted outline-none transition-colors hover:text-sage-deep focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 rounded-lg px-1"
                    >
                      Open full form
                    </Link>
                    {onOpenBigWin ? (
                      <button
                        type="button"
                        onClick={onOpenBigWin}
                        className="inline-flex min-h-[44px] items-center rounded-lg px-1.5 text-xs font-semibold text-[var(--gold-accent)] hover:underline cursor-pointer"
                      >
                        Log big win
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClose}
                      disabled={submitting}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-medium text-muted outline-none transition hover:bg-divider/40 hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] outline-none transition hover:bg-btn-primary-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? "Adding…" : "Add task"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          ) : null}

          {/* HABIT PANEL */}
          {mode === "habit" ? (
            <div
              id="quick-add-panel-habit"
              role="tabpanel"
              aria-labelledby="quick-add-tab-habit"
            >
              <form onSubmit={handleHabitSubmit} noValidate className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="quick-habit-name" className="text-xs font-medium text-muted">
                    Habit name
                  </label>
                  <input
                    id="quick-habit-name"
                    type="text"
                    placeholder="Read 10 pages"
                    value={habitName}
                    onChange={(e) => {
                      setHabitName(e.target.value);
                      if (habitErrors.name) {
                        setHabitErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    aria-invalid={habitErrors.name ? true : undefined}
                    disabled={submitting}
                    required
                    className={cn(SOFT_FIELD_CLASS, habitErrors.name && ERROR_FIELD_CLASS)}
                  />
                  {habitErrors.name ? (
                    <p role="alert" className="text-xs font-medium text-danger">
                      {habitErrors.name}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="quick-habit-schedule" className="text-xs font-medium text-muted">
                    Schedule
                  </label>
                  <div className="relative">
                    <select
                      id="quick-habit-schedule"
                      value={habitSchedule}
                      onChange={(e) =>
                        setHabitSchedule(e.target.value as HabitScheduleType)
                      }
                      disabled={submitting}
                      className={cn(SOFT_FIELD_CLASS, "appearance-none pr-10 cursor-pointer")}
                    >
                      <option value="daily">Every day</option>
                      <option value="weekdays">Chosen weekdays</option>
                      <option value="interval">Every N days</option>
                    </select>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                    >
                      <path d="M5.5 7.75L10 12.25L14.5 7.75" />
                    </svg>
                  </div>
                </div>

                {habitSchedule === "weekdays" ? (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose weekdays">
                      {HABIT_WEEKDAYS.map((day) => {
                        const selected = habitWeekdays.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            type="button"
                            aria-pressed={selected}
                            aria-label={day.label}
                            disabled={submitting}
                            onClick={() => toggleWeekday(day.value)}
                            className={cn(
                              "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2 text-xs font-semibold outline-none transition duration-[var(--duration-quick)] cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 disabled:cursor-not-allowed disabled:opacity-55",
                              selected
                                ? "border-transparent bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)]"
                                : "border-transparent bg-bg text-ink hover:bg-divider/40",
                            )}
                          >
                            {day.short}
                          </button>
                        );
                      })}
                    </div>
                    {habitErrors.weekdays ? (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {habitErrors.weekdays}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {habitSchedule === "interval" ? (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="quick-habit-interval" className="text-xs font-medium text-muted">
                      Repeat every (days)
                    </label>
                    <input
                      id="quick-habit-interval"
                      type="number"
                      min={1}
                      max={366}
                      step={1}
                      value={habitInterval}
                      onChange={(e) => setHabitInterval(e.target.value)}
                      aria-invalid={habitErrors.interval_days ? true : undefined}
                      disabled={submitting}
                      required
                      className={cn(
                        SOFT_FIELD_CLASS,
                        habitErrors.interval_days && ERROR_FIELD_CLASS,
                      )}
                    />
                    {habitErrors.interval_days ? (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {habitErrors.interval_days}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <PriorityPillGroup
                  labelId={habitPriorityLabelId}
                  value={habitPriority}
                  onChange={setHabitPriority}
                  disabled={submitting}
                />

                <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-divider/60 pt-4">
                  <Link
                    href="/habits/new"
                    onClick={handleClose}
                    className="inline-flex min-h-[44px] items-center text-sm font-medium text-muted outline-none transition-colors hover:text-sage-deep focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 rounded-lg px-1"
                  >
                    Open full form
                  </Link>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClose}
                      disabled={submitting}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-medium text-muted outline-none transition hover:bg-divider/40 hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/15 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] outline-none transition hover:bg-btn-primary-hover active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sage/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? "Adding…" : "Add habit"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
