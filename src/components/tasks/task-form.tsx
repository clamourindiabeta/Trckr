"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Card } from "@/components/shared/card";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createTaskAction, updateTaskAction } from "@/lib/data/task-actions";
import { PRIORITY_META, PRIORITY_ORDER, type PriorityLevel } from "@/lib/priority";
import {
  TODO_STATUSES,
  TODO_STATUS_LABELS,
  isGenuineNetworkError,
  validateTaskInput,
  type TodoFieldErrors,
} from "@/lib/validations/task";
import type { Todo, TodoFormInput, TodoStatus } from "@/types/task";

export interface TaskFormProps {
  mode: "create" | "edit";
  initialTask?: Todo;
  defaultDueDate: string;
  defaultPriority: PriorityLevel;
  goalOptions?: ReadonlyArray<{ id: string; title: string }>;
}

export function TaskForm({
  mode,
  initialTask,
  defaultDueDate,
  defaultPriority,
  goalOptions = [],
}: TaskFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTask?.title ?? "");
  const [notes, setNotes] = useState(initialTask?.notes ?? "");
  const [category, setCategory] = useState(initialTask?.category ?? "");
  const [dueDate, setDueDate] = useState(initialTask?.due_date ?? defaultDueDate);
  const [startTime, setStartTime] = useState(
    initialTask?.start_time ? initialTask.start_time.slice(0, 5) : "",
  );
  const [durationMinutes, setDurationMinutes] = useState(
    initialTask?.duration_minutes !== null &&
      initialTask?.duration_minutes !== undefined
      ? String(initialTask.duration_minutes)
      : "",
  );
  const [priority, setPriority] = useState<PriorityLevel>(
    initialTask?.priority ?? defaultPriority,
  );
  const [status, setStatus] = useState<TodoStatus>(
    initialTask?.status ?? "not_started",
  );
  const [goalId, setGoalId] = useState(initialTask?.goal_id ?? "");

  const [fieldErrors, setFieldErrors] = useState<TodoFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const buildInput = (): TodoFormInput => ({
    title,
    notes,
    category,
    due_date: dueDate,
    start_time: startTime,
    duration_minutes: durationMinutes,
    priority,
    status,
    goal_id: goalId || null,
  });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const payload = buildInput();
    const { errors, normalized } = validateTaskInput(payload);
    setFieldErrors(errors);
    setFormError(null);
    if (!normalized) return;

    setSubmitting(true);
    try {
      const result =
        mode === "edit" && initialTask
          ? await updateTaskAction(initialTask.id, payload)
          : await createTaskAction(payload);

      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        return;
      }

      router.replace("/tasks?saved=1");
      router.refresh();
    } catch (err) {
      console.error("[TaskForm] Submit error", err);
      if (isGenuineNetworkError(err)) {
        setFormError(
          "No connection right now. Your text is still here — please try again.",
        );
      } else {
        setFormError(
          err instanceof Error && err.message.trim()
            ? err.message
            : "Could not save this task right now. Please try again.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card padding="lg">
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        {formError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
          >
            <span>{formError}</span>
            <Button type="submit" size="sm" variant="destructive" disabled={submitting}>
              Retry
            </Button>
          </div>
        ) : null}

        <div className="flex flex-col gap-4">
          <Input
            id="task-title"
            name="title"
            label="Task title"
            placeholder="e.g. Call dentist"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (fieldErrors.title) {
                setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
            error={fieldErrors.title}
            disabled={submitting}
            required
          />

          <Textarea
            id="task-notes"
            name="notes"
            label="Notes (optional)"
            placeholder="Any extra context or steps"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            error={fieldErrors.notes}
            disabled={submitting}
          />

          <div className="grid gap-4 tablet:grid-cols-2">
            <Input
              id="task-category"
              name="category"
              label="Category (optional)"
              placeholder="e.g. Work, Personal, Errands"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              error={fieldErrors.category}
              disabled={submitting}
            />

            <Select
              id="task-status"
              name="status"
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as TodoStatus)}
              options={TODO_STATUSES.map((s) => ({
                value: s,
                label: TODO_STATUS_LABELS[s],
              }))}
              error={fieldErrors.status}
              disabled={submitting}
            />
          </div>
        </div>

        <div className="grid gap-4 border-t border-divider pt-5 tablet:grid-cols-2">
          <DateInput
            id="task-due-date"
            name="due_date"
            label="Due date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            error={fieldErrors.due_date}
            disabled={submitting}
            required
          />

          <div className="flex flex-col gap-2">
            <Select
              id="task-priority"
              name="priority"
              label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              options={PRIORITY_ORDER.map((level) => ({
                value: level,
                label: PRIORITY_META[level].label,
              }))}
              error={fieldErrors.priority}
              disabled={submitting}
            />
            <div>
              <PriorityIndicator level={priority} />
            </div>
          </div>

          <Input
            id="task-start-time"
            name="start_time"
            type="time"
            label="Start time (optional)"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            error={fieldErrors.start_time}
            disabled={submitting}
          />

          <Input
            id="task-duration-minutes"
            name="duration_minutes"
            type="number"
            min={1}
            max={1440}
            step={1}
            label="Duration in minutes (optional)"
            placeholder="e.g. 30"
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(e.target.value)}
            error={fieldErrors.duration_minutes}
            disabled={submitting}
          />
          {goalOptions.length > 0 ? (
            <div className="tablet:col-span-2">
              <Select
                id="task-goal-id"
                name="goal_id"
                label="Link to goal (auto-syncs completions)"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                options={[
                  { value: "", label: "None" },
                  ...goalOptions.map((g) => ({ value: g.id, label: g.title })),
                ]}
                disabled={submitting}
              />
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-divider pt-5">
          <Link
            href="/tasks"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] border border-divider bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-raised"
          >
            Cancel
          </Link>
          <Button type="submit" loading={submitting}>
            {submitting
              ? mode === "edit"
                ? "Saving…"
                : "Creating…"
              : mode === "edit"
                ? "Save changes"
                : "Create task"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
