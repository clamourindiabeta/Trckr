"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { createGoalAction, updateGoalAction } from "@/lib/data/goal-actions";
import { PRIORITY_META, PRIORITY_ORDER, type PriorityLevel } from "@/lib/priority";
import {
  GOAL_STATUSES,
  GOAL_STATUS_LABELS,
  validateGoalInput,
  type GoalFieldErrors,
} from "@/lib/validations/goal";
import type { Goal, GoalFormInput, GoalStatus } from "@/types/goal";

export interface GoalFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete?: (goal: Goal) => void;
  defaultStartDate: string;
  defaultPriority: PriorityLevel;
  editingGoal?: Goal | null;
}

export function GoalFormDialog({
  open,
  onClose,
  onSaved,
  onDelete,
  defaultStartDate,
  defaultPriority,
  editingGoal,
}: GoalFormDialogProps) {
  const inFlightRef = useRef(false);

  const [title, setTitle] = useState(editingGoal?.title ?? "");
  const [description, setDescription] = useState(editingGoal?.description ?? "");
  const [category, setCategory] = useState(editingGoal?.category ?? "");
  const [startDate, setStartDate] = useState(editingGoal?.start_date ?? defaultStartDate);
  const [targetDate, setTargetDate] = useState(editingGoal?.target_date ?? "");
  const [targetValue, setTargetValue] = useState(
    editingGoal ? String(editingGoal.target_value) : "100",
  );
  const [currentValue, setCurrentValue] = useState(
    editingGoal ? String(editingGoal.current_value) : "0",
  );
  const [unit, setUnit] = useState(editingGoal?.unit ?? "");
  const [priority, setPriority] = useState<PriorityLevel>(
    editingGoal?.priority ?? defaultPriority,
  );
  const [status, setStatus] = useState<GoalStatus>(editingGoal?.status ?? "active");

  const [fieldErrors, setFieldErrors] = useState<GoalFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current || submitting) return;

    const payload: GoalFormInput = {
      title,
      description,
      category,
      start_date: startDate,
      target_date: targetDate,
      target_value: targetValue,
      current_value: currentValue,
      unit,
      priority,
      status,
    };

    const { errors, normalized } = validateGoalInput(payload);
    setFieldErrors(errors);
    setFormError(null);
    if (!normalized) return;

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const result = editingGoal
        ? await updateGoalAction(editingGoal.id, payload)
        : await createGoalAction(payload);

      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        return;
      }

      onSaved(
        editingGoal
          ? `Updated "${result.goal.title}".`
          : `Added goal "${result.goal.title}".`,
      );
      onClose();
    } catch {
      setFormError(
        "No connection right now. Your text is still here — please try again.",
      );
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      variant="sheet"
      title={editingGoal ? "Edit goal" : "Add goal"}
      description="Track measurable progress with an expected pace marker."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {formError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
          >
            <span>{formError}</span>
            <Button type="submit" size="sm" variant="destructive" disabled={submitting}>
              Retry
            </Button>
          </div>
        ) : null}

        <Input
          id="goal-title"
          label="Goal title"
          placeholder="e.g. Read 12 books"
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

        <div className="grid gap-3 tablet:grid-cols-3">
          <Input
            id="goal-current-value"
            type="number"
            min="0"
            step="any"
            label="Current"
            value={currentValue}
            onChange={(e) => setCurrentValue(e.target.value)}
            error={fieldErrors.current_value}
            disabled={submitting}
          />
          <Input
            id="goal-target-value"
            type="number"
            min="0.01"
            step="any"
            label="Target"
            value={targetValue}
            onChange={(e) => setTargetValue(e.target.value)}
            error={fieldErrors.target_value}
            disabled={submitting}
            required
          />
          <Input
            id="goal-unit"
            label="Unit (optional)"
            placeholder="books, km, hrs"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            error={fieldErrors.unit}
            disabled={submitting}
          />
        </div>

        <div className="grid gap-3 tablet:grid-cols-2">
          <DateInput
            id="goal-start-date"
            label="Start date (optional)"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            error={fieldErrors.start_date}
            disabled={submitting}
          />
          <DateInput
            id="goal-target-date"
            label="Target date (optional)"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            error={fieldErrors.target_date}
            disabled={submitting}
          />
        </div>

        <div className="grid gap-3 tablet:grid-cols-2">
          <Select
            id="goal-category"
            label="Category"
            value={category.toLowerCase() || "other"}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: "extraordinary", label: "Extraordinary Milestone (triggers celebration)" },
              { value: "finance", label: "Finance (auto-syncs savings/money)" },
              { value: "health", label: "Health (auto-syncs weight/workouts)" },
              { value: "habits", label: "Habits" },
              { value: "tasks", label: "Tasks" },
              { value: "learning", label: "Learning" },
              { value: "other", label: "Other" },
            ]}
            error={fieldErrors.category}
            disabled={submitting}
          />
          <Select
            id="goal-status"
            label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as GoalStatus)}
            options={GOAL_STATUSES.map((s) => ({
              value: s,
              label: GOAL_STATUS_LABELS[s],
            }))}
            error={fieldErrors.status}
            disabled={submitting}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Select
            id="goal-priority"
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

        <Textarea
          id="goal-description"
          label="Notes (optional)"
          placeholder="Why this goal matters and how you will measure progress"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={fieldErrors.description}
          disabled={submitting}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-4">
          {editingGoal && onDelete ? (
            <Button
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={() => onDelete(editingGoal)}
            >
              Delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {submitting
                ? "Saving…"
                : editingGoal
                  ? "Save changes"
                  : "Create goal"}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
