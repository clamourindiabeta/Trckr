"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { Dialog } from "@/components/ui/dialog";
import { MOBILE_MORE_ITEMS, isNavActive } from "@/config/navigation";
import { cn } from "@/lib/utils/cn";
import { NavIcon } from "./nav-icon";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { openQuickAdd } = useQuickAdd();
  const [moreOpen, setMoreOpen] = useState(false);

  const primaryClass = (active: boolean) =>
    cn(
      "flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-input)] py-1.5 text-[11px] font-medium transition-colors duration-[var(--duration-instant)]",
      active ? "font-semibold text-[var(--accent-primary)]" : "text-muted hover:text-ink",
    );

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/80 bg-white/94 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(23,32,28,0.06)] backdrop-blur-xl tablet:hidden"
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
            className="flex h-12 w-12 -mt-3 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-white shadow-[0_6px_18px_rgba(23,32,28,0.22)] ring-4 ring-white/90 transition active:scale-[0.95] cursor-pointer"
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
        description="Explore all TRCKR areas and settings."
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
