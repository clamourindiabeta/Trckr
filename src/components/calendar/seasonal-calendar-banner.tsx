"use client";

import { motion } from "framer-motion";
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
  const autoSeason = getSeasonForMonth(month);
  const [seasonOverride, setSeasonOverride] = useState<SeasonId | null>(null);
  const [particlesEnabled, setParticlesEnabled] = useState(true);

  const activeSeason = seasonOverride ?? autoSeason;
  const meta = SEASON_META[activeSeason];
  const upcoming = getUpcomingHighlight(today, events, festivalFilter);

  return (
    <section
      aria-label="Calendar seasonal header"
      className="relative flex min-h-[215px] flex-col justify-between gap-5 overflow-hidden rounded-[24px] border border-[var(--divider)] p-4 text-white shadow-[var(--shadow-2)] transition-all duration-500 tablet:p-5"
      style={{ background: meta.lightGradient }}
    >
      {/* Layer 0: Seasonal SVG backdrop */}
      <SeasonalBackdropSvg season={activeSeason} />

      {/* Layer 1: Lightweight particle canvas */}
      <SeasonalSceneCanvas season={activeSeason} active={particlesEnabled} />

      {/* Dark mode subtle contrast veil */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-black/0 dark:bg-black/28"
      />

      {/* TOP ROW */}
      <div className="relative z-10 flex flex-col gap-3 laptop:flex-row laptop:items-center laptop:justify-between">
        {/* Top Left: Month navigation pill */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-full border border-white/25 bg-black/25 p-1.5 shadow-sm backdrop-blur-md">
          <button
            type="button"
            aria-label="Previous"
            onClick={() => onNavigate(stepCalendarDate(anchorDate, view, -1))}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <path d="M12.5 5L7.5 10L12.5 15" />
            </svg>
          </button>

          <h1 className="px-2 font-heading text-lg font-medium tracking-tight text-white tablet:text-2xl">
            {formatMonthYearTitle(year, month)}
          </h1>

          <button
            type="button"
            aria-label="Next"
            onClick={() => onNavigate(stepCalendarDate(anchorDate, view, 1))}
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/15 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <path d="M7.5 5L12.5 10L7.5 15" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => onNavigate(today)}
            className="min-h-[38px] rounded-full bg-white/18 px-3.5 text-xs font-semibold text-white transition hover:bg-white/28 cursor-pointer"
          >
            Today
          </button>

          <select
            aria-label="Jump to year"
            value={year}
            onChange={(e) => {
              const yr = Number(e.target.value);
              const mm = String(month).padStart(2, "0");
              onNavigate(`${yr}-${mm}-01` as CalendarDate);
            }}
            className="min-h-[38px] rounded-full border border-white/20 bg-white/15 px-3 text-xs font-semibold text-white outline-none backdrop-blur-sm cursor-pointer [&>option]:text-[#24362F]"
          >
            {!YEAR_OPTIONS.includes(year) ? <option value={year}>{year}</option> : null}
            {YEAR_OPTIONS.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        {/* Top Right: View Switcher + Add Event */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Calendar view"
            className="inline-flex items-center gap-0.5 rounded-full border border-white/25 bg-black/25 p-1 backdrop-blur-md"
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
                    "relative min-h-[38px] rounded-full px-3 text-xs font-semibold transition cursor-pointer",
                    active ? "text-[#17201C]" : "text-white/85 hover:text-white",
                  )}
                >
                  {active ? (
                    <motion.span
                      layoutId="calendar-view-active-pill"
                      transition={{ type: "spring", stiffness: 360, damping: 30 }}
                      className="absolute inset-0 rounded-full bg-white shadow-sm"
                    />
                  ) : null}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onAddEvent(selectedDate)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-md transition active:scale-[0.97] hover:opacity-95 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            <span>Add event</span>
          </button>
        </div>
      </div>

      {/* LOWER ROW */}
      <div className="relative z-10 flex flex-col gap-3 laptop:flex-row laptop:items-end laptop:justify-between">
        {/* Lower Left: Season live status + Festival filters */}
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            aria-pressed={particlesEnabled}
            onClick={() => setParticlesEnabled((v) => !v)}
            className="inline-flex min-h-[34px] items-center gap-2 rounded-full border border-white/25 bg-black/28 px-3.5 text-[11px] font-semibold text-white/95 backdrop-blur-md transition hover:bg-black/38 cursor-pointer"
          >
            <SeasonIcon id={activeSeason} />
            <span>
              {meta.title} · {meta.particleLabel}: {particlesEnabled ? "On" : "Paused"}
            </span>
          </button>

          <div className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full border border-white/25 bg-black/25 p-1 backdrop-blur-md scrollbar-none">
            <button
              type="button"
              aria-pressed={showFestivals}
              onClick={onToggleFestivals}
              className={cn(
                "inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition cursor-pointer",
                showFestivals
                  ? "bg-white text-[#17201C]"
                  : "text-white/85 hover:bg-white/15",
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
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
                      "min-h-[36px] shrink-0 rounded-full px-3 text-[11px] font-semibold transition cursor-pointer",
                      festivalFilter === opt.id
                        ? "bg-white/25 text-white"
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
                className="hidden shrink-0 rounded-full border border-white/20 bg-white/12 px-2.5 py-1 text-[10px] font-medium text-white/90 tablet:inline-flex"
              >
                {hl}
              </span>
            ))}
          </div>
        </div>

        {/* Lower Right: Season override pills + Upcoming callout */}
        <div className="flex flex-col items-start gap-2 laptop:items-end">
          {upcoming ? (
            <button
              type="button"
              onClick={() => onNavigate(upcoming.date, "day")}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/25 bg-black/28 px-3.5 text-[11px] font-semibold text-white/95 backdrop-blur-md transition hover:bg-black/38 cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5c0 4.2-1.8 5.5-1.8 5.5h12.6s-1.8-1.3-1.8-5.5A4.5 4.5 0 0 0 10 3Z" />
                <path d="M8.5 16a1.7 1.7 0 0 0 3 0" />
              </svg>
              <span>Upcoming: {upcoming.label}</span>
            </button>
          ) : null}

          <div
            role="group"
            aria-label="Preview season backdrop"
            className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-white/25 bg-black/25 p-1 backdrop-blur-md scrollbar-none"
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
                    "inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition cursor-pointer",
                    active
                      ? "bg-white text-[#17201C] shadow-xs"
                      : "text-white/85 hover:bg-white/15 hover:text-white",
                  )}
                >
                  <SeasonIcon id={id} />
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
