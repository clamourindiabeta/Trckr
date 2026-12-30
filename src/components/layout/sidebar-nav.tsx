"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import {
  ALL_NAV_ITEMS,
  NAV_GROUPS,
  SETTINGS_NAV_ITEM,
  isNavActive,
} from "@/config/navigation";
import {
  CHAT_THEME_EVENT,
  CHAT_THEME_STORAGE_KEY,
  type AuraChatTheme,
} from "@/lib/ai/chat-i18n";
import { cn } from "@/lib/utils/cn";
import { NavIcon } from "./nav-icon";

export interface SidebarNavProps {
  yearLabel: string;
  wordOfYear: string | null;
}

export function SidebarNav({ yearLabel, wordOfYear }: SidebarNavProps) {
  const pathname = usePathname();
  const isYearGarden = pathname === "/year-garden" || pathname === "/year";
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

  const darkSurface = isDark || isYearGarden;

  return (
    <>
      {/* Tablet floating frosted-glass icon rail (600–1023px) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "fixed left-3 top-4 z-30 hidden h-[calc(100dvh-32px)] w-[68px] flex-col items-center justify-between rounded-[24px] border py-4 pb-6 transition-colors duration-200 tablet:flex laptop:hidden",
          isYearGarden
            ? "border-white/15 bg-stone-950/75 text-white shadow-[0_12px_36px_rgba(0,0,0,0.45)] backdrop-blur-xl"
            : isDark
              ? "border-white/10 bg-[#161920] text-zinc-100 shadow-[0_12px_36px_rgba(0,0,0,0.4)]"
              : "border-white/50 bg-gradient-to-b from-white/22 via-white/46 via-[54%] to-white/90 shadow-[0_8px_32px_rgba(31,38,135,0.08)] backdrop-blur-md",
        )}
      >
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
          <Link
            href="/dashboard"
            aria-label={`Aura ${yearLabel}`}
            className={cn(
              "mb-3 flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[14px] shadow-sm",
              darkSurface
                ? "border border-white/10 bg-white/[0.08]"
                : "bg-white/85",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.png"
              alt="Aura"
              width={28}
              height={28}
              className="h-7 w-7 shrink-0 object-contain"
            />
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
                      : isDark
                        ? active
                          ? "border border-white/10 bg-[#232833] text-white shadow-sm"
                          : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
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
                        isYearGarden
                          ? "bg-emerald-400"
                          : isDark
                            ? "bg-sky-400"
                            : "bg-[var(--accent-primary)]",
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
                  : isDark
                    ? isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                      ? "border border-white/10 bg-[#232833] text-white shadow-sm"
                      : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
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

      {/* Laptop & Wide floating sidebar (1024px+) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "fixed left-3 top-4 z-30 hidden h-[calc(100dvh-32px)] w-[244px] flex-col justify-between rounded-[24px] border px-3.5 pb-6 pt-5 transition-colors duration-200 laptop:flex",
          isYearGarden
            ? "border-white/15 bg-stone-950/75 text-white shadow-[0_12px_36px_rgba(0,0,0,0.45)] backdrop-blur-xl"
            : isDark
              ? "border-white/10 bg-[#161920] text-zinc-100 shadow-[0_12px_36px_rgba(0,0,0,0.4)]"
              : "border-white/50 bg-gradient-to-b from-white/22 via-white/46 via-[54%] to-white/90 shadow-[0_8px_32px_rgba(31,38,135,0.08)] backdrop-blur-md",
        )}
      >
        <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-0.5 pb-2">
          <Link
            href="/dashboard"
            className="flex shrink-0 items-center gap-2.5 px-3 py-1"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.png"
              alt="Aura"
              width={32}
              height={32}
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span
                className={cn(
                  "font-heading text-[28px] font-semibold leading-none tracking-tight",
                  darkSurface ? "text-[#F9FAFB]" : "text-ink",
                )}
              >
                {yearLabel}
              </span>
              <span
                className={cn(
                  "text-[10px] font-semibold uppercase tracking-[0.18em]",
                  isYearGarden
                    ? "text-white/65"
                    : isDark
                      ? "text-zinc-400"
                      : "text-ink/65",
                )}
              >
                {wordOfYear?.trim() ? wordOfYear.trim() : "Aura"}
              </span>
            </div>
          </Link>

          <nav className="flex flex-col gap-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.id} className="flex flex-col gap-1">
                <span
                  className={cn(
                    "px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]",
                    isYearGarden
                      ? "text-white/45"
                      : isDark
                        ? "text-zinc-500"
                        : "text-ink/50",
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
                          : isDark
                            ? active
                              ? "border border-white/10 bg-[#232833] text-white shadow-sm"
                              : "border border-transparent text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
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
                              : isDark
                                ? active
                                  ? "text-white"
                                  : "text-zinc-400"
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
                            isYearGarden
                              ? "bg-emerald-400"
                              : isDark
                                ? "bg-sky-400"
                                : "bg-[var(--accent-primary)]",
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
            darkSurface ? "border-white/10" : "border-white/45",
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
                : isDark
                  ? isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                    ? "border border-white/10 bg-[#232833] text-white shadow-sm"
                    : "border border-transparent text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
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
                    : isDark
                      ? isNavActive(pathname, SETTINGS_NAV_ITEM.href)
                        ? "text-white"
                        : "text-zinc-400"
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
                  isYearGarden
                    ? "bg-emerald-400"
                    : isDark
                      ? "bg-sky-400"
                      : "bg-[var(--accent-primary)]",
                )}
              />
            ) : null}
          </Link>
        </div>
      </aside>
    </>
  );
}
