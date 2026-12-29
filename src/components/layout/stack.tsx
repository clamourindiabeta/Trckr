import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface StackProps {
  gap?: "1" | "2" | "4" | "6" | "8";
  direction?: "col" | "row";
  children: ReactNode;
  className?: string;
}

const GAP_CLASSES = {
  "1": "gap-1",
  "2": "gap-2",
  "4": "gap-4",
  "6": "gap-6",
  "8": "gap-8",
} as const;

export function Stack({
  gap = "4",
  direction = "col",
  children,
  className,
}: StackProps) {
  return (
    <div
      className={cn(
        "flex",
        direction === "col" ? "flex-col" : "flex-row flex-wrap items-center",
        GAP_CLASSES[gap],
        className,
      )}
    >
      {children}
    </div>
  );
}
