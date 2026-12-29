"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { ToastItem } from "@/hooks/use-toast";
import { cn } from "@/lib/utils/cn";

export interface ToastViewportProps {
  toasts: ReadonlyArray<ToastItem>;
  onDismiss: (id: string) => void;
}

function ToastBadge({ tone }: { tone: ToastItem["tone"] }) {
  if (tone === "success") {
    return (
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
          <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
        </svg>
      </span>
    );
  }
  if (tone === "error") {
    return (
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:bg-amber-400/20 dark:text-amber-300"
      >
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
          <path d="M10 6v4.5M10 14h.01" />
          <path d="M10 2.5 18 16.5H2L10 2.5Z" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]"
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
        <path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6L10 3Z" />
      </svg>
    </span>
  );
}

export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div
      aria-live="polite"
      className="safe-pb pointer-events-none fixed left-4 right-4 top-20 z-50 mx-auto flex max-w-sm flex-col gap-2 laptop:bottom-6 laptop:left-auto laptop:right-6 laptop:top-auto laptop:mx-0 laptop:w-full"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            role={toast.tone === "error" ? "alert" : "status"}
            initial={prefersReduced ? false : { opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            className={cn(
              "pointer-events-auto relative overflow-hidden rounded-[18px] border border-white/60 bg-[var(--card)]/85 shadow-[0_14px_38px_rgba(0,0,0,0.14)] backdrop-blur-2xl dark:border-white/10 dark:shadow-[0_16px_42px_rgba(0,0,0,0.42)]",
            )}
          >
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm text-ink">
              <div className="flex min-w-0 items-center gap-2.5">
                <ToastBadge tone={toast.tone} />
                <span className="truncate text-[13px] font-medium text-ink">
                  {toast.message}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {toast.actionLabel && toast.onAction ? (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      onDismiss(toast.id);
                    }}
                    className="min-h-[34px] rounded-full px-2.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-[var(--accent-primary)]/12 cursor-pointer"
                  >
                    {toast.actionLabel}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onDismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-[var(--divider)]/45 hover:text-ink cursor-pointer"
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-3.5 w-3.5">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Razor-thin auto-dismiss countdown progress hairline */}
            <motion.div
              aria-hidden="true"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: toast.durationMs / 1000, ease: "linear" }}
              style={{ transformOrigin: "left center" }}
              className={cn(
                "h-[2px] w-full",
                toast.tone === "error"
                  ? "bg-amber-500/80"
                  : toast.tone === "success"
                    ? "bg-emerald-500/80"
                    : "bg-[var(--accent-primary)]/80",
              )}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
