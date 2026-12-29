"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/shared/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { ProgressBar } from "@/components/ui/progress-bar";
import {
  buildMonthGridDays,
  formatMonthYearTitle,
  getOrderedWeekdayLabels,
} from "@/lib/calendar/helpers";
import { stepProgressAnchor } from "@/lib/data/progress-stats";
import {
  formatDateByPattern,
  formatDateDisplay,
  toCalendarDateParts,
} from "@/lib/dates";
import { cn } from "@/lib/utils/cn";
import type { CalendarDate, SupportedDateFormat, WeekStart } from "@/types/date";
import type {
  DailyScorePoint,
  ProgressData,
  ProgressPeriod,
} from "@/types/progress";

export interface ProgressClientProps {
  data: ProgressData;
  weekStart: WeekStart;
  dateFormat: SupportedDateFormat;
}

const PERIOD_TABS: ReadonlyArray<{ id: ProgressPeriod; label: string }> = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
];

function getHeatClass(point: DailyScorePoint | undefined): string {
  // Days with nothing planned stay visibly empty/outlined (never shown as 0%).
  if (!point || point.planned === 0 || point.percentage === null) {
    return "border-divider bg-transparent text-muted/70";
  }
  if (point.percentage >= 80) {
    return "border-transparent bg-sage-deep text-btn-primary-fg";
  }
  if (point.percentage >= 40) {
    return "border-transparent bg-sage text-btn-primary-fg";
  }
  if (point.percentage > 0) {
    return "border-transparent bg-sage-soft text-ink";
  }
  // Planned > 0 with 0% done: resting outlined neutral tint (no harsh red guilt).
  return "border-divider bg-surface-raised text-ink";
}

function formatPeriodTitle(
  period: ProgressPeriod,
  anchorDate: CalendarDate,
  rangeStart: CalendarDate,
  rangeEnd: CalendarDate,
  dateFormat: SupportedDateFormat,
): string {
  const parts = toCalendarDateParts(anchorDate);
  if (period === "year" && parts) return String(parts.year);
  if (period === "month" && parts) return formatMonthYearTitle(parts.year, parts.month);
  return `${formatDateByPattern(rangeStart, dateFormat)} – ${formatDateByPattern(rangeEnd, dateFormat)}`;
}

