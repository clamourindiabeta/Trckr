import { PRIORITY_META, type PriorityIconKey, type PriorityLevel } from "@/config/tokens";
import { cn } from "@/lib/utils/cn";

export interface PriorityIndicatorProps {
  level: PriorityLevel;
  className?: string;
  showBackground?: boolean;
}

function PriorityIcon({ icon }: { icon: PriorityIconKey }) {
  switch (icon) {
    case "diamond":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
          <path d="M6 1L11 6L6 11L1 6Z" />
        </svg>
      );
    case "triangle":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
          <path d="M6 1.5L11 10H1Z" />
        </svg>
      );
    case "circle":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
          <circle cx="6" cy="6" r="4" />
        </svg>
      );
    case "circle-hollow":
      return (
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="none">
          <circle cx="6" cy="6" r="3.5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
  }
}

export function PriorityIndicator({
  level,
  className,
  showBackground = true,
}: PriorityIndicatorProps) {
  const meta = PRIORITY_META[level];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] text-xs font-medium leading-none",
        showBackground && "px-2.5 py-1",
        className,
      )}
      style={{
        color: meta.colorVar,
        backgroundColor: showBackground ? meta.bgVar : undefined,
      }}
    >
      <PriorityIcon icon={meta.icon} />
      <span>{meta.label}</span>
    </span>
  );
}
