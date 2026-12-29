export { getHourInTimeZone } from "@/lib/dates";

/**
 * Matches authoritative scene hours from docs/spec.txt v1.0 §9.12:
 * Morning 05:00-11:59 | Afternoon 12:00-16:59 | Evening 17:00-20:59 | Night 21:00-04:59
 */
export function getGreeting(hour: number): string {
  const normalized = ((Math.trunc(hour) % 24) + 24) % 24;
  if (normalized >= 5 && normalized < 12) return "Good morning";
  if (normalized >= 12 && normalized < 17) return "Good afternoon";
  if (normalized >= 17 && normalized < 21) return "Good evening";
  return "Good night";
}

export function formatGreetingLabel(
  displayName: string | null | undefined,
  hour: number,
): string {
  const base = getGreeting(hour);
  const name = displayName?.trim();
  return name && name.length > 0 ? `${base}, ${name}` : base;
}
