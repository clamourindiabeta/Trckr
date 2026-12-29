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
  const isYearGarden = pathname === "/year-garden" || pathname === "/year";

  return (
    <>
      {/* Tablet floating frosted-glass icon rail (600–1023px) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "fixed left-3 top-3 z-30 hidden h-[calc(100dvh-24px)] w-[68px] flex-col items-center justify-between rounded-[24px] border py-4 pb-6 shadow-[0_8px_32px_rgba(31,38,135,0.08)] tablet:flex laptop:hidden",
          isYearGarden
            ? "border-white/15 bg-stone-950/75 text-white backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.45)]"
            : "border-white/50 bg-gradient-to-b from-white/22 via-white/46 via-[56%] to-white/88 backdrop-blur-md",
        )}
      >
        <div className="scrollbar-none flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
          <Link
            href="/dashboard"
            aria-label={`TRCKR ${yearLabel}`}
            className={cn(
              "mb-3 flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[14px] font-heading text-sm font-semibold shadow-sm",
              isYearGarden
                ? "border border-white/15 bg-white/15 text-white"
                : "bg-white/80 text-[var(--accent-primary)]",
            )}
          >
            {yearLabel.slice(-2)}
          </Link>
          {ALL_NAV_ITEMS.filter((item) => item.href !== "/settings").map((item) => {
            const active = isNavActive(pathname, item.href);
            return (
              <Tooltip key={item.href} content={item.label}>
                  <Link
                    href={item.href}
                    prefetch={true}
                    aria-label={item.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[14px] transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
                    isYearGarden
                      ? active
                        ? "border border-white/15 bg-white/15 text-white shadow-sm"
                        : "text-white/75 hover:bg-white/10 hover:text-white"
                      : active
                        ? "bg-white/80 text-ink shadow-sm"
                        : "text-ink/70 hover:bg-white/45 hover:text-ink",
                  )}
                >
                  <NavIcon name={item.icon} />
                  {active ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full",
                        isYearGarden ? "bg-emerald-400" : "bg-[var(--accent-primary)]",
                      )}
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
              prefetch={true}
              aria-label={SETTINGS_NAV_ITEM.label}
              aria-current={isNavActive(pathname, SETTINGS_NAV_ITEM.href) ? "page" : undefined}
              className={cn(
                "relative flex h-[44px] w-[44px] items-center justify-center rounded-[14px] transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
                isYearGarden
                  ? isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                    ? "border border-white/15 bg-white/15 text-white shadow-sm"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                  : isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                    ? "bg-white/80 text-ink shadow-sm"
                    : "text-ink/70 hover:bg-white/45 hover:text-ink",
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
        className={cn(
          "fixed left-3 top-3 z-30 hidden h-[calc(100dvh-24px)] w-[244px] flex-col justify-between rounded-[24px] border px-3.5 pb-6 pt-5 shadow-[0_8px_32px_rgba(31,38,135,0.08)] laptop:flex",
          isYearGarden
            ? "border-white/15 bg-stone-950/75 text-white backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.45)]"
            : "border-white/50 bg-gradient-to-b from-white/22 via-white/46 via-[56%] to-white/88 backdrop-blur-md",
        )}
      >
        <div className="scrollbar-none flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-0.5 pb-2">
          <Link
            href="/dashboard"
            className="flex shrink-0 flex-col gap-0.5 px-3 py-1"
          >
            <span
              className={cn(
                "font-heading text-[32px] font-medium leading-none tracking-tight",
                isYearGarden ? "text-white" : "text-ink",
              )}
            >
              {yearLabel}
            </span>
            <span
              className={cn(
                "text-[11px] font-semibold uppercase tracking-[0.18em]",
                isYearGarden ? "text-white/65" : "text-ink/65",
              )}
            >
              {wordOfYear?.trim() ? wordOfYear.trim() : "TRCKR"}
            </span>
          </Link>

          <nav className="flex flex-col gap-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.id} className="flex flex-col gap-1">
                <span
                  className={cn(
                    "px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]",
                    isYearGarden ? "text-white/45" : "text-ink/50",
                  )}
                >
                  {group.label}
                </span>
                {group.items.map((item) => {
                  const active = isNavActive(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={true}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-[42px] items-center justify-between gap-3 rounded-[14px] px-3.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
                        isYearGarden
                          ? active
                            ? "border border-white/15 bg-white/15 text-white shadow-sm"
                            : "text-white/75 hover:bg-white/10 hover:text-white"
                          : active
                            ? "bg-white/80 text-ink shadow-sm"
                            : "text-ink/80 hover:bg-white/45 hover:text-ink",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <NavIcon
                          name={item.icon}
                          className={cn(
                            "h-[18px] w-[18px] shrink-0",
                            isYearGarden
                              ? active
                                ? "text-white"
                                : "text-white/75"
                              : active
                                ? "text-[var(--accent-primary)]"
                                : "text-ink/70",
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {active ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            isYearGarden ? "bg-emerald-400" : "bg-[var(--accent-primary)]",
                          )}
                        />
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div
          className={cn(
            "shrink-0 border-t pt-3",
            isYearGarden ? "border-white/15" : "border-white/45",
          )}
        >
          <Link
            href={SETTINGS_NAV_ITEM.href}
            prefetch={true}
            aria-current={isNavActive(pathname, SETTINGS_NAV_ITEM.href) ? "page" : undefined}
            className={cn(
              "flex min-h-[44px] items-center justify-between gap-3 rounded-[14px] px-3.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-[var(--duration-instant)]",
              isYearGarden
                ? isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                  ? "border border-white/15 bg-white/15 text-white shadow-sm"
                  : "text-white/80 hover:bg-white/10 hover:text-white"
                : isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                  ? "bg-white/80 text-ink shadow-sm"
                  : "text-ink/80 hover:bg-white/45 hover:text-ink",
            )}
          >
            <span className="flex min-w-0 items-center gap-3">
              <NavIcon
                name={SETTINGS_NAV_ITEM.icon}
                className={cn(
                  "h-[18px] w-[18px] shrink-0",
                  isYearGarden
                    ? isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                      ? "text-white"
                      : "text-white/80"
                    : isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                      ? "text-[var(--accent-primary)]"
                      : "text-ink/70",
                )}
              />
              <span className="truncate">{SETTINGS_NAV_ITEM.label}</span>
            </span>
            {isNavActive(pathname, SETTINGS_NAV_ITEM.href) ? (
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  isYearGarden ? "bg-emerald-400" : "bg-[var(--accent-primary)]",
                )}
              />
            ) : null}
          </Link>
        </div>
      </aside>
    </>
  );
}
