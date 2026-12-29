"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils/cn";
import { isNavActive } from "@/config/navigation";
import { NavIcon } from "./nav-icon";

export function MobileBottomNav() {
  const pathname = usePathname();

  const primaryClass = (active: boolean) =>
    cn(
      "flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-input)] py-1.5 text-[11px] font-medium transition-colors duration-[var(--duration-instant)]",
      active ? "text-[var(--accent-primary)] font-semibold" : "text-muted hover:text-ink",
    );

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/75 bg-white/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl tablet:hidden"
    >
      <div className="flex items-center justify-around px-1.5 py-1">
        <Link
          href="/dashboard"
          prefetch={true}
          aria-current={isNavActive(pathname, "/dashboard") ? "page" : undefined}
          className={primaryClass(isNavActive(pathname, "/dashboard"))}
        >
          <NavIcon name="dashboard" className="h-5 w-5" />
          <span className="truncate">Home</span>
        </Link>

        <Link
          href="/tasks"
          prefetch={true}
          aria-current={isNavActive(pathname, "/tasks") ? "page" : undefined}
          className={primaryClass(isNavActive(pathname, "/tasks"))}
        >
          <NavIcon name="tasks" className="h-5 w-5" />
          <span className="truncate">Tasks</span>
        </Link>

        <Link
          href="/habits"
          prefetch={true}
          aria-current={isNavActive(pathname, "/habits") ? "page" : undefined}
          className={primaryClass(isNavActive(pathname, "/habits"))}
        >
          <NavIcon name="habits" className="h-5 w-5" />
          <span className="truncate">Habits</span>
        </Link>

        <Link
          href="/calendar"
          prefetch={true}
          aria-current={isNavActive(pathname, "/calendar") ? "page" : undefined}
          className={primaryClass(isNavActive(pathname, "/calendar"))}
        >
          <NavIcon name="calendar" className="h-5 w-5" />
          <span className="truncate">Calendar</span>
        </Link>

        <Link
          href="/ai"
          prefetch={true}
          aria-current={isNavActive(pathname, "/ai") ? "page" : undefined}
          className={primaryClass(isNavActive(pathname, "/ai"))}
        >
          <NavIcon name="ai" className="h-5 w-5" />
          <span className="truncate">AI</span>
        </Link>
      </div>
    </nav>
  );
}
