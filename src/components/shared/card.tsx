import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface CardProps {
  children: ReactNode;
  elevation?: "flat" | "raised";
  padding?: "none" | "sm" | "md" | "lg";
  className?: string;
}

const PADDING_CLASSES = {
  none: "",
  sm: "p-4",
  md: "p-5 tablet:p-6",
  lg: "p-6 tablet:p-8",
} as const;

export function Card({
  children,
  elevation = "flat",
  padding = "md",
  className,
}: CardProps) {
  return (
    <div
      className={cn(
        "rounded-[24px] border border-white/60 bg-[var(--card)]/72 text-ink shadow-[0_4px_24px_rgba(0,0,0,0.04)] backdrop-blur-xl transition-colors duration-200 dark:border-white/10",
        elevation === "raised" && "shadow-[0_8px_32px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.32)]",
        PADDING_CLASSES[padding],
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface PanelProps {
  children: ReactNode;
  className?: string;
}

export function Panel({ children, className }: PanelProps) {
  return (
    <div
      className={cn(
        "rounded-[18px] border border-white/50 bg-[var(--paper)]/75 p-4 text-ink backdrop-blur-md dark:border-white/10",
        className,
      )}
    >
      {children}
    </div>
  );
}
