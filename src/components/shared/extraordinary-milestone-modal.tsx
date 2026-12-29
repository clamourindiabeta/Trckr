"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useId, useRef, useState } from "react";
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
  { left: "8%", dx: "-28px", delay: "0ms", color: "#C9A96E" },
  { left: "18%", dx: "20px", delay: "60ms", color: "#6C8B7D" },
  { left: "29%", dx: "-16px", delay: "120ms", color: "#D4B982" },
  { left: "40%", dx: "24px", delay: "30ms", color: "#1E352F" },
  { left: "51%", dx: "-18px", delay: "90ms", color: "#C9A96E" },
  { left: "62%", dx: "22px", delay: "50ms", color: "#8DB09E" },
  { left: "73%", dx: "-22px", delay: "130ms", color: "#E6C98B" },
  { left: "83%", dx: "16px", delay: "70ms", color: "#6C8B7D" },
  { left: "92%", dx: "-14px", delay: "150ms", color: "#C9A96E" },
];

const SHIMMER_MOTES: ReadonlyArray<{ left: string; top: string; size: string; delay: number; duration: number }> = [
  { left: "12%", top: "24%", size: "4px", delay: 0, duration: 4.5 },
  { left: "26%", top: "62%", size: "3px", delay: 0.9, duration: 5.2 },
  { left: "42%", top: "32%", size: "5px", delay: 1.6, duration: 4.8 },
  { left: "58%", top: "54%", size: "3.5px", delay: 0.4, duration: 5.6 },
  { left: "74%", top: "28%", size: "4px", delay: 1.2, duration: 4.2 },
  { left: "86%", top: "60%", size: "3px", delay: 2.0, duration: 5.1 },
];

