"use client";

import { useRef, useState, type PointerEvent } from "react";
import { waterToMl } from "@/lib/health/health-smart";
import { cn } from "@/lib/utils/cn";
import type { CalendarDate } from "@/types/date";
import type { HealthLog } from "@/types/health";

/* ---------- CARD 1: Water (Glass 250 ml | Bottle 1 L toggle) ---------- */

export interface WaterGlassBottleCardProps {
  waterMl: number;
  targetGlasses: number;
  onChangeMl: (nextMl: number, preferredUnit: "glass" | "ml") => void;
  disabled?: boolean;
}

export function WaterGlassBottleCard({
  waterMl,
  targetGlasses,
  onChangeMl,
  disabled,
}: WaterGlassBottleCardProps) {
  const [vessel, setVessel] = useState<"glass" | "bottle">("glass");
  const goalMl = Math.max(1, targetGlasses) * 250;
  const fillPct = Math.max(0, Math.min(100, (waterMl / goalMl) * 100));
  const stepMl = vessel === "bottle" ? 1000 : 250;
  const glassesLogged = Math.round((waterMl / 250) * 10) / 10;
  const bottlesLogged = Math.round((waterMl / 1000) * 10) / 10;
  const dotsFilled = Math.min(targetGlasses, Math.floor(waterMl / 250));

  const liquidY = 128 - (fillPct / 100) * 92;

  return (
    <article className="flex h-full flex-col justify-between gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl">
      <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-xl font-medium text-ink">Water</h2>
        <div
          role="group"
          aria-label="Water measurement size"
          className="inline-flex rounded-full bg-divider/40 p-0.5"
        >
          {(
            [
              { id: "glass", label: "Glass (250 ml)" },
              { id: "bottle", label: "Bottle (1 L)" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={vessel === opt.id}
              onClick={() => setVessel(opt.id)}
              className={cn(
                "min-h-[44px] rounded-full px-3 text-[11px] font-semibold transition cursor-pointer",
                vessel === opt.id
                  ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                  : "text-muted hover:text-ink",
              )}
            >
              {opt.id === "glass" ? "Glass" : "Bottle"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onChangeMl(
              Math.min(goalMl + 2500, waterMl + stepMl),
              vessel === "bottle" ? "ml" : "glass",
            )
          }
          aria-label={`Add one ${vessel === "bottle" ? "1 L bottle" : "250 ml glass"} of water`}
          className="flex min-h-[144px] min-w-[110px] items-center justify-center rounded-2xl p-1 outline-none transition-transform hover:scale-[1.03] active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-mist/35 cursor-pointer disabled:opacity-60"
        >
          {vessel === "glass" ? (
            <svg viewBox="0 0 112 144" className="h-[132px] w-[100px]" aria-hidden="true">
              <defs>
                <clipPath id="h-glass-clip">
                  <polygon points="22,26 90,26 82,130 30,130" />
                </clipPath>
                <linearGradient id="h-water-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#9FC5DB" />
                  <stop offset="100%" stopColor="#6D9EB8" />
                </linearGradient>
              </defs>
              <path d="M68 8 L61 20 L53 122" fill="none" stroke="var(--apricot)" strokeWidth="4" strokeLinecap="round" opacity="0.8" />
              <polygon points="20,24 92,24 84,132 28,132" fill="var(--surface)" opacity="0.55" />
              <g clipPath="url(#h-glass-clip)">
                <g className="transition-all duration-300 ease-[var(--ease-enter)]" style={{ transform: `translateY(${liquidY}px)` }}>
                  <path d="M12 4 Q34 -4 56 4 T100 4 L100 130 L12 130 Z" fill="url(#h-water-grad)" opacity="0.9" />
                  <path d="M12 4 Q34 -4 56 4 T100 4" fill="none" stroke="#DCEFF7" strokeWidth="2.2" />
                </g>
              </g>
              <polygon points="20,24 92,24 84,132 28,132" fill="none" stroke="var(--ink)" strokeOpacity="0.26" strokeWidth="2.2" strokeLinejoin="round" />
              <ellipse cx="56" cy="24" rx="36" ry="4" fill="none" stroke="var(--ink)" strokeOpacity="0.3" strokeWidth="1.8" />
            </svg>
          ) : (
            <svg viewBox="0 0 112 144" className="h-[132px] w-[100px]" aria-hidden="true">
              <defs>
                <clipPath id="h-bottle-clip">
                  <rect x="28" y="34" width="56" height="96" rx="14" />
                </clipPath>
                <linearGradient id="h-bottle-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#9FC5DB" />
                  <stop offset="100%" stopColor="#6D9EB8" />
                </linearGradient>
              </defs>
              <rect x="44" y="10" width="24" height="12" rx="3" fill="var(--divider)" />
              <rect x="40" y="22" width="32" height="12" rx="3" fill="var(--surface)" stroke="var(--ink)" strokeOpacity="0.24" strokeWidth="1.8" />
              <rect x="26" y="32" width="60" height="100" rx="16" fill="var(--surface)" opacity="0.55" />
              <g clipPath="url(#h-bottle-clip)">
                <g className="transition-all duration-300 ease-[var(--ease-enter)]" style={{ transform: `translateY(${liquidY}px)` }}>
                  <path d="M16 4 Q38 -3 56 4 T96 4 L96 130 L16 130 Z" fill="url(#h-bottle-grad)" opacity="0.9" />
                  <path d="M16 4 Q38 -3 56 4 T96 4" fill="none" stroke="#DCEFF7" strokeWidth="2.2" />
                </g>
              </g>
              <rect x="26" y="32" width="60" height="100" rx="16" fill="none" stroke="var(--ink)" strokeOpacity="0.26" strokeWidth="2.2" />
              <path d="M36 46 L36 116" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" opacity="0.5" />
            </svg>
          )}
        </button>

        <div className="flex flex-col items-center gap-0.5 text-center">
          <span className="tabular-nums font-heading text-2xl font-medium text-ink">
            {vessel === "bottle"
              ? `${bottlesLogged} L`
              : `${glassesLogged} / ${targetGlasses} glasses`}
          </span>
          <span className="tabular-nums text-xs text-muted">
            {waterMl.toLocaleString()} / {goalMl.toLocaleString()} ml · tap to +{vessel === "bottle" ? "1 L" : "250 ml"}
          </span>
        </div>

        <div className="flex flex-wrap justify-center gap-1.5" aria-hidden="true">
          {Array.from({ length: Math.min(12, targetGlasses) }, (_, idx) => (
            <span
              key={idx}
              className={cn(
                "h-2.5 w-2.5 rounded-full transition-colors duration-300",
                idx < dotsFilled ? "bg-mist" : "border border-divider bg-bg",
              )}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-center gap-2 pt-1">
        <button
          type="button"
          disabled={disabled || waterMl <= 0}
          onClick={() =>
            onChangeMl(
              Math.max(0, waterMl - stepMl),
              vessel === "bottle" ? "ml" : "glass",
            )
          }
          className="inline-flex min-h-[44px] items-center rounded-full border border-divider bg-surface px-4 text-xs font-medium text-muted transition hover:text-ink disabled:opacity-45 cursor-pointer"
        >
          Undo
        </button>
      </div>
    </article>
  );
}

/* ---------- CARD 2: Sleep Arc Dial (4h–12h) ---------- */

export interface SleepArcDialCardProps {
  sleepHours: number;
  goalHours: number;
  onChangeSleep: (nextHours: number) => void;
  disabled?: boolean;
}

export function SleepArcDialCard({
  sleepHours,
  goalHours,
  onChangeSleep,
  disabled,
}: SleepArcDialCardProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const minH = 4;
  const maxH = 12;
  const clamped = Math.max(minH, Math.min(maxH, sleepHours || 0));
  const ratio = sleepHours > 0 ? (clamped - minH) / (maxH - minH) : 0;

  const cx = 100;
  const cy = 96;
  const r = 74;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - ratio);

  // Knob coordinates from left (180deg) to right (0deg)
  const angleRad = Math.PI * (1 - ratio);
  const knobX = cx + Math.cos(angleRad) * r;
  const knobY = cy - Math.sin(angleRad) * r;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || disabled) return;
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 200;
    const y = ((clientY - rect.top) / rect.height) * 116;
    const dx = x - cx;
    const dy = cy - y;
    let theta = Math.atan2(dy, dx);
    if (theta < 0) theta = dx < 0 ? Math.PI : 0;
    const nextRatio = Math.max(0, Math.min(1, (Math.PI - theta) / Math.PI));
    const rawHours = minH + nextRatio * (maxH - minH);
    const snapped = Math.round(rawHours * 2) / 2;
    onChangeSleep(snapped);
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  return (
    <article className="flex h-full flex-col justify-between gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl">
      <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-xl font-medium text-ink">Sleep</h2>
        <span className="tabular-nums text-xs text-muted">goal {goalHours}h</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <svg
          ref={svgRef}
          viewBox="0 0 200 116"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          role="slider"
          aria-label="Sleep hours"
          aria-valuemin={minH}
          aria-valuemax={maxH}
          aria-valuenow={sleepHours}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              onChangeSleep(Math.min(maxH, (sleepHours || minH) + 0.5));
            } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              onChangeSleep(Math.max(minH, (sleepHours || minH) - 0.5));
            }
          }}
          className="h-[132px] w-full max-w-[230px] touch-none select-none cursor-pointer outline-none focus-visible:ring-4 focus-visible:ring-sage/20 rounded-2xl"
        >
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="var(--divider)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="#9B8CC2"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-300 ease-[var(--ease-enter)]"
          />
          <circle
            cx={knobX}
            cy={knobY}
            r="9.5"
            fill="var(--surface)"
            stroke="#7B6AA8"
            strokeWidth="3"
          />
          <text
            x={cx}
            y={cy - 18}
            textAnchor="middle"
            className="fill-ink font-heading text-[30px] font-medium tabular-nums"
          >
            {sleepHours > 0 ? `${sleepHours}h` : "—"}
          </text>
          <text
            x={cx}
            y={cy + 2}
            textAnchor="middle"
            className="fill-muted text-[11px]"
          >
            drag arc or tap ±
          </text>
          <text x={cx - r} y={cy + 16} textAnchor="middle" className="fill-muted text-[10px]">
            4h
          </text>
          <text x={cx + r} y={cy + 16} textAnchor="middle" className="fill-muted text-[10px]">
            12h
          </text>
        </svg>
      </div>

      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          disabled={disabled || (sleepHours || 0) <= 0}
          onClick={() => onChangeSleep(Math.max(0, (sleepHours || 0) - 0.5))}
          className="inline-flex min-h-[44px] min-w-[56px] items-center justify-center rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:bg-bg disabled:opacity-45 cursor-pointer"
        >
          −0.5h
        </button>
        <button
          type="button"
          disabled={disabled || (sleepHours || 0) >= 24}
          onClick={() =>
            onChangeSleep(
              Math.min(24, sleepHours > 0 ? sleepHours + 0.5 : goalHours),
            )
          }
          className="inline-flex min-h-[44px] min-w-[56px] items-center justify-center rounded-full bg-sage-soft px-4 text-xs font-semibold text-ink hover:bg-sage/25 disabled:opacity-45 cursor-pointer"
        >
          +0.5h
        </button>
      </div>
    </article>
  );
}

/* ---------- CARD 3: This Week (Test-Tube Chart) ---------- */

export interface WeeklyTestTubeChartCardProps {
  recentDays: ReadonlyArray<CalendarDate>;
  recentLogs: ReadonlyArray<HealthLog>;
  sleepGoalHours: number;
  waterGoalGlasses: number;
}

const WEEKDAY_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

export function WeeklyTestTubeChartCard({
  recentDays,
  recentLogs,
  sleepGoalHours,
  waterGoalGlasses,
}: WeeklyTestTubeChartCardProps) {
  const [selectedDay, setSelectedDay] = useState<CalendarDate | null>(null);
  const byDate = new Map(recentLogs.map((l) => [l.local_date, l]));
  const waterGoalMl = Math.max(1, waterGoalGlasses) * 250;
  const activeDay = selectedDay ?? recentDays[recentDays.length - 1] ?? null;
  const activeEntry = activeDay ? byDate.get(activeDay) : undefined;
  const activeSleep = activeEntry?.sleep_hours ?? null;
  const activeMl = activeEntry
    ? waterToMl(activeEntry.water_value, activeEntry.water_unit)
    : 0;

  return (
    <article className="flex h-full flex-col justify-between gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl">
      <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-xl font-medium text-ink">This week</h2>
        <div className="flex items-center gap-3 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-[#A899CE]" />
            Sleep
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-mist" />
            Water
          </span>
        </div>
      </div>

      <div
        className="grid grid-cols-7 gap-1 pt-2"
        role="group"
        aria-label="Weekly sleep and water test-tube chart"
      >
        {recentDays.map((day) => {
          const entry = byDate.get(day);
          const sleepH = entry?.sleep_hours ?? null;
          const ml = entry ? waterToMl(entry.water_value, entry.water_unit) : 0;
          const sleepPct =
            sleepH !== null
              ? Math.min(100, (sleepH / Math.max(1, sleepGoalHours)) * 100)
              : 0;
          const waterPct = ml > 0 ? Math.min(100, (ml / waterGoalMl) * 100) : 0;
          const dt = new Date(`${day}T12:00:00Z`);
          const letter = WEEKDAY_SHORT[dt.getUTCDay()];
          const tip = `${day}: Sleep ${sleepH !== null ? `${sleepH}h` : "—"}, Water ${ml > 0 ? `${ml} ml` : "—"}`;
          const isSelected = activeDay === day;

          return (
            <button
              key={day}
              type="button"
              title={tip}
              aria-label={tip}
              aria-pressed={isSelected}
              onClick={() => setSelectedDay(day)}
              onMouseEnter={() => setSelectedDay(day)}
              className={cn(
                "flex min-h-[160px] flex-col items-center justify-end gap-2 rounded-xl px-0.5 py-1 transition cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-sage",
                isSelected ? "bg-divider/25" : "hover:bg-divider/15",
              )}
            >
              <div className="flex h-[126px] items-end gap-1">
                {/* Sleep tube */}
                <div className="flex h-full w-3 items-end overflow-hidden rounded-full border border-divider/80 bg-bg/70">
                  {sleepPct > 0 ? (
                    <div
                      className="w-full rounded-full bg-[#A899CE] transition-all duration-300"
                      style={{ height: `${Math.max(8, sleepPct)}%` }}
                    />
                  ) : null}
                </div>
                {/* Water tube */}
                <div className="flex h-full w-3 items-end overflow-hidden rounded-full border border-divider/80 bg-bg/70">
                  {waterPct > 0 ? (
                    <div
                      className="w-full rounded-full bg-mist transition-all duration-300"
                      style={{ height: `${Math.max(8, waterPct)}%` }}
                    />
                  ) : null}
                </div>
              </div>
              <span
                className={cn(
                  "text-[11px] font-semibold",
                  isSelected ? "text-ink" : "text-muted",
                )}
              >
                {letter}
              </span>
            </button>
          );
        })}
      </div>

      <p className="tabular-nums text-center text-[11px] text-muted">
        {activeDay
          ? `${activeDay.slice(5)} · Sleep ${activeSleep !== null ? `${activeSleep}h` : "—"} · Water ${activeMl > 0 ? `${activeMl.toLocaleString()} ml` : "—"}`
          : "Tap any day for exact hours & ml"}
      </p>
    </article>
  );
}

/* ---------- CARD 4: Steps Ring ---------- */

export interface StepsRingCardProps {
  steps: number;
  target: number;
  onChangeSteps: (nextSteps: number) => void;
  onSetGoal: (nextGoal: number) => void;
  disabled?: boolean;
}

export function StepsRingCard({
  steps,
  target,
  onChangeSteps,
  onSetGoal,
  disabled,
}: StepsRingCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [customText, setCustomText] = useState("");
  const [inputMode, setInputMode] = useState<"goal" | "add">("goal");

  const safeTarget = Math.max(1, target);
  const pct = Math.max(0, Math.min(100, (steps / safeTarget) * 100));
  const r = 54;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);

  const commitInput = () => {
    const raw = customText.trim();
    if (!raw) return;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || !Number.isInteger(numeric) || numeric <= 0) {
      return;
    }
    if (inputMode === "goal") {
      if (numeric > 100_000) return;
      onSetGoal(numeric);
      setCustomText("");
      return;
    }
    onChangeSteps(Math.min(250_000, steps + numeric));
    setCustomText("");
  };

  return (
    <article className="flex h-full flex-col justify-between gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl">
      <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-xl font-medium text-ink">Steps</h2>
        <span className="tabular-nums text-xs text-muted">
          {steps.toLocaleString()} / {safeTarget.toLocaleString()} steps
        </span>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="relative flex h-[132px] w-[132px] items-center justify-center">
          <svg viewBox="0 0 132 132" className="h-full w-full" aria-hidden="true">
            <circle cx="66" cy="66" r={r} fill="none" stroke="var(--divider)" strokeWidth="10" />
            <circle
              cx="66"
              cy="66"
              r={r}
              fill="none"
              stroke="var(--sage-deep)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              transform="rotate(-90 66 66)"
              className="transition-[stroke-dashoffset] duration-300 ease-[var(--ease-enter)] motion-reduce:transition-none"
            />
          </svg>
          <button
            type="button"
            onClick={() => inputRef.current?.focus()}
            aria-label={
              inputMode === "goal"
                ? "Set daily step goal"
                : "Log steps to add"
            }
            className="absolute flex min-h-[44px] flex-col items-center justify-center rounded-full px-2 text-center hover:bg-divider/25 cursor-pointer"
          >
            <span className="tabular-nums font-heading text-2xl font-medium leading-none text-ink">
              {steps.toLocaleString()}
            </span>
            <span className="mt-1 tabular-nums text-[11px] text-muted">
              {Math.round(pct)}%
            </span>
          </button>
        </div>

        {/* Subtle footsteps track */}
        <div className="flex w-full items-center justify-between px-2 text-muted/60" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <svg
              key={i}
              viewBox="0 0 20 20"
              fill="currentColor"
              className={cn(
                "h-3.5 w-3.5 transition-colors",
                pct >= (i + 1) * 16 ? "text-sage-deep" : "text-divider",
              )}
            >
              <ellipse cx="10" cy="8" rx="3.2" ry="4.5" />
              <circle cx="10" cy="15.5" r="2.2" />
            </svg>
          ))}
        </div>
      </div>

      {/* Inline input: "Set" updates daily step goal; "+ Add" logs steps */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="number"
            min={1}
            max={inputMode === "goal" ? 100000 : 250000}
            step={1}
            aria-label={
              inputMode === "goal"
                ? "Daily step goal (e.g., 10000)"
                : "Steps to add (e.g., 1500)"
            }
            placeholder={
              inputMode === "goal"
                ? "Daily step goal (e.g., 10000)"
                : "Log steps to add (e.g., 1500)"
            }
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitInput();
              }
            }}
            disabled={disabled}
            className="min-h-[44px] min-w-0 flex-1 rounded-full border border-transparent bg-[var(--paper)] px-3.5 text-xs tabular-nums text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15"
          />
          <button
            type="button"
            disabled={
              disabled ||
              !customText.trim() ||
              !Number.isInteger(Number(customText.trim())) ||
              Number(customText.trim()) <= 0
            }
            onClick={commitInput}
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-sage-soft px-3.5 text-xs font-semibold text-ink transition hover:bg-sage/25 disabled:opacity-45 cursor-pointer"
          >
            {inputMode === "add" ? "Add" : "Set"}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-divider/40 p-0.5" role="group" aria-label="Step input mode">
            {(["goal", "add"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={inputMode === m}
                onClick={() => setInputMode(m)}
                className={cn(
                  "min-h-[40px] rounded-full px-2.5 text-[11px] font-semibold transition cursor-pointer",
                  inputMode === m
                    ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {m === "goal" ? "Goal" : "+ Log"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChangeSteps(steps + 500)}
              className="inline-flex min-h-[40px] items-center rounded-full border border-divider bg-surface px-2.5 text-xs font-semibold text-ink transition hover:bg-divider/30 cursor-pointer"
            >
              +500
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChangeSteps(steps + 1000)}
              className="inline-flex min-h-[40px] items-center rounded-full bg-btn-primary-bg px-3 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover cursor-pointer"
            >
              +1k
            </button>
            <button
              type="button"
              disabled={disabled || steps <= 0}
              onClick={() => onChangeSteps(0)}
              className="inline-flex min-h-[40px] items-center rounded-full border border-divider bg-surface px-2.5 text-xs font-medium text-muted hover:text-ink disabled:opacity-45 cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
