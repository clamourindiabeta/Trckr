"use client";

import { useState } from "react";
import { setWaterGlassesAction } from "@/lib/data/health-actions";
import { cn } from "@/lib/utils/cn";
import type { CalendarDate } from "@/types/date";

export interface WaterGlassCardProps {
  localDate: CalendarDate;
  initialCount: number;
  target: number;
  onSynced?: (nextCount: number) => void;
  onError: (message: string) => void;
}

export function WaterGlassCard({
  localDate,
  initialCount,
  target,
  onSynced,
  onError,
}: WaterGlassCardProps) {
  const [count, setCount] = useState(Math.max(0, Math.trunc(initialCount)));
  const [prevInitial, setPrevInitial] = useState(initialCount);
  const [prevDate, setPrevDate] = useState(localDate);
  const [saving, setSaving] = useState(false);

  if (localDate !== prevDate || initialCount !== prevInitial) {
    setPrevDate(localDate);
    setPrevInitial(initialCount);
    setCount(Math.max(0, Math.trunc(initialCount)));
  }

  const safeTarget = Math.max(1, target);
  const maxAllowed = safeTarget + 8;
  const fillPct = Math.max(0, Math.min(100, (count / safeTarget) * 100));
  // Glass inner liquid geometry inside viewBox 0 0 120 156:
  // inner cavity goes from y=34 (100% full) down to y=136 (0% empty).
  const cavityTop = 34;
  const cavityBottom = 136;
  const cavityHeight = cavityBottom - cavityTop;
  const liquidHeight = (fillPct / 100) * cavityHeight;
  const liquidY = cavityBottom - liquidHeight;

  const commitCount = async (nextCount: number) => {
    if (saving || nextCount === count || nextCount < 0 || nextCount > maxAllowed) {
      return;
    }
    const previous = count;
    // Optimistic update: liquid rises/lowers immediately on tap.
    setCount(nextCount);
    setSaving(true);
    try {
      const res = await setWaterGlassesAction({
        local_date: localDate,
        count: nextCount,
      });
      if (!res.ok) {
        setCount(previous);
        onError(res.error);
        return;
      }
      setCount(res.count);
      onSynced?.(res.count);
    } catch {
      setCount(previous);
      onError("No connection right now. Water count was rolled back.");
    } finally {
      setSaving(false);
    }
  };

  const dotTotal = Math.min(16, safeTarget);

  return (
    <section
      aria-label="Interactive water glass tracker"
      className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-6 pb-6 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl"
    >
      {/* Tiny centered top grab handle */}
      <div
        className="mx-auto h-1.5 w-12 rounded-full bg-divider/90"
        aria-hidden="true"
      />

      <div className="flex flex-col items-center gap-6 tablet:flex-row tablet:items-center tablet:justify-between">
        {/* Crisp interactive SVG water glass */}
        <button
          type="button"
          onClick={() => void commitCount(Math.min(maxAllowed, count + 1))}
          disabled={count >= maxAllowed}
          aria-label={`Add one glass of water. Currently ${count} of ${safeTarget} glasses.`}
          className="group relative flex min-h-[164px] min-w-[132px] shrink-0 items-center justify-center rounded-2xl p-2 outline-none transition-transform duration-[var(--duration-instant)] hover:scale-[1.02] active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-mist/35 cursor-pointer disabled:cursor-default disabled:opacity-85"
        >
          <svg
            viewBox="0 0 120 156"
            className="h-[148px] w-[114px]"
            aria-hidden="true"
          >
            <defs>
              <clipPath id="trckr-water-glass-clip">
                <polygon points="22,26 98,26 88,138 32,138" />
              </clipPath>
              <linearGradient id="trckr-water-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9FC5DB" />
                <stop offset="100%" stopColor="#6D9EB8" />
              </linearGradient>
            </defs>

            {/* Subtle straw */}
            <path
              d="M72 6 L64 18 L54 128"
              fill="none"
              stroke="var(--apricot)"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.82"
            />

            {/* Glass back wall */}
            <polygon
              points="20,24 100,24 90,140 30,140"
              fill="var(--surface)"
              opacity="0.5"
            />

            {/* Animated liquid fill clipped inside tapered glass */}
            <g clipPath="url(#trckr-water-glass-clip)">
              <g
                className="transition-all duration-300 ease-[var(--ease-enter)]"
                style={{ transform: `translateY(${liquidY}px)` }}
              >
                {/* Meniscus wave crest */}
                <path
                  d="M14 4 Q38 -4 60 4 T106 4 L106 130 L14 130 Z"
                  fill="url(#trckr-water-fill)"
                  opacity="0.9"
                />
                <path
                  d="M14 4 Q38 -4 60 4 T106 4"
                  fill="none"
                  stroke="#D9ECF6"
                  strokeWidth="2.5"
                  opacity="0.9"
                />
              </g>
            </g>

            {/* Glass rim & crisp outline */}
            <polygon
              points="20,24 100,24 90,140 30,140"
              fill="none"
              stroke="var(--ink)"
              strokeOpacity="0.28"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <ellipse
              cx="60"
              cy="24"
              rx="40"
              ry="4.5"
              fill="none"
              stroke="var(--ink)"
              strokeOpacity="0.32"
              strokeWidth="2"
            />

            {/* Soft vertical reflection streak */}
            <path
              d="M31 38 L37 126"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
              opacity="0.5"
            />
          </svg>
        </button>

        {/* Count, droplet dots, and actions */}
        <div className="flex flex-1 flex-col items-center gap-4 text-center tablet:items-start tablet:text-left">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">
              Tap the glass to add +1
            </span>
            <h2 className="tabular-nums font-heading text-[28px] font-medium leading-tight text-ink tablet:text-[32px]">
              {count} of {safeTarget} glasses
            </h2>
            {count >= safeTarget ? (
              <span className="text-xs font-medium text-success">
                Daily hydration target reached
              </span>
            ) : (
              <span className="tabular-nums text-xs text-muted">
                {safeTarget - count} more to reach your target
              </span>
            )}
          </div>

          {/* Droplet / circle progress dots */}
          <div
            className="flex flex-wrap justify-center gap-2 tablet:justify-start"
            aria-label={`Progress: ${Math.min(count, dotTotal)} of ${dotTotal} dots filled`}
          >
            {Array.from({ length: dotTotal }, (_, idx) => {
              const filled = count >= idx + 1;
              return (
                <span
                  key={idx}
                  className={cn(
                    "h-3.5 w-3.5 rounded-full transition-all duration-300",
                    filled
                      ? "bg-mist shadow-[var(--shadow-1)] scale-105"
                      : "border border-divider bg-bg",
                  )}
                />
              );
            })}
          </div>

          {/* Quick +1 and Undo (-1) pills */}
          <div className="flex flex-wrap items-center justify-center gap-2 tablet:justify-start">
            <button
              type="button"
              onClick={() => void commitCount(Math.min(maxAllowed, count + 1))}
              disabled={count >= maxAllowed}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
            >
              +1 glass
            </button>
            <button
              type="button"
              onClick={() => void commitCount(Math.max(0, count - 1))}
              disabled={count <= 0}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-divider bg-surface px-4 text-sm font-medium text-muted transition hover:bg-bg hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              Undo
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
