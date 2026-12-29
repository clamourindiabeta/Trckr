"use client";

import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const ROOT_ROUTES = new Set(["/", "/dashboard", "/login", "/sign-in"]);
const EXIT_CONFIRM_WINDOW_MS = 2000;

/**
 * Handles the Android hardware/gesture Back button inside the Capacitor shell:
 * 1. Closes any open modal, drawer, or bottom sheet first via Escape.
 * 2. Navigates back in history (or to `/dashboard`) when on a secondary page.
 * 3. Requires a double press within 2s on the root/home screen before exiting.
 */
export function CapacitorBackButton() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const lastBackPressRef = useRef(0);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showExitHint, setShowExitHint] = useState(false);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listenerPromise = App.addListener("backButton", ({ canGoBack }) => {
      // 1. Dismiss any open modal, drawer, or bottom sheet before leaving the route.
      const openDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
      if (openDialog) {
        const escapeEvent = new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        });
        document.dispatchEvent(escapeEvent);
        return;
      }

      // 2. Navigate back when not already on the root/home route.
      const currentPath = pathnameRef.current || "/";
      if (!ROOT_ROUTES.has(currentPath)) {
        if (canGoBack || window.history.length > 1) {
          router.back();
        } else {
          router.push("/dashboard");
        }
        return;
      }

      // 3. Double-press confirmation before exiting from the home screen.
      const now = Date.now();
      if (now - lastBackPressRef.current < EXIT_CONFIRM_WINDOW_MS) {
        if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
        void App.exitApp();
        return;
      }

      lastBackPressRef.current = now;
      setShowExitHint(true);
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      hintTimerRef.current = setTimeout(() => {
        setShowExitHint(false);
      }, EXIT_CONFIRM_WINDOW_MS);
    });

    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      void listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, [router]);

  if (!showExitHint) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 z-[60] -translate-x-1/2 whitespace-nowrap rounded-full bg-stone-900/90 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur-md"
    >
      Press back again to exit
    </div>
  );
}
