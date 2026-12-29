"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { ContributionHeatmapData } from "@/lib/data/progress-heatmap";
import { cn } from "@/lib/utils/cn";
import type {
  ProgressData,
  ProgressPeriod,
  TrajectoryDayPoint,
} from "@/types/progress";
import { ContributionHeatmap } from "./contribution-heatmap";

export interface ProgressRedesignClientProps {
  data: ProgressData;
  heatmap?: ContributionHeatmapData | null;
}

type ProgressTab = "overview" | "matrix" | "milestones" | "insights";

const PERIOD_OPTIONS: ReadonlyArray<{ id: ProgressPeriod; label: string }> = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
];

const VIEW_TABS: ReadonlyArray<{ id: ProgressTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "matrix", label: "Habit Matrix" },
  { id: "milestones", label: "Milestones" },
  { id: "insights", label: "Insights" },
];

function buildPolyline(
  points: ReadonlyArray<TrajectoryDayPoint>,
  getter: (p: TrajectoryDayPoint) => number | null,
  width: number,
  height: number,
  padX: number,
  padY: number,
): string {
  const usableW = Math.max(1, width - padX * 2);
  const usableH = Math.max(1, height - padY * 2);
  const count = Math.max(1, points.length - 1);
  const coords: string[] = [];
  points.forEach((pt, idx) => {
    const val = getter(pt);
    if (val === null) return;
    const x = padX + (idx / count) * usableW;
    const y = padY + (1 - Math.max(0, Math.min(100, val)) / 100) * usableH;
    coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  return coords.join(" ");
}

function buildAreaPath(
  points: ReadonlyArray<TrajectoryDayPoint>,
  getter: (p: TrajectoryDayPoint) => number | null,
  width: number,
  height: number,
  padX: number,
  padY: number,
): string {
  const usableW = Math.max(1, width - padX * 2);
  const usableH = Math.max(1, height - padY * 2);
  const count = Math.max(1, points.length - 1);
  const valid: Array<{ x: number; y: number }> = [];
  points.forEach((pt, idx) => {
    const val = getter(pt);
    if (val === null) return;
    valid.push({
      x: padX + (idx / count) * usableW,
      y: padY + (1 - Math.max(0, Math.min(100, val)) / 100) * usableH,
    });
  });
  if (valid.length < 2) return "";
  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  const base = height - padY;
  const line = valid.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  return `M ${first.x.toFixed(1)} ${base} ${line} L ${last.x.toFixed(1)} ${base} Z`;
}

function InsightGlyph({ id }: { id: "best-day" | "peak-habit" | "gap" | "tip" }) {
  switch (id) {
    case "best-day":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-[#C9A045]">
          <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" />
          <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
        </svg>
      );
    case "peak-habit":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-sage-deep">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      );
    case "gap":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-apricot">
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      );
    case "tip":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-mist">
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="12" cy="12" r="1" fill="currentColor" />
        </svg>
      );
  }
}

