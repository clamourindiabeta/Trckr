"use client";

import { useState } from "react";
import type {
  ContributionHeatmapData,
  HeatmapDayCell,
} from "@/lib/data/progress-heatmap";
import { cn } from "@/lib/utils/cn";

export interface ContributionHeatmapProps {
  data: ContributionHeatmapData;
  compact?: boolean;
  className?: string;
}

const LEVEL_CLASSES: Readonly<Record<0 | 1 | 2 | 3 | 4, string>> = {
  0: "bg-[#ebedf0]",
  1: "bg-[#9be9a8]",
  2: "bg-[#40c463]",
  3: "bg-[#30a14e]",
  4: "bg-[#216e39]",
};

function formatHumanDate(dateStr: string): string {
  const parts = dateStr.split("-");
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return dateStr;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function ContributionHeatmap({
  data,
  compact = false,
  className,
}: ContributionHeatmapProps) {
  const [hovered, setHovered] = useState<HeatmapDayCell | null>(null);
  const totalDays = Math.max(1, data.weeks.length * 7);
  const consistencyPct = Math.round((data.totalActiveDays / totalDays) * 100);

  // Prevent adjacent month labels from overlapping (e.g. a 1-week partial Dec stub colliding with Jan).
  const spacedMonthLabels = data.monthLabels.reduce<
    Array<{ weekIndex: number; label: string }>
  >((acc, m, idx, arr) => {
    const next = arr[idx + 1];
    if (acc.length === 0 && next && next.weekIndex - m.weekIndex < 3) {
      return acc;
    }
    const prev = acc[acc.length - 1];
    if (prev && m.weekIndex - prev.weekIndex < 3) {
      return acc;
    }
    acc.push(m);
    return acc;
  }, []);

  return (
    <section
      aria-label="Consistency and activity heatmap"
      className={cn(
        "flex h-full flex-col gap-3.5 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl transition-transform duration-200 hover:-translate-y-0.5",
        className,
      )}
    >
      <div className="flex flex-col gap-2.5 tablet:flex-row tablet:items-end tablet:justify-between">
        <div className="flex flex-col gap-0.5">
          <h2
            className={cn(
              "font-heading font-medium text-ink",
              compact ? "text-xl" : "text-2xl",
            )}
          >
            {compact ? "Activity Matrix" : "Consistency & Activity"}
          </h2>
          <p className="text-xs text-muted">
            52 weeks across habits, tasks, and health check-ins.
          </p>
        </div>

        {/* Summary stats */}
        <div className="flex flex-wrap items-center gap-3 tabular-nums text-xs">
          <span>
            <strong className="text-ink">{data.totalActiveDays}</strong>{" "}
            <span className="text-muted">active</span>
          </span>
          <span>
            <strong className="text-ink">{consistencyPct}%</strong>{" "}
            <span className="text-muted">consistency</span>
          </span>
          {!compact ? (
            <>
              <span>
                <strong className="text-ink">{data.longestStreak}</strong>{" "}
                <span className="text-muted">longest</span>
              </span>
              <span>
                <strong className="text-ink">{data.currentStreak}</strong>{" "}
                <span className="text-muted">current</span>
              </span>
            </>
          ) : null}
        </div>
      </div>

      {/* Live hovered tile caption (stable layout, never jumps page) */}
      <div className="flex min-h-[22px] items-center justify-between gap-2 text-xs">
        <span className="tabular-nums text-muted">
          {hovered
            ? `${formatHumanDate(hovered.date)} · ${hovered.habitsDone} ${hovered.habitsDone === 1 ? "habit" : "habits"} · ${hovered.tasksDone} ${hovered.tasksDone === 1 ? "task" : "tasks"}${hovered.healthLogged ? " · health" : ""} · ${hovered.scorePct}%`
            : "Hover any square to inspect that day's activity."}
        </span>
      </div>

      {/* 52-week × 7-day grid with smooth horizontal scroll on mobile */}
      <div className="overflow-x-auto pb-2 scrollbar-none">
        <div className="inline-flex min-w-max flex-col gap-1.5">
          {/* Month markers */}
          <div className="relative h-4 w-full text-[10px] font-medium text-muted">
            {spacedMonthLabels.map((m) => (
              <span
                key={`${m.weekIndex}-${m.label}`}
                className="absolute top-0 whitespace-nowrap"
                style={{ left: `${m.weekIndex * 15}px` }}
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="flex gap-[3px]" role="grid" aria-label="52-week contribution grid">
            {data.weeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-[3px]" role="row">
                {week.map((cell) => (
                  <button
                    key={cell.date}
                    type="button"
                    role="gridcell"
                    aria-label={`${formatHumanDate(cell.date)}: ${cell.habitsDone} habits, ${cell.tasksDone} tasks, ${cell.scorePct}%`}
                    onMouseEnter={() => setHovered(cell)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(cell)}
                    onBlur={() => setHovered(null)}
                    className={cn(
                      "h-3 w-3 rounded-[3px] transition-transform duration-150 hover:z-10 hover:scale-125 focus-visible:z-10 focus-visible:scale-125 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent-primary)] cursor-pointer",
                      LEVEL_CLASSES[cell.level],
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Less / More Legend */}
      <div className="flex items-center justify-end gap-1.5 text-[11px] text-muted">
        <span>Less</span>
        {([0, 1, 2, 3, 4] as const).map((lvl) => (
          <span
            key={lvl}
            aria-hidden="true"
            className={cn("h-3 w-3 rounded-[3px]", LEVEL_CLASSES[lvl])}
          />
        ))}
        <span>More</span>
      </div>
    </section>
  );
}

/** Alias matching dashboard bento naming. */
export const ActivityHeatmap = ContributionHeatmap;
