import { compareDates, formatDateDisplay } from "@/lib/dates";
import { FESTIVALS, type FestivalFilter } from "@/lib/dates/festivals";
import type { CalendarEventDisplayItem } from "@/types/calendar";
import type { CalendarDate } from "@/types/date";

export type SeasonId = "winter" | "spring" | "summer" | "autumn";

export interface SeasonMeta {
  id: SeasonId;
  label: string;
  title: string;
  particleLabel: string;
  lightGradient: string;
  darkGradient: string;
  highlights: ReadonlyArray<string>;
}

export const SEASON_ORDER: ReadonlyArray<SeasonId> = [
  "winter",
  "spring",
  "summer",
  "autumn",
];

export const SEASON_META: Readonly<Record<SeasonId, SeasonMeta>> = {
  winter: {
    id: "winter",
    label: "Winter",
    title: "Winter Season Active",
    particleLabel: "Falling Snow",
    lightGradient:
      "linear-gradient(155deg, #2d3e56 0%, #4b617d 46%, #7c8da6 100%)",
    darkGradient:
      "linear-gradient(155deg, #161f2d 0%, #243245 50%, #34445c 100%)",
    highlights: ["Winter Solstice", "New Year"],
  },
  spring: {
    id: "spring",
    label: "Spring",
    title: "Spring Season Active",
    particleLabel: "Drifting Petals",
    lightGradient:
      "linear-gradient(155deg, #7da8c4 0%, #c9bdd4 48%, #f2cfd6 100%)",
    darkGradient:
      "linear-gradient(155deg, #233342 0%, #3d2f45 54%, #523542 100%)",
    highlights: ["Vernal Equinox", "Blossom Peak"],
  },
  summer: {
    id: "summer",
    label: "Summer",
    title: "Summer Season Active",
    particleLabel: "Light Motes",
    lightGradient:
      "linear-gradient(155deg, #3c7d9e 0%, #73a9b8 48%, #e8be8c 100%)",
    darkGradient:
      "linear-gradient(155deg, #152b38 0%, #22414c 52%, #4a3a2c 100%)",
    highlights: ["Summer Solstice", "Golden Hour"],
  },
  autumn: {
    id: "autumn",
    label: "Autumn",
    title: "Autumn Season Active",
    particleLabel: "Falling Leaves",
    lightGradient:
      "linear-gradient(155deg, #543e3a 0%, #995c3f 50%, #d99b62 100%)",
    darkGradient:
      "linear-gradient(155deg, #241918 0%, #42271d 52%, #5c3a23 100%)",
    highlights: ["Autumn Equinox", "Harvest Dusk"],
  },
};

export function getSeasonForMonth(month: number): SeasonId {
  if (month === 12 || month === 1 || month === 2) return "winter";
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  return "autumn";
}

export function getUpcomingHighlight(
  today: CalendarDate,
  events: ReadonlyArray<CalendarEventDisplayItem>,
  festivalFilter: FestivalFilter,
): { label: string; date: CalendarDate } | null {
  const candidates: Array<{ label: string; date: CalendarDate }> = [];

  for (const ev of events) {
    if (ev.event.status === "cancelled" || ev.event.status === "done") continue;
    if (compareDates(ev.localDate, today) >= 0) {
      candidates.push({ label: ev.event.title, date: ev.localDate });
    }
  }

  const year = Number(today.slice(0, 4)) || 2026;
  const endRange = `${year + 1}-03-31` as CalendarDate;
  for (const fest of FESTIVALS) {
    if (compareDates(fest.date as CalendarDate, today) < 0) continue;
    if (compareDates(fest.date as CalendarDate, endRange) > 0) continue;
    if (festivalFilter !== "all" && fest.tradition !== "both" && fest.tradition !== festivalFilter) {
      continue;
    }
    candidates.push({ label: fest.name, date: fest.date as CalendarDate });
  }

  // Always offer the upcoming New Year milestone in late December.
  if (today.slice(5, 7) === "12" && Number(today.slice(8, 10)) <= 31) {
    const nye = `${year}-12-31` as CalendarDate;
    if (compareDates(nye, today) >= 0) {
      candidates.push({ label: "New Year's Eve", date: nye });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => compareDates(a.date, b.date));
  const next = candidates[0]!;
  return {
    label: `${next.label} · ${formatDateDisplay(next.date, "short")}`,
    date: next.date,
  };
}
