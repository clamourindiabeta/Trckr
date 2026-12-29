"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils/cn";
import type { GoalsSummary, GoalWithDetails } from "@/types/goal";
import { FluidProgressBar } from "./fluid-progress-bar";

export type GoalHubFilterTab =
  | "active"
  | "on_track"
  | "behind"
  | "completed"
  | "archived"
  | "all";

export interface GoalsProgressHubProps {
  items: ReadonlyArray<GoalWithDetails>;
  summary: GoalsSummary;
  filter: GoalHubFilterTab;
  onFilterChange: (next: GoalHubFilterTab) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: GoalHubFilterTab; label: string }> = [
  { id: "active", label: "Active" },
  { id: "on_track", label: "On track" },
  { id: "behind", label: "Behind" },
  { id: "completed", label: "Completed" },
  { id: "archived", label: "Archived" },
  { id: "all", label: "All" },
];

type HubViewMode = "overall" | "milestones" | "health";

function useOdometerCount(target: number, disabled: boolean): number {
  const [val, setVal] = useState(disabled ? target : 0);
  useEffect(() => {
    if (disabled) {
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 950;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(eased * target));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, disabled]);
  return disabled ? target : val;
}

function CapsuleIcon({ id }: { id: "active" | "on_track" | "behind" | "completed" | "wins" }) {
  switch (id) {
    case "active":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M10 17v-6M10 11C10 7.5 13 5 16 5c0 3.5-2.5 6-6 6ZM10 11C10 8 7.5 6 4.5 6c0 3 2.3 5 5.5 5Z" />
        </svg>
      );
    case "on_track":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M4.5 10.5l3.5 3.5 7.5-8" />
        </svg>
      );
    case "behind":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M10 3.5L17 16H3L10 3.5Z" />
          <path d="M10 9v3.2M10 14.2v.1" />
        </svg>
      );
    case "completed":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" className="h-4 w-4">
          <path d="M10 2.8l2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8l5-.7L10 2.8Z" />
        </svg>
      );
    case "wins":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M7 17h6M10 14v3M6 3.5h8v4a4 4 0 0 1-8 0v-4Z" />
          <path d="M6 5.5H4a1.5 1.5 0 0 0 0 3h2M14 5.5h2a1.5 1.5 0 0 1 0 3h-2" />
        </svg>
      );
  }
}

