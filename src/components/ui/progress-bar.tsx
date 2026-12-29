import { cn } from "@/lib/utils/cn";

export interface ProgressBarProps {
  value: number;
  max?: number;
  label: string;
  showValue?: boolean;
  className?: string;
}

export function ProgressBar({
  value,
  max = 100,
  label,
  showValue = false,
  className,
}: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.max(0, Math.min(safeMax, value));
  const pct = Math.round((clamped / safeMax) * 100);

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {showValue ? (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{label}</span>
          <span className="tabular-nums font-medium text-ink">{pct}%</span>
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clamped}
        className="h-2 w-full overflow-hidden rounded-[var(--radius-chip)] bg-divider"
      >
        <div
          className="h-full rounded-[var(--radius-chip)] bg-sage transition-[width] duration-[var(--duration-standard)] ease-[var(--ease-enter)]"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
