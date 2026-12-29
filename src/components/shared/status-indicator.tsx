import { cn } from "@/lib/utils/cn";

export type StatusTone = "neutral" | "success" | "warning" | "error";

export interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
  className?: string;
}

const DOT_CLASSES: Readonly<Record<StatusTone, string>> = {
  neutral: "bg-muted",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-danger",
};

const TEXT_CLASSES: Readonly<Record<StatusTone, string>> = {
  neutral: "text-muted",
  success: "text-success",
  warning: "text-warning",
  error: "text-danger",
};

export function StatusIndicator({
  tone,
  label,
  className,
}: StatusIndicatorProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-sm font-medium",
        TEXT_CLASSES[tone],
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASSES[tone])}
      />
      <span>{label}</span>
    </span>
  );
}
