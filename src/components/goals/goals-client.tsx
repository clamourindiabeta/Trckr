"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LogBigWinDialog } from "@/components/shared/log-big-win-dialog";
import { ExtraordinaryMilestoneModal } from "@/components/shared/extraordinary-milestone-modal";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  createMilestoneAction,
  createStarterGoalsAction,
  deleteGoalAction,
  deleteMilestoneAction,
  restoreGoalAction,
  toggleMilestoneAction,
  updateGoalValueAction,
} from "@/lib/data/goal-actions";
import { diffInDays, formatDateByPattern } from "@/lib/dates";
import type { PriorityLevel } from "@/lib/priority";
import { cn } from "@/lib/utils/cn";
import {
  isMilestoneSuppressed,
} from "@/lib/milestones/celebration";
import {
  GOAL_HEALTH_LABELS,
  GOAL_STATUS_LABELS,
} from "@/lib/validations/goal";
import type { CalendarDate, SupportedDateFormat } from "@/types/date";
import type {
  Goal,
  GoalHealth,
  GoalStatus,
  GoalsSummary,
  GoalWithDetails,
} from "@/types/goal";
import { FluidProgressBar } from "./fluid-progress-bar";
import { GoalFormDialog } from "./goal-form-dialog";
import { GoalRing } from "./goal-ring";
import { GoalsProgressHub, type GoalHubFilterTab } from "./goals-progress-hub";

export interface GoalsClientProps {
  items: GoalWithDetails[];
  summary: GoalsSummary;
  today: CalendarDate;
  dateFormat: SupportedDateFormat;
  defaultPriority: PriorityLevel;
  errors: string[];
}

type FilterTab = GoalHubFilterTab;

function formatValue(value: number, unit: string | null): string {
  const num = Number.isInteger(value) ? value.toLocaleString() : value.toFixed(1);
  if (!unit) return num;
  if (unit.toUpperCase() === "INR") return `₹${num}`;
  return `${num} ${unit}`;
}

function StatusPill({
  status,
  health,
}: {
  status: GoalStatus;
  health: GoalHealth;
}) {
  const isArchived = status === "archived";
  const isDone = status === "completed" || health === "done";
  const isOnTrack = health === "on_track";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
        isArchived
          ? "bg-divider/55 text-muted"
          : isDone || isOnTrack
            ? "bg-sage-soft text-sage-deep"
            : "bg-apricot-soft text-ink",
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          isArchived
            ? "bg-muted"
            : isDone || isOnTrack
              ? "bg-sage-deep"
              : "bg-apricot",
        )}
        aria-hidden="true"
      />
      <span>{isArchived ? GOAL_STATUS_LABELS.archived : GOAL_HEALTH_LABELS[health]}</span>
    </span>
  );
}

