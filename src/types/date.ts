/**
 * Validated calendar date in strict `YYYY-MM-DD` format.
 * Represents a local calendar day independent of JS Date timezone shifts.
 */
export type CalendarDate = `${number}-${string}-${string}`;

/** ISO day of week matching PostgreSQL `isodow` and `profiles.week_start`: 1 = Mon .. 7 = Sun. */
export type WeekStart = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface CalendarDateParts {
  year: number;
  month: number; // 1..12
  day: number;   // 1..31
}

export interface DateRange {
  start: CalendarDate;
  end: CalendarDate;
}

export type SupportedDateFormat = "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";

export type DateDisplayStyle = "short" | "medium" | "long" | "weekday" | "monthYear";
