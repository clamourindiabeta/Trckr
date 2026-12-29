import type {
  DailyScorePoint,
  HabitConsistencyRow,
  HolisticCategoryMetric,
  ProgressInsightItem,
  ProgressMilestoneItem,
  ProgressTaskSummary,
  TrajectoryDayPoint,
} from "@/types/progress";

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function computeMomentumScore(params: {
  habitsPct: number | null;
  healthPct: number | null;
  tasksPct: number | null;
  financesPct: number | null;
}): number {
  const weights: Array<{ val: number | null; w: number }> = [
    { val: params.habitsPct, w: 0.4 },
    { val: params.healthPct, w: 0.25 },
    { val: params.tasksPct, w: 0.25 },
    { val: params.financesPct, w: 0.1 },
  ];
  let weighted = 0;
  let totalW = 0;
  for (const item of weights) {
    if (item.val === null || !Number.isFinite(item.val)) continue;
    weighted += Math.max(0, Math.min(100, item.val)) * item.w;
    totalW += item.w;
  }
  if (totalW === 0) return 0;
  return Math.round(weighted / totalW);
}

export function computeAscentStats(
  momentumPct: number,
  peakMeters = 5000,
): { ascentMeters: number; ascentPeakMeters: number; ascentPct: number } {
  const clamped = Math.max(0, Math.min(100, momentumPct));
  return {
    ascentMeters: Math.round((clamped / 100) * peakMeters),
    ascentPeakMeters: peakMeters,
    ascentPct: Math.round(clamped),
  };
}

function statusFromPct(pct: number): string {
  if (pct >= 85) return "On track";
  if (pct >= 70) return "Steady";
  if (pct >= 50) return "Improving";
  return "Focus needed";
}

export function buildHolisticCategories(params: {
  habitsPct: number | null;
  healthPct: number | null;
  tasksPct: number | null;
  financesPct: number | null;
  contentPct: number | null;
}): {
  categories: HolisticCategoryMetric[];
  strongestCategory: string;
  focusCategory: string;
} {
  const raw: Array<Omit<HolisticCategoryMetric, "status"> & { hasData: boolean }> = [
    {
      id: "habits",
      label: "Habits",
      percentage: Math.round(params.habitsPct ?? 0),
      color: "var(--sage-deep)",
      hasData: params.habitsPct !== null,
    },
    {
      id: "health",
      label: "Health & Sleep",
      percentage: Math.round(params.healthPct ?? 0),
      color: "#9B8CC2",
      hasData: params.healthPct !== null,
    },
    {
      id: "tasks",
      label: "Tasks Done",
      percentage: Math.round(params.tasksPct ?? 0),
      color: "var(--mist)",
      hasData: params.tasksPct !== null,
    },
    {
      id: "finances",
      label: "Finances",
      percentage: Math.round(params.financesPct ?? 0),
      color: "#D9A045",
      hasData: params.financesPct !== null,
    },
    {
      id: "content",
      label: "Content & Vision",
      percentage: Math.round(params.contentPct ?? 0),
      color: "#D992A6",
      hasData: params.contentPct !== null,
    },
  ];

  const categories: HolisticCategoryMetric[] = raw.map((c) => ({
    id: c.id,
    label: c.label,
    percentage: c.percentage,
    status: c.hasData ? statusFromPct(c.percentage) : "Quiet",
    color: c.color,
  }));

  const sorted = [...categories].sort((a, b) => b.percentage - a.percentage);
  return {
    categories,
    strongestCategory: sorted[0]?.label ?? "Habits",
    focusCategory: sorted[sorted.length - 1]?.label ?? "Health & Sleep",
  };
}

export function buildProgressMilestones(params: {
  bestStreak: number;
  level: number;
  points: number;
  daysOverStepsTarget: number;
  goalsDone: number;
  goalsTotal: number;
}): ProgressMilestoneItem[] {
  return [
    {
      id: "streak-milestone",
      label:
        params.bestStreak >= 50
          ? "50-day streak unlocked"
          : `Build toward a 50-day streak (${params.bestStreak}/50)`,
      done: params.bestStreak >= 50,
    },
    {
      id: "level-milestone",
      label: `Reached Level ${params.level} (${params.points.toLocaleString()} pts)`,
      done: params.level >= 2,
    },
    {
      id: "steps-milestone",
      label:
        params.daysOverStepsTarget >= 20
          ? "20 days over daily step goal"
          : `${params.daysOverStepsTarget} / 20 days over daily step goal`,
      done: params.daysOverStepsTarget >= 20,
    },
    {
      id: "goals-milestone",
      label:
        params.goalsTotal > 0
          ? `Complete active goals (${params.goalsDone} / ${params.goalsTotal} done)`
          : "Create your first measurable goal",
      done: params.goalsTotal > 0 && params.goalsDone >= params.goalsTotal,
    },
  ];
}

