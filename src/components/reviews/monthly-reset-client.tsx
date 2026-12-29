"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  reopenMonthlyResetAction,
  saveMonthlyResetAction,
} from "@/lib/data/review-actions";
import {
  buildMonthWins,
  buildSmartGuiderReport,
  computeMonthlyMedals,
  formatWrappedShareText,
  parseReviewNotesPayload,
  serializeReviewNotesPayload,
} from "@/lib/reviews/smart-guider";
import { cn } from "@/lib/utils/cn";
import { formatCurrencyAmount } from "@/lib/validations/finances";
import {
  formatMonthYearLabel,
  toMonthQueryParam,
} from "@/lib/validations/review";
import type { SupportedDateFormat } from "@/types/date";
import type { MonthlyResetData } from "@/types/review";
import { MonthlyWrapStory } from "./monthly-wrap-story";

export interface MonthlyResetClientProps {
  data: MonthlyResetData;
  dateFormat: SupportedDateFormat;
  autoOpenWrap?: boolean;
}

function formatGoalAmount(val: number, unit: string | null): string {
  const num = Number.isInteger(val) ? val.toLocaleString() : val.toFixed(1);
  if (!unit) return num;
  if (unit.toUpperCase() === "INR") return `₹${num}`;
  return `${num} ${unit}`;
}

