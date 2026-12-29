"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { ALL_NAV_ITEMS, getPageTitle, isNavActive } from "@/config/navigation";
import { signOutAction } from "@/lib/data/auth-actions";
import { cn } from "@/lib/utils/cn";
import { CommandSearchModal } from "./command-search-modal";

export interface AppHeaderProps {
  displayName: string | null;
  email: string | null;
  avatarUrl?: string | null;
  timezone: string;
}

export function AppHeader({
  displayName,
  email,
  avatarUrl = null,
  timezone,
}: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { openQuickAdd } = useQuickAdd();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchKey, setSearchKey] = useState(0);

  const isDashboard = pathname === "/dashboard";
  const isYearGarden = pathname === "/year-garden" || pathname === "/year";
  const matchedNav = ALL_NAV_ITEMS.find((item) => isNavActive(pathname, item.href));
  const sectionLabel = (matchedNav?.group ?? "plan").toUpperCase();
  const pageTitle = getPageTitle(pathname);
  const hideDatePill = pathname === "/tasks";

  const formattedDate = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: timezone || "UTC",
      }).format(new Date());
    } catch {
      return new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(new Date());
    }
  }, [timezone]);

  const openSearch = () => {
    setSearchKey((k) => k + 1);
    setSearchOpen(true);
  };

  // Global Cmd+K / Ctrl+K shortcut for Command Search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchKey((k) => k + 1);
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <header
        data-garden-glass={isYearGarden ? "true" : undefined}
        className={cn(
          "z-40 flex shrink-0 items-center justify-between gap-3",
          isDashboard
            ? "sticky top-3 ml-auto mr-3 mt-3 w-fit justify-end bg-transparent tablet:mr-6 laptop:mr-10"
            : isYearGarden
              ? "sticky top-3 mx-3 mt-3 h-14 rounded-[20px] border border-white/15 bg-stone-950/75 px-3 text-white shadow-[0_6px_22px_rgba(0,0,0,0.32)] backdrop-blur-xl sm:px-4 tablet:mx-4"
              : "sticky top-3 mx-3 mt-3 h-14 rounded-[20px] border border-[var(--divider)] bg-white/82 px-3 shadow-[var(--shadow-1)] backdrop-blur-md sm:px-4 tablet:mx-4",
        )}
      >
        {/* LEFT ZONE — Context Breadcrumb & Date Pill (no mobile hamburger) */}
        {!isDashboard ? (
          <div className="flex min-w-0 shrink items-center gap-1.5 overflow-hidden">
            <span
              className={cn(
                "hidden shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.14em] wide:inline-flex",
                isYearGarden
                  ? "border-white/15 bg-white/10 text-white/75"
                  : "border-transparent bg-[var(--paper)] text-[var(--muted)]",
              )}
            >
              {sectionLabel}
            </span>
            <span
              className={cn(
                "truncate font-heading text-sm font-medium tablet:text-[15px]",
                isYearGarden ? "text-white" : "text-[var(--ink)]",
              )}
            >
              {pageTitle}
            </span>
            {!hideDatePill ? (
              <span
                className={cn(
                  "hidden shrink-0 items-center rounded-full border px-2.5 py-0.5 tabular-nums text-[11px] font-medium wide:inline-flex",
                  isYearGarden
                    ? "border-white/15 bg-white/10 text-white/80"
                    : "border-[var(--divider)]/70 bg-[var(--paper)]/75 text-[var(--muted)]",
                )}
              >
                {formattedDate}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="sr-only">TRCKR Dashboard</span>
        )}

        {/* CENTER ZONE — Command / Global Search Pill */}
        {!isDashboard ? (
          <button
            type="button"
            onClick={openSearch}
            aria-label="Open command search (Command K)"
            className={cn(
              "hidden h-10 min-w-0 flex-1 max-w-xs items-center justify-between gap-2 rounded-full border px-3 text-left text-xs transition tablet:flex cursor-pointer",
              isYearGarden
                ? "border-white/15 bg-white/10 text-white/75 hover:border-white/30 hover:text-white"
                : "border-[var(--divider)]/80 bg-[var(--paper)]/80 text-[var(--muted)] hover:border-[var(--accent-secondary)] hover:text-[var(--ink)]",
            )}
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                className="h-3.5 w-3.5 shrink-0"
              >
                <circle cx="9" cy="9" r="5.5" />
                <path d="M13.2 13.2L17 17" />
              </svg>
              <span className="truncate">Search tasks, habits, notes...</span>
            </span>
            <kbd
              className={cn(
                "shrink-0 rounded-md border px-1.5 py-0.5 font-sans text-[10px] font-semibold",
                isYearGarden
                  ? "border-white/15 bg-white/12 text-white/80"
                  : "border-[var(--divider)] bg-[var(--card)] text-[var(--muted)]",
              )}
            >
              ⌘K
            </kbd>
          </button>
        ) : null}

        {/* RIGHT ZONE — Crisp Action Cluster */}
        <div
          className={cn(
            "flex shrink-0 items-center gap-1.5 tablet:gap-2",
            isDashboard &&
              "rounded-full border border-white/60 bg-white/55 px-2 py-1 shadow-[0_4px_20px_rgba(0,0,0,0.06)] backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/50",
          )}
        >
          {/* Mobile Search Icon Button */}
          {!isDashboard ? (
            <button
              type="button"
              onClick={openSearch}
              aria-label="Search"
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full transition tablet:hidden cursor-pointer",
                isYearGarden
                  ? "text-white/90 hover:bg-white/10"
                  : "text-[var(--ink)] hover:bg-[var(--divider)]/40",
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-4 w-4">
                <circle cx="9" cy="9" r="5.5" />
                <path d="M13.2 13.2L17 17" />
              </svg>
            </button>
          ) : null}

          {/* Quick add primary accent button (tablet/desktop only; mobile uses center bottom-bar +) */}
          <button
            type="button"
            onClick={() => openQuickAdd("task")}
            className="hidden min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-3 text-xs font-semibold text-white shadow-[var(--shadow-1)] transition active:scale-[0.97] hover:opacity-92 tablet:inline-flex cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            <span>Quick add</span>
          </button>

          {/* Notifications bell */}
          <Link
            href="/settings#settings-notifications"
            aria-label="Notifications settings"
            className={cn(
              "relative flex h-10 w-10 items-center justify-center rounded-full transition",
              isYearGarden
                ? "text-white/90 hover:bg-white/10"
                : "text-[var(--ink)] hover:bg-[var(--divider)]/40",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            <span
              className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[var(--accent-primary)] ring-2 ring-[var(--card)]"
              aria-hidden="true"
            />
          </Link>

          {/* Profile chip dropdown */}
          <DropdownMenu
            align="right"
            trigger={(props) => (
              <button
                type="button"
                aria-label="Open profile menu"
                className={cn(
                  "flex min-h-[40px] items-center gap-2 rounded-full border border-transparent px-1.5 transition cursor-pointer",
                  isYearGarden
                    ? "text-white/85 hover:bg-white/10"
                    : "hover:bg-[var(--divider)]/40",
                )}
                {...props}
              >
                <span className="rounded-full ring-2 ring-[var(--accent-secondary)]/50">
                  <Avatar name={displayName ?? email} src={avatarUrl} size="sm" />
                </span>
                <span
                  className={cn(
                    "hidden max-w-[110px] truncate text-xs font-semibold laptop:inline",
                    isYearGarden ? "text-white/85" : "text-[var(--ink)]",
                  )}
                >
                  {displayName ?? "Account"}
                </span>
              </button>
            )}
            items={[
              {
                id: "settings",
                label: "Settings",
                onSelect: () => router.push("/settings"),
              },
              {
                id: "palette",
                label: "Colour palette",
                onSelect: () => router.push("/settings#settings-appearance"),
              },
              {
                id: "sign-out",
                label: "Sign out",
                destructive: true,
                onSelect: () => {
                  void signOutAction();
                },
              },
            ]}
          />
        </div>
      </header>

      <CommandSearchModal
        key={searchKey}
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </>
  );
}