export function ProgressClient({
  data,
  weekStart,
  dateFormat,
}: ProgressClientProps) {
  const router = useRouter();
  const scoreByDate = new Map<string, DailyScorePoint>();
  for (const s of data.scores) {
    scoreByDate.set(s.localDate, s);
  }

  const navigate = (nextPeriod: ProgressPeriod, nextDate: CalendarDate) => {
    router.push(`/progress?period=${nextPeriod}&date=${nextDate}`);
  };

  const parts = toCalendarDateParts(data.anchorDate) ?? { year: 2026, month: 12, day: 29 };
  const monthGrid = buildMonthGridDays(parts.year, parts.month, weekStart);
  const weekdayLabels = getOrderedWeekdayLabels(weekStart);

  return (
    <div className="flex flex-col gap-6">
      {/* Toolbar: period tabs + prev/next/today */}
      <div className="flex flex-col gap-4 tablet:flex-row tablet:items-center tablet:justify-between">
        <div
          role="tablist"
          aria-label="Progress time range"
          className="inline-flex w-fit items-center gap-1 rounded-full border border-divider bg-surface p-1"
        >
          {PERIOD_TABS.map((tab) => {
            const selected = data.period === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => navigate(tab.id, data.anchorDate)}
                className={cn(
                  "min-h-[44px] rounded-full px-4 text-xs font-semibold transition-colors cursor-pointer",
                  selected
                    ? "bg-btn-primary-bg text-btn-primary-fg"
                    : "text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <IconButton
            aria-label="Previous period"
            variant="secondary"
            onClick={() =>
              navigate(
                data.period,
                stepProgressAnchor(data.anchorDate, data.period, -1),
              )
            }
            icon={
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M12.5 5L7.5 10L12.5 15" />
              </svg>
            }
          />
          <IconButton
            aria-label="Next period"
            variant="secondary"
            onClick={() =>
              navigate(
                data.period,
                stepProgressAnchor(data.anchorDate, data.period, 1),
              )
            }
            icon={
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M7.5 5L12.5 10L7.5 15" />
              </svg>
            }
          />
          <span className="tabular-nums px-1 text-sm font-medium text-ink">
            {formatPeriodTitle(
              data.period,
              data.anchorDate,
              data.range.start,
              data.range.end,
              dateFormat,
            )}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate(data.period, data.today)}
          >
            Today
          </Button>
        </div>
      </div>

      {/* Plain-English summary sentence from real numbers */}
      <p className="font-heading text-xl font-medium leading-snug text-ink">
        {data.summarySentence}
      </p>

      {data.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* KPI cards */}
      <section aria-label="Progress highlights" className="grid gap-3 tablet:grid-cols-2 laptop:grid-cols-4">
        <Card padding="md" className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Success rate</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.successRate !== null ? `${Math.round(data.successRate)}%` : "—"}
          </span>
          <span className="text-xs text-muted">
            Finished days only (today excluded)
          </span>
        </Card>

        <Card padding="md" className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Best streak</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.streaks ? `${data.streaks.bestStreak}d` : "—"}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.streaks ? `Current: ${data.streaks.currentStreak} days` : "Unavailable"}
          </span>
        </Card>

        <Card padding="md" className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Points &amp; level</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.points ? data.points.points : "—"}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.points
              ? `Level ${data.points.level} · ${data.points.toNext} to next`
              : "Unavailable"}
          </span>
        </Card>

        <Card padding="md" className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Completed items</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.periodPlanned > 0 ? `${data.periodDone}/${data.periodPlanned}` : "—"}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.periodAveragePct !== null
              ? `${Math.round(data.periodAveragePct)}% daily avg`
              : "Nothing planned"}
          </span>
        </Card>
      </section>

      {/* PERIOD VISUALIZATION */}
      <Card padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-xl font-medium text-ink">
            {data.period === "week"
              ? "Daily completion"
              : data.period === "month"
                ? "Monthly heat map"
                : "Monthly trend"}
          </h2>
          {data.period === "month" ? (
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[4px] border border-divider bg-transparent" />
                Empty
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[4px] bg-sage-soft" />
                1–39%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[4px] bg-sage" />
                40–79%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[4px] bg-sage-deep" />
                80–100%
              </span>
            </div>
          ) : null}
        </div>

        {/* WEEK BAR CHART */}
        {data.period === "week" ? (
          <div className="grid grid-cols-7 gap-2 pt-2 tablet:gap-4" role="img" aria-label="Weekly daily completion bar chart">
            {data.scores.map((point) => {
              const hasPlan = point.planned > 0 && point.percentage !== null;
              const pct = hasPlan ? Math.max(0, Math.min(100, point.percentage ?? 0)) : 0;
              const dayParts = toCalendarDateParts(point.localDate);
              return (
                <div
                  key={point.localDate}
                  className="flex flex-col items-center gap-2"
                >
                  <span className="tabular-nums text-[11px] font-medium text-muted">
                    {hasPlan ? `${Math.round(pct)}%` : "—"}
                  </span>
                  <div className="flex h-36 w-full max-w-[48px] items-end rounded-[10px] border border-divider bg-bg/60 p-1">
                    {hasPlan ? (
                      <div
                        className={cn(
                          "w-full rounded-[6px] transition-[height] duration-[var(--duration-standard)]",
                          pct >= 80
                            ? "bg-sage-deep"
                            : pct >= 40
                              ? "bg-sage"
                              : "bg-mist",
                        )}
                        style={{ height: `${Math.max(4, pct)}%` }}
                        title={`${formatDateDisplay(point.localDate, "short")}: ${point.done}/${point.planned} (${Math.round(pct)}%)`}
                      />
                    ) : null}
                  </div>
                  <span className="tabular-nums text-xs font-medium text-ink">
                    {dayParts ? `${dayParts.day}` : ""}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* MONTH HEAT MAP */}
        {data.period === "month" ? (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-muted">
              {weekdayLabels.map((lbl) => (
                <span key={lbl}>{lbl}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {monthGrid.map((cell) => {
                const cellParts = toCalendarDateParts(cell);
                const inMonth = cellParts?.month === parts.month;
                const point = scoreByDate.get(cell);
                const label =
                  point && point.planned > 0 && point.percentage !== null
                    ? `${formatDateDisplay(cell, "short")}: ${point.done}/${point.planned} (${Math.round(point.percentage)}%)`
                    : `${formatDateDisplay(cell, "short")}: nothing planned`;

                return (
                  <div
                    key={cell}
                    title={label}
                    aria-label={label}
                    className={cn(
                      "flex min-h-[44px] flex-col items-center justify-center rounded-[10px] border text-xs font-medium tabular-nums",
                      inMonth ? getHeatClass(point) : "border-transparent opacity-25",
                    )}
                  >
                    <span>{cellParts?.day}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* YEAR 12-MONTH CHART */}
        {data.period === "year" ? (
          <div className="grid grid-cols-6 gap-2 pt-2 tablet:grid-cols-12" role="img" aria-label="Monthly completion averages for the year">
            {data.monthlyBuckets.map((bucket) => {
              const hasData = bucket.activeDays > 0 && bucket.percentage !== null;
              const pct = hasData ? Math.max(0, Math.min(100, bucket.percentage ?? 0)) : 0;
              return (
                <div
                  key={bucket.month}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="tabular-nums text-[10px] font-medium text-muted">
                    {hasData ? `${Math.round(pct)}%` : "—"}
                  </span>
                  <div className="flex h-36 w-full max-w-[36px] items-end rounded-[8px] border border-divider bg-bg/60 p-0.5">
                    {hasData ? (
                      <div
                        className={cn(
                          "w-full rounded-[5px]",
                          pct >= 80
                            ? "bg-sage-deep"
                            : pct >= 40
                              ? "bg-sage"
                              : "bg-mist",
                        )}
                        style={{ height: `${Math.max(4, pct)}%` }}
                        title={`${bucket.label}: ${bucket.done}/${bucket.planned} (${Math.round(pct)}%)`}
                      />
                    ) : null}
                  </div>
                  <span className="text-[11px] font-medium text-ink">
                    {bucket.label}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
      </Card>

      {/* HABIT CONSISTENCY & TASK BREAKDOWN */}
      <div className="grid gap-6 laptop:grid-cols-3">
        <Card padding="lg" className="flex flex-col gap-4 laptop:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-xl font-medium text-ink">
              Habit consistency
            </h2>
            {data.strongestHabit ? (
              <Badge tone="sage">Strongest: {data.strongestHabit.name}</Badge>
            ) : null}
          </div>

          {data.habitRows.length === 0 ? (
            <EmptyState
              title="No scheduled habits in this range"
              description="Days without scheduled habits are never counted as missed."
            />
          ) : (
            <div className="flex flex-col gap-4">
              {data.habitRows.map((row) => (
                <div key={row.habitId} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-ink">
                      {row.name}
                    </span>
                    <span className="tabular-nums text-xs text-muted">
                      {row.doneDays}/{row.dueDays} ·{" "}
                      {row.percentage !== null ? `${Math.round(row.percentage)}%` : "—"}
                    </span>
                  </div>
                  <ProgressBar
                    value={row.percentage ?? 0}
                    max={100}
                    label={`${row.name} consistency`}
                  />
                </div>
              ))}
              {data.weakestHabit ? (
                <p className="text-xs text-muted">
                  Needs the most focus: <span className="font-medium text-ink">{data.weakestHabit.name}</span> ({Math.round(data.weakestHabit.percentage ?? 0)}%).
                </p>
              ) : null}
            </div>
          )}
        </Card>

        <Card padding="lg" className="flex flex-col gap-4">
          <h2 className="font-heading text-xl font-medium text-ink">Tasks</h2>
          <div className="divide-y divide-divider">
            <div className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-muted">Planned in period</span>
              <span className="tabular-nums font-semibold text-ink">
                {data.taskSummary.total}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-muted">Completed</span>
              <span className="tabular-nums font-semibold text-success">
                {data.taskSummary.done}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-muted">Pending</span>
              <span className="tabular-nums font-semibold text-ink">
                {data.taskSummary.pending}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-muted">Overdue</span>
              <span
                className={cn(
                  "tabular-nums font-semibold",
                  data.taskSummary.overdue > 0 ? "text-danger" : "text-muted",
                )}
              >
                {data.taskSummary.overdue}
              </span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
