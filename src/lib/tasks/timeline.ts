import type { CalendarDate } from "@/types/date";
import type { Todo } from "@/types/task";

export const HOUR_HEIGHT_PX = 64;
export const DEFAULT_BLOCK_DURATION_MIN = 60;
export const MIN_BLOCK_DURATION_MIN = 15;
export const MAX_DAY_MINUTES = 24 * 60;

/** Parses `"HH:MM"` or `"HH:MM:SS"` into minutes since midnight (`0..1439`). */
export function parseTimeToMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(raw.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Formats minutes since midnight (`0..1439`) into `"HH:MM"`. */
export function minutesToTimeString(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(MAX_DAY_MINUTES - 1, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Snaps minutes to the nearest step (`15` or `30` min increments). */
export function snapMinutes(minutes: number, step = 30): number {
  const safeStep = Math.max(1, step);
  const snapped = Math.round(minutes / safeStep) * safeStep;
  return Math.max(0, Math.min(MAX_DAY_MINUTES - safeStep, snapped));
}

/** Clamps task duration to stay inside the 24-hour day and respect `min = 15m`. */
export function clampDurationMinutes(
  duration: number,
  startMinutes = 0,
  step = 15,
): number {
  const maxRemaining = Math.max(MIN_BLOCK_DURATION_MIN, MAX_DAY_MINUTES - startMinutes);
  const snapped = Math.round(duration / step) * step;
  return Math.max(MIN_BLOCK_DURATION_MIN, Math.min(maxRemaining, snapped));
}

/** Converts a pointer Y offset inside the timeline container into snapped minutes. */
export function yOffsetToSnappedMinutes(
  offsetY: number,
  hourHeightPx = HOUR_HEIGHT_PX,
  snapStep = 30,
): number {
  const rawMinutes = (offsetY / Math.max(1, hourHeightPx)) * 60;
  return snapMinutes(rawMinutes, snapStep);
}

/** Formats hour index `0..23` cleanly (`00:00`, `08:00`, `23:00`). */
export function formatHourLabel(hour: number): string {
  return `${String(Math.max(0, Math.min(23, Math.trunc(hour)))).padStart(2, "0")}:00`;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Formats `YYYY-MM-DD` as `"Tue 29 Dec"` without timezone drift. */
export function formatDaySwitcherLabel(dateStr: CalendarDate): string {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return `${WEEKDAY_SHORT[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTH_SHORT[dt.getUTCMonth()]}`;
}

/** Gets current minutes since midnight in a given IANA timezone. */
export function getCurrentMinutesInTimeZone(timeZone?: string | null): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timeZone || "UTC",
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return h * 60 + m;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

export interface TimelineBlockLayout {
  todo: Todo;
  startMinutes: number;
  durationMinutes: number;
  endMinutes: number;
  lane: number;
  totalLanes: number;
}

/**
 * Computes side-by-side lane positions for overlapping scheduled blocks
 * so simultaneous tasks never completely obscure each other.
 */
export function computeTimelineLayouts(
  todos: ReadonlyArray<Todo>,
): TimelineBlockLayout[] {
  const items = todos
    .map((todo) => {
      const startMinutes = parseTimeToMinutes(todo.start_time);
      if (startMinutes === null) return null;
      const rawDur =
        todo.duration_minutes && todo.duration_minutes > 0
          ? todo.duration_minutes
          : DEFAULT_BLOCK_DURATION_MIN;
      const durationMinutes = Math.min(
        MAX_DAY_MINUTES - startMinutes,
        Math.max(MIN_BLOCK_DURATION_MIN, rawDur),
      );
      return {
        todo,
        startMinutes,
        durationMinutes,
        endMinutes: startMinutes + durationMinutes,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.startMinutes - b.startMinutes || b.durationMinutes - a.durationMinutes);

  if (items.length === 0) return [];

  // Partition into overlap clusters.
  const clusters: Array<typeof items> = [];
  let currentCluster: typeof items = [];
  let clusterEnd = -1;

  for (const item of items) {
    if (currentCluster.length === 0 || item.startMinutes < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMinutes);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMinutes;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const result: TimelineBlockLayout[] = [];
  for (const cluster of clusters) {
    const laneEnds: number[] = [];
    const assigned: Array<TimelineBlockLayout> = [];

    for (const item of cluster) {
      let laneIndex = laneEnds.findIndex((end) => end <= item.startMinutes);
      if (laneIndex === -1) {
        laneIndex = laneEnds.length;
        laneEnds.push(item.endMinutes);
      } else {
        laneEnds[laneIndex] = item.endMinutes;
      }
      assigned.push({
        ...item,
        lane: laneIndex,
        totalLanes: 1,
      });
    }

    const totalLanes = laneEnds.length;
    for (const entry of assigned) {
      entry.totalLanes = totalLanes;
      result.push(entry);
    }
  }

  return result;
}
