"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import {
  formatMonthName,
  formatMonthYearTitle,
  stepCalendarDate,
} from "@/lib/calendar/helpers";
import {
  SEASON_META,
  SEASON_ORDER,
  getSeasonForMonth,
  getUpcomingHighlight,
  type SeasonId,
} from "@/lib/calendar/seasons";
import type { FestivalFilter } from "@/lib/dates/festivals";
import { cn } from "@/lib/utils/cn";
import type { CalendarEventDisplayItem, CalendarViewMode } from "@/types/calendar";
import type { CalendarDate } from "@/types/date";
import {
  SeasonalBackdropSvg,
  SeasonalSceneCanvas,
} from "./seasonal-scene-canvas";

export interface SeasonalCalendarBannerProps {
  anchorDate: CalendarDate;
  today: CalendarDate;
  year: number;
  month: number;
  view: CalendarViewMode;
  selectedDate: CalendarDate;
  events: ReadonlyArray<CalendarEventDisplayItem>;
  festivalFilter?: FestivalFilter;
  onNavigate: (date: CalendarDate, view?: CalendarViewMode) => void;
  onAddEvent: (date: CalendarDate) => void;
}

const VIEW_TABS: ReadonlyArray<{ id: CalendarViewMode; label: string }> = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
  { id: "agenda", label: "Agenda" },
];

const YEAR_OPTIONS = Array.from({ length: 16 }, (_, idx) => 2020 + idx);

function SeasonIcon({ id }: { id: SeasonId }) {
  if (id === "winter") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
        <path d="M10 2.5v15M2.5 10h15M4.8 4.8l10.4 10.4M15.2 4.8L4.8 15.2" />
      </svg>
    );
  }
  if (id === "spring") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-3.5 w-3.5 shrink-0">
        <circle cx="10" cy="10" r="2.2" />
        <circle cx="10" cy="5.5" r="2" />
        <circle cx="10" cy="14.5" r="2" />
        <circle cx="5.5" cy="10" r="2" />
        <circle cx="14.5" cy="10" r="2" />
      </svg>
    );
  }
  if (id === "summer") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
        <circle cx="10" cy="10" r="3.4" />
        <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
      <path d="M15.5 4.5C9.5 4.5 5 8.5 5 15c6.5 0 10.5-4.5 10.5-10.5Z" />
      <path d="M4.5 15.5L11 9" />
    </svg>
  );
}

