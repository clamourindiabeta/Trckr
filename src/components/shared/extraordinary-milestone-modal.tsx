"use client";

import { useEffect, useId, useRef } from "react";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  markCelebrationSeenToday,
  type TodayCelebration,
} from "@/lib/dates/celebrations";
import {
  dismissMilestone,
  markMilestoneCelebrated,
  PLAYBOOK_ITEMS,
  snoozeMilestoneTomorrow,
  type PlaybookIconKey,
} from "@/lib/milestones/celebration";
import { cn } from "@/lib/utils/cn";

export interface ExtraordinaryMilestoneModalProps {
  open: boolean;
  /** Optional rich occasion object (festival / birthday / friend birthday / extraordinary). */
  occasion?: TodayCelebration | null;
  todayStr?: string;
  /** Legacy shorthand props for extraordinary milestones. */
  milestoneId?: string;
  milestoneTitle?: string;
  onClose: () => void;
  onActionFeedback?: (message: string) => void;
}

const CONFETTI_PIECES: ReadonlyArray<{ left: string; dx: string; delay: string; color: string }> = [
  { left: "12%", dx: "-24px", delay: "0ms", color: "#E6C275" },
  { left: "24%", dx: "18px", delay: "80ms", color: "#E9A178" },
  { left: "38%", dx: "-14px", delay: "140ms", color: "#8FC3A1" },
  { left: "52%", dx: "22px", delay: "40ms", color: "#E6C275" },
  { left: "66%", dx: "-20px", delay: "110ms", color: "#8FB3C9" },
  { left: "78%", dx: "16px", delay: "60ms", color: "#E9A178" },
  { left: "88%", dx: "-16px", delay: "160ms", color: "#E6C275" },
];

function PlaybookIcon({ icon }: { icon: PlaybookIconKey }) {
  switch (icon) {
    case "unplug":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />
        </svg>
      );
    case "toast":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M8 22h8M12 15v7M6 3h12l-1.5 8a4.5 4.5 0 0 1-9 0L6 3Z" />
        </svg>
      );
    case "people":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
        </svg>
      );
    case "compass":
      return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M3 20l6-11 4 6 3-4 5 9H3Z" />
        </svg>
      );
  }
}

