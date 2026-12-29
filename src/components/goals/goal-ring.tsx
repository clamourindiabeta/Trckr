"use client";

import type { GoalHealth } from "@/types/goal";

export interface GoalRingProps {
  percentage: number;
  expected: number;
  health: GoalHealth;
  size?: number;
  strokeWidth?: number;
  label: string;
}

export function GoalRing({
  percentage,
  expected,
  health,
  size = 76,
  strokeWidth = 7,
  label,
}: GoalRingProps) {
  const safePct = Math.max(0, Math.min(100, Number.isFinite(percentage) ? percentage : 0));
  const safeExpected = Math.max(0, Math.min(100, Number.isFinite(expected) ? expected : 0));

  const radius = (size - strokeWidth) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - safePct / 100);

  // Expected percentage marker positioned clockwise starting at 12 o'clock (-90 deg).
  const expectedAngle = ((safeExpected / 100) * 360 - 90) * (Math.PI / 180);
  const innerR = radius - strokeWidth * 0.65;
  const outerR = radius + strokeWidth * 0.65;
  const markerX1 = center + Math.cos(expectedAngle) * innerR;
  const markerY1 = center + Math.sin(expectedAngle) * innerR;
  const markerX2 = center + Math.cos(expectedAngle) * outerR;
  const markerY2 = center + Math.sin(expectedAngle) * outerR;

  const arcColor =
    health === "done"
      ? "var(--success)"
      : health === "on_track"
        ? "var(--sage-deep)"
        : "var(--warning)";

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${Math.round(safePct)}% complete, ${Math.round(safeExpected)}% expected`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--divider)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={arcColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${center} ${center})`}
          className="transition-[stroke-dashoffset] duration-[var(--duration-standard)] ease-[var(--ease-enter)]"
        />
        {safeExpected > 0 && safeExpected < 100 ? (
          <line
            x1={markerX1}
            y1={markerY1}
            x2={markerX2}
            y2={markerY2}
            stroke="var(--ink)"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.7"
          />
        ) : null}
      </svg>
      <span className="tabular-nums absolute text-sm font-semibold text-ink">
        {Math.round(safePct)}%
      </span>
    </div>
  );
}
