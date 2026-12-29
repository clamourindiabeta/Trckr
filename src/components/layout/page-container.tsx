import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface PageContainerProps {
  children: ReactNode;
  size?: "narrow" | "default" | "wide";
  className?: string;
}

const SIZE_CLASSES = {
  narrow: "max-w-2xl",
  default: "max-w-5xl",
  wide: "max-w-[1360px]",
} as const;

export function PageContainer({
  children,
  size = "wide",
  className,
}: PageContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 py-6 tablet:px-6 laptop:px-8",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {children}
    </div>
  );
}
