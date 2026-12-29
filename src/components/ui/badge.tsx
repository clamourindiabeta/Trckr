import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type BadgeTone = "neutral" | "sage" | "mist" | "apricot" | "danger" | "warning";

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

const TONE_CLASSES: Readonly<Record<BadgeTone, string>> = {
  neutral: "bg-surface-raised text-muted border border-divider",
  sage: "bg-sage-soft text-sage-deep",
  mist: "bg-mist-soft text-ink",
  apricot: "bg-apricot-soft text-ink",
  danger: "bg-danger-bg text-danger",
  warning: "bg-warning-bg text-warning",
};

export function Badge({ tone = "neutral", className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] px-2.5 py-1 text-xs font-medium leading-none",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
