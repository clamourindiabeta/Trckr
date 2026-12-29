import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface ResponsiveGridProps {
  columns?: 1 | 2 | 3;
  children: ReactNode;
  className?: string;
}

const COLUMN_CLASSES = {
  1: "grid-cols-1",
  2: "grid-cols-1 tablet:grid-cols-2",
  3: "grid-cols-1 tablet:grid-cols-2 laptop:grid-cols-3",
} as const;

export function ResponsiveGrid({
  columns = 2,
  children,
  className,
}: ResponsiveGridProps) {
  return (
    <div className={cn("grid gap-4 laptop:gap-6", COLUMN_CLASSES[columns], className)}>
      {children}
    </div>
  );
}
