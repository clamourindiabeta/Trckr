"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/shared/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { formatDateByPattern } from "@/lib/dates";
import { cn } from "@/lib/utils/cn";
import {
  PLANT_STAGE_LABELS,
  getDeterministicPlantVariant,
} from "@/lib/year-garden/helpers";
import type { SupportedDateFormat } from "@/types/date";
import type {
  GardenDayCell,
  GardenMonthBed,
  PlantStage,
  YearGardenData,
} from "@/types/year-garden";
import { PlantSprite } from "./plant-sprite";

export interface YearGardenClientProps {
  data: YearGardenData;
  dateFormat: SupportedDateFormat;
}

type ViewMode = "garden" | "dots";

const LEGEND_STAGES: ReadonlyArray<PlantStage> = [
  "soil",
  "seed",
  "sprout",
  "leaf",
  "flower",
];

function getDotColorClass(stage: PlantStage): string {
  switch (stage) {
    case "flower":
      return "bg-sage-deep";
    case "leaf":
      return "bg-sage";
    case "sprout":
      return "bg-sage-soft border border-sage/50";
    case "seed":
      return "bg-surface-raised border border-muted/40";
    default:
      return "bg-transparent border border-divider";
  }
}

export function YearGardenClient({ data, dateFormat }: YearGardenClientProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<ViewMode>("garden");
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<GardenDayCell | null>(null);

  const navigateYear = (nextYear: number) => {
    if (nextYear < 2000 || nextYear > data.currentYear) return;
    setSelectedMonth(null);
    setSelectedDay(null);
    router.push(`/year?year=${nextYear}`);
  };

  const focusedBed: GardenMonthBed | null =
    selectedMonth !== null
      ? data.beds.find((b) => b.month === selectedMonth) ?? null
      : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Year switcher + Garden / Dots toggle */}
      <div className="flex flex-col gap-3 tablet:flex-row tablet:items-center tablet:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <IconButton
            aria-label="Previous year"
            variant="secondary"
            disabled={data.year <= 2000}
            onClick={() => navigateYear(data.year - 1)}
            icon={
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M12.5 5L7.5 10L12.5 15" />
              </svg>
            }
          />
          <span className="tabular-nums px-2 font-heading text-2xl font-medium text-ink">
            {data.year}
          </span>
          <IconButton
            aria-label="Next year"
            variant="secondary"
            disabled={data.year >= data.currentYear}
            onClick={() => navigateYear(data.year + 1)}
            icon={
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M7.5 5L12.5 10L7.5 15" />
              </svg>
            }
          />
          {data.year !== data.currentYear ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigateYear(data.currentYear)}
            >
              This year
            </Button>
          ) : null}
          <span className="tabular-nums text-xs text-muted">
            {data.totalDaysInYear} planting spots
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Year garden display mode"
          className="inline-flex w-fit items-center gap-1 rounded-full border border-divider bg-surface p-1"
        >
          {(["garden", "dots"] as const).map((mode) => {
            const selected = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setViewMode(mode)}
                className={cn(
                  "min-h-[44px] rounded-full px-4 text-xs font-semibold transition-colors cursor-pointer",
                  selected
                    ? "bg-btn-primary-bg text-btn-primary-fg"
                    : "text-muted hover:text-ink",
                )}
              >
                {mode === "garden" ? "Garden" : "Dots"}
              </button>
            );
          })}
        </div>
      </div>

      {data.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* Yearly summary strip */}
      <section aria-label="Year summary" className="grid gap-3 tablet:grid-cols-2 laptop:grid-cols-4">
        <Card padding="md" className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Yearly consistency</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.yearlyConsistencyPct !== null
              ? `${Math.round(data.yearlyConsistencyPct)}%`
              : "—"}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.flowerDays} flower {data.flowerDays === 1 ? "day" : "days"} (80%+)
          </span>
        </Card>
        <Card padding="md" className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Completed in {data.year}</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.totalHabitsDone + data.totalTasksDone}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.totalHabitsDone} habits · {data.totalTasksDone} tasks
          </span>
        </Card>
        <Card padding="md" className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Points &amp; streak</span>
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {data.yearPoints} pts
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.streaks ? `Best streak: ${data.streaks.bestStreak}d` : "Streak unavailable"}
          </span>
        </Card>
        <Card padding="md" className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Best month &amp; goals</span>
          <span className="font-heading text-2xl font-medium text-ink">
            {data.bestMonth ? data.bestMonth.label : "—"}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {data.bestMonth && data.bestMonth.consistencyPct !== null
              ? `${Math.round(data.bestMonth.consistencyPct)}% avg · `
              : ""}
            {data.completedGoalsInYear} goals done
          </span>
        </Card>
      </section>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[var(--radius-input)] border border-divider bg-surface/70 px-4 py-2.5 text-xs text-muted">
        {LEGEND_STAGES.map((stage) => (
          <span key={stage} className="inline-flex items-center gap-1.5">
            {viewMode === "garden" ? (
              <PlantSprite stage={stage} />
            ) : (
              <span className={cn("h-3 w-3 rounded-full", getDotColorClass(stage))} />
            )}
            <span>{PLANT_STAGE_LABELS[stage]}</span>
          </span>
        ))}
      </div>

      {/* 12 MONTHLY GARDEN BEDS */}
      <section aria-label="12 monthly garden beds" className="grid gap-4 tablet:grid-cols-2 laptop:grid-cols-3">
        {data.beds.map((bed) => {
          const isFocused = selectedMonth === bed.month;
          return (
            <Card
              key={bed.month}
              padding="md"
              className={cn(
                "flex flex-col gap-3 transition-[border-color,box-shadow] duration-[var(--duration-quick)]",
                isFocused && "border-sage-deep shadow-[var(--shadow-2)]",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonth((prev) => (prev === bed.month ? null : bed.month))
                  }
                  aria-expanded={isFocused}
                  className="inline-flex min-h-[44px] items-center gap-2 text-left cursor-pointer"
                >
                  <span className="font-heading text-lg font-medium text-ink">
                    {bed.fullLabel}
                  </span>
                  <span className="tabular-nums text-xs text-muted">
                    {bed.consistencyPct !== null
                      ? `${Math.round(bed.consistencyPct)}%`
                      : "—"}
                  </span>
                </button>
                <span className="tabular-nums text-[11px] font-medium text-muted">
                  {bed.points} pts
                </span>
              </div>

              {/* Soil bed grid of days */}
              <div
                className={cn(
                  "grid gap-1 rounded-[14px] border border-divider/70 bg-bg/60 p-2",
                  viewMode === "garden" ? "grid-cols-7" : "grid-cols-7",
                )}
              >
                {bed.days.map((cell) => {
                  const variant = getDeterministicPlantVariant(cell.localDate);
                  const ariaText = `${formatDateByPattern(cell.localDate, dateFormat)}: ${
                    cell.isFuture
                      ? "upcoming"
                      : cell.planned === 0
                        ? "no plan"
                        : `${cell.done} of ${cell.planned} done (${Math.round(cell.percentage ?? 0)}%), ${cell.stage}`
                  }`;

                  return (
                    <button
                      key={cell.localDate}
                      type="button"
                      onClick={() => setSelectedDay(cell)}
                      aria-label={ariaText}
                      title={ariaText}
                      className={cn(
                        "flex items-center justify-center rounded-lg outline-none transition-transform duration-[var(--duration-instant)] hover:scale-110 focus-visible:ring-2 focus-visible:ring-sage cursor-pointer",
                        viewMode === "garden"
                          ? "min-h-[34px] min-w-[28px]"
                          : "min-h-[30px] min-w-[28px]",
                        cell.localDate === data.today && "ring-1 ring-sage-deep bg-sage-soft/50",
                        cell.isFuture && "opacity-35",
                      )}
                    >
                      {viewMode === "garden" ? (
                        <PlantSprite
                          stage={cell.stage}
                          tiltDeg={variant.tiltDeg}
                          scale={variant.scale}
                          petalTone={variant.petalTone}
                        />
                      ) : (
                        <span
                          className={cn(
                            "h-3.5 w-3.5 rounded-full",
                            getDotColorClass(cell.stage),
                          )}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-muted tabular-nums">
                <span>
                  {bed.habitsDone} habits · {bed.tasksDone} tasks
                </span>
                <Link
                  href={`/calendar?date=${bed.monthStart}&view=month`}
                  className="font-medium text-sage-deep hover:underline"
                >
                  Open month
                </Link>
              </div>
            </Card>
          );
        })}
      </section>

      {/* Focused month quick banner */}
      {focusedBed ? (
        <Card padding="md" className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="font-heading text-lg font-medium text-ink">
              {focusedBed.fullLabel} {data.year}
            </span>
            <span className="tabular-nums text-xs text-muted">
              {focusedBed.activeDays} active days · {focusedBed.flowerDays} flowers ·{" "}
              {focusedBed.doneItems}/{focusedBed.plannedItems} items completed ·{" "}
              {focusedBed.points} points
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/progress?period=month&date=${focusedBed.monthStart}`}
              className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface-raised"
            >
              View progress
            </Link>
            <Button size="sm" variant="ghost" onClick={() => setSelectedMonth(null)}>
              Close
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Display-only milestones calculated from real activity */}
      <section aria-label="Year milestones" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-2xl font-medium text-ink">Milestones</h2>
          <span className="text-xs text-muted">Calculated from your activity</span>
        </div>
        <div className="grid gap-3 tablet:grid-cols-2 laptop:grid-cols-5">
          {data.milestones.map((m) => (
            <Card
              key={m.id}
              padding="md"
              className={cn(
                "flex flex-col justify-between gap-2",
                m.achieved && "border-sage/50 bg-success-bg/40",
              )}
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={m.achieved ? "sage" : "neutral"}>
                    {m.achieved ? "Reached" : "In progress"}
                  </Badge>
                </div>
                <h3 className="font-heading text-base font-medium text-ink">{m.title}</h3>
                <p className="text-xs text-muted">{m.detail}</p>
              </div>
              <span className="tabular-nums text-xs font-semibold text-ink">
                {m.progressText}
              </span>
            </Card>
          ))}
        </div>
      </section>

      {/* Daily Details Dialog */}
      <Dialog
        open={Boolean(selectedDay)}
        onClose={() => setSelectedDay(null)}
        variant="sheet"
        title={
          selectedDay
            ? formatDateByPattern(selectedDay.localDate, dateFormat)
            : "Day details"
        }
        description={
          selectedDay ? PLANT_STAGE_LABELS[selectedDay.stage] : undefined
        }
      >
        {selectedDay ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-4 rounded-[var(--radius-input)] border border-divider bg-bg/60 p-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface shadow-[var(--shadow-1)]">
                <PlantSprite stage={selectedDay.stage} scale={1.2} />
              </div>
              <div className="flex flex-col">
                <span className="tabular-nums font-heading text-xl font-medium text-ink">
                  {selectedDay.planned > 0 && selectedDay.percentage !== null
                    ? `${Math.round(selectedDay.percentage)}%`
                    : "No plan"}
                </span>
                <span className="tabular-nums text-xs text-muted">
                  {selectedDay.planned > 0
                    ? `${selectedDay.done} of ${selectedDay.planned} done · ${selectedDay.points} pts`
                    : "Empty days are never counted as missed."}
                </span>
              </div>
            </div>

            {selectedDay.habitItems.length === 0 && selectedDay.taskItems.length === 0 ? (
              <EmptyState
                title={selectedDay.isFuture ? "Upcoming day" : "Quiet day"}
                description={
                  selectedDay.isFuture
                    ? "Future planting spots wait until the day arrives."
                    : "No completed habits or tasks were recorded on this day."
                }
              />
            ) : (
              <div className="flex flex-col gap-4">
                {selectedDay.habitItems.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <h3 className="font-heading text-base font-medium text-ink">
                      Completed habits ({selectedDay.habitsDoneCount})
                    </h3>
                    <ul className="divide-y divide-divider border-y border-divider text-sm">
                      {selectedDay.habitItems.map((h) => (
                        <li key={h.id} className="flex items-center justify-between py-2">
                          <span className="truncate text-ink">{h.title}</span>
                          <Badge tone="sage">Done</Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {selectedDay.taskItems.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <h3 className="font-heading text-base font-medium text-ink">
                      Tasks ({selectedDay.tasksDoneCount}/{selectedDay.taskItems.length} done)
                    </h3>
                    <ul className="divide-y divide-divider border-y border-divider text-sm">
                      {selectedDay.taskItems.map((t) => (
                        <li key={t.id} className="flex items-center justify-between py-2">
                          <span className={cn("truncate", t.done ? "text-ink" : "text-muted")}>
                            {t.title}
                          </span>
                          <Badge tone={t.done ? "sage" : "neutral"}>
                            {t.done ? "Done" : "Open"}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-divider pt-4">
              <Link
                href={`/habits?date=${selectedDay.localDate}`}
                className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface-raised"
              >
                Habits
              </Link>
              <Link
                href={`/calendar?date=${selectedDay.localDate}&view=day`}
                className="inline-flex min-h-[44px] items-center rounded-full bg-btn-primary-bg px-4 text-xs font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
              >
                Open in calendar
              </Link>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