export function ProgressRedesignClient({ data, heatmap }: ProgressRedesignClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [pendingPeriod, setPendingPeriod] = useState<ProgressPeriod | null>(null);
  const [activeTab, setActiveTab] = useState<ProgressTab>("overview");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const activePeriod: ProgressPeriod = isPending && pendingPeriod ? pendingPeriod : data.period;

  const handleSelectPeriod = (nextPeriod: ProgressPeriod) => {
    if (nextPeriod === activePeriod) return;
    setPendingPeriod(nextPeriod);
    setHoveredIdx(null);
    startTransition(() => {
      router.push(`/progress?period=${nextPeriod}`, { scroll: false });
    });
  };

  const analytics = data.analytics;
  const momentumScore = analytics?.momentumScore ?? Math.round(data.periodAveragePct ?? 0);
  const ascentMeters = analytics?.ascentMeters ?? 0;
  const ascentPeakMeters = analytics?.ascentPeakMeters ?? 5000;
  const ascentPct = analytics?.ascentPct ?? 0;
  const trajectory = useMemo(
    () => analytics?.trajectory ?? [],
    [analytics?.trajectory],
  );
  const last7Trajectory = trajectory.slice(-7);

  const activePoint =
    hoveredIdx !== null && trajectory[hoveredIdx]
      ? trajectory[hoveredIdx]
      : trajectory.length > 0
        ? trajectory[trajectory.length - 1]
        : null;

  const r = 32;
  const circ = 2 * Math.PI * r;
  const momOffset = circ * (1 - Math.max(0, Math.min(100, momentumScore)) / 100);

  // Mountain ascent climber interpolation along path (base 28,96 -> summit 172,22)
  const climbT = Math.max(0, Math.min(1, ascentPct / 100));
  const climberX = 28 + (172 - 28) * climbT;
  const climberY = 96 - (96 - 22) * climbT - Math.sin(climbT * Math.PI) * 14;

  const chartW = 540;
  const chartH = 190;
  const habitsLine = useMemo(
    () => buildPolyline(trajectory, (p) => p.habitsPct, chartW, chartH, 16, 18),
    [trajectory],
  );
  const habitsArea = useMemo(
    () => buildAreaPath(trajectory, (p) => p.habitsPct, chartW, chartH, 16, 18),
    [trajectory],
  );
  const healthLine = useMemo(
    () => buildPolyline(trajectory, (p) => p.healthPct, chartW, chartH, 16, 18),
    [trajectory],
  );
  const tasksLine = useMemo(
    () => buildPolyline(trajectory, (p) => p.tasksPct, chartW, chartH, 16, 18),
    [trajectory],
  );

  const rangeLabel = useMemo(() => {
    const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(
        new Date(`${iso}T12:00:00Z`),
      );
    if (data.period === "year") return data.range.start.slice(0, 4);
    if (data.period === "month") {
      return fmt(data.range.start, { month: "long", year: "numeric" });
    }
    return `${fmt(data.range.start, { day: "numeric", month: "short" })} – ${fmt(data.range.end, { day: "numeric", month: "short" })}`;
  }, [data.period, data.range.start, data.range.end]);

  const deltaLabel =
    data.deltaPoints !== null
      ? `${data.deltaPoints >= 0 ? "+" : ""}${data.deltaPoints.toFixed(1)}% from last ${data.period}`
      : "Steady start";

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Mountain-peek Header */}
      <header className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-5 py-6 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-7 tablet:py-7">
        <svg
          aria-hidden="true"
          viewBox="0 0 900 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-35"
        >
          <path
            d="M0 120 L0 70 Q170 20 350 66 T680 46 T900 72 L900 120 Z"
            fill="var(--mist)"
            fillOpacity="0.4"
          />
          <path
            d="M0 120 L0 88 Q210 50 420 82 T760 60 L900 84 L900 120 Z"
            fill="var(--sage)"
            fillOpacity="0.28"
          />
        </svg>

        <div className="relative flex flex-col gap-4 laptop:flex-row laptop:items-center laptop:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="font-heading text-3xl font-medium tracking-tight text-ink tablet:text-4xl">
              Progress
            </h1>
            <p className="text-sm text-muted">
              Your holistic trajectory, consistency trends, and habit streaks over time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 print:hidden">
            {/* Timeframe pill */}
            <div
              role="group"
              aria-label="Select timeframe"
              className="inline-flex items-center rounded-full bg-divider/45 p-1"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={activePeriod === opt.id}
                  onClick={() => handleSelectPeriod(opt.id)}
                  className={cn(
                    "min-h-[40px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition sm:min-h-[44px] cursor-pointer",
                    activePeriod === opt.id
                      ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Link
              href="/monthly-reset?wrap=1"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3">
                <path d="M4.5 2.8v10.4L13 8 4.5 2.8Z" />
              </svg>
              Monthly Wrap
            </Link>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => window.print()}
              className="rounded-full"
            >
              Export PDF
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

      {heatmap ? <ContributionHeatmap data={heatmap} /> : null}

      {/* TOP ROW: FULL-WIDTH OVERVIEW SUMMARY */}
      <section
        aria-label="Overview summary"
        aria-busy={isPending}
        className={cn(
          "flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl transition-opacity tablet:px-6",
          isPending && "opacity-70",
        )}
      >
        <div className="mx-auto h-1.5 w-12 rounded-full bg-divider/90" aria-hidden="true" />

        <div className="flex flex-col gap-5 laptop:flex-row laptop:items-center laptop:justify-between">
          {/* Left: Momentum Score Ring */}
          <div className="flex items-center gap-4">
            <div className="relative flex h-[76px] w-[76px] shrink-0 items-center justify-center">
              <svg viewBox="0 0 76 76" className="h-full w-full" aria-hidden="true">
                <circle cx="38" cy="38" r={r} fill="none" stroke="var(--divider)" strokeWidth="6.5" />
                <circle
                  cx="38"
                  cy="38"
                  r={r}
                  fill="none"
                  stroke="var(--sage-deep)"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={momOffset}
                  transform="rotate(-90 38 38)"
                  className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
                />
              </svg>
              <span className="tabular-nums absolute font-heading text-xl font-medium text-ink">
                {momentumScore}%
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-ink">Momentum Score</span>
              <span className="tabular-nums text-xs text-muted">
                {rangeLabel} · {deltaLabel}
              </span>
            </div>
          </div>

          {/* Center: 4 Key Stat Tiles */}
          <div className="grid grid-cols-2 gap-2.5 tablet:grid-cols-4">
            {[
              {
                label: "Streak",
                value: `${data.streaks?.currentStreak ?? 0} days`,
              },
              {
                label: "Consistency",
                value:
                  data.periodAveragePct !== null
                    ? `${Math.round(data.periodAveragePct)}%`
                    : "—",
              },
              {
                label: "Tasks",
                value: `${data.taskSummary.done} / ${data.taskSummary.total}`,
              },
              {
                label: "Ascent",
                value: `${ascentMeters.toLocaleString()}m`,
              },
            ].map((tile) => (
              <div
                key={tile.label}
                className="flex min-h-fit flex-col gap-0.5 rounded-2xl border border-divider/60 bg-bg/55 px-3.5 py-2.5"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                  {tile.label}
                </span>
                <span className="tabular-nums font-heading text-lg font-medium leading-tight text-ink">
                  {tile.value}
                </span>
              </div>
            ))}
          </div>

          {/* Right: View switcher tabs (single horizontal row on mobile, smooth overflow scroll if very narrow) */}
          <div
            role="tablist"
            aria-label="Progress views"
            className="no-scrollbar flex w-full max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-full bg-divider/45 p-1 sm:w-fit print:hidden"
          >
            {VIEW_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "min-h-[36px] shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition sm:min-h-[40px] sm:px-4 sm:py-2 sm:text-sm cursor-pointer",
                  activeTab === tab.id
                    ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* OVERVIEW TAB */}
      {activeTab === "overview" ? (
        <>
          {/* MIDDLE ROW: Trajectory (60% = 7/12) + Mountain Ascent (40% = 5/12) */}
          <section className={cn("grid gap-5 transition-opacity laptop:grid-cols-12", isPending && "opacity-70")}>
            {/* CARD 1: Consistency & Habit Trajectory */}
            <article className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-7 tablet:px-6">
              <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-heading text-xl font-medium text-ink">
                  Consistency &amp; habit trajectory
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-sage-deep" />
                    Habits
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#9B8CC2]" />
                    Health
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-apricot" />
                    Tasks
                  </span>
                </div>
              </div>

              {/* SVG Area/Line Chart */}
              <div className="relative overflow-hidden rounded-2xl border border-divider/55 bg-bg/45 p-2">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="h-[190px] w-full"
                  role="img"
                  aria-label="Daily completion rate chart"
                >
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = 18 + (1 - frac) * (chartH - 36);
                    return (
                      <line
                        key={frac}
                        x1="16"
                        y1={y}
                        x2={chartW - 16}
                        y2={y}
                        stroke="var(--divider)"
                        strokeDasharray="4 4"
                      />
                    );
                  })}
                  {habitsArea ? (
                    <path d={habitsArea} fill="var(--sage)" fillOpacity="0.14" />
                  ) : null}
                  {healthLine ? (
                    <polyline
                      fill="none"
                      stroke="#9B8CC2"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={healthLine}
                    />
                  ) : null}
                  {tasksLine ? (
                    <polyline
                      fill="none"
                      stroke="var(--apricot)"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={tasksLine}
                    />
                  ) : null}
                  {habitsLine ? (
                    <polyline
                      fill="none"
                      stroke="var(--sage-deep)"
                      strokeWidth="2.8"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={habitsLine}
                    />
                  ) : null}

                  {/* Invisible hover bands for day tooltips */}
                  {trajectory.map((pt, idx) => {
                    const stepW = (chartW - 32) / Math.max(1, trajectory.length);
                    return (
                      <rect
                        key={pt.date}
                        x={16 + idx * stepW}
                        y={0}
                        width={stepW}
                        height={chartH}
                        fill="transparent"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onClick={() => setHoveredIdx(idx)}
                        className="cursor-pointer"
                      />
                    );
                  })}
                </svg>

                {activePoint ? (
                  <p className="mt-1 px-2 text-center tabular-nums text-[11px] font-medium text-muted">
                    {activePoint.label}:{" "}
                    <span className="text-ink font-semibold">
                      {activePoint.habitsPct !== null ? `${Math.round(activePoint.habitsPct)}%` : "—"}
                    </span>{" "}
                    · {activePoint.habitsDone}/{activePoint.habitsPlanned} habits ·{" "}
                    {activePoint.tasksDone} tasks done
                  </p>
                ) : null}
              </div>

              {/* Mini 7-day consistency bubble strip */}
              <div className="grid grid-cols-7 gap-2 pt-1">
                {last7Trajectory.map((pt) => {
                  const pct = pt.habitsPct ?? -1;
                  return (
                    <div key={pt.date} className="flex flex-col items-center gap-1">
                      <span
                        className={cn(
                          "flex h-9 w-9 items-center justify-center rounded-xl text-[11px] font-semibold tabular-nums",
                          pct >= 80
                            ? "bg-sage-soft text-sage-deep"
                            : pct >= 40
                              ? "bg-apricot-soft text-ink"
                              : pct >= 0
                                ? "bg-divider/55 text-muted"
                                : "border border-dashed border-divider text-muted/50",
                        )}
                      >
                        {pct >= 0 ? `${Math.round(pct)}` : "—"}
                      </span>
                      <span className="text-[10px] text-muted">{pt.label.split(" ")[1] ?? pt.label}</span>
                    </div>
                  );
                })}
              </div>
            </article>

            {/* CARD 2: Mountain Ascent & Milestones */}
            <article className="flex flex-col justify-between gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-5 tablet:px-6">
              <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

              <div>
                <h2 className="font-heading text-xl font-medium text-ink">
                  Mountain ascent &amp; milestones
                </h2>
                <p className="tabular-nums text-xs text-muted">
                  You are {(ascentPeakMeters - ascentMeters).toLocaleString()}m from the Summit ·{" "}
                  {ascentPct}% climbed
                </p>
              </div>

              {/* Mini mountain trail SVG */}
              <div className="overflow-hidden rounded-2xl border border-divider/60 bg-gradient-to-b from-mist-soft/50 to-sage-soft/35 p-3">
                <svg viewBox="0 0 210 112" className="h-[118px] w-full" aria-hidden="true">
                  <path d="M0 112 L42 62 L84 82 L144 26 L210 88 L210 112 Z" fill="var(--sage)" fillOpacity="0.24" />
                  <path d="M0 112 L68 58 L112 78 L172 22 L210 68 L210 112 Z" fill="var(--mist)" fillOpacity="0.3" />
                  {/* Dotted winding trail */}
                  <path
                    d="M28 96 Q90 66 172 22"
                    fill="none"
                    stroke="var(--ink)"
                    strokeOpacity="0.45"
                    strokeWidth="2"
                    strokeDasharray="4 4"
                  />
                  {/* Summit flag */}
                  <line x1="172" y1="22" x2="172" y2="6" stroke="var(--ink)" strokeWidth="1.8" />
                  <path d="M172 6 L186 11 L172 16 Z" fill="var(--apricot)" />
                  {/* Climber pin */}
                  <circle cx={climberX} cy={climberY} r="7" fill="var(--surface)" stroke="var(--sage-deep)" strokeWidth="3" />
                  <text x="16" y="108" className="fill-muted text-[9px] font-semibold">
                    0m
                  </text>
                  <text x="148" y="108" className="fill-ink text-[9px] font-semibold tabular-nums">
                    {ascentMeters.toLocaleString()}m / {ascentPeakMeters.toLocaleString()}m
                  </text>
                </svg>
              </div>

              {/* Milestone checklist */}
              <ul className="flex flex-col gap-2">
                {(analytics?.milestones ?? []).map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center gap-2.5 rounded-xl bg-bg/55 px-3 py-2 text-xs font-medium text-ink"
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                        m.done
                          ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                          : "border-sage/45 bg-surface",
                      )}
                    >
                      {m.done ? (
                        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                          <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                        </svg>
                      ) : null}
                    </span>
                    <span className={m.done ? "text-ink" : "text-muted"}>{m.label}</span>
                  </li>
                ))}
              </ul>
            </article>
          </section>

          {/* BOTTOM ROW: Holistic Balance (50%) + Smart Progress Insights (50%) */}
          <section className="grid gap-5 laptop:grid-cols-2">
            {/* CARD 3: Holistic Balance & Categories */}
            <article className="flex flex-col justify-between gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-6">
              <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

              <h2 className="font-heading text-xl font-medium text-ink">
                Holistic balance &amp; categories
              </h2>

              <div className="grid grid-cols-2 gap-3 tablet:grid-cols-3">
                {(analytics?.categories ?? []).map((cat) => {
                  const cr = 26;
                  const cc = 2 * Math.PI * cr;
                  const co = cc * (1 - Math.max(0, Math.min(100, cat.percentage)) / 100);
                  return (
                    <div
                      key={cat.id}
                      className="flex flex-col items-center gap-1.5 rounded-2xl border border-divider/60 bg-bg/50 p-3 text-center"
                    >
                      <div className="relative flex h-[64px] w-[64px] items-center justify-center">
                        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
                          <circle cx="32" cy="32" r={cr} fill="none" stroke="var(--divider)" strokeWidth="5.5" />
                          <circle
                            cx="32"
                            cy="32"
                            r={cr}
                            fill="none"
                            stroke={cat.color}
                            strokeWidth="5.5"
                            strokeLinecap="round"
                            strokeDasharray={cc}
                            strokeDashoffset={co}
                            transform="rotate(-90 32 32)"
                            className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
                          />
                        </svg>
                        <span className="tabular-nums absolute font-heading text-sm font-medium text-ink">
                          {cat.percentage}%
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-ink">{cat.label}</span>
                      <span className="text-[11px] text-muted">{cat.status}</span>
                    </div>
                  );
                })}
              </div>

              <p className="rounded-xl bg-bg/65 px-3.5 py-2 text-xs text-muted">
                Strongest: <span className="font-semibold text-ink">{analytics?.strongestCategory}</span> ·
                Focus area: <span className="font-semibold text-ink">{analytics?.focusCategory}</span>
              </p>
            </article>

            {/* CARD 4: Smart Progress Insights */}
            <article className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-6">
              <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

              <h2 className="font-heading text-xl font-medium text-ink">
                Smart progress insights
              </h2>

              <div className="flex flex-col gap-2.5">
                {(analytics?.insights ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 rounded-2xl border border-divider/60 bg-bg/55 p-3.5"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface shadow-[var(--shadow-1)]">
                      <InsightGlyph id={item.id} />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-semibold text-ink">
                        {item.title}
                      </span>
                      <span className="text-xs leading-relaxed text-muted">
                        {item.detail}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </article>
          </section>
        </>
      ) : null}

      {/* HABIT MATRIX TAB */}
      {activeTab === "matrix" ? (
        <section className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl">
          <h2 className="mb-4 font-heading text-xl font-medium text-ink">
            Habit consistency matrix
          </h2>
          {data.habitRows.length === 0 ? (
            <p className="text-sm text-muted">No scheduled habits in this timeframe yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {data.habitRows.map((row) => {
                const pct = Math.round(row.percentage ?? 0);
                return (
                  <div key={row.habitId} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink">{row.name}</span>
                      <span className="tabular-nums text-muted">
                        {row.doneDays}/{row.dueDays} days · {pct}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-divider/55">
                      <div
                        className="h-full rounded-full bg-sage-deep transition-all duration-300 motion-reduce:transition-none"
                        style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* MILESTONES TAB */}
      {activeTab === "milestones" ? (
        <section className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl">
          <h2 className="mb-4 font-heading text-xl font-medium text-ink">
            Milestones &amp; summit checkpoints
          </h2>
          <div className="grid gap-3 tablet:grid-cols-2">
            {(analytics?.milestones ?? []).map((m) => (
              <div
                key={m.id}
                className={cn(
                  "flex items-center gap-3 rounded-2xl border p-4 text-sm font-medium",
                  m.done
                    ? "border-sage/35 bg-sage-soft/55 text-ink"
                    : "border-divider/60 bg-bg/50 text-muted",
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2",
                    m.done
                      ? "border-btn-primary-bg bg-btn-primary-bg text-btn-primary-fg"
                      : "border-sage/45 bg-surface",
                  )}
                >
                  {m.done ? (
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                    </svg>
                  ) : null}
                </span>
                <span>{m.label}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* INSIGHTS TAB */}
      {activeTab === "insights" ? (
        <section className="rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl">
          <h2 className="mb-4 font-heading text-xl font-medium text-ink">
            Actionable insights
          </h2>
          <div className="grid gap-3 tablet:grid-cols-2">
            {(analytics?.insights ?? []).map((item) => (
              <div
                key={item.id}
                className="flex items-start gap-3 rounded-2xl border border-divider/60 bg-bg/55 p-4"
              >
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface shadow-[var(--shadow-1)]">
                  <InsightGlyph id={item.id} />
                </span>
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-ink">{item.title}</span>
                  <span className="text-xs leading-relaxed text-muted">{item.detail}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
