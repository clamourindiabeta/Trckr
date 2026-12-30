"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { Dialog } from "@/components/ui/dialog";
import { MOBILE_MORE_ITEMS, isNavActive } from "@/config/navigation";
import {
  CHAT_THEME_EVENT,
  CHAT_THEME_STORAGE_KEY,
  type AuraChatTheme,
} from "@/lib/ai/chat-i18n";
import { cn } from "@/lib/utils/cn";
import { NavIcon } from "./nav-icon";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { openQuickAdd } = useQuickAdd();
  const [moreOpen, setMoreOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const sync = () => {
      try {
        const attr = document.documentElement.getAttribute("data-theme");
        const stored = window.localStorage.getItem(CHAT_THEME_STORAGE_KEY);
        setIsDark(attr === "dark" || stored === "dark");
      } catch {
        setIsDark(document.documentElement.getAttribute("data-theme") === "dark");
      }
    };
    sync();
    const onThemeEvent = (e: Event) => {
      const next = (e as CustomEvent<AuraChatTheme>).detail;
      setIsDark(next === "dark");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === CHAT_THEME_STORAGE_KEY) setIsDark(e.newValue === "dark");
    };
    window.addEventListener(CHAT_THEME_EVENT, onThemeEvent);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHAT_THEME_EVENT, onThemeEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const primaryClass = (active: boolean) =>
    cn(
      "flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-input)] py-1.5 text-[11px] font-medium transition-colors duration-[var(--duration-instant)]",
      isDark
        ? active
          ? "font-semibold text-white"
          : "text-zinc-400 hover:text-zinc-100"
        : active
          ? "font-semibold text-[var(--accent-primary)]"
          : "text-muted hover:text-ink",
    );

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className={cn(
          "fixed bottom-0 left-0 right-0 z-30 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-xl transition-colors duration-200 tablet:hidden",
          isDark
            ? "border-white/10 bg-[#161920]/95 shadow-[0_-4px_24px_rgba(0,0,0,0.45)]"
            : "border-white/80 bg-white/94 shadow-[0_-4px_20px_rgba(23,32,28,0.06)]",
        )}
      >
        <div className="flex items-center justify-around px-2 py-1.5">
          <Link
            href="/dashboard"
            prefetch={true}
            aria-current={isNavActive(pathname, "/dashboard") ? "page" : undefined}
            className={primaryClass(isNavActive(pathname, "/dashboard"))}
          >
            <NavIcon name="dashboard" className="h-5 w-5" />
            <span>Today</span>
          </Link>

          <Link
            href="/calendar"
            prefetch={true}
            aria-current={isNavActive(pathname, "/calendar") ? "page" : undefined}
            className={primaryClass(isNavActive(pathname, "/calendar"))}
          >
            <NavIcon name="calendar" className="h-5 w-5" />
            <span>Calendar</span>
          </Link>

          <button
            type="button"
            aria-label="Quick add"
            onClick={() => openQuickAdd("task")}
            className={cn(
              "flex h-12 w-12 -mt-3 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-white shadow-[0_6px_18px_rgba(23,32,28,0.22)] ring-4 transition active:scale-[0.95] cursor-pointer",
              isDark ? "ring-[#161920]" : "ring-white/90",
            )}
          >
            <NavIcon name="plus" className="h-5 w-5" />
          </button>

          <Link
            href="/progress"
            prefetch={true}
            aria-current={isNavActive(pathname, "/progress") ? "page" : undefined}
            className={primaryClass(isNavActive(pathname, "/progress"))}
          >
            <NavIcon name="progress" className="h-5 w-5" />
            <span>Progress</span>
          </Link>

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            className={cn(primaryClass(moreOpen), "cursor-pointer")}
          >
            <NavIcon name="more" className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <Dialog
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        variant="sheet"
        title="More"
        description="Explore all Aura areas and settings."
      >
        <div className="grid grid-cols-1 gap-1">
          {MOBILE_MORE_ITEMS.map((item) => {
            const active = isNavActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                onClick={() => setMoreOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[44px] items-center gap-3 rounded-[var(--radius-input)] px-3 text-sm font-medium",
                  active
                    ? "bg-[var(--accent-primary)]/10 font-semibold text-[var(--accent-primary)]"
                    : "text-ink hover:bg-surface-raised",
                )}
              >
                <NavIcon name={item.icon} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </Dialog>
    </>
  );
}
