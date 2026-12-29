import { eachDayInRange, getMonthRange, isLeapYear } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";
import type { DailyScorePoint } from "@/types/progress";
import type {
  GardenDayCell,
  GardenDayItem,
  GardenMilestone,
  GardenMonthBed,
  PlantStage,
} from "@/types/year-garden";

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MONTH_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const PLANT_STAGE_LABELS: Readonly<Record<PlantStage, string>> = {
  soil: "No plan (bare soil)",
  seed: "0% (resting seed)",
  sprout: "1–39% (sprout)",
  leaf: "40–79% (leafy plant)",
  flower: "80–100% (flower)",
};

/** Exact spec §5.1 mapping: priority never affects plant size. */
export function getPlantStage(
  planned: number,
  percentage: number | null,
): PlantStage {
  if (planned <= 0 || percentage === null) return "soil";
  if (percentage <= 0) return "seed";
  if (percentage < 40) return "sprout";
  if (percentage < 80) return "leaf";
  return "flower";
}

/** Deterministic small organic variation (never Math.random so SSR matches client). */
export function getDeterministicPlantVariant(date: CalendarDate): {
  tiltDeg: number;
  scale: number;
  petalTone: number;
} {
  let hash = 0;
  for (let i = 0; i < date.length; i += 1) {
    hash = (hash * 31 + date.charCodeAt(i)) % 997;
  }
  const tiltDeg = ((hash % 11) - 5) * 1.1; // -5.5..+5.5 deg
  const scale = 0.92 + ((hash % 9) * 0.02); // 0.92..1.08
  const petalTone = hash % 3; // 0 apricot, 1 sage/mint, 2 soft rose/cream
  return { tiltDeg, scale, petalTone };
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildYearGardenBeds(params: {
  year: number;
  today: CalendarDate;
  scores: ReadonlyArray<DailyScorePoint>;
  habitLogsByDate: ReadonlyMap<string, ReadonlyArray<GardenDayItem>>;
  tasksByDate: ReadonlyMap<string, ReadonlyArray<GardenDayItem>>;
}): {
  beds: GardenMonthBed[];
  totalDaysInYear: number;
  totalHabitsDone: number;
  totalTasksDone: number;
  yearPoints: number;
  flowerDays: number;
  bestMonth: GardenMonthBed | null;
} {
  const scoreMap = new Map<string, DailyScorePoint>();
  for (const s of params.scores) {
    scoreMap.set(s.localDate, s);
  }

  let totalDaysInYear = 0;
  let totalHabitsDone = 0;
  let totalTasksDone = 0;
  let flowerDays = 0;
  let bestMonth: GardenMonthBed | null = null;

  const beds: GardenMonthBed[] = [];

  for (let month = 1; month <= 12; month += 1) {
    const range = getMonthRange(params.year, month);
    const daysInMonth = range ? eachDayInRange(range) : [];
    const monthStart = `${params.year}-${String(month).padStart(2, "0")}-01` as CalendarDate;

    let plannedItems = 0;
    let doneItems = 0;
    let activeDays = 0;
    let pctSum = 0;
    let habitsDone = 0;
    let tasksDone = 0;
    let monthFlowerDays = 0;

    const cells: GardenDayCell[] = daysInMonth.map((localDate, idx) => {
      const score = scoreMap.get(localDate);
      const planned = score?.planned ?? 0;
      const done = score?.done ?? 0;
      const percentage = planned > 0 ? score?.percentage ?? null : null;
      const isFuture = localDate > params.today;
      const stage = isFuture ? "soil" : getPlantStage(planned, percentage);

      const habitItems = [...(params.habitLogsByDate.get(localDate) ?? [])];
      const taskItems = [...(params.tasksByDate.get(localDate) ?? [])];
      const dayHabitsDone = habitItems.filter((h) => h.done).length;
      const dayTasksDone = taskItems.filter((t) => t.done).length;
      const dayPoints = dayHabitsDone * 10 + dayTasksDone * 5;

      if (!isFuture && planned > 0 && percentage !== null) {
        plannedItems += planned;
        doneItems += done;
        activeDays += 1;
        pctSum += percentage;
        if (stage === "flower") {
          monthFlowerDays += 1;
          flowerDays += 1;
        }
      }

      habitsDone += dayHabitsDone;
      tasksDone += dayTasksDone;

      return {
        localDate,
        dayOfMonth: idx + 1,
        planned,
        done,
        percentage,
        stage,
        isFuture,
        habitsDoneCount: dayHabitsDone,
        tasksDoneCount: dayTasksDone,
        points: dayPoints,
        habitItems,
        taskItems,
      };
    });

    totalDaysInYear += cells.length;
    totalHabitsDone += habitsDone;
    totalTasksDone += tasksDone;

    const monthPoints = habitsDone * 10 + tasksDone * 5;
    const consistencyPct = activeDays === 0 ? null : roundOne(pctSum / activeDays);

    const bed: GardenMonthBed = {
      month,
      label: MONTH_SHORT[month - 1],
      fullLabel: MONTH_FULL[month - 1],
      monthStart,
      days: cells,
      plannedItems,
      doneItems,
      activeDays,
      consistencyPct,
      habitsDone,
      tasksDone,
      points: monthPoints,
      flowerDays: monthFlowerDays,
    };

    beds.push(bed);

    if (bed.consistencyPct !== null && bed.activeDays > 0) {
      if (
        !bestMonth ||
        bestMonth.consistencyPct === null ||
        bed.consistencyPct > bestMonth.consistencyPct ||
        (bed.consistencyPct === bestMonth.consistencyPct &&
          bed.doneItems > bestMonth.doneItems)
      ) {
        bestMonth = bed;
      }
    }
  }

  return {
    beds,
    totalDaysInYear: isLeapYear(params.year) ? 366 : totalDaysInYear,
    totalHabitsDone,
    totalTasksDone,
    yearPoints: totalHabitsDone * 10 + totalTasksDone * 5,
    flowerDays,
    bestMonth,
  };
}

/** Display-only milestones calculated strictly from real data (no DB persistence). */
export function calculateGardenMilestones(params: {
  flowerDays: number;
  bestStreak: number;
  yearPoints: number;
  completedGoalsInYear: number;
}): GardenMilestone[] {
  return [
    {
      id: "first-bloom",
      title: "First bloom",
      detail: "Reach 80% or more on at least 1 day this year.",
      achieved: params.flowerDays >= 1,
      progressText: `${Math.min(params.flowerDays, 1)} / 1 day`,
    },
    {
      id: "week-streak",
      title: "7-day rhythm",
      detail: "Keep a successful streak (80%+) for 7 days.",
      achieved: params.bestStreak >= 7,
      progressText: `${Math.min(params.bestStreak, 7)} / 7 days`,
    },
    {
      id: "thirty-blooms",
      title: "Thriving meadow",
      detail: "Grow 30 flower days in the selected year.",
      achieved: params.flowerDays >= 30,
      progressText: `${Math.min(params.flowerDays, 30)} / 30 flowers`,
    },
    {
      id: "points-500",
      title: "500 points earned",
      detail: "Earn 500 points from completed habits and tasks this year.",
      achieved: params.yearPoints >= 500,
      progressText: `${Math.min(params.yearPoints, 500)} / 500 pts`,
    },
    {
      id: "goal-done",
      title: "Goal harvested",
      detail: "Complete at least 1 goal during the selected year.",
      achieved: params.completedGoalsInYear >= 1,
      progressText: `${Math.min(params.completedGoalsInYear, 1)} / 1 goal`,
    },
  ];
}
