"use client";

import { useEffect, useRef, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: ReadonlyArray<string>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

const DISMISS_KEY = "aura-pwa-dismissed-at";
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours
const SHOW_DELAY_MS = 1500;

function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMq = window.matchMedia?.("(display-mode: standalone)")?.matches ?? false;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standaloneMq || iosStandalone;
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isWebKit = /webkit/i.test(ua);
  const isOtherIosBrowser = /crios|fxios|edgios|opios/i.test(ua);
  return isIos && isWebKit && !isOtherIosBrowser;
}

function wasRecentlyDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function PwaInstallPrompt() {
  const deferredRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [entered, setEntered] = useState(false);
  const [mode, setMode] = useState<"native" | "ios" | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isRunningStandalone() || wasRecentlyDismissed()) return;

    let showTimer: ReturnType<typeof setTimeout> | null = null;
    let enterRaf: number | null = null;

    const scheduleShow = (nextMode: "native" | "ios") => {
      if (showTimer !== null) clearTimeout(showTimer);
      showTimer = setTimeout(() => {
        showTimer = null;
        if (isRunningStandalone() || wasRecentlyDismissed()) return;
        setMode(nextMode);
        setVisible(true);
        enterRaf = window.requestAnimationFrame(() => {
          setEntered(true);
        });
      }, SHOW_DELAY_MS);
    };

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredRef.current = event as BeforeInstallPromptEvent;
      scheduleShow("native");
    };

    const handleAppInstalled = () => {
      deferredRef.current = null;
      if (showTimer !== null) {
        clearTimeout(showTimer);
        showTimer = null;
      }
      setEntered(false);
      setVisible(false);
      setMode(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // iOS Safari never fires `beforeinstallprompt`; show a concise Share tip instead.
    if (isIosSafari()) {
      scheduleShow("ios");
    }

    return () => {
      if (showTimer !== null) clearTimeout(showTimer);
      if (enterRaf !== null) window.cancelAnimationFrame(enterRaf);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage quota/privacy mode errors.
    }
    setEntered(false);
    window.setTimeout(() => {
      setVisible(false);
    }, 180);
  };

  const handleInstall = async () => {
    const promptEvent = deferredRef.current;
    if (!promptEvent || installing) return;
    setInstalling(true);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      deferredRef.current = null;
      if (outcome === "accepted") {
        setEntered(false);
        setVisible(false);
      } else {
        dismiss();
      }
    } catch {
      dismiss();
    } finally {
      setInstalling(false);
    }
  };

  if (!visible || !mode) return null;

  return (
    <aside
      role="dialog"
      aria-label="Install Aura"
      className={`fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] inset-x-4 z-50 rounded-2xl border border-stone-200/80 bg-white/95 p-4 shadow-xl backdrop-blur-xl transition-all duration-300 ease-out md:bottom-6 md:left-auto md:right-6 md:w-[360px] ${
        entered ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"
      }`}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install prompt"
        className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full text-stone-400 transition hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="h-4 w-4"
        >
          <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
        </svg>
      </button>

      <div className="flex items-start gap-3 pr-6">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-200/70 bg-stone-50 shadow-xs">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.png"
            alt="Aura"
            width={30}
            height={30}
            className="h-[30px] w-[30px] object-contain"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-stone-900">Install Aura</h2>
            <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-700">
              Beta
            </span>
          </div>
          {mode === "ios" ? (
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              Tap <span className="font-semibold text-stone-800">Share</span> →{" "}
              <span className="font-semibold text-stone-800">&ldquo;Add to Home Screen&rdquo;</span>{" "}
              for the full-screen app experience.
            </p>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              Add Aura to your home screen for a faster, full-screen app experience.
            </p>
          )}
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={dismiss}
          className="inline-flex min-h-[36px] items-center rounded-xl px-3.5 text-xs font-medium text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
        >
          Not now
        </button>
        {mode === "native" ? (
          <button
            type="button"
            disabled={installing}
            onClick={() => void handleInstall()}
            className="inline-flex min-h-[36px] items-center justify-center rounded-xl bg-stone-900 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
          >
            {installing ? "Opening…" : "Install"}
          </button>
        ) : (
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex min-h-[36px] items-center justify-center rounded-xl bg-stone-900 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-stone-800 cursor-pointer"
          >
            Got it
          </button>
        )}
      </div>
    </aside>
  );
}
