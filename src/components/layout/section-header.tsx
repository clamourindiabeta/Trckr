import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface SectionHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  headingLevel?: "h1" | "h2" | "h3";
  className?: string;
}

export function SectionHeader({
  title,
  description,
  action,
  headingLevel = "h2",
  className,
}: SectionHeaderProps) {
  const Heading = headingLevel;
  const headingClass =
    headingLevel === "h1"
      ? "font-heading text-2xl font-medium tracking-tight text-ink tablet:text-[28px]"
      : headingLevel === "h2"
        ? "font-heading text-xl font-medium tracking-tight text-ink"
        : "font-heading text-lg font-medium text-ink";

  return (
    <div
      className={cn(
        "flex flex-col gap-2 tablet:flex-row tablet:items-end tablet:justify-between",
        className,
      )}
    >
      <div className="flex flex-col gap-1">
        <Heading className={headingClass}>{title}</Heading>
        {description ? (
          <p className="text-sm text-muted">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