export function GoalsClient({
  items,
  summary,
  today,
  dateFormat,
  defaultPriority,
  errors,
}: GoalsClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();

  const [filter, setFilter] = useState<FilterTab>("active");
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [formKey, setFormKey] = useState(0);

  // Quick "+ Update" modal state
  const [updatingGoal, setUpdatingGoal] = useState<Goal | null>(null);
  const [progressDraft, setProgressDraft] = useState("");
  const [savingValueId, setSavingValueId] = useState<string | null>(null);

  // Inline milestone adding per card
  const [openMilestoneGoalId, setOpenMilestoneGoalId] = useState<string | null>(null);
  const [milestoneDraft, setMilestoneDraft] = useState("");
  const [milestoneBusy, setMilestoneBusy] = useState(false);
  const [addingStarters, setAddingStarters] = useState(false);
  const [bigWinOpen, setBigWinOpen] = useState(false);
  const [celebratingGoal, setCelebratingGoal] = useState<Goal | null>(null);

  const visibleItems = items.filter((item) => {
    if (filter === "all") return true;
    const status: GoalStatus = item.goal.status;
    if (filter === "on_track") {
      return status === "active" && item.progress.health === "on_track";
    }
    if (filter === "behind") {
      return status === "active" && item.progress.health === "behind";
    }
    if (filter === "completed") {
      return status === "completed" || item.progress.health === "done";
    }
    return status === filter;
  });

  const openCreate = () => {
    setEditingGoal(null);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  const openEdit = (goal: Goal) => {
    setEditingGoal(goal);
    setFormKey((k) => k + 1);
    setFormOpen(true);
  };

  const openUpdateDialog = (goal: Goal) => {
    setUpdatingGoal(goal);
    setProgressDraft(String(goal.current_value));
  };

  const handleDeleteGoal = async (goal: Goal) => {
    setFormOpen(false);
    const res = await deleteGoalAction(goal.id);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Deleted "${goal.title}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreGoalAction(goal.id).then((r) => {
          if (r.ok) router.refresh();
        });
      },
    });
    router.refresh();
  };

  const handleSaveValue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!updatingGoal || savingValueId) return;
    const parsed = Number(progressDraft);
    if (!Number.isFinite(parsed) || parsed < 0) {
      show({ message: "Enter a progress value of 0 or higher.", tone: "error" });
      return;
    }
    setSavingValueId(updatingGoal.id);
    const res = await updateGoalValueAction(updatingGoal.id, parsed);
    setSavingValueId(null);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    setUpdatingGoal(null);
    const pct = Math.max(
      0,
      Math.min(100, Math.round((res.goal.current_value / Math.max(1, res.goal.target_value)) * 100)),
    );
    show({
      message: `Updated "${res.goal.title}" to ${pct}%.`,
      tone: "success",
    });
    if (
      pct >= 100 &&
      (res.goal.category ?? "").trim().toLowerCase() === "extraordinary" &&
      !isMilestoneSuppressed(res.goal.id)
    ) {
      setCelebratingGoal(res.goal);
    }
    router.refresh();
  };

  const handleInlineAddMilestone = async (
    event: FormEvent<HTMLFormElement>,
    goalId: string,
  ) => {
    event.preventDefault();
    const title = milestoneDraft.trim();
    if (!title || milestoneBusy) return;
    setMilestoneBusy(true);
    const res = await createMilestoneAction({
      goalId,
      title,
      target_date: "",
    });
    setMilestoneBusy(false);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    setMilestoneDraft("");
    setOpenMilestoneGoalId(null);
    show({ message: "Milestone added.", tone: "success" });
    router.refresh();
  };

  const handleToggleMilestone = async (milestoneId: string, nextDone: boolean) => {
    const res = await toggleMilestoneAction(milestoneId, nextDone);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    router.refresh();
  };

  const handleDeleteMilestone = async (milestoneId: string) => {
    const res = await deleteMilestoneAction(milestoneId);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    router.refresh();
  };

  const handleAddStarterGoals = async () => {
    if (addingStarters) return;
    setAddingStarters(true);
    try {
      const res = await createStarterGoalsAction();
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      show({ message: `Added ${res.count} starter goals.`, tone: "success" });
      router.refresh();
    } finally {
      setAddingStarters(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Atmospheric mountain header */}
      <header className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-6 py-6 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-8 tablet:py-7">
        <svg
          aria-hidden="true"
          viewBox="0 0 900 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-35"
        >
          <path
            d="M0 120 L0 74 Q160 22 320 66 T650 48 T900 72 L900 120 Z"
            fill="var(--mist)"
            fillOpacity="0.4"
          />
          <path
            d="M0 120 L0 88 Q200 50 380 82 T740 62 L900 84 L900 120 Z"
            fill="var(--sage)"
            fillOpacity="0.3"
          />
        </svg>

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-4xl">
              Goals
            </h1>
            <p className="text-sm text-muted">
              Track measurable outcomes, pace rings, and milestones.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setBigWinOpen(true)}
              className="rounded-full"
            >
              Log big win
            </Button>
            <Button onClick={openCreate} className="rounded-full">
              + Add goal
            </Button>
          </div>
        </div>
      </header>

      {errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {errors.join(" ")}
        </div>
      ) : null}

      {/* LUXURY ANIMATED OVERALL PROGRESS & MILESTONES HUB */}
      <GoalsProgressHub
        items={items}
        summary={summary}
        filter={filter}
        onFilterChange={setFilter}
      />

      {/* 2-COLUMN FROSTED GOAL CARDS */}
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-6 py-12 text-center shadow-[var(--shadow-1)] backdrop-blur-xl">
          <svg viewBox="0 0 88 88" className="h-20 w-20 text-sage" aria-hidden="true">
            <circle cx="44" cy="44" r="34" fill="none" stroke="var(--divider)" strokeWidth="7" />
            <circle
              cx="44"
              cy="44"
              r="34"
              fill="none"
              stroke="currentColor"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray="214"
              strokeDashoffset="110"
              transform="rotate(-90 44 44)"
            />
            <circle cx="44" cy="44" r="6" fill="var(--apricot)" opacity="0.85" />
          </svg>
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-2xl font-medium text-ink">
              No goals yet
            </h2>
            <p className="max-w-sm text-sm text-muted">
              Set measurable targets and let Finances, Health, Habits, and Tasks keep them up to date automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button onClick={openCreate} className="rounded-full">
              Add your first goal
            </Button>
            <Button
              variant="secondary"
              loading={addingStarters}
              onClick={() => void handleAddStarterGoals()}
              className="rounded-full"
            >
              Add starter goals
            </Button>
          </div>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-6 py-10 text-center text-sm text-muted backdrop-blur-xl">
          No {filter} goals right now.
        </div>
      ) : (
        <div className="grid gap-5 laptop:grid-cols-2">
          {visibleItems.map((item) => {
            const { goal, progress, milestones, linkedHabits, linkedTasks } = item;
            const daysRemaining = goal.target_date
              ? diffInDays(today, goal.target_date)
              : null;
            const isAddingMilestone = openMilestoneGoalId === goal.id;

            return (
              <article
                key={goal.id}
                className="flex flex-col justify-between gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl transition-transform duration-300 ease-[var(--ease-enter)] hover:shadow-[var(--shadow-2)] laptop:hover:[transform:rotate(0.6deg)_translateY(-2px)] motion-reduce:transition-none motion-reduce:hover:transform-none tablet:px-6"
              >
                <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

                {/* Top row: Category + Title | Status pill + PriorityChip */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {goal.category ? (
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                        {goal.category}
                      </span>
                    ) : null}
                    <h2 className="font-heading text-2xl font-medium leading-snug text-ink">
                      {goal.title}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill status={goal.status} health={progress.health} />
                    <PriorityIndicator level={goal.priority} />
                  </div>
                </div>

                {/* Animated liquid-glass progress trail */}
                <FluidProgressBar
                  percentage={progress.percentage}
                  height="sm"
                  label={`${goal.title} progress`}
                />

                {/* Body: Pace Ring | Value + Update | Milestones */}
                <div className="grid gap-5 tablet:grid-cols-12 tablet:items-start">
                  {/* Left: Pace Ring */}
                  <div className="flex flex-col items-center gap-1 tablet:col-span-3">
                    <GoalRing
                      percentage={progress.percentage}
                      expected={progress.expected}
                      health={progress.health}
                      size={84}
                      strokeWidth={7.5}
                      label={goal.title}
                    />
                    <span className="tabular-nums text-[10px] text-muted">
                      pace {Math.round(progress.expected)}%
                    </span>
                  </div>

                  {/* Middle: Large tabular value + inline + Update */}
                  <div className="flex flex-col gap-1.5 tablet:col-span-4">
                    <span className="tabular-nums font-heading text-3xl font-medium leading-none text-ink">
                      {formatValue(goal.current_value, goal.unit)}
                    </span>
                    <span className="tabular-nums text-xs text-muted">
                      of {formatValue(goal.target_value, goal.unit)}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openUpdateDialog(goal)}
                      className="mt-1 w-fit rounded-full"
                    >
                      + Update
                    </Button>
                    {linkedHabits.length > 0 || linkedTasks.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-muted">
                        {linkedHabits.length > 0 ? (
                          <Link href="/habits" className="hover:text-sage-deep hover:underline">
                            {linkedHabits.length} habit{linkedHabits.length === 1 ? "" : "s"}
                          </Link>
                        ) : null}
                        {linkedTasks.length > 0 ? (
                          <Link href="/tasks" className="hover:text-sage-deep hover:underline">
                            {linkedTasks.length} task{linkedTasks.length === 1 ? "" : "s"}
                          </Link>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* Right: Compact Milestones checklist */}
                  <div className="flex flex-col gap-1.5 tablet:col-span-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Milestones ({milestones.filter((m) => m.done).length}/{milestones.length})
                    </span>

                    {milestones.length > 0 ? (
                      <ul className="flex flex-col gap-1">
                        {milestones.slice(0, 4).map((m) => (
                          <li key={m.id} className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={m.done}
                              onClick={() => void handleToggleMilestone(m.id, !m.done)}
                              className="flex min-h-[36px] min-w-0 flex-1 items-center gap-2 text-left text-xs cursor-pointer"
                            >
                              <span
                                className={cn(
                                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                                  m.done
                                    ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                                    : "border-sage/70 bg-surface",
                                )}
                              >
                                {m.done ? (
                                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" className="h-2.5 w-2.5">
                                    <path d="M3.5 8.5L6.5 11.5L12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                ) : null}
                              </span>
                              <span className={cn("truncate text-ink", m.done && "line-through text-muted")}>
                                {m.title}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove milestone ${m.title}`}
                              onClick={() => void handleDeleteMilestone(m.id)}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted hover:bg-divider/50 hover:text-ink cursor-pointer"
                            >
                              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3 w-3">
                                <path d="M4 4l8 8M12 4l-8 8" />
                              </svg>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {isAddingMilestone ? (
                      <form
                        onSubmit={(e) => void handleInlineAddMilestone(e, goal.id)}
                        className="mt-1 flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          aria-label="New milestone title"
                          placeholder="Milestone title"
                          value={milestoneDraft}
                          onChange={(e) => setMilestoneDraft(e.target.value)}
                          disabled={milestoneBusy}
                          className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-sage bg-surface px-2.5 text-xs text-ink outline-none"
                        />
                        <Button
                          type="submit"
                          size="sm"
                          loading={milestoneBusy}
                          disabled={!milestoneDraft.trim()}
                        >
                          Add
                        </Button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMilestoneGoalId(goal.id);
                          setMilestoneDraft("");
                        }}
                        className="mt-0.5 inline-flex min-h-[36px] w-fit items-center text-xs font-medium text-sage-deep hover:underline cursor-pointer"
                      >
                        + Add milestone
                      </button>
                    )}
                  </div>
                </div>

                {/* Footer: Target date + days remaining | Edit / Delete */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider/65 pt-3 text-xs">
                  <span className="tabular-nums text-muted">
                    {goal.target_date
                      ? `Target: ${formatDateByPattern(goal.target_date, dateFormat)}${
                          daysRemaining !== null
                            ? daysRemaining > 0
                              ? ` · ${daysRemaining}d remaining`
                              : daysRemaining === 0
                                ? " · Due today"
                                : ` · ${Math.abs(daysRemaining)}d past`
                            : ""
                        }`
                      : "No target date set"}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(goal)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleDeleteGoal(goal)}
                      className="text-danger hover:bg-danger-bg"
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Goal Dialog */}
      <GoalFormDialog
        key={formKey}
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={(message) => {
          show({ message, tone: "success" });
          router.refresh();
        }}
        onDelete={handleDeleteGoal}
        defaultStartDate={today}
        defaultPriority={defaultPriority}
        editingGoal={editingGoal}
      />

      {/* Quick "+ Update" progress dialog */}
      <Dialog
        open={Boolean(updatingGoal)}
        onClose={() => {
          if (!savingValueId) setUpdatingGoal(null);
        }}
        variant="dialog"
        title={updatingGoal ? `Update ${updatingGoal.title}` : "Update goal"}
        description={
          updatingGoal
            ? `Target: ${formatValue(updatingGoal.target_value, updatingGoal.unit)}`
            : undefined
        }
      >
        {updatingGoal ? (
          <form onSubmit={handleSaveValue} className="flex flex-col gap-4">
            <Input
              id="quick-goal-value"
              type="number"
              min="0"
              step="any"
              label={`Current value${updatingGoal.unit ? ` (${updatingGoal.unit})` : ""}`}
              value={progressDraft}
              onChange={(e) => setProgressDraft(e.target.value)}
              disabled={savingValueId === updatingGoal.id}
              required
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => setUpdatingGoal(null)}
                disabled={savingValueId === updatingGoal.id}
              >
                Cancel
              </Button>
              <Button type="submit" loading={savingValueId === updatingGoal.id}>
                Save progress
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>

      <LogBigWinDialog
        open={bigWinOpen}
        onClose={() => setBigWinOpen(false)}
        onFeedback={(message) => show({ message, tone: "success" })}
      />

      <ExtraordinaryMilestoneModal
        open={Boolean(celebratingGoal)}
        milestoneId={celebratingGoal?.id ?? ""}
        milestoneTitle={celebratingGoal?.title ?? ""}
        onClose={() => setCelebratingGoal(null)}
        onActionFeedback={(message) => show({ message, tone: "success" })}
      />

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
