"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Card } from "@/components/shared/card";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { Radio, RadioGroup } from "@/components/ui/radio";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PRIORITY_META, PRIORITY_ORDER, type PriorityLevel } from "@/lib/priority";
import {
  createHabitAction,
  deleteHabitAction,
  updateHabitAction,
} from "@/lib/data/habit-actions";
import {
  HABIT_WEEKDAYS,
  validateHabitInput,
  type HabitFieldErrors,
} from "@/lib/validations/habit";
import { cn } from "@/lib/utils/cn";
import type { Habit, HabitFormInput, HabitScheduleType } from "@/types/habit";

export interface HabitFormProps {
  mode: "create" | "edit";
  initialHabit?: Habit;
  defaultStartDate: string;
  defaultPriority: PriorityLevel;
  goalOptions?: ReadonlyArray<{ id: string; title: string }>;
}

export function HabitForm({
  mode,
  initialHabit,
  defaultStartDate,
  defaultPriority,
  goalOptions = [],
}: HabitFormProps) {
  const router = useRouter();
  const [name, setName] = useState(initialHabit?.name ?? "");
  const [description, setDescription] = useState(initialHabit?.description ?? "");
  const [category, setCategory] = useState(initialHabit?.category ?? "");
  const [startDate, setStartDate] = useState(
    initialHabit?.start_date ?? defaultStartDate,
  );
  const [endDate, setEndDate] = useState(initialHabit?.end_date ?? "");
  const [scheduleType, setScheduleType] = useState<HabitScheduleType>(
    initialHabit?.schedule_type ?? "daily",
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    initialHabit?.weekdays ?? [1, 2, 3, 4, 5],
  );
  const [intervalDays, setIntervalDays] = useState(
    initialHabit?.interval_days ? String(initialHabit.interval_days) : "2",
  );
  const [priority, setPriority] = useState<PriorityLevel>(
    initialHabit?.priority ?? defaultPriority,
  );
  const [targetCount, setTargetCount] = useState(
    initialHabit?.target_count !== null && initialHabit?.target_count !== undefined
      ? String(initialHabit.target_count)
      : "",
  );
  const [durationMinutes, setDurationMinutes] = useState(
    initialHabit?.duration_minutes !== null &&
      initialHabit?.duration_minutes !== undefined
      ? String(initialHabit.duration_minutes)
      : "",
  );
  const [goalId, setGoalId] = useState(initialHabit?.goal_id ?? "");

  const [fieldErrors, setFieldErrors] = useState<HabitFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const toggleWeekday = (dayValue: number) => {
    setWeekdays((prev) =>
      prev.includes(dayValue)
        ? prev.filter((d) => d !== dayValue)
        : [...prev, dayValue].sort((a, b) => a - b),
    );
    if (fieldErrors.weekdays) {
      setFieldErrors((prev) => ({ ...prev, weekdays: undefined }));
    }
  };

  const buildInput = (): HabitFormInput => ({
    name,
    description,
    category,
    start_date: startDate,
    end_date: endDate,
    schedule_type: scheduleType,
    weekdays,
    interval_days: intervalDays,
    priority,
    target_count: targetCount,
    duration_minutes: durationMinutes,
    goal_id: goalId || null,
  });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const payload = buildInput();
    const { errors, normalized } = validateHabitInput(payload);
    setFieldErrors(errors);
    setFormError(null);

    if (!normalized) return;

    setSubmitting(true);
    try {
      const result =
        mode === "edit" && initialHabit
          ? await updateHabitAction(initialHabit.id, payload)
          : await createHabitAction(payload);

      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        return;
      }

      router.replace("/habits?saved=1");
      router.refresh();
    } catch {
      setFormError(
        "No connection right now. Your text is still here — please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleting || !initialHabit) return;
    setDeleting(true);
    setFormError(null);
    try {
      const result = await deleteHabitAction(initialHabit.id);
      if (!result.ok) {
        setFormError(result.error);
        setConfirmDeleteOpen(false);
        return;
      }
      setConfirmDeleteOpen(false);
      router.replace("/habits?deleted=1");
      router.refresh();
    } catch {
      setFormError("No connection right now. Please try again.");
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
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
            id="habit-name"
            name="name"
            label="Habit name"
            placeholder="e.g. Read 20 minutes"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            error={fieldErrors.name}
            disabled={submitting}
            required
          />

          <Textarea
            id="habit-description"
            name="description"
            label="Description (optional)"
            placeholder="Short note about what counts as done"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            error={fieldErrors.description}
            disabled={submitting}
          />

          <div className="grid gap-4 tablet:grid-cols-2">
            <Input
              id="habit-category"
              name="category"
              label="Category (optional)"
              placeholder="e.g. Health, Reading, Focus"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              error={fieldErrors.category}
              disabled={submitting}
            />

            <div className="flex flex-col gap-2">
              <Select
                id="habit-priority"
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
          </div>
        </div>

        {/* Schedule */}
        <div className="flex flex-col gap-4 border-t border-divider pt-5">
          <RadioGroup legend="Schedule" error={fieldErrors.schedule_type}>
            <Radio
              id="habit-schedule-daily"
              name="schedule_type"
              value="daily"
              label="Every day"
              description="Appears on your plan every calendar day."
              checked={scheduleType === "daily"}
              onChange={() => setScheduleType("daily")}
              disabled={submitting}
            />
            <Radio
              id="habit-schedule-weekdays"
              name="schedule_type"
              value="weekdays"
              label="Chosen weekdays"
              description="Appears only on the days you select (Monday = 1 to Sunday = 7)."
              checked={scheduleType === "weekdays"}
              onChange={() => setScheduleType("weekdays")}
              disabled={submitting}
            />
            <Radio
              id="habit-schedule-interval"
              name="schedule_type"
              value="interval"
              label="Every N days"
              description="Repeats at a fixed interval from the start date."
              checked={scheduleType === "interval"}
              onChange={() => setScheduleType("interval")}
              disabled={submitting}
            />
          </RadioGroup>

          {scheduleType === "weekdays" ? (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-ink">Days of the week</span>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Choose weekdays">
                {HABIT_WEEKDAYS.map((day) => {
                  const selected = weekdays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={selected}
                      aria-label={day.label}
                      disabled={submitting}
                      onClick={() => toggleWeekday(day.value)}
                      className={cn(
                        "inline-flex min-h-[44px] min-w-[52px] items-center justify-center rounded-[var(--radius-input)] border px-3 text-sm font-medium transition-colors duration-[var(--duration-instant)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-55",
                        selected
                          ? "border-transparent bg-btn-primary-bg text-btn-primary-fg"
                          : "border-divider bg-surface text-ink hover:bg-surface-raised",
                      )}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
              {fieldErrors.weekdays ? (
                <p role="alert" className="text-xs font-medium text-danger">
                  {fieldErrors.weekdays}
                </p>
              ) : null}
            </div>
          ) : null}

          {scheduleType === "interval" ? (
            <Input
              id="habit-interval-days"
              name="interval_days"
              type="number"
              min={1}
              max={366}
              step={1}
              label="Repeat every (days)"
              value={intervalDays}
              onChange={(e) => setIntervalDays(e.target.value)}
              error={fieldErrors.interval_days}
              disabled={submitting}
              required
            />
          ) : null}
        </div>

        {/* Dates & optional targets */}
        <div className="grid gap-4 border-t border-divider pt-5 tablet:grid-cols-2">
          <DateInput
            id="habit-start-date"
            name="start_date"
            label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            error={fieldErrors.start_date}
            disabled={submitting}
            required
          />
          <DateInput
            id="habit-end-date"
            name="end_date"
            label="End date (optional)"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            error={fieldErrors.end_date}
            disabled={submitting}
          />
          <Input
            id="habit-target-count"
            name="target_count"
            type="number"
            min="0.01"
            step="any"
            label="Target count (optional)"
            placeholder="e.g. 20"
            value={targetCount}
            onChange={(e) => setTargetCount(e.target.value)}
            error={fieldErrors.target_count}
            disabled={submitting}
          />
          <Input
            id="habit-duration-minutes"
            name="duration_minutes"
            type="number"
            min={1}
            max={1440}
            step={1}
            label="Duration in minutes (optional)"
            placeholder="e.g. 15"
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(e.target.value)}
            error={fieldErrors.duration_minutes}
            disabled={submitting}
          />
          {goalOptions.length > 0 ? (
            <div className="tablet:col-span-2">
              <Select
                id="habit-goal-id"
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-5">
          {mode === "edit" && initialHabit ? (
            <Button
              type="button"
              variant="destructive"
              disabled={submitting || deleting}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              Delete habit
            </Button>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            <Link
              href="/habits"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] border border-divider bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-raised"
            >
              Cancel
            </Link>
            <Button type="submit" loading={submitting} disabled={deleting}>
              {submitting
                ? mode === "edit"
                  ? "Saving…"
                  : "Creating…"
                : mode === "edit"
                  ? "Save changes"
                  : "Create habit"}
            </Button>
          </div>
        </div>
      </form>

      <Dialog
        open={confirmDeleteOpen}
        onClose={() => {
          if (!deleting) setConfirmDeleteOpen(false);
        }}
        title="Delete habit?"
        description={
          initialHabit
            ? `Permanently delete "${initialHabit.name}" and all of its check-in history? This cannot be undone.`
            : "Permanently delete this habit and all of its check-in history?"
        }
      >
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={deleting}
            onClick={() => setConfirmDeleteOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            loading={deleting}
            onClick={() => void handleConfirmDelete()}
          >
            {deleting ? "Deleting…" : "Delete habit"}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}
