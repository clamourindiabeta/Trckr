"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import type { LiveCaption, LiveVoiceState } from "@/lib/gemini-live-client";
import { isSecureMicContext } from "@/lib/microphone";
import { cn } from "@/lib/utils/cn";

export interface AuraLiveCallOverlayProps {
  open: boolean;
  state: LiveVoiceState;
  muted: boolean;
  micLevel?: number;
  error: string | null;
  permissionDenied?: boolean;
  canOpenSettings?: boolean;
  onOpenSettings?: () => void;
  captions: LiveCaption[];
  onToggleMute: () => void;
  onEndCall: () => void;
  onRetry: (stream?: MediaStream, err?: unknown) => void;
}

function getStateLabel(state: LiveVoiceState, muted: boolean): string {
  if (state === "error") return "Connection issue";
  if (state === "connecting") return "Connecting to Aura...";
  if (state === "speaking") return "Speaking...";
  if (state === "thinking") return "Thinking...";
  if (muted) return "Microphone muted";
  if (state === "listening") return "Listening...";
  return "Ready";
}

export function AuraLiveCallOverlay({
  open,
  state,
  muted,
  micLevel = 0,
  error,
  permissionDenied = false,
  canOpenSettings = false,
  onOpenSettings,
  captions,
  onToggleMute,
  onEndCall,
  onRetry,
}: AuraLiveCallOverlayProps) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [captions, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        console.log("[AuraLive] close requested");
        try {
          onEndCall();
        } catch {
          // Never block closing the modal if cleanup throws.
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onEndCall]);

  if (!open || typeof document === "undefined") return null;

  const handleClose = (e?: MouseEvent<HTMLElement>) => {
    e?.stopPropagation();
    console.log("[AuraLive] close requested");
    try {
      onEndCall();
    } catch {
      // Never block closing the modal if audio teardown throws.
    }
  };

  const handleRetryClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    // Request mic access directly inside the Try again click gesture so browsers can re-prompt
    // whenever permission was reset to "prompt"; pass acquired stream into startCall to avoid asking twice.
    if (
      typeof navigator !== "undefined" &&
      isSecureMicContext() &&
      navigator.mediaDevices?.getUserMedia
    ) {
      void navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => onRetry(stream))
        .catch((err) => onRetry(undefined, err));
      return;
    }
    onRetry();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Aura Live Voice call"
      onClick={handleClose}
      className="pointer-events-auto fixed inset-0 z-[9999] flex items-center justify-center bg-black/35 p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="pointer-events-auto relative flex w-full max-w-sm flex-col items-center gap-5 overflow-hidden rounded-[32px] border border-white/80 bg-white/94 px-6 py-7 shadow-[0_24px_64px_rgba(23,32,28,0.22)] backdrop-blur-xl"
      >
        {/* Header */}
        <div className="pointer-events-auto relative z-20 flex w-full items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.png" alt="Aura" width={22} height={22} className="h-[22px] w-[22px] shrink-0 object-contain" />
            <span className="truncate font-heading text-base font-semibold text-ink">Aura Live</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                state === "error"
                  ? "bg-red-50 text-red-700"
                  : state === "speaking"
                    ? "bg-indigo-50 text-indigo-700"
                    : state === "thinking"
                      ? "bg-amber-50 text-amber-700"
                      : state === "listening" && !muted
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-[var(--paper)] text-muted",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  state === "error"
                    ? "bg-red-500"
                    : state === "speaking"
                      ? "animate-pulse bg-indigo-500"
                      : state === "thinking"
                        ? "animate-pulse bg-amber-500"
                        : state === "listening" && !muted
                          ? "animate-pulse bg-emerald-500"
                          : "bg-stone-400",
                )}
              />
              {getStateLabel(state, muted)}
            </span>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close Aura Live"
              className="pointer-events-auto relative z-20 flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
        </div>

        {/* Animated Aurora Orb */}
        <div className="pointer-events-none relative z-10 flex h-36 w-36 items-center justify-center">
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 rounded-full blur-xl transition-transform duration-500",
              state === "speaking"
                ? "scale-115 opacity-90"
                : state === "listening" && !muted
                  ? "scale-105 opacity-75"
                  : "scale-90 opacity-45",
            )}
            style={{
              background:
                "conic-gradient(from 0deg, rgba(56,189,248,0.65), rgba(99,102,241,0.7), rgba(236,72,153,0.65), rgba(45,212,191,0.65), rgba(56,189,248,0.65))",
            }}
          />
          <div
            className={cn(
              "aura-image-loader-mesh pointer-events-none relative flex h-28 w-28 items-center justify-center rounded-full border border-white/80 shadow-[0_12px_36px_rgba(99,102,241,0.28)] transition-transform duration-500",
              state === "speaking"
                ? "scale-105"
                : state === "connecting"
                  ? "animate-pulse scale-95"
                  : "scale-100",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.png"
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 object-contain drop-shadow-[0_6px_14px_rgba(99,102,241,0.3)]"
            />
          </div>
        </div>

        {/* Live microphone level indicator */}
        {!error && state !== "connecting" ? (
          <div
            aria-hidden="true"
            className="pointer-events-none flex h-6 items-center justify-center gap-1"
          >
            {[0.45, 0.8, 1, 0.75, 0.45].map((weight, idx) => {
              const active = state === "listening" && !muted;
              const pct =
                state === "speaking"
                  ? 0.4 + ((idx % 2) * 0.45)
                  : active
                    ? Math.max(0.18, Math.min(1, micLevel * weight + 0.14))
                    : 0.16;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.round(pct * 22)}px` }}
                  className={cn(
                    "w-1 rounded-full transition-[height,background-color] duration-100",
                    state === "speaking"
                      ? "animate-pulse bg-indigo-500"
                      : state === "thinking"
                        ? "animate-pulse bg-amber-400"
                        : active && micLevel > 0.06
                          ? "bg-emerald-500"
                          : "bg-stone-300",
                  )}
                />
              );
            })}
          </div>
        ) : null}

        {/* Inline error feedback */}
        {error ? (
          <div className="pointer-events-auto relative z-20 flex w-full flex-col items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-center text-xs leading-relaxed text-red-700">
            <p>{error}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleRetryClick}
                className="rounded-full bg-white px-3.5 py-1.5 text-[11px] font-semibold text-red-700 shadow-xs transition hover:bg-red-100 cursor-pointer"
              >
                Try again
              </button>
              {permissionDenied && canOpenSettings && onOpenSettings ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenSettings();
                  }}
                  className="rounded-full border border-red-200 bg-transparent px-3.5 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-white/70 cursor-pointer"
                >
                  Open Settings
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          /* Live scrolling captions */
          <div className="pointer-events-auto relative z-20 flex max-h-36 min-h-[56px] w-full flex-col gap-2 overflow-y-auto rounded-2xl border border-[var(--divider)]/60 bg-[var(--paper)]/55 px-3.5 py-2.5">
            {captions.length === 0 ? (
              <p className="text-center text-xs text-muted">
                {state === "connecting"
                  ? "Opening secure audio channel..."
                  : "Start speaking—you can interrupt Aura anytime."}
              </p>
            ) : (
              captions.map((cap) => (
                <p
                  key={cap.id}
                  className={cn(
                    "text-xs leading-relaxed",
                    cap.role === "user"
                      ? "text-right font-medium text-ink"
                      : "text-left text-muted",
                  )}
                >
                  <span className="mr-1 font-semibold text-[var(--accent-primary)]">
                    {cap.role === "user" ? "You:" : "Aura:"}
                  </span>
                  {cap.text}
                </p>
              ))
            )}
            <div ref={endRef} />
          </div>
        )}

        {/* Controls */}
        <div className="pointer-events-auto relative z-20 flex w-full items-center justify-center gap-3 pt-1">
          <button
            type="button"
            disabled={state === "connecting" || state === "error"}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute();
            }}
            aria-label={muted ? "Unmute microphone" : "Mute microphone"}
            className={cn(
              "inline-flex min-h-[44px] items-center gap-2 rounded-full border px-5 text-xs font-semibold transition disabled:opacity-45 cursor-pointer",
              muted
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-[var(--divider)] bg-white text-ink hover:bg-[var(--paper)]",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect x="9" y="2.5" width="6" height="11" rx="3" />
              <path d="M5 10.5a7 7 0 0 0 14 0" />
              <path d="M12 17.5V21" />
              {muted ? <path d="M4 4l16 16" /> : null}
            </svg>
            {muted ? "Unmute" : "Mute"}
          </button>

          <button
            type="button"
            onClick={handleClose}
            aria-label="End live voice call"
            className="pointer-events-auto relative z-20 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-red-600 px-5 text-xs font-semibold text-white shadow-sm transition hover:bg-red-700 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
            End Call
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
