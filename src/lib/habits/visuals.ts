import { addDays } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";

export type HabitIconKey =
  | "leaf"
  | "droplet"
  | "book"
  | "pencil"
  | "phone-off"
  | "stretch"
  | "checklist"
  | "moon";

export interface PastelCardStyle {
  id: string;
  lightClass: string;
  iconColorClass: string;
}

/** 8 calm tactile pastel gradient styles cycling across the habit grid (light + dark safe). */
export const HABIT_PASTEL_PALETTE: ReadonlyArray<PastelCardStyle> = [
  {
    id: "coral",
    lightClass:
      "bg-gradient-to-br from-[#FBE2D5] to-[#F7D1BE] border-[#EAC0AA]/70 dark:from-[#3A2B26] dark:to-[#2E2420] dark:border-[#5C4136]",
    iconColorClass: "text-[#B56542] dark:text-[#E9A178]",
  },
  {
    id: "yellow",
    lightClass:
      "bg-gradient-to-br from-[#FBF0CE] to-[#F5E4AE] border-[#E7D49A]/70 dark:from-[#383222] dark:to-[#2D281D] dark:border-[#584E32]",
    iconColorClass: "text-[#9A7A22] dark:text-[#E8CB74]",
  },
  {
    id: "sage",
    lightClass:
      "bg-gradient-to-br from-[#DFEEE3] to-[#CFE5D5] border-[#B6D4BE]/70 dark:from-[#233229] dark:to-[#1E2A23] dark:border-[#395244]",
    iconColorClass: "text-[#47705A] dark:text-[#8FC3A1]",
  },
  {
    id: "sky",
    lightClass:
      "bg-gradient-to-br from-[#DCEAF3] to-[#C8DFEE] border-[#ADC9DC]/70 dark:from-[#213039] dark:to-[#1C2830] dark:border-[#385060]",
    iconColorClass: "text-[#46728C] dark:text-[#8FB3C9]",
  },
  {
    id: "lavender",
    lightClass:
      "bg-gradient-to-br from-[#E7E2F4] to-[#D9D1ED] border-[#C3B8DE]/70 dark:from-[#2B2639] dark:to-[#242030] dark:border-[#463E5D]",
    iconColorClass: "text-[#6B5A99] dark:text-[#B4A6DE]",
  },
  {
    id: "blush",
    lightClass:
      "bg-gradient-to-br from-[#F7E0E6] to-[#F0CED8] border-[#E1B6C3]/70 dark:from-[#37252B] dark:to-[#2D1F24] dark:border-[#563A43]",
    iconColorClass: "text-[#9E566C] dark:text-[#E09CB0]",
  },
  {
    id: "teal",
    lightClass:
      "bg-gradient-to-br from-[#D8ECEA] to-[#C4E2DF] border-[#A7CECA]/70 dark:from-[#1F3130] dark:to-[#1B2928] dark:border-[#34514F]",
    iconColorClass: "text-[#3D7672] dark:text-[#83C2BD]",
  },
  {
    id: "cream",
    lightClass:
      "bg-gradient-to-br from-[#F5EFE4] to-[#ECE2D1] border-[#DBD0BC]/70 dark:from-[#312D26] dark:to-[#29251F] dark:border-[#4F483B]",
    iconColorClass: "text-[#7A6A4E] dark:text-[#D1C0A1]",
  },
];

export function getPastelCardStyle(index: number): PastelCardStyle {
  return HABIT_PASTEL_PALETTE[Math.abs(index) % HABIT_PASTEL_PALETTE.length]!;
}

/** Maps a habit title/category to a clean monochrome icon key. */
export function resolveHabitIconKey(name: string, category?: string | null): HabitIconKey {
  const hay = `${name} ${category ?? ""}`.toLowerCase();
  if (/water|hydrat|drink|glass|bottle/.test(hay)) return "droplet";
  if (/read|book|study|learn|page/.test(hay)) return "book";
  if (/journal|write|note|reflect|diary/.test(hay)) return "pencil";
  if (/phone|screen|scroll|social|detox|offline/.test(hay)) return "phone-off";
  if (/stretch|yoga|mobility|breathe|meditat|posture/.test(hay)) return "stretch";
  if (/plan|task|review|list|organi|check/.test(hay)) return "checklist";
  if (/sleep|bed|night|rest|wind/.test(hay)) return "moon";
  return "leaf";
}

/** Counts consecutive completed days ending at `anchorDate` (inclusive, or yesterday if today isn't ticked yet). */
export function computeHabitStreak(
  completedDates: ReadonlySet<string>,
  anchorDate: CalendarDate,
): number {
  let cursor: CalendarDate | null = completedDates.has(anchorDate)
    ? anchorDate
    : addDays(anchorDate, -1);

  let streak = 0;
  for (let i = 0; i < 60 && cursor; i++) {
    if (!completedDates.has(cursor)) break;
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export const STARTER_HABITS: ReadonlyArray<{
  name: string;
  description: string;
  category: string;
  priority: "critical" | "high" | "normal" | "low";
  duration_minutes: number;
}> = [
  {
    name: "Morning walk",
    description: "Step outside for fresh air and gentle movement.",
    category: "Health",
    priority: "high",
    duration_minutes: 20,
  },
  {
    name: "Drink 8 glasses of water",
    description: "Stay hydrated steadily throughout the day.",
    category: "Health",
    priority: "normal",
    duration_minutes: 5,
  },
  {
    name: "Read 15 pages",
    description: "Quiet reading time without screens.",
    category: "Learning",
    priority: "normal",
    duration_minutes: 20,
  },
  {
    name: "Journal 3 lines",
    description: "Note one win, one thought, and one intention.",
    category: "Mindfulness",
    priority: "low",
    duration_minutes: 5,
  },
  {
    name: "No phone before bed",
    description: "Put devices away 30 minutes before sleep.",
    category: "Health",
    priority: "high",
    duration_minutes: 30,
  },
  {
    name: "Stretch for 10 min",
    description: "Release neck, shoulder, and back tension.",
    category: "Health",
    priority: "normal",
    duration_minutes: 10,
  },
  {
    name: "Plan tomorrow",
    description: "Pick top 3 tasks on your timeline.",
    category: "Focus",
    priority: "normal",
    duration_minutes: 5,
  },
  {
    name: "Sleep on time",
    description: "Aim for a consistent bedtime for steady energy.",
    category: "Health",
    priority: "high",
    duration_minutes: 10,
  },
];
