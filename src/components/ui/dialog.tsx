"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { cn } from "@/lib/utils/cn";
import { IconButton } from "./icon-button";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  variant?: "dialog" | "sheet";
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  className,
  variant = "dialog",
}: DialogProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, panelRef, onClose);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={cn(
        "pointer-events-auto fixed inset-0 z-50 flex bg-[var(--overlay)]",
        variant === "sheet"
          ? "items-end justify-center tablet:items-center"
          : "items-center justify-center p-4",
      )}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
      onPointerUp={(event) => {
        event.stopPropagation();
      }}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "border border-divider bg-surface text-ink shadow-[var(--shadow-3)] transition-transform duration-[var(--duration-standard)] ease-[var(--ease-enter)]",
          variant === "sheet"
            ? "max-h-[90dvh] w-full overflow-y-auto rounded-t-[var(--radius-sheet)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-w-lg sm:rounded-[var(--radius-card)] sm:p-6"
            : "max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto rounded-[var(--radius-card)] p-5 sm:max-w-lg sm:p-6",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="font-heading text-xl font-medium">
              {title}
            </h2>
            {description ? (
              <p id={descId} className="text-sm text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton
            aria-label="Close"
            onClick={(event) => {
              event.stopPropagation();
              onClose();
            }}
            icon={
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
                <path
                  d="M5 5L15 15M15 5L5 15"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            }
          />
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