export function ExtraordinaryMilestoneModal({
  open,
  occasion,
  todayStr,
  milestoneId = "",
  milestoneTitle = "",
  onClose,
  onActionFeedback,
}: ExtraordinaryMilestoneModalProps) {
  const { openQuickAdd } = useQuickAdd();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  const resolved: TodayCelebration = occasion ?? {
    id: milestoneId,
    kind: "extraordinary",
    badge: "EXTRAORDINARY MILESTONE ACHIEVED",
    headline: `Stop & Celebrate: ${milestoneTitle}!`,
    subtext: "Do not treat today as just another task. Life exists outside the screen.",
    reminderText:
      "Remember: You did not build a life just to fill checkboxes. Pause, take a breath, and celebrate with the people who matter.",
    tint: "gold",
    playbook: PLAYBOOK_ITEMS,
    primaryLabel: "I am celebrating this weekend",
    secondaryLabel: "Plan a celebration break",
    dismissLabel: "Remind me tomorrow",
    showConfetti: true,
  };

  const handleDismiss = () => {
    if (resolved.kind === "extraordinary") {
      dismissMilestone(resolved.id);
    } else if (todayStr) {
      markCelebrationSeenToday(resolved.id, todayStr);
    }
    onClose();
  };

  useFocusTrap(open, panelRef, handleDismiss);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const isRose = resolved.tint === "rose";
  const isMist = resolved.tint === "mist";

  const borderClass = isRose
    ? "border-[var(--lavender-border)]"
    : isMist
      ? "border-mist/45"
      : "border-[var(--gold-border)]";

  const badgeClass = isRose
    ? "border-[var(--lavender-border)] bg-[var(--lavender-surface)] text-ink"
    : isMist
      ? "border-mist/45 bg-mist-soft text-ink"
      : "border-[var(--gold-border)] bg-[var(--gold-surface)] text-[var(--gold-text)]";

  const primaryBtnClass = isRose
    ? "border-[var(--lavender-border)] bg-[#8C78B3] text-[#FFFFFF] hover:opacity-90"
    : isMist
      ? "border-mist/50 bg-btn-primary-bg text-btn-primary-fg hover:bg-btn-primary-hover"
      : "border-[var(--gold-border)] bg-[var(--gold-accent)] text-[#17201C] hover:opacity-90";

  const iconTileClass = isRose
    ? "bg-[var(--lavender-surface)] text-[#8C78B3]"
    : isMist
      ? "bg-mist-soft text-mist"
      : "bg-[var(--gold-surface)] text-[var(--gold-accent)]";

  const handlePrimary = () => {
    if (resolved.kind === "extraordinary") {
      markMilestoneCelebrated(resolved.id, milestoneTitle || resolved.headline);
      onActionFeedback?.(`Celebration saved for "${milestoneTitle}". Enjoy the moment!`);
    } else if (todayStr) {
      markCelebrationSeenToday(resolved.id, todayStr);
      onActionFeedback?.("Enjoy today — wishing you warmth and joy.");
    }
    onClose();
  };

  const handleSecondary = () => {
    if (resolved.kind === "extraordinary") {
      markMilestoneCelebrated(resolved.id, milestoneTitle || resolved.headline);
    } else if (todayStr) {
      markCelebrationSeenToday(resolved.id, todayStr);
    }
    onClose();
    openQuickAdd("task", {
      dueDate: todayStr as `${number}-${number}-${number}` | undefined,
      durationMinutes: 180,
    });
    onActionFeedback?.(
      resolved.kind === "user_birthday"
        ? "Plan your birthday outing."
        : "Add a 1–3 day celebration break to your schedule.",
    );
  };

  const handleSnooze = () => {
    if (resolved.kind === "extraordinary") {
      snoozeMilestoneTomorrow(resolved.id);
      onActionFeedback?.("We'll gently remind you tomorrow.");
    } else if (todayStr) {
      markCelebrationSeenToday(resolved.id, todayStr);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-3 backdrop-blur-md tablet:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleDismiss();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className={cn(
          "milestone-modal-enter relative my-auto w-full max-w-2xl overflow-hidden rounded-[28px] border bg-[var(--glass-bg-strong)] p-5 text-ink shadow-[var(--shadow-3)] outline-none backdrop-blur-2xl motion-reduce:animate-none tablet:p-8",
          borderClass,
        )}
      >
        {/* Subtle confetti burst (disabled under prefers-reduced-motion) */}
        {resolved.showConfetti ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-44 overflow-hidden motion-reduce:hidden"
          >
            {CONFETTI_PIECES.map((piece, idx) => (
              <span
                key={idx}
                className="milestone-confetti-piece absolute top-0 h-2.5 w-1.5 rounded-sm"
                style={
                  {
                    left: piece.left,
                    backgroundColor: piece.color,
                    animationDelay: piece.delay,
                    "--confetti-dx": piece.dx,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        ) : null}

        {/* Close (X) button */}
        <button
          type="button"
          aria-label="Close celebration modal"
          onClick={handleDismiss}
          className="absolute right-4 top-4 flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted transition hover:bg-divider/45 hover:text-ink cursor-pointer"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>

        <div className="relative flex flex-col gap-5">
          {/* Top badge pill */}
          <span
            className={cn(
              "inline-flex w-fit items-center gap-1.5 rounded-full border px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em]",
              badgeClass,
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" />
            </svg>
            {resolved.badge}
          </span>

          {/* Headline + subtext */}
          <div className="flex flex-col gap-2 pr-8">
            <h2
              id={titleId}
              className="font-heading text-2xl font-medium leading-tight tracking-tight text-ink tablet:text-4xl"
            >
              {resolved.headline}
            </h2>
            <p id={descId} className="text-sm leading-relaxed text-muted tablet:text-base">
              {resolved.subtext}
            </p>
          </div>

          {/* Playbook cards (2x2 for 4 items, single card for friend birthday) */}
          {resolved.playbook.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {resolved.playbook.length > 1 ? (
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                  How to Celebrate (The Playbook)
                </h3>
              ) : null}
              <div
                className={cn(
                  "grid grid-cols-1 gap-3",
                  resolved.playbook.length > 1 && "tablet:grid-cols-2",
                )}
              >
                {resolved.playbook.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 rounded-2xl border border-divider/70 bg-[var(--paper)]/75 p-4"
                  >
                    <span
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                        iconTileClass,
                      )}
                    >
                      <PlaybookIcon icon={item.icon} />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-heading text-base font-medium text-ink">
                        {item.title}
                      </span>
                      <span className="text-xs leading-relaxed text-muted">
                        {item.description}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Optional reminder strip */}
          {resolved.reminderText ? (
            <p
              className={cn(
                "rounded-2xl border px-4 py-3 text-xs leading-relaxed font-medium",
                badgeClass,
              )}
            >
              {resolved.reminderText}
            </p>
          ) : null}

          {/* Footer actions */}
          <div className="flex flex-col gap-2.5 border-t border-divider/70 pt-4 tablet:flex-row tablet:flex-wrap tablet:items-center tablet:justify-between">
            <div className="flex flex-col gap-2 tablet:flex-row tablet:items-center">
              <button
                type="button"
                onClick={handlePrimary}
                className={cn(
                  "inline-flex min-h-[44px] items-center justify-center rounded-full border px-5 text-sm font-semibold shadow-[var(--shadow-1)] transition cursor-pointer",
                  primaryBtnClass,
                )}
              >
                {resolved.primaryLabel}
              </button>
              {resolved.secondaryLabel ? (
                <button
                  type="button"
                  onClick={handleSecondary}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-divider bg-[var(--paper)] px-5 text-sm font-semibold text-ink transition hover:bg-surface-raised cursor-pointer"
                >
                  {resolved.secondaryLabel}
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleSnooze}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full px-3 text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline cursor-pointer"
            >
              {resolved.dismissLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
