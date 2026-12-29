"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { formatMonthYearTitle, stepCalendarDate } from "@/lib/calendar/helpers";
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
  showFestivals: boolean;
  festivalFilter: FestivalFilter;
  onNavigate: (date: CalendarDate, view?: CalendarViewMode) => void;
  onAddEvent: (date: CalendarDate) => void;
  onToggleFestivals: () => void;
  onChangeFestivalFilter: (filter: FestivalFilter) => void;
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
  showFestivals,
  festivalFilter,
  onNavigate,
  onAddEvent,
  onToggleFestivals,
  onChangeFestivalFilter,
}: SeasonalCalendarBannerProps) {
  const prefersReduced = useReducedMotion();
  const autoSeason = getSeasonForMonth(month);
  const [seasonOverride, setSeasonOverride] = useState<SeasonId | null>(null);
  const [particlesEnabled, setParticlesEnabled] = useState(true);

  const activeSeason = seasonOverride ?? autoSeason;
  const meta = SEASON_META[activeSeason];
  const upcoming = getUpcomingHighlight(today, events, festivalFilter);

  return (
    <section
      aria-label="Calendar seasonal header"
      className="relative flex flex-col justify-between gap-3 overflow-hidden rounded-[24px] border border-white/20 p-4 text-white shadow-[var(--shadow-2)] transition-all duration-500 sm:gap-4 sm:p-6 tablet:min-h-[260px] tablet:p-8"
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

      {/* TOP CONTROLS — Compact mobile rows, balanced single desktop row */}
      <div className="relative z-10 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
          {/* 1. Month header row: full month name between outer arrows (zero truncation) */}
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start sm:gap-1">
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

            <h1 className="whitespace-nowrap px-1 text-center font-heading text-2xl font-medium tracking-tight text-white drop-shadow-sm sm:px-2 sm:text-3xl lg:text-[32px]">
              {formatMonthYearTitle(year, month)}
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

          {/* 2. Compact action row on mobile: Today · 2026 v · + Add */}
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
            <div className="flex items-center gap-2">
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

            <button
              type="button"
              onClick={() => onAddEvent(selectedDate)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-white shadow-md transition hover:brightness-110 active:scale-[0.97] sm:hidden cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* 3. View Switcher (full-width equal 4-col on mobile) + Desktop Add Event */}
        <div className="flex w-full items-center gap-2.5 sm:w-auto">
          <div
            role="tablist"
            aria-label="Calendar view"
            className="grid w-full grid-cols-4 items-center gap-0.5 rounded-full border border-white/15 bg-white/[0.08] p-1 backdrop-blur-md sm:inline-flex sm:w-auto"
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
                    "relative flex items-center justify-center rounded-full px-2 py-1.5 text-xs font-semibold transition sm:min-h-[32px] sm:px-3 sm:py-0 sm:text-xs cursor-pointer",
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
            className="hidden min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-md transition hover:brightness-110 active:scale-[0.97] sm:inline-flex cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            <span>Add event</span>
          </button>
        </div>
      </div>

      {/* MIDDLE OPEN BREATHING SPACE — Desktop/tablet only so mobile grid sits high */}
      <div className="hidden min-h-[36px] flex-1 tablet:block tablet:min-h-[56px]" aria-hidden="true" />

      {/* 4. BOTTOM CLUSTER — Compact meta info + non-clipping Festivals & Season bars */}
      <div className="relative z-10 flex flex-col gap-2">
        <div className="flex flex-col gap-1 text-xs font-medium text-white/90 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
          <button
            type="button"
            aria-pressed={particlesEnabled}
            onClick={() => setParticlesEnabled((v) => !v)}
            className="inline-flex w-fit items-center gap-1.5 rounded-full px-1.5 py-0.5 text-white/90 transition hover:bg-white/10 hover:text-white cursor-pointer"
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
              className="inline-flex w-fit items-center gap-1.5 rounded-full px-1.5 py-0.5 text-white/90 transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
                <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5c0 4.2-1.8 5.5-1.8 5.5h12.6s-1.8-1.3-1.8-5.5A4.5 4.5 0 0 0 10 3Z" />
                <path d="M8.5 16a1.7 1.7 0 0 0 3 0" />
              </svg>
              <span>Upcoming: {upcoming.label}</span>
            </button>
          ) : null}
        </div>

        {/* Festivals filter + Season switcher (tight mobile padding so all 4 seasons fit cleanly) */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="flex max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-white/15 bg-white/10 p-1 backdrop-blur-md scrollbar-none">
            <button
              type="button"
              aria-pressed={showFestivals}
              onClick={onToggleFestivals}
              className={cn(
                "inline-flex min-h-[30px] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold transition sm:min-h-[32px] sm:px-3 cursor-pointer",
                showFestivals
                  ? "bg-white text-[#17201C] shadow-xs"
                  : "text-white/85 hover:bg-white/15 hover:text-white",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  showFestivals ? "bg-[#D9822B]" : "bg-white/40",
                )}
                aria-hidden="true"
              />
              <span>Festivals</span>
            </button>

            {showFestivals
              ? (
                  [
                    { id: "all", label: "All" },
                    { id: "hindu", label: "Hindu" },
                    { id: "jain", label: "Jain" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={festivalFilter === opt.id}
                    onClick={() => onChangeFestivalFilter(opt.id)}
                    className={cn(
                      "min-h-[30px] shrink-0 rounded-full px-2.5 text-[11px] font-semibold transition sm:min-h-[32px] sm:px-3 cursor-pointer",
                      festivalFilter === opt.id
                        ? "bg-white/22 text-white"
                        : "text-white/75 hover:bg-white/12 hover:text-white",
                    )}
                  >
                    {opt.label}
                  </button>
                ))
              : null}

            {meta.highlights.map((hl) => (
              <span
                key={hl}
                className="hidden shrink-0 px-2.5 text-[11px] font-medium text-white/80 tablet:inline-flex"
              >
                {hl}
              </span>
            ))}
          </div>

          <div
            role="group"
            aria-label="Preview season backdrop"
            className="grid w-full grid-cols-4 items-center gap-0.5 whitespace-nowrap rounded-full border border-white/15 bg-white/10 p-1 backdrop-blur-md sm:flex sm:w-auto sm:max-w-full sm:overflow-x-auto scrollbar-none"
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
                    "inline-flex min-h-[30px] items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold transition sm:min-h-[32px] sm:shrink-0 sm:gap-1.5 sm:px-3 cursor-pointer",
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
  );
}