export function MonthlyResetClient({
  data,
  autoOpenWrap = false,
}: MonthlyResetClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();

  const initialMeta = useMemo(
    () => parseReviewNotesPayload(data.review?.notes),
    [data.review?.notes],
  );

  const [prevMonth, setPrevMonth] = useState(data.monthStart);
  const [rating, setRating] = useState<number>(initialMeta.rating);
  const [sentiment, setSentiment] = useState<string>(initialMeta.sentiment);
  const [selectedActions, setSelectedActions] = useState<string[]>(
    initialMeta.selectedActions,
  );
  const [carryForwardGoals, setCarryForwardGoals] = useState<boolean>(
    initialMeta.carryForwardGoals,
  );
  const [journal, setJournal] = useState<string>(
    initialMeta.journal || data.review?.next_changes || "",
  );
  const [completedAt, setCompletedAt] = useState<string | null>(
    data.review?.completed_at ?? null,
  );
  const [saving, setSaving] = useState(false);
  const [wrapOpen, setWrapOpen] = useState(autoOpenWrap);

  if (data.monthStart !== prevMonth) {
    setPrevMonth(data.monthStart);
    const meta = parseReviewNotesPayload(data.review?.notes);
    setRating(meta.rating);
    setSentiment(meta.sentiment);
    setSelectedActions(meta.selectedActions);
    setCarryForwardGoals(meta.carryForwardGoals);
    setJournal(meta.journal || data.review?.next_changes || "");
    setCompletedAt(data.review?.completed_at ?? null);
  }

  const monthLabel = formatMonthYearLabel(data.monthStart);
  const shortMonthName = monthLabel.split(" ")[0] ?? monthLabel;

  const medals = useMemo(() => computeMonthlyMedals(data), [data]);
  const guider = useMemo(() => buildSmartGuiderReport(data), [data]);
  const wins = useMemo(() => buildMonthWins(data), [data]);

  const achievedGoalsCount = data.goals.filter(
    (g) => g.status === "completed" || g.health === "done",
  ).length;
  const avgGoalPct =
    data.goals.length > 0
      ? Math.round(
          data.goals.reduce((sum, g) => sum + g.percentage, 0) /
            data.goals.length,
        )
      : 0;

  const persistReset = async (options: { complete?: boolean } = {}) => {
    if (saving) return;
    setSaving(true);
    try {
      const notesJson = serializeReviewNotesPayload({
        version: 1,
        rating,
        sentiment,
        selectedActions,
        carryForwardGoals,
        journal,
      });

      const res = await saveMonthlyResetAction(
        {
          period_start: data.monthStart,
          went_well: wins.join("\n"),
          difficult: guider.mistakes.join("\n"),
          next_changes: selectedActions
            .map((id) => guider.actions.find((a) => a.id === id)?.title ?? id)
            .join(", "),
          notes: notesJson,
        },
        options,
      );

      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }

      setCompletedAt(res.review.completed_at);
      show({
        message: options.complete
          ? `${monthLabel} locked & celebrated!`
          : "Monthly reset saved.",
        tone: "success",
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleReopen = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await reopenMonthlyResetAction(data.monthStart);
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      setCompletedAt(null);
      show({ message: `${monthLabel} reopened for editing.`, tone: "neutral" });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleShareWrapped = async () => {
    const summary = formatWrappedShareText(monthLabel, data, rating);
    try {
      await navigator.clipboard.writeText(summary);
      show({ message: "Month Wrapped copied to clipboard.", tone: "success" });
    } catch {
      show({ message: "Could not copy summary automatically.", tone: "error" });
    }
  };

  const toggleActionCard = (actionId: string) => {
    setSelectedActions((prev) =>
      prev.includes(actionId)
        ? prev.filter((id) => id !== actionId)
        : [...prev, actionId],
    );
  };

  const habitScorePct = data.averagePct !== null ? Math.round(data.averagePct) : null;
  const habitScoreStatus =
    habitScorePct === null
      ? null
      : habitScorePct >= 85
        ? "Strong"
        : habitScorePct >= 65
          ? "Solid"
          : "Growing";

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Atmospheric Mountain Header */}
      <header className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-5 py-6 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-7 tablet:py-7">
        <svg
          aria-hidden="true"
          viewBox="0 0 900 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-35"
        >
          <path
            d="M0 120 L0 72 Q170 22 340 66 T680 46 T900 72 L900 120 Z"
            fill="var(--mist)"
            fillOpacity="0.4"
          />
          <path
            d="M0 120 L0 88 Q210 48 410 82 T750 60 L900 84 L900 120 Z"
            fill="var(--sage)"
            fillOpacity="0.28"
          />
        </svg>

        <div className="relative flex flex-col gap-4 laptop:flex-row laptop:items-center laptop:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-4xl">
              Monthly reset
            </h1>
            <p className="text-sm text-muted">
              Review your progress, celebrate wins, and let the Smart Guider reveal your growth gaps.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Month dropdown selector */}
            <select
              aria-label="Select month to review"
              value={data.monthStart}
              onChange={(e) => {
                const next = toMonthQueryParam(e.target.value as `${number}-${number}-${number}`);
                router.push(`/monthly-reset?month=${next}`);
              }}
              className="min-h-[44px] rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-4 text-xs font-semibold text-ink shadow-[var(--shadow-1)] outline-none cursor-pointer"
            >
              {data.availableMonths.map((ms) => (
                <option key={ms} value={ms}>
                  {formatMonthYearLabel(ms)}
                </option>
              ))}
            </select>

            <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-4 text-xs font-semibold tabular-nums text-ink shadow-[var(--shadow-1)]">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-[#C9A045]">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              {(data.points?.points ?? 0).toLocaleString()} pts
            </span>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWrapOpen(true)}
              className="rounded-full"
            >
              Play Wrap
            </Button>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleShareWrapped()}
              className="rounded-full"
            >
              Share Wrapped
            </Button>

            <Button
              size="sm"
              loading={saving}
              onClick={() => void persistReset({ complete: true })}
              className="rounded-full"
            >
              {completedAt ? "Saved & locked" : "Complete Reset"}
            </Button>
          </div>
        </div>
      </header>

      {data.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* TOP ROW: Goals & Achievements (1/2) | Month Wrapped Summary (1/2) */}
      <section className="grid gap-5 laptop:grid-cols-2">
        {/* CARD 1: Monthly Goals & Achievements */}
        <article className="flex flex-col justify-between gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-heading text-xl font-medium text-ink">
                {shortMonthName} Goals &amp; Achievements
              </h2>
              <p className="tabular-nums text-xs text-muted">
                {data.goals.length > 0
                  ? `${achievedGoalsCount} of ${data.goals.length} achieved · ${avgGoalPct}% completed`
                  : "Link goals to track monthly achievements automatically"}
              </p>
            </div>
            <Link
              href="/goals"
              className="inline-flex min-h-[44px] items-center rounded-full px-3 text-xs font-semibold text-sage-deep hover:bg-sage-soft"
            >
              Open goals
            </Link>
          </div>

          {data.goals.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-divider bg-bg/45 px-4 py-5 text-center text-xs text-muted">
              No active goals yet. Create measurable goals to see your checklist here.
            </p>
          ) : (
            <ul className="divide-y divide-divider/60 border-y border-divider/60">
              {data.goals.map((g) => {
                const achieved = g.status === "completed" || g.health === "done";
                return (
                  <li key={g.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                          achieved
                            ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                            : "border-sage/50 bg-surface",
                        )}
                      >
                        {achieved ? (
                          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                            <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                          </svg>
                        ) : null}
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <span className={cn("truncate text-sm font-medium text-ink", achieved && "text-sage-deep")}>
                          {g.title}
                        </span>
                        <span className="tabular-nums text-[11px] text-muted">
                          {formatGoalAmount(g.currentValue, g.unit)} / {formatGoalAmount(g.targetValue, g.unit)}
                        </span>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums",
                        achieved
                          ? "bg-sage-soft text-sage-deep"
                          : g.health === "on_track"
                            ? "bg-mist-soft text-ink"
                            : "bg-apricot-soft text-ink",
                      )}
                    >
                      {Math.round(g.percentage)}%
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Medals Row */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Medals
            </span>
            <div className="grid grid-cols-3 gap-2 tablet:grid-cols-6">
              {medals.map((medal) => (
                <div
                  key={medal.id}
                  title={medal.requirement}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-2xl border p-2 text-center transition",
                    medal.earned
                      ? "border-[var(--gold-border)] bg-[var(--gold-surface)] text-ink shadow-[var(--shadow-1)]"
                      : "border-divider/60 bg-bg/45 text-muted opacity-55",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-full",
                      medal.earned ? "bg-surface text-[var(--gold-accent)]" : "bg-divider/40 text-muted",
                    )}
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                      {medal.earned ? (
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      ) : (
                        <>
                          <rect x="5" y="11" width="14" height="10" rx="2" />
                          <path d="M8 11V7a4 4 0 1 1 8 0v4" />
                        </>
                      )}
                    </svg>
                  </span>
                  <span className="text-[10px] font-semibold leading-tight">
                    {medal.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </article>

        {/* CARD 2: Month Wrapped Summary */}
        <article className="flex flex-col justify-between gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-heading text-xl font-medium text-ink">
                Month Wrapped Summary
              </h2>
              <p className="text-xs text-muted">At a glance · {monthLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => setWrapOpen(true)}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3">
                <path d="M4.5 2.8v10.4L13 8 4.5 2.8Z" />
              </svg>
              Play Wrap
            </button>
          </div>

          {/* 4 visual stat tiles */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-sage/25 bg-sage-soft/55 p-3.5 sm:p-4">
              <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-sage-deep">
                Habit score
              </span>
              <div className="flex flex-wrap items-baseline gap-1.5">
                <span className="whitespace-nowrap tabular-nums font-heading text-xl font-medium text-ink sm:text-2xl lg:text-3xl">
                  {habitScorePct !== null ? `${habitScorePct}%` : "—"}
                </span>
                {habitScoreStatus ? (
                  <span className="inline-flex rounded-full bg-white/75 px-2 py-0.5 text-[10px] font-semibold text-sage-deep sm:text-[11px]">
                    {habitScoreStatus}
                  </span>
                ) : null}
              </div>
              <span className="truncate tabular-nums text-[11px] text-muted">
                {data.completedItems}/{data.plannedItems} done
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-mist/30 bg-mist-soft/55 p-3.5 sm:p-4">
              <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink/75">
                Total steps
              </span>
              <span className="whitespace-nowrap tabular-nums font-heading text-xl font-medium text-ink sm:text-2xl lg:text-3xl">
                {data.healthSummary.totalSteps.toLocaleString()}
              </span>
              <span className="truncate tabular-nums text-[11px] text-muted">
                {data.healthSummary.stepsDaysLogged}d logged
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-[var(--gold-border)] bg-[var(--gold-surface)] p-3.5 sm:p-4">
              <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink/75">
                Net savings
              </span>
              <span className="whitespace-nowrap tabular-nums font-heading text-xl font-medium text-ink sm:text-2xl lg:text-3xl">
                {formatCurrencyAmount(
                  data.financeSummary.netSavings,
                  data.financeSummary.currency,
                )}
              </span>
              <span className="truncate text-[11px] text-muted">
                {data.financeSummary.currency} this month
              </span>
            </div>

            <div className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-[var(--lavender-border)] bg-[var(--lavender-surface)] p-3.5 sm:p-4">
              <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink/75">
                Sleep avg
              </span>
              <span className="whitespace-nowrap tabular-nums font-heading text-xl font-medium text-ink sm:text-2xl lg:text-3xl">
                {data.healthSummary.avgSleepHours !== null
                  ? `${data.healthSummary.avgSleepHours} hrs`
                  : "—"}
              </span>
              <span className="truncate tabular-nums text-[11px] text-muted">
                Goal: {data.healthSummary.sleepTargetHours}h
              </span>
            </div>
          </div>

          {/* 5 Interactive Stars Rating */}
          <div className="flex flex-col gap-2.5 rounded-2xl border border-divider/65 bg-bg/55 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">
                Your rating: {rating > 0 ? `${rating} / 5 stars` : "Tap to rate"}
              </span>
              <div className="flex items-center gap-0.5" role="group" aria-label="Rate this month">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`${star} star${star === 1 ? "" : "s"}`}
                    aria-pressed={rating >= star}
                    onClick={() => setRating(star)}
                    className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full transition hover:bg-divider/40 cursor-pointer"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill={rating >= star ? "#C9A045" : "none"}
                      stroke={rating >= star ? "#C9A045" : "currentColor"}
                      strokeWidth="1.8"
                      className="h-5 w-5 text-muted"
                    >
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              aria-label="How this month felt"
              placeholder="e.g. Felt productive, though weekends threw me off"
              value={sentiment}
              onChange={(e) => setSentiment(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-transparent bg-surface px-3.5 text-xs text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:ring-4 focus:ring-sage/15"
            />
          </div>
        </article>
      </section>

      {/* BOTTOM ROW: Smart Guider (55% = 7/12) | What's Next & Celebration (45% = 5/12) */}
      <section className="grid gap-5 laptop:grid-cols-12">
        {/* CARD 3: Smart Guider */}
        <article className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-6 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-7 tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 text-sage-deep">
                <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" />
              </svg>
              <h2 className="font-heading text-xl font-medium text-ink">
                Smart Guider: Gaps, Mistakes &amp; How to Overcome
              </h2>
            </div>
            <span className="rounded-full bg-sage-soft px-2.5 py-0.5 text-[11px] font-semibold text-sage-deep">
              Live data analysis
            </span>
          </div>

          {/* Mistakes Spotted This Month */}
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Mistakes spotted this month
            </h3>
            <ol className="flex flex-col gap-2">
              {guider.mistakes.map((mistake, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 rounded-2xl border border-apricot/30 bg-apricot-soft/35 px-3.5 py-2.5 text-xs leading-relaxed text-ink"
                >
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface text-[10px] font-bold text-ink">
                    {idx + 1}
                  </span>
                  <span>{mistake}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Real Gap Analysis Bars */}
          <div className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Real gap analysis (planned vs. actual)
            </h3>
            <div className="flex flex-col gap-3">
              {guider.gaps.map((gap) => (
                <div key={gap.id} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink">{gap.label}</span>
                    <span className="tabular-nums text-muted">
                      {gap.actualLabel} vs {gap.targetLabel} ·{" "}
                      <span
                        className={cn(
                          "font-semibold",
                          gap.tone === "sage"
                            ? "text-sage-deep"
                            : gap.tone === "coral"
                              ? "text-danger"
                              : "text-ink",
                        )}
                      >
                        {gap.deltaLabel}
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-divider/55">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-300 motion-reduce:transition-none",
                        gap.tone === "sage"
                          ? "bg-sage-deep"
                          : gap.tone === "coral"
                            ? "bg-danger/80"
                            : "bg-apricot",
                      )}
                      style={{ width: `${Math.max(gap.pct > 0 ? 5 : 0, gap.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3 Clickable Action Cards */}
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
              How to overcome &amp; actions for next month
            </h3>
            <div className="grid gap-2.5 tablet:grid-cols-3">
              {guider.actions.map((action) => {
                const picked = selectedActions.includes(action.id);
                return (
                  <button
                    key={action.id}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => toggleActionCard(action.id)}
                    className={cn(
                      "flex min-h-[100px] flex-col gap-1.5 rounded-2xl border p-3 text-left transition cursor-pointer",
                      picked
                        ? "border-sage-deep bg-sage-soft/70 shadow-[var(--shadow-1)]"
                        : "border-divider/70 bg-surface/75 hover:border-sage/50",
                    )}
                  >
                    <span className="flex items-center justify-between gap-1 text-xs font-semibold text-ink">
                      <span>{action.title}</span>
                      {picked ? (
                        <span className="text-sage-deep" aria-hidden="true">✓</span>
                      ) : null}
                    </span>
                    <span className="text-[11px] leading-relaxed text-muted">
                      {action.body}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="rounded-xl border border-sage/25 bg-sage-soft/55 px-4 py-2.5 text-xs font-medium text-ink">
            {guider.summaryTip}
          </p>
        </article>

        {/* CARD 4: What's Next & Monthly Celebration */}
        <article className="flex flex-col justify-between gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-6 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-5 tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-col gap-4">
            <h2 className="font-heading text-xl font-medium text-ink">
              What&apos;s next &amp; celebration
            </h2>

            {/* Wins to Celebrate */}
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                Wins to celebrate
              </h3>
              {wins.length === 0 ? (
                <p className="text-xs text-muted">
                  Every small day logged counts — keep going!
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {wins.map((win, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 rounded-xl bg-sage-soft/50 px-3 py-2 text-xs font-medium text-ink"
                    >
                      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sage-deep">
                        <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                      </svg>
                      <span>{win}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Reflection journaling textarea */}
            <Textarea
              id="reset-journal"
              label="What I learned & what I'll do differently"
              placeholder="Write a calm note to your next-month self..."
              value={journal}
              onChange={(e) => setJournal(e.target.value)}
              disabled={saving}
              rows={5}
            />

            {/* Carry forward checkbox */}
            <label className="flex min-h-[44px] items-center gap-2.5 text-xs font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={carryForwardGoals}
                onChange={(e) => setCarryForwardGoals(e.target.checked)}
                className="h-4 w-4 accent-sage-deep"
              />
              <span>Carry forward uncompleted goals to next month</span>
            </label>
          </div>

          <div className="flex flex-col gap-2 border-t border-divider/65 pt-4">
            <Button
              loading={saving}
              onClick={() => void persistReset({ complete: true })}
              className="w-full rounded-full"
            >
              {completedAt
                ? `${monthLabel} locked & celebrated`
                : `Lock & celebrate ${monthLabel}`}
            </Button>

            <div className="flex items-center justify-between gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => void persistReset({ complete: false })}
              >
                Save draft
              </Button>
              {completedAt ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => void handleReopen()}
                >
                  Reopen reset
                </Button>
              ) : null}
            </div>
          </div>
        </article>
      </section>

      <MonthlyWrapStory
        open={wrapOpen}
        data={data}
        monthLabel={monthLabel}
        rating={rating}
        onClose={() => setWrapOpen(false)}
        onToast={(message, tone) => show({ message, tone: tone ?? "success" })}
      />

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
