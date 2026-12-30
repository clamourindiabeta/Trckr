"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils/cn";

const SPLASH_SESSION_KEY = "aura-splash-seen-v1";
const HOLD_DURATION_MS = 1250;
const FADE_DURATION_MS = 500;

export function AppLoader() {
  const [fading, setFading] = useState(false);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SPLASH_SESSION_KEY) === "1";
    } catch {
      alreadySeen = false;
    }

    if (alreadySeen) {
      const immediate = window.setTimeout(() => setRemoved(true), 0);
      return () => window.clearTimeout(immediate);
    }

    const fadeTimer = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
        document.documentElement.setAttribute("data-splash-seen", "true");
      } catch {
        // Ignore sessionStorage errors in restricted WebViews.
      }
      setFading(true);
    }, HOLD_DURATION_MS);

    const unmountTimer = window.setTimeout(() => {
      setRemoved(true);
    }, HOLD_DURATION_MS + FADE_DURATION_MS + 40);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(unmountTimer);
    };
  }, []);

  if (removed) return null;

  return (
    <div
      data-app-loader=""
      aria-hidden={fading ? "true" : undefined}
      role="status"
      aria-label="Loading Aura"
      className={cn(
        "fixed inset-0 z-[100] flex h-[100dvh] w-full flex-col items-center justify-center bg-[var(--bg,#F4EFE6)] px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-opacity duration-500 ease-out",
        fading ? "pointer-events-none opacity-0" : "opacity-100",
      )}
    >
      <div className="relative flex flex-col items-center gap-5">
        {/* Emblem + soft glowing aura ring */}
        <div className="relative flex h-24 w-24 items-center justify-center">
          <div
            aria-hidden="true"
            className="aura-loader-ring absolute inset-0 rounded-full blur-xl"
            style={{
              background:
                "radial-gradient(circle, rgba(99, 102, 241, 0.22) 0%, rgba(56, 189, 248, 0.16) 44%, rgba(236, 72, 153, 0.12) 68%, transparent 78%)",
            }}
          />
          <div
            aria-hidden="true"
            className="aura-loader-ring absolute inset-2 rounded-full border border-indigo-200/50 bg-white/45 shadow-[0_8px_28px_rgba(99,102,241,0.12)] backdrop-blur-sm"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.png"
            alt="Aura"
            width={56}
            height={56}
            className="aura-loader-emblem relative z-10 h-14 w-14 object-contain drop-shadow-[0_8px_18px_rgba(99,102,241,0.22)]"
          />
        </div>

        {/* Serif wordmark */}
        <span className="aura-loader-wordmark font-heading text-[1.75rem] font-medium leading-none tracking-tight text-ink">
          Aura
        </span>

        {/* Whisper-thin horizontal shimmer / progress line */}
        <div
          aria-hidden="true"
          className="relative h-[1.5px] w-24 overflow-hidden rounded-full bg-ink/12"
        >
          <div
            className="aura-loader-progress absolute inset-0 rounded-full"
            style={{
              background:
                "linear-gradient(90deg, transparent 0%, var(--accent-primary, var(--ink)) 50%, transparent 100%)",
            }}
          />
        </div>
      </div>
    </div>
  );
}
