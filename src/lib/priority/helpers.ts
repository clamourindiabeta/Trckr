import {
  PRIORITY_META,
  PRIORITY_ORDER,
  type PriorityIconKey,
  type PriorityLevel,
  type PriorityMeta,
} from "@/config/tokens";
import { isOverdue } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";

export { PRIORITY_META, PRIORITY_ORDER };
export type { PriorityIconKey, PriorityLevel, PriorityMeta };

export function isPriorityLevel(value: unknown): value is PriorityLevel {
  return (
    typeof value === "string" &&
    (PRIORITY_ORDER as ReadonlyArray<string>).includes(value)
  );
}

export function parsePriority(
  value: unknown,
  fallback: PriorityLevel = "normal",
): PriorityLevel {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (isPriorityLevel(normalized)) {
      return normalized;
    }
  }
  return fallback;
}

export function getPriorityMeta(level: PriorityLevel): PriorityMeta {
  return PRIORITY_META[level];
}

export function getPriorityLabel(level: PriorityLevel): string {
  return PRIORITY_META[level].label;
}

export function getPriorityRank(level: PriorityLevel): number {
  return PRIORITY_META[level].rank;
}

export function getPriorityColorVar(level: PriorityLevel): string {
  return PRIORITY_META[level].colorVar;
}

export function getPriorityBgVar(level: PriorityLevel): string {
  return PRIORITY_META[level].bgVar;
}

export function getPriorityIcon(level: PriorityLevel): PriorityIconKey {
  return PRIORITY_META[level].icon;
}

/**
 * Compares two priority levels so higher urgency sorts first:
 * Critical (0) < High (1) < Normal (2) < Low (3).
 */
export function comparePriorities(a: PriorityLevel, b: PriorityLevel): number {
  return PRIORITY_META[a].rank - PRIORITY_META[b].rank;
}

/** Returns a new array sorted from highest urgency to lowest without mutating the input. */
export function sortByPriority<T>(
  items: ReadonlyArray<T>,
  getPriority: (item: T) => PriorityLevel,
): T[] {
  return [...items].sort((a, b) =>
    comparePriorities(getPriority(a), getPriority(b)),
  );
}

export interface SortableDayItem {
  dueDate: CalendarDate;
  startTime: string | null; // "HH:MM" or "HH:MM:SS"
  priority: PriorityLevel;
  done: boolean;
  createdAt?: string | null;
}

/**
 * Authoritative day sort order from docs/spec.txt v1.0 §9.2:
 * 1. Overdue items first (Critical -> High -> Normal -> Low)
 * 2. Timed items by start time (priority breaks ties)
 * 3. Untimed items by priority, then creation time
 * 4. Done items at the bottom
 */
export function compareDayItems(
  a: SortableDayItem,
  b: SortableDayItem,
  today: CalendarDate,
): number {
  if (a.done !== b.done) return a.done ? 1 : -1;

  const aOverdue = isOverdue(a.dueDate, today);
  const bOverdue = isOverdue(b.dueDate, today);
  if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
  if (aOverdue && bOverdue) {
    const pDiff = comparePriorities(a.priority, b.priority);
    if (pDiff !== 0) return pDiff;
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  }

  const aTimed = Boolean(a.startTime && a.startTime.trim().length > 0);
  const bTimed = Boolean(b.startTime && b.startTime.trim().length > 0);
  if (aTimed !== bTimed) return aTimed ? -1 : 1;

  if (aTimed && bTimed && a.startTime && b.startTime) {
    const timeA = a.startTime.slice(0, 5);
    const timeB = b.startTime.slice(0, 5);
    if (timeA !== timeB) return timeA < timeB ? -1 : 1;
  }

  const priorityDiff = comparePriorities(a.priority, b.priority);
  if (priorityDiff !== 0) return priorityDiff;

  const createdA = a.createdAt ?? "";
  const createdB = b.createdAt ?? "";
  if (createdA !== createdB) return createdA < createdB ? -1 : 1;

  return 0;
}