const BIRTHDAY_CARD_ART: Readonly<Record<string, string>> = {
  "zero-guilt": "/images/birthday/zero-work-guilt.jpg",
  "your-people": "/images/birthday/be-with-your-people.jpg",
  "treat-yourself": "/images/birthday/treat-yourself.jpg",
  "quiet-reflection": "/images/birthday/quiet-reflection.jpg",
};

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
  const prefersReduced = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleId = useId();
  const descId = useId();

  const [bursting, setBursting] = useState(false);
  const [showAnimation, setShowAnimation] = useState(false);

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

  const isUserBirthday = resolved.kind === "user_birthday";

  const handleDismiss = () => {
    if (showAnimation) {
      setShowAnimation(false);
      return;
    }
    if (resolved.kind === "extraordinary") {
      dismissMilestone(resolved.id);
    } else if (todayStr) {
      markCelebrationSeenToday(resolved.id, todayStr);
    }
    onClose();
  };

  useFocusTrap(open && !showAnimation, panelRef, handleDismiss);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, [open]);

  useEffect(() => {
    if (!showAnimation) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowAnimation(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAnimation]);

  if (!open) return null;

  const handlePrimary = () => {
    if (resolved.kind === "extraordinary") {
      markMilestoneCelebrated(resolved.id, milestoneTitle || resolved.headline);
      onActionFeedback?.(`Celebration saved for "${milestoneTitle}". Enjoy the moment!`);
      onClose();
      return;
    }
    if (todayStr) {
      markCelebrationSeenToday(resolved.id, todayStr);
    }
    if (isUserBirthday && !prefersReduced) {
      setBursting(true);
      onActionFeedback?.("Enjoy your day — wishing you warmth and joy.");
      closeTimerRef.current = setTimeout(() => {
        setBursting(false);
        onClose();
      }, 650);
      return;
    }
    onActionFeedback?.("Enjoy today — wishing you warmth and joy.");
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
      isUserBirthday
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

  // Dedicated low-text visual greenhouse Birthday Celebration modal
  if (isUserBirthday) {
    return (
      <>
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/35 p-3 backdrop-blur-md tablet:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) handleDismiss();
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            tabIndex={-1}
            initial={prefersReduced ? false : { opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="relative my-auto w-full max-w-[760px] overflow-hidden rounded-[28px] border border-white/80 bg-[#FAF7F1] text-ink shadow-[0_24px_64px_rgba(23,32,28,0.2)] outline-none"
          >
            {/* Gold & sage confetti burst on open or Start Celebrating */}
            {(resolved.showConfetti || bursting) ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-20 h-60 overflow-hidden motion-reduce:hidden"
              >
                {CONFETTI_PIECES.map((piece, idx) => (
                  <span
                    key={`${bursting ? "b" : "i"}-${idx}`}
                    className="milestone-confetti-piece absolute top-0 h-3 w-2 rounded-xs"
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

            {/* 1. Responsive Premium Aura Birthday Hero Banner */}
            <div className="relative w-full overflow-hidden rounded-3xl border border-white/60 bg-gradient-to-br from-[#FBF4E9] via-[#F7F1FC] to-[#FBEFF4] p-4 shadow-sm sm:p-6 lg:p-7">
              {/* Subtle translucent celebratory glow & sparkle accents (behind content) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-10 -top-10 z-0 h-36 w-36 rounded-full bg-[#F3DFA4]/35 blur-2xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-10 right-6 z-0 h-36 w-36 rounded-full bg-[#D9C8F7]/35 blur-2xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-1/3 top-2 z-0 h-20 w-20 rounded-full bg-[#F7C6D9]/30 blur-xl"
              />
              {!prefersReduced ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
                  {SHIMMER_MOTES.map((m, i) => (
                    <motion.span
                      key={i}
                      className="absolute rounded-full bg-[#C9A96E]"
                      style={{
                        left: m.left,
                        top: m.top,
                        width: m.size,
                        height: m.size,
                        opacity: 0.45,
                      }}
                      animate={{
                        y: [-4, -14, -4],
                        opacity: [0.22, 0.6, 0.22],
                      }}
                      transition={{
                        duration: m.duration,
                        delay: m.delay,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                    />
                  ))}
                </div>
              ) : null}

              {/* Dismiss button pinned cleanly top-right */}
              <button
                type="button"
                aria-label="Close birthday modal"
                onClick={handleDismiss}
                className="absolute right-3 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/70 bg-white/75 text-ink/70 shadow-xs backdrop-blur-md transition hover:bg-white hover:text-ink cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>

              {/* Responsive flex content (stacked & centered on mobile; balanced row on sm+) */}
              <div className="relative z-10 flex flex-col items-center gap-3 pt-4 text-center sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:pr-10 sm:pt-0 sm:text-left">
                <div className="flex min-w-0 flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-4">
                  {/* Refined celebratory circular glass icon badge */}
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white/75 text-[#B48A45] shadow-sm backdrop-blur-md sm:h-14 sm:w-14">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-6 w-6"
                    >
                      <path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z" />
                      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
                      <path d="M5 17l.6 1.4L7 19l-1.4.6L5 21l-.6-1.4L3 19l1.4-.6L5 17Z" />
                    </svg>
                  </div>

                  <div className="min-w-0 break-words">
                    <span className="inline-flex items-center rounded-full border border-[#E6C98B]/60 bg-white/70 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E6B2E] backdrop-blur-sm">
                      {resolved.badge}
                    </span>
                    <h2
                      id={titleId}
                      className="mt-1.5 break-words font-heading text-lg font-medium leading-tight tracking-tight text-ink sm:text-2xl"
                    >
                      {resolved.headline}
                    </h2>
                    <p
                      id={descId}
                      className="mt-1 break-words text-xs leading-relaxed text-muted sm:text-sm"
                    >
                      {resolved.subtext}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAnimation(true)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/80 bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-92 active:scale-[0.98] cursor-pointer"
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3 shrink-0">
                    <path d="M4.5 2.8v10.4L13 8 4.5 2.8Z" />
                  </svg>
                  <span>Watch Animation</span>
                </button>
              </div>
            </div>

            {/* Body: 4 visual playbook cards + warm gold quote strip + footer */}
            <div className="flex flex-col gap-5 p-5 sm:p-6">
              {/* 2. 4 Visual Playbook Cards (minimal text, hover lift) */}
              <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
                {resolved.playbook.map((item) => {
                  const artSrc = BIRTHDAY_CARD_ART[item.id];
                  return (
                    <motion.article
                      key={item.id}
                      whileHover={prefersReduced ? undefined : { y: -3 }}
                      transition={{ type: "spring", stiffness: 280, damping: 24 }}
                      className="flex flex-col overflow-hidden rounded-2xl border border-[#E5DEC9] bg-white shadow-[0_3px_14px_rgba(23,32,28,0.04)]"
                    >
                      <div className="aspect-square w-full overflow-hidden bg-[#ECE7DC]">
                        {artSrc ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={artSrc}
                            alt={item.title}
                            className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
                          />
                        ) : null}
                      </div>
                      <div className="flex flex-col gap-0.5 px-3 py-2.5 text-center">
                        <span className="truncate font-heading text-sm font-medium leading-tight text-ink">
                          {item.title}
                        </span>
                        <span className="truncate text-[11px] italic text-muted">
                          {item.description}
                        </span>
                      </div>
                    </motion.article>
                  );
                })}
              </div>

              {/* 3. Single-line warm gold quote strip */}
              <p className="rounded-2xl border border-[#E4CFA0]/65 bg-gradient-to-r from-[#F9F2E1] via-[#FBF6E8] to-[#F6EED9] px-4 py-2.5 text-center text-xs font-medium text-[#6C5425]">
                {resolved.reminderText}
              </p>

              {/* Footer actions */}
              <div className="flex flex-col gap-2.5 border-t border-[var(--divider)]/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    disabled={bursting}
                    onClick={handlePrimary}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-5 text-xs font-semibold text-white shadow-sm transition hover:opacity-92 active:scale-[0.98] disabled:opacity-80 cursor-pointer"
                  >
                    {resolved.primaryLabel}
                  </button>
                  {resolved.secondaryLabel ? (
                    <button
                      type="button"
                      onClick={handleSecondary}
                      className="inline-flex min-h-[42px] items-center justify-center rounded-full border border-[var(--divider)] bg-white px-5 text-xs font-semibold text-ink transition hover:border-[var(--accent-primary)] cursor-pointer"
                    >
                      {resolved.secondaryLabel}
                    </button>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={handleSnooze}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-full px-3 text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline cursor-pointer"
                >
                  {resolved.dismissLabel}
                </button>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Full-screen Birthday Greenhouse Animation Viewer */}
        <AnimatePresence>
          {showAnimation ? (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Birthday greenhouse animation"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
              className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-[#141A15]"
              onClick={() => setShowAnimation(false)}
            >
              <motion.img
                src="/images/birthday/hero-greenhouse.jpg"
                alt=""
                className="h-full w-full object-cover"
                initial={{ scale: 1.02 }}
                animate={prefersReduced ? undefined : { scale: [1.02, 1.14, 1.02], x: [0, -14, 0] }}
                transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#101611]/75 via-transparent to-[#101611]/35"
              />

              {!prefersReduced ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                  {SHIMMER_MOTES.concat(SHIMMER_MOTES).map((m, i) => (
                    <motion.span
                      key={i}
                      className="absolute rounded-full bg-[#F7E2A6]"
                      style={{
                        left: `${(i * 9 + 6) % 94}%`,
                        bottom: "-10px",
                        width: m.size,
                        height: m.size,
                        boxShadow: "0 0 12px rgba(247, 226, 166, 0.95)",
                      }}
                      animate={{
                        y: [0, -760],
                        opacity: [0, 0.9, 0.4, 0],
                      }}
                      transition={{
                        duration: 7 + (i % 5),
                        delay: i * 0.45,
                        repeat: Infinity,
                        ease: "easeOut",
                      }}
                    />
                  ))}
                </div>
              ) : null}

              <div className="relative z-10 flex flex-col items-center gap-3 px-6 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#F2DC9F]">
                  Your Greenhouse Moment
                </p>
                <h2 className="font-heading text-4xl font-medium tracking-tight text-[#FCF0CC] drop-shadow-md sm:text-6xl">
                  {resolved.headline}
                </h2>
                <p className="max-w-md text-sm text-white/85">
                  {resolved.reminderText}
                </p>
              </div>

              <button
                type="button"
                aria-label="Close birthday animation"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAnimation(false);
                }}
                className="absolute right-6 top-6 z-20 inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-white/35 bg-black/35 px-4 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-black/55 cursor-pointer"
              >
                Close
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </>
    );
  }

  // Standard festival / friend birthday / extraordinary milestone modal (Light mode)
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/35 p-3 backdrop-blur-md tablet:p-6"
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
          "milestone-modal-enter relative my-auto w-full max-w-2xl overflow-hidden rounded-[28px] border bg-white/95 p-5 text-ink shadow-[var(--shadow-3)] outline-none backdrop-blur-2xl motion-reduce:animate-none tablet:p-8",
          borderClass,
        )}
      >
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
