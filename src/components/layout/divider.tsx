import { cn } from "@/lib/utils/cn";

export interface DividerProps {
  orientation?: "horizontal" | "vertical";
  className?: string;
}

export function Divider({
  orientation = "horizontal",
  className,
}: DividerProps) {
  if (orientation === "vertical") {
    return (
      <div
        role="separator"
        aria-orientation="vertical"
        className={cn("h-full w-px bg-divider", className)}
      />
    );
  }

  return <hr className={cn("h-px w-full border-0 bg-divider", className)} />;
}