export function buildProgressInsights(params: {
  scores: ReadonlyArray<DailyScorePoint>;
  strongestHabit: HabitConsistencyRow | null;
  avgSleepHours: number | null;
  sleepTargetHours: number;
  weekendSleepDrop: number | null;
  taskSummary: ProgressTaskSummary;
}): ProgressInsightItem[] {
  // Most productive weekday from real daily_scores
  const buckets = new Map<number, { sum: number; count: number }>();
  for (const s of params.scores) {
    if (s.percentage === null) continue;
    const dow = new Date(`${s.localDate}T12:00:00Z`).getUTCDay();
    const cur = buckets.get(dow) ?? { sum: 0, count: 0 };
    cur.sum += s.percentage;
    cur.count += 1;
    buckets.set(dow, cur);
  }
  let bestDayName: string | null = null;
  let bestDayPct = 0;
  for (const [dow, stats] of buckets.entries()) {
    const avg = stats.sum / stats.count;
    if (avg > bestDayPct) {
      bestDayPct = avg;
      bestDayName = WEEKDAY_NAMES[dow] ?? null;
    }
  }

  const sleepGapText =
    params.weekendSleepDrop !== null && params.weekendSleepDrop >= 0.4
      ? `Sleep dropped ${params.weekendSleepDrop.toFixed(1)}h on weekends compared to weekdays.`
      : params.avgSleepHours !== null && params.avgSleepHours < params.sleepTargetHours
        ? `Sleep averaged ${params.avgSleepHours}h (${(params.sleepTargetHours - params.avgSleepHours).toFixed(1)}h below your ${params.sleepTargetHours}h goal).`
        : params.avgSleepHours !== null
          ? `Sleep is steady at ${params.avgSleepHours}h against your ${params.sleepTargetHours}h goal.`
          : "Log sleep inside Health to reveal recovery patterns.";

  const tipText =
    params.weekendSleepDrop !== null && params.weekendSleepDrop >= 0.4
      ? "Schedule a 15-min calm stretch routine on Friday evenings to anchor bedtime."
      : params.taskSummary.overdue > 0
        ? `Clear or reschedule ${params.taskSummary.overdue} overdue task${params.taskSummary.overdue === 1 ? "" : "s"} on your 24h timeline.`
        : "Keep daily momentum gentle: protect your top 3 morning habits first.";

  return [
    {
      id: "best-day",
      title: "Most Productive Day",
      detail: bestDayName
        ? `${bestDayName} (average ${Math.round(bestDayPct)}% completion rate).`
        : "Log a few days of habits and tasks to spot your strongest weekday.",
    },
    {
      id: "peak-habit",
      title: "Peak Consistency",
      detail: params.strongestHabit
        ? `"${params.strongestHabit.name}" reached ${Math.round(params.strongestHabit.percentage ?? 0)}% consistency (${params.strongestHabit.doneDays}/${params.strongestHabit.dueDays} days).`
        : "Tick habits consistently to highlight your anchor routine.",
    },
    {
      id: "gap",
      title: "Growth Gap",
      detail: sleepGapText,
    },
    {
      id: "tip",
      title: "Recommendation",
      detail: tipText,
    },
  ];
}

export function buildTrajectorySeries(params: {
  scores: ReadonlyArray<DailyScorePoint>;
  healthPctByDate: ReadonlyMap<string, number>;
  tasksDoneByDate: ReadonlyMap<string, number>;
  tasksTotalByDate: ReadonlyMap<string, number>;
}): TrajectoryDayPoint[] {
  return params.scores.map((s) => {
    const dt = new Date(`${s.localDate}T12:00:00Z`);
    const label = new Intl.DateTimeFormat("en-GB", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(dt);
    const totalTasks = params.tasksTotalByDate.get(s.localDate) ?? 0;
    const doneTasks = params.tasksDoneByDate.get(s.localDate) ?? 0;
    return {
      date: s.localDate,
      label,
      habitsPct: s.percentage,
      healthPct: params.healthPctByDate.get(s.localDate) ?? null,
      tasksPct: totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : null,
      habitsDone: s.done,
      habitsPlanned: s.planned,
      tasksDone: doneTasks,
    };
  });
}