export function SeasonalCalendarBanner({
  anchorDate,
  today,
  year,
  month,
  view,
  selectedDate,
  events,
  festivalFilter = "all",
  onNavigate,
  onAddEvent,
}: SeasonalCalendarBannerProps) {
  const prefersReduced = useReducedMotion();
  const autoSeason = getSeasonForMonth(month);
  const [seasonOverride, setSeasonOverride] = useState<SeasonId | null>(null);
  const [particlesEnabled, setParticlesEnabled] = useState(true);

  const activeSeason = seasonOverride ?? autoSeason;
  const meta = SEASON_META[activeSeason];
  const upcoming = getUpcomingHighlight(today, events, festivalFilter);

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 sm:gap-0">
      <section
        aria-label="Calendar seasonal header"
        className="relative flex w-full max-w-full min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-[24px] border border-white/20 p-4 text-white shadow-[var(--shadow-2)] transition-all duration-500 sm:gap-4 sm:p-6 tablet:min-h-[260px] tablet:p-8"
        style={{ background: meta.lightGradient }}
      >
        {/* Layer 0: Seasonal SVG backdrop */}
        <SeasonalBackdropSvg season={activeSeason} />

        {/* Layer 1: Lightweight animated particle canvas */}
        <SeasonalSceneCanvas season={activeSeason} active={particlesEnabled} />

        {/* Layer 2: Subtle vertical gradient scrim keeping moon, peaks & snow vivid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0F1722]/75 via-[#0F1722]/25 to-[#0F1722]/40"
        />

        {/* TOP CONTROLS — Minimal month row on mobile; full controls on sm+ */}
        <div className="relative z-10 flex w-full min-w-0 flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
          <div className="flex w-full min-w-0 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
            {/* Row 1: < · December · > (year omitted on mobile so full month + arrows never clip) */}
            <div className="flex w-full min-w-0 items-center justify-between gap-2 sm:w-auto sm:justify-start sm:gap-1">
              <button
                type="button"
                aria-label="Previous"
                onClick={() => onNavigate(stepCalendarDate(anchorDate, view, -1))}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-white backdrop-blur-md transition hover:bg-white/20 cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M12.5 5L7.5 10L12.5 15" />
                </svg>
              </button>

              <h1 className="min-w-0 truncate whitespace-nowrap px-1 text-center font-heading text-2xl font-medium tracking-tight text-white drop-shadow-sm sm:px-2 sm:text-3xl md:text-4xl">
                <span className="sm:hidden">{formatMonthName(year, month)}</span>
                <span className="hidden sm:inline">{formatMonthYearTitle(year, month)}</span>
              </h1>

              <button
                type="button"
                aria-label="Next"
                onClick={() => onNavigate(stepCalendarDate(anchorDate, view, 1))}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-white backdrop-blur-md transition hover:bg-white/20 cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M7.5 5L12.5 10L7.5 15" />
                </svg>
              </button>
            </div>

            {/* Desktop Today + Year controls (hidden on mobile; rendered below banner instead) */}
            <div className="hidden w-auto items-center justify-start gap-2 sm:flex">
              <button
                type="button"
                onClick={() => onNavigate(today)}
                className="inline-flex h-9 shrink-0 items-center rounded-full border border-white/15 bg-white/[0.08] px-3.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/20 cursor-pointer"
              >
                Today
              </button>

              <div className="relative inline-flex items-center">
                <select
                  aria-label="Jump to year"
                  value={year}
                  onChange={(e) => {
                    const yr = Number(e.target.value);
                    const mm = String(month).padStart(2, "0");
                    onNavigate(`${yr}-${mm}-01` as CalendarDate);
                  }}
                  className="h-9 appearance-none rounded-full border border-white/15 bg-white/[0.08] pl-3 pr-7 tabular-nums text-xs font-semibold text-white outline-none backdrop-blur-md transition hover:bg-white/20 cursor-pointer [&>option]:text-[#17201C]"
                >
                  {!YEAR_OPTIONS.includes(year) ? <option value={year}>{year}</option> : null}
                  {YEAR_OPTIONS.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-white/85"
                >
                  <path d="M4.5 6.5L8 10l3.5-3.5" />
                </svg>
              </div>
            </div>
          </div>

          {/* Desktop View Switcher + Add Event (hidden on mobile; rendered below banner instead) */}
          <div className="hidden w-auto items-center gap-2.5 sm:flex">
            <div
              role="tablist"
              aria-label="Calendar view"
              className="inline-flex w-auto items-center gap-0.5 rounded-full border border-white/15 bg-white/[0.08] p-1 backdrop-blur-md"
            >
              {VIEW_TABS.map((tab) => {
                const active = view === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onNavigate(selectedDate, tab.id)}
                    className={cn(
                      "relative flex min-h-[32px] items-center justify-center rounded-full px-3 text-sm font-semibold transition cursor-pointer",
                      active ? "text-[#17201C]" : "text-white/85 hover:text-white",
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="calendar-view-active-pill"
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : { type: "spring", stiffness: 360, damping: 30 }
                        }
                        className="absolute inset-0 rounded-full bg-white shadow-sm"
                      />
                    ) : null}
                    <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onAddEvent(selectedDate)}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-md transition hover:brightness-110 active:scale-[0.97] cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
              <span>Add event</span>
            </button>
          </div>
        </div>

        {/* MIDDLE OPEN BREATHING SPACE — Desktop/tablet only so mobile banner stays tight */}
        <div className="hidden min-h-[36px] flex-1 tablet:block tablet:min-h-[56px]" aria-hidden="true" />

        {/* BOTTOM CLUSTER — Upcoming highlight + Season switcher */}
        <div className="relative z-10 flex w-full min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-white/90 sm:justify-between">
            <button
              type="button"
              aria-pressed={particlesEnabled}
              onClick={() => setParticlesEnabled((v) => !v)}
              className="hidden w-fit items-center gap-1.5 rounded-full px-1.5 py-0.5 text-white/90 transition hover:bg-white/10 hover:text-white sm:inline-flex cursor-pointer"
            >
              <SeasonIcon id={activeSeason} />
              <span>
                {meta.title} · {meta.particleLabel}: {particlesEnabled ? "On" : "Paused"}
              </span>
            </button>

            {upcoming ? (
              <button
                type="button"
                onClick={() => onNavigate(upcoming.date, "day")}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full px-1 py-0.5 text-white/95 transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
                  <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5c0 4.2-1.8 5.5-1.8 5.5h12.6s-1.8-1.3-1.8-5.5A4.5 4.5 0 0 0 10 3Z" />
                  <path d="M8.5 16a1.7 1.7 0 0 0 3 0" />
                </svg>
                <span className="truncate">Upcoming: {upcoming.label}</span>
              </button>
            ) : null}
          </div>

          <div className="flex w-full min-w-0 items-center justify-between gap-3">
            <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
              {meta.highlights.map((hl) => (
                <span
                  key={hl}
                  className="inline-flex shrink-0 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-md"
                >
                  {hl}
                </span>
              ))}
            </div>

            <div
              role="group"
              aria-label="Preview season backdrop"
              className="grid w-full grid-cols-4 items-center gap-0.5 rounded-full border border-white/15 bg-white/10 p-1 backdrop-blur-md sm:inline-flex sm:w-auto sm:max-w-full sm:overflow-x-auto"
            >
              {SEASON_ORDER.map((id) => {
                const s = SEASON_META[id];
                const active = activeSeason === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSeasonOverride(id === autoSeason ? null : id)
                    }
                    className={cn(
                      "inline-flex min-h-[30px] items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold transition sm:min-h-[32px] sm:shrink-0 sm:gap-1.5 sm:px-3 cursor-pointer",
                      active
                        ? "bg-white text-[#17201C] shadow-xs"
                        : "text-white/85 hover:bg-white/15 hover:text-white",
                    )}
                  >
                    <span className="hidden sm:inline-flex">
                      <SeasonIcon id={id} />
                    </span>
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Mobile-only controls positioned cleanly below the hero banner (light surface) */}
      <div className="flex w-full min-w-0 flex-col gap-2.5 sm:hidden">
        {/* Row 1: Today · 2026 ▾ · + Add */}
        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate(today)}
              className="inline-flex h-9 shrink-0 items-center rounded-full border border-stone-200/80 bg-stone-100 px-3.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-200/70 active:scale-[0.98] cursor-pointer"
            >
              Today
            </button>

            <div className="relative inline-flex items-center">
              <select
                aria-label="Jump to year"
                value={year}
                onChange={(e) => {
                  const yr = Number(e.target.value);
                  const mm = String(month).padStart(2, "0");
                  onNavigate(`${yr}-${mm}-01` as CalendarDate);
                }}
                className="h-9 appearance-none rounded-full border border-stone-200/80 bg-stone-100 pl-3.5 pr-7 tabular-nums text-xs font-semibold text-stone-700 outline-none transition hover:bg-stone-200/70 cursor-pointer"
              >
                {!YEAR_OPTIONS.includes(year) ? <option value={year}>{year}</option> : null}
                {YEAR_OPTIONS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-stone-600"
              >
                <path d="M4.5 6.5L8 10l3.5-3.5" />
              </svg>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onAddEvent(selectedDate)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.97] cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            <span>Add</span>
          </button>
        </div>

        {/* Row 2: Month | Week | Day | Agenda */}
        <div
          role="tablist"
          aria-label="Calendar view"
          className="grid w-full grid-cols-4 items-center gap-0.5 rounded-full border border-stone-200/80 bg-stone-100 p-1"
        >
          {VIEW_TABS.map((tab) => {
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onNavigate(selectedDate, tab.id)}
                className={cn(
                  "relative flex min-h-[34px] items-center justify-center rounded-full px-1.5 py-1 text-xs font-semibold transition cursor-pointer",
                  active ? "text-stone-900" : "text-stone-700 hover:text-stone-900",
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="calendar-view-active-pill-mobile"
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 360, damping: 30 }
                    }
                    className="absolute inset-0 rounded-full bg-white shadow-sm"
                  />
                ) : null}
                <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
