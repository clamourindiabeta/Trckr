"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip } from "@/components/ui/tooltip";
import {
  ALL_NAV_ITEMS,
  NAV_GROUPS,
  SETTINGS_NAV_ITEM,
  isNavActive,
} from "@/config/navigation";
import { cn } from "@/lib/utils/cn";
import { NavIcon } from "./nav-icon";

export interface SidebarNavProps {
  yearLabel: string;
  wordOfYear: string | null;
}

export function SidebarNav({ yearLabel, wordOfYear }: SidebarNavProps) {
  const pathname = usePathname();

  return (
    <>
      {/* Tablet floating frosted-glass icon rail (600–1023px) */}
      <aside
        aria-label="Primary navigation"
        className="fixed left-3 top-3 z-30 hidden h-[calc(100svh-24px)] w-[68px] flex-col items-center justify-between rounded-[24px] border border-white/60 bg-white/45 py-4 pb-6 shadow-[0_8px_32px_rgba(31,38,135,0.08)] backdrop-blur-2xl dark:border-white/12 dark:bg-[#0B1210]/65 dark:backdrop-blur-xl dark:shadow-[0_8px_32px_rgba(0,0,0,0.45)] tablet:flex laptop:hidden"
      >
        <div className="scrollbar-none flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
          <Link
            href="/dashboard"
            aria-label={`TRCKR ${yearLabel}`}
            className="mb-3 flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[14px] bg-white/80 font-heading text-sm font-semibold text-[var(--accent-primary)] shadow-sm dark:border dark:border-white/15 dark:bg-white/12 dark:text-white"
          >
            {yearLabel.slice(-2)}
          </Link>
          {ALL_NAV_ITEMS.filter((item) => item.href !== "/settings").map((item) => {
            const active = isNavActive(pathname, item.href);
            return (
              <Tooltip key={item.href} content={item.label}>
                <Link
                  href={item.href}
                  aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[14px] transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
                    active
                      ? "bg-white/80 text-ink shadow-sm dark:border dark:border-white/15 dark:bg-white/12 dark:text-white"
                      : "text-ink/70 hover:bg-white/45 hover:text-ink dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white",
                  )}
                >
                  <NavIcon name={item.icon} />
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]"
                    />
                  ) : null}
                </Link>
              </Tooltip>
            );
          })}
        </div>
        <div className="shrink-0 pt-2">
          <Tooltip content={SETTINGS_NAV_ITEM.label}>
            <Link
              href={SETTINGS_NAV_ITEM.href}
              aria-label={SETTINGS_NAV_ITEM.label}
              aria-current={isNavActive(pathname, SETTINGS_NAV_ITEM.href) ? "page" : undefined}
              className={cn(
                "relative flex h-[44px] w-[44px] items-center justify-center rounded-[14px] transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
                isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                  ? "bg-white/80 text-ink shadow-sm dark:border dark:border-white/15 dark:bg-white/12 dark:text-white"
                  : "text-ink/70 hover:bg-white/45 hover:text-ink dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white",
              )}
            >
              <NavIcon name={SETTINGS_NAV_ITEM.icon} />
            </Link>
          </Tooltip>
        </div>
      </aside>

      {/* Laptop & Wide floating frosted-glass overlay sidebar (1024px+) */}
      <aside
        aria-label="Primary navigation"
        className="fixed left-3 top-3 z-30 hidden h-[calc(100svh-24px)] w-[244px] flex-col justify-between rounded-[24px] border border-white/60 bg-white/45 px-3.5 pb-6 pt-5 shadow-[0_8px_32px_rgba(31,38,135,0.08)] backdrop-blur-2xl dark:border-white/12 dark:bg-[#0B1210]/65 dark:backdrop-blur-xl dark:shadow-[0_8px_32px_rgba(0,0,0,0.45)] laptop:flex"
      >
        <div className="scrollbar-none flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-0.5 pb-2">
          <Link
            href="/dashboard"
            className="flex shrink-0 flex-col gap-0.5 px-3 py-1"
          >
            <span className="font-heading text-[32px] font-medium leading-none tracking-tight text-ink dark:text-white/95">
              {yearLabel}
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink/65 dark:text-white/60">
              {wordOfYear?.trim() ? wordOfYear.trim() : "TRCKR"}
            </span>
          </Link>

          <nav className="flex flex-col gap-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.id} className="flex flex-col gap-1">
                <span className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50 dark:text-white/40">
                  {group.label}
                </span>
                {group.items.map((item) => {
                  const active = isNavActive(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-[42px] items-center justify-between gap-3 rounded-[14px] px-3.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
                        active
                          ? "bg-white/80 text-ink shadow-sm dark:border dark:border-white/15 dark:bg-white/12 dark:text-white"
                          : "text-ink/80 hover:bg-white/45 hover:text-ink dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <NavIcon
                          name={item.icon}
                          className={cn(
                            "h-[18px] w-[18px] shrink-0",
                            active ? "text-[var(--accent-primary)]" : "text-ink/70 dark:text-white/60",
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
                        />
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div className="shrink-0 border-t border-white/45 pt-3 dark:border-white/10">
          <Link
            href={SETTINGS_NAV_ITEM.href}
            aria-current={isNavActive(pathname, SETTINGS_NAV_ITEM.href) ? "page" : undefined}
            className={cn(
              "flex min-h-[44px] items-center justify-between gap-3 rounded-[14px] px-3.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
              isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                ? "bg-white/80 text-ink shadow-sm dark:border dark:border-white/15 dark:bg-white/12 dark:text-white"
                : "text-ink/80 hover:bg-white/45 hover:text-ink dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
            )}
          >
            <span className="flex min-w-0 items-center gap-3">
              <NavIcon
                name={SETTINGS_NAV_ITEM.icon}
                className={cn(
                  "h-[18px] w-[18px] shrink-0",
                  isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                    ? "text-[var(--accent-primary)]"
                    : "text-ink/70 dark:text-white/60",
                )}
              />
              <span className="truncate">{SETTINGS_NAV_ITEM.label}</span>
            </span>
            {isNavActive(pathname, SETTINGS_NAV_ITEM.href) ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
              />
            ) : null}
          </Link>
        </div>
      </aside>
    </>
  );
}