export function GoalsProgressHub({
  items,
  summary,
  filter,
  onFilterChange,
}: GoalsProgressHubProps) {
  const prefersReduced = useReducedMotion() ?? false;
  const gradId = useId();
  const [hubView, setHubView] = useState<HubViewMode>("overall");

  const avgPct = Math.round(
    Math.max(0, Math.min(100, Number.isFinite(summary.averagePercentage) ? summary.averagePercentage : 0)),
  );
  const animatedPct = useOdometerCount(avgPct, prefersReduced);

  const metrics = useMemo(() => {
    const activeItems = items.filter((i) => i.goal.status === "active");
    const avgExpected =
      activeItems.length > 0
        ? Math.round(
            activeItems.reduce((acc, i) => acc + i.progress.expected, 0) /
              activeItems.length,
          )
        : 0;
    const paceDelta = avgPct - avgExpected;

    let doneMilestones = 0;
    let totalMilestones = 0;
    const allMilestones: Array<{ id: string; title: string; done: boolean }> = [];
    for (const entry of items) {
      for (const m of entry.milestones) {
        totalMilestones += 1;
        if (m.done) doneMilestones += 1;
        allMilestones.push({ id: m.id, title: m.title, done: m.done });
      }
    }

    const totalCount = Math.max(1, items.length);
    const completedShare = Math.round(
      (items.filter((i) => i.goal.status === "completed" || i.progress.health === "done").length /
        totalCount) *
        100,
    );
    const inProgressShare = Math.round(
      (items.filter((i) => i.goal.status === "active" && i.progress.health === "on_track").length /
        totalCount) *
        100,
    );
    const atRiskShare = Math.round(
      (items.filter((i) => i.goal.status === "active" && i.progress.health === "behind").length /
        totalCount) *
        100,
    );
    const plannedShare = Math.max(0, 100 - completedShare - inProgressShare - atRiskShare);

    const trailNodes =
      allMilestones.length > 0
        ? allMilestones.slice(0, 5).map((m) => ({
            id: m.id,
            label: m.title.length > 18 ? `${m.title.slice(0, 17).trim()}…` : m.title,
            done: m.done,
          }))
        : [
            { id: "q1", label: "Q1 Launch", done: avgPct >= 20 },
            { id: "q2", label: "Core Habits", done: avgPct >= 45 },
            { id: "q3", label: "Midyear Check", done: avgPct >= 70 },
            { id: "q4", label: "Year Summit", done: avgPct >= 95 },
          ];

    return {
      paceDelta,
      doneMilestones,
      totalMilestones,
      completedShare,
      inProgressShare,
      atRiskShare,
      plannedShare,
      trailNodes,
      bigWins: items.filter(
        (i) =>
          (i.goal.category ?? "").trim().toLowerCase() === "extraordinary" &&
          (i.goal.status === "completed" || i.progress.percentage >= 100),
      ).length,
    };
  }, [items, avgPct]);

  // Gauge geometry
  const size = 164;
  const stroke = 11;
  const radius = (size - stroke - 18) / 2;
  const center = size / 2;
  const circ = 2 * Math.PI * radius;
  const targetOffset = circ * (1 - avgPct / 100);
  const tipAngle = ((avgPct / 100) * 360 - 90) * (Math.PI / 180);
  const tipX = center + Math.cos(tipAngle) * radius;
  const tipY = center + Math.sin(tipAngle) * radius;

  // Outer concentric milestone dots (max 18 dots cleanly spaced)
  const dotCount = metrics.totalMilestones > 0 ? Math.min(18, metrics.totalMilestones) : 12;
  const litDots =
    metrics.totalMilestones > 0
      ? Math.min(dotCount, Math.round((metrics.doneMilestones / metrics.totalMilestones) * dotCount))
      : Math.round((avgPct / 100) * dotCount);

  return (
    <motion.section
      aria-label="Overall progress and milestones hub"
      initial={prefersReduced ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 70, damping: 15 }}
      className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-5 shadow-[var(--shadow-2)] backdrop-blur-xl tablet:p-7"
    >
      {/* Subtle iridescent ambient backlighting tied to active 3-color palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full opacity-25 blur-3xl"
        style={{ background: "var(--accent-secondary)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-16 h-64 w-64 rounded-full opacity-22 blur-3xl"
        style={{ background: "var(--accent-glow)" }}
      />

      <div className="relative z-10 flex flex-col gap-6">
        {/* TOP RIGHT: Filter Controller & View Dropdown */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-secondary)]/45 bg-[var(--accent-primary)]/10 px-3 py-1 text-[11px] font-semibold text-[var(--ink)]">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" className="h-3.5 w-3.5 text-[var(--accent-primary)]">
                <path d="M10 2.5l1.6 4.6L16.2 8.7l-4.6 1.6L10 14.9l-1.6-4.6L3.8 8.7l4.6-1.6L10 2.5Z" />
              </svg>
              <span>
                {summary.behind > 0 ? `${summary.behind} Behind Pace` : "On Track"} · Target 80%
              </span>
            </span>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <div
              role="tablist"
              aria-label="Filter goals by status"
              className="flex w-full items-center justify-between gap-0.5 rounded-full border border-[var(--divider)]/70 bg-[var(--paper)]/80 p-1 sm:w-auto sm:gap-1"
            >
              {FILTER_OPTIONS.map((opt) => {
                const selected = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onFilterChange(opt.id)}
                    className={cn(
                      "relative flex min-h-[36px] flex-auto min-w-0 items-center justify-center whitespace-nowrap rounded-full px-1.5 py-1.5 text-center text-[11px] font-semibold transition sm:min-h-[38px] sm:flex-none sm:px-3.5 sm:text-xs cursor-pointer",
                      selected ? "text-white" : "text-[var(--muted)] hover:text-[var(--ink)]",
                    )}
                  >
                    {selected ? (
                      <motion.span
                        layoutId="goals-hub-filter-pill"
                        transition={{ type: "spring", stiffness: 360, damping: 30 }}
                        className="absolute inset-0 rounded-full bg-[var(--accent-primary)] shadow-[var(--shadow-1)]"
                      />
                    ) : null}
                    <span className="relative z-10 whitespace-nowrap">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <select
              aria-label="Progress hub view"
              value={hubView}
              onChange={(e) => setHubView(e.target.value as HubViewMode)}
              className="min-h-[40px] w-full rounded-full border border-[var(--divider)] bg-[var(--paper)] px-3.5 text-xs font-semibold text-[var(--ink)] outline-none sm:w-auto cursor-pointer"
            >
              <option value="overall">View: Overall</option>
              <option value="milestones">View: Milestones</option>
              <option value="health">View: Pace Health</option>
            </select>
          </div>
        </div>

        {/* MIDDLE: BLOOM PACE RING + FLUID PROGRESS & MILESTONE TRAIL */}
        <div className="grid grid-cols-1 gap-6 laptop:grid-cols-12 laptop:items-center">
          {/* LEFT: Bloom Pace Ring */}
          <div className="flex flex-col items-center justify-center gap-2 laptop:col-span-4">
            <div className="relative flex h-[164px] w-[164px] items-center justify-center">
              <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full" aria-hidden="true">
                <defs>
                  <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--accent-primary)" />
                    <stop offset="58%" stopColor="var(--accent-secondary)" />
                    <stop offset="100%" stopColor="var(--accent-glow)" />
                  </linearGradient>
                </defs>

                {/* Outer concentric milestone micro-dots */}
                {Array.from({ length: dotCount }).map((_, idx) => {
                  const angle = ((idx / dotCount) * 360 - 90) * (Math.PI / 180);
                  const dotR = radius + 12;
                  const dx = center + Math.cos(angle) * dotR;
                  const dy = center + Math.sin(angle) * dotR;
                  const isLit = idx < litDots;
                  return (
                    <circle
                      key={idx}
                      cx={dx}
                      cy={dy}
                      r={isLit ? 2.4 : 1.7}
                      fill={isLit ? "var(--accent-glow)" : "var(--divider)"}
                      opacity={isLit ? 0.95 : 0.6}
                    />
                  );
                })}

                {/* Track ring */}
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke="var(--divider)"
                  strokeWidth={stroke}
                  opacity="0.55"
                />

                {/* Animated luxury gradient progress stroke */}
                <motion.circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={`url(#${gradId})`}
                  strokeWidth={stroke}
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  initial={prefersReduced ? { strokeDashoffset: targetOffset } : { strokeDashoffset: circ }}
                  animate={{ strokeDashoffset: targetOffset }}
                  transition={
                    prefersReduced
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 55, damping: 16, mass: 1.1 }
                  }
                  transform={`rotate(-90 ${center} ${center})`}
                />

                {/* Leading luminous tip node */}
                {avgPct > 0 ? (
                  <motion.circle
                    cx={tipX}
                    cy={tipY}
                    r="5.5"
                    fill="var(--accent-glow)"
                    stroke="#ffffff"
                    strokeWidth="2"
                    animate={prefersReduced ? undefined : { scale: [1, 1.25, 1] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                    style={{ transformOrigin: `${tipX}px ${tipY}px` }}
                  />
                ) : null}
              </svg>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-heading text-4xl font-medium tabular-nums leading-none text-[var(--ink)]">
                  {summary.total > 0 ? `${animatedPct}%` : "0%"}
                </span>
                <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  Completed
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <span
                className={cn(
                  "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums",
                  metrics.paceDelta >= 0
                    ? "bg-sage-soft text-sage-deep"
                    : "bg-apricot-soft text-[var(--ink)]",
                )}
              >
                {metrics.paceDelta >= 0
                  ? `Ahead of pace (+${metrics.paceDelta}%)`
                  : `Behind pace (${metrics.paceDelta}%)`}
              </span>
              {metrics.totalMilestones > 0 ? (
                <span className="text-[11px] tabular-nums text-[var(--muted)]">
                  {metrics.doneMilestones}/{metrics.totalMilestones} milestones
                </span>
              ) : null}
            </div>
          </div>

          {/* RIGHT: Fluid Progress Bar & Milestone Trail */}
          <div className="flex flex-col gap-4 laptop:col-span-8">
            <div className="flex flex-col gap-1">
              <h2 className="font-heading text-2xl font-medium text-[var(--ink)]">
                Overall progress
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {hubView === "milestones"
                  ? `${metrics.doneMilestones} of ${metrics.totalMilestones} milestones reached across your goals.`
                  : hubView === "health"
                    ? `${summary.onTrack} on track · ${summary.behind} needing attention.`
                    : `Overall progress across ${summary.active} active ${summary.active === 1 ? "goal" : "goals"}.`}
              </p>
            </div>

            <FluidProgressBar
              percentage={avgPct}
              height="lg"
              showBubble={summary.total > 0}
              bubbleText={`${avgPct}% · ${metrics.doneMilestones}/${metrics.totalMilestones || metrics.trailNodes.length} steps`}
              label="Overall goals progress"
            />

            {/* Interactive Milestone Trail */}
            <div className="grid grid-cols-2 gap-2 pt-1 tablet:grid-cols-4 laptop:grid-cols-5">
              {metrics.trailNodes.map((node, idx) => {
                const isNextActive =
                  !node.done &&
                  (idx === 0 || metrics.trailNodes[idx - 1]?.done);
                return (
                  <div
                    key={node.id}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] font-medium transition",
                      node.done
                        ? "border-sage/40 bg-sage-soft/55 text-[var(--ink)]"
                        : isNextActive
                          ? "border-[var(--accent-glow)]/70 bg-[var(--gold-surface)]/70 text-[var(--ink)]"
                          : "border-[var(--divider)]/60 bg-[var(--paper)]/65 text-[var(--muted)]",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold",
                        node.done
                          ? "bg-[var(--accent-primary)] text-white"
                          : isNextActive
                            ? "bg-[var(--accent-glow)] text-[#1f2924]"
                            : "border border-[var(--divider)] bg-[var(--card)]",
                      )}
                      aria-hidden="true"
                    >
                      {node.done ? "✓" : ""}
                    </span>
                    <span className="truncate">{node.label}</span>
                  </div>
                );
              })}
            </div>

            {/* Segmented Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-[var(--muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sage-deep" aria-hidden="true" />
                Completed: <strong className="tabular-nums text-[var(--ink)]">{metrics.completedShare}%</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sage" aria-hidden="true" />
                In Progress: <strong className="tabular-nums text-[var(--ink)]">{metrics.inProgressShare}%</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-apricot" aria-hidden="true" />
                At Risk: <strong className="tabular-nums text-[var(--ink)]">{metrics.atRiskShare}%</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-mist" aria-hidden="true" />
                Planned: <strong className="tabular-nums text-[var(--ink)]">{metrics.plannedShare}%</strong>
              </span>
            </div>
          </div>
        </div>

        {/* BOTTOM ROW: 5 LUXURY METRIC CAPSULES */}
        <div className="grid grid-cols-2 gap-3 tablet:grid-cols-3 laptop:grid-cols-5">
          {([
            { id: "active", value: summary.active, label: "Active", sub: "Current pursuits" },
            { id: "on_track", value: summary.onTrack, label: "On track", sub: "Healthy velocity" },
            { id: "behind", value: summary.behind, label: "At risk", sub: "Needs attention" },
            { id: "completed", value: summary.completed, label: "Completed", sub: "Fully realized" },
            { id: "wins", value: metrics.bigWins || metrics.doneMilestones, label: "Big wins", sub: "Milestones achieved" },
          ] as const).map((cap, idx) => (
            <motion.div
              key={cap.id}
              initial={prefersReduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                delay: idx * 0.05,
                type: "spring",
                stiffness: 140,
                damping: 18,
              }}
              whileHover={prefersReduced ? undefined : { y: -3 }}
              className="group flex flex-col gap-1 rounded-2xl border border-[var(--glass-border)] bg-[var(--paper)]/75 p-3.5 shadow-[var(--shadow-1)] backdrop-blur-md transition hover:border-[var(--accent-secondary)]/60"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--accent-primary)]/12 text-[var(--accent-primary)] transition-transform group-hover:scale-110">
                  <CapsuleIcon id={cap.id} />
                </span>
                <span className="font-heading text-2xl font-medium tabular-nums text-[var(--ink)]">
                  {cap.value}
                </span>
              </div>
              <span className="mt-1 text-xs font-semibold text-[var(--ink)]">
                {cap.label}
              </span>
              <span className="text-[11px] text-[var(--muted)]">{cap.sub}</span>
            </motion.div>
          ))}
        </div>
      </div>
    </motion.section>
  );
}
