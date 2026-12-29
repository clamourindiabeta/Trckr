import { formatCurrencyAmount } from "@/lib/validations/finances";
import type { MonthlyResetData } from "@/types/review";

export interface ReviewNotesMeta {
  version: 1;
  rating: number; // 0..5
  sentiment: string;
  selectedActions: string[];
  carryForwardGoals: boolean;
  journal: string;
}

export function parseReviewNotesPayload(
  raw: string | null | undefined,
): ReviewNotesMeta {
  if (!raw || !raw.trim()) {
    return {
      version: 1,
      rating: 0,
      sentiment: "",
      selectedActions: [],
      carryForwardGoals: true,
      journal: "",
    };
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<ReviewNotesMeta>;
      if (parsed && parsed.version === 1) {
        return {
          version: 1,
          rating: Math.max(0, Math.min(5, Math.round(Number(parsed.rating) || 0))),
          sentiment: typeof parsed.sentiment === "string" ? parsed.sentiment.slice(0, 120) : "",
          selectedActions: Array.isArray(parsed.selectedActions)
            ? parsed.selectedActions.filter((x): x is string => typeof x === "string")
            : [],
          carryForwardGoals:
            typeof parsed.carryForwardGoals === "boolean"
              ? parsed.carryForwardGoals
              : true,
          journal: typeof parsed.journal === "string" ? parsed.journal : "",
        };
      }
    } catch {
      // Legacy plain text note.
    }
  }
  return {
    version: 1,
    rating: 0,
    sentiment: "",
    selectedActions: [],
    carryForwardGoals: true,
    journal: trimmed,
  };
}

export function serializeReviewNotesPayload(meta: ReviewNotesMeta): string {
  return JSON.stringify(meta);
}

export interface MonthlyMedal {
  id: string;
  label: string;
  earned: boolean;
  requirement: string;
}

export function computeMonthlyMedals(data: MonthlyResetData): MonthlyMedal[] {
  const { healthSummary, financeSummary, goals, taskSummary, averagePct } = data;
  const completedGoals = goals.filter(
    (g) => g.status === "completed" || g.health === "done",
  ).length;
  const taskCompletionPct =
    taskSummary.total > 0
      ? Math.round((taskSummary.done / taskSummary.total) * 100)
      : 0;

  return [
    {
      id: "hydrated",
      label: "Hydrated",
      earned: healthSummary.waterTargetDaysHit >= 5,
      requirement: "Hit your daily water target on at least 5 days this month.",
    },
    {
      id: "sleep-star",
      label: "Sleep Star",
      earned:
        healthSummary.avgSleepHours !== null &&
        healthSummary.avgSleepHours >= healthSummary.sleepTargetHours,
      requirement: `Average at least ${healthSummary.sleepTargetHours}h of sleep this month.`,
    },
    {
      id: "saver",
      label: "Saver",
      earned: financeSummary.netSavings > 0,
      requirement: "Finish the month with positive net savings (Income > Expenses).",
    },
    {
      id: "deep-focus",
      label: "Deep Focus",
      earned: taskSummary.total >= 3 && taskCompletionPct >= 75,
      requirement: "Complete at least 75% of your scheduled tasks (min 3 tasks).",
    },
    {
      id: "consistent",
      label: "Consistent",
      earned: (averagePct ?? 0) >= 80,
      requirement: "Reach an 80%+ habit & task completion score for the month.",
    },
    {
      id: "goal-getter",
      label: "Goal Getter",
      earned: completedGoals > 0,
      requirement: "Reach 100% completion on at least one goal.",
    },
  ];
}

export interface SmartGapBar {
  id: string;
  label: string;
  actualLabel: string;
  targetLabel: string;
  deltaLabel: string;
  pct: number;
  tone: "sage" | "apricot" | "coral";
}

export interface SmartActionCard {
  id: string;
  title: string;
  body: string;
}

export interface SmartGuiderReport {
  mistakes: string[];
  gaps: SmartGapBar[];
  actions: SmartActionCard[];
  summaryTip: string;
}

/**
 * Generates real, data-grounded monthly diagnosis, gaps, and actionable next-month fixes.
 */
export function buildSmartGuiderReport(data: MonthlyResetData): SmartGuiderReport {
  const { healthSummary, financeSummary, averagePct, strongestHabit, weakestHabit } = data;
  const mistakes: string[] = [];
  const gaps: SmartGapBar[] = [];
  const actions: SmartActionCard[] = [];

  // 1. Sleep analysis
  if (healthSummary.avgSleepHours !== null) {
    const diff =
      Math.round((healthSummary.avgSleepHours - healthSummary.sleepTargetHours) * 10) /
      10;
    const pct = Math.min(
      100,
      Math.round(
        (healthSummary.avgSleepHours / Math.max(1, healthSummary.sleepTargetHours)) *
          100,
      ),
    );
    gaps.push({
      id: "sleep",
      label: "Sleep",
      actualLabel: `${healthSummary.avgSleepHours}h`,
      targetLabel: `${healthSummary.sleepTargetHours}h goal`,
      deltaLabel: diff >= 0 ? `+${diff}h surplus` : `${diff}h deficit`,
      pct,
      tone: diff >= 0 ? "sage" : diff <= -1 ? "coral" : "apricot",
    });

    if (
      healthSummary.weekendAvgSleep !== null &&
      healthSummary.weekdayAvgSleep !== null &&
      healthSummary.weekdayAvgSleep - healthSummary.weekendAvgSleep >= 0.5
    ) {
      mistakes.push(
        `Weekend Sleep Drop: Weekend nights averaged ${healthSummary.weekendAvgSleep}h vs ${healthSummary.weekdayAvgSleep}h on weekdays, creating recovery debt.`,
      );
      actions.push({
        id: "fix-sleep",
        title: "Fix sleep anchor",
        body: "Limit weekend wake-time variance to max 1 hour and put screens away 30 min before bed.",
      });
    } else if (diff < -0.5) {
      mistakes.push(
        `Sleep Deficit: Averaged ${healthSummary.avgSleepHours}h against your ${healthSummary.sleepTargetHours}h goal (${Math.abs(diff)}h short per night).`,
      );
      actions.push({
        id: "fix-sleep",
        title: "Protect your bedtime",
        body: "Set a quiet wind-down alarm 45 minutes earlier on busy weeknights.",
      });
    }
  } else {
    gaps.push({
      id: "sleep",
      label: "Sleep",
      actualLabel: "Not logged",
      targetLabel: `${healthSummary.sleepTargetHours}h goal`,
      deltaLabel: "Log sleep to analyze",
      pct: 0,
      tone: "apricot",
    });
  }

  // 2. Workouts analysis
  const wDiff = healthSummary.workoutsCount - healthSummary.workoutsGoalMonthly;
  const wPct = Math.min(
    100,
    Math.round(
      (healthSummary.workoutsCount / Math.max(1, healthSummary.workoutsGoalMonthly)) *
        100,
    ),
  );
  gaps.push({
    id: "workouts",
    label: "Workouts",
    actualLabel: `${healthSummary.workoutsCount} sessions`,
    targetLabel: `${healthSummary.workoutsGoalMonthly} goal`,
    deltaLabel: wDiff >= 0 ? `+${wDiff} surplus` : `${wDiff} gap`,
    pct: wPct,
    tone: wDiff >= 0 ? "sage" : wPct >= 50 ? "apricot" : "coral",
  });
  if (wDiff < 0) {
    mistakes.push(
      `Workout Gap: Logged ${healthSummary.workoutsCount} of ${healthSummary.workoutsGoalMonthly} planned sessions — busy evenings may need a lighter backup.`,
    );
    actions.push({
      id: "fix-workout",
      title: "Lower the bar on tired days",
      body: "Do a 15-min stretch or walk on days when a full gym session feels impossible.",
    });
  }

  // 3. Steps analysis
  const sDiff = healthSummary.totalSteps - healthSummary.stepsTargetMonthly;
  const sPct = Math.min(
    100,
    Math.round(
      (healthSummary.totalSteps / Math.max(1, healthSummary.stepsTargetMonthly)) * 100,
    ),
  );
  gaps.push({
    id: "steps",
    label: "Steps",
    actualLabel: `${Math.round(healthSummary.totalSteps / 1000)}k`,
    targetLabel: `${Math.round(healthSummary.stepsTargetMonthly / 1000)}k`,
    deltaLabel:
      sDiff >= 0
        ? `+${Math.round(sDiff / 1000)}k surplus`
        : `${Math.round(sDiff / 1000)}k gap`,
    pct: sPct,
    tone: sDiff >= 0 ? "sage" : sPct >= 70 ? "apricot" : "coral",
  });

  // 4. Finance / dining budget check
  if (financeSummary.foodSpend > financeSummary.foodBudget) {
    const over = Math.round(financeSummary.foodSpend - financeSummary.foodBudget);
    mistakes.push(
      `Food Budget Leakage: Spent ${formatCurrencyAmount(financeSummary.foodSpend, financeSummary.currency)} on food (${formatCurrencyAmount(over, financeSummary.currency)} above your monthly budget).`,
    );
    actions.push({
      id: "fix-food",
      title: "Set food guardrails",
      body: "Plan 3 quick backup meals for busy weekdays to cut unplanned delivery orders.",
    });
  }

  // 5. Habit weakest link fallback
  if (weakestHabit && weakestHabit.percentage !== null && mistakes.length < 3) {
    mistakes.push(
      `Habit Friction: "${weakestHabit.name}" had the lowest completion rate this month (${Math.round(weakestHabit.percentage)}%).`,
    );
  }

  // Fill calm actionable cards if fewer than 3
  if (actions.length < 3) {
    if (!actions.some((a) => a.id === "fix-sleep")) {
      actions.push({
        id: "fix-sleep",
        title: "Keep your sleep anchor steady",
        body: "Consistent wake times protect energy and keep morning habits effortless.",
      });
    }
    if (!actions.some((a) => a.id === "fix-workout")) {
      actions.push({
        id: "fix-workout",
        title: "Schedule minimum-viable movement",
        body: "Even a 10-minute outdoor walk counts toward momentum on hectic days.",
      });
    }
    if (!actions.some((a) => a.id === "fix-food")) {
      actions.push({
        id: "fix-food",
        title: "Automate weekly savings first",
        body: "Move a small preset deposit into your jar on the 1st of the month.",
      });
    }
  }

  if (mistakes.length === 0) {
    mistakes.push(
      strongestHabit
        ? `Steady rhythm overall — "${strongestHabit.name}" anchored your month without major drop-offs.`
        : "No major gaps spotted yet. Keep logging habits, sleep, and expenses to unlock sharper insights.",
    );
  }

  const summaryTip =
    (averagePct ?? 0) >= 80
      ? "Smart Advice: Keep protecting consistency — small steady days beat rare intense weeks."
      : "Smart Advice: Focus on recovery consistency, not intensity. Shrink 1 tough habit instead of skipping it.";

  return {
    mistakes: mistakes.slice(0, 3),
    gaps,
    actions: actions.slice(0, 3),
    summaryTip,
  };
}

export function buildMonthWins(data: MonthlyResetData): string[] {
  const wins: string[] = [];
  if (data.financeSummary.netSavings > 0) {
    wins.push(
      `Saved ${formatCurrencyAmount(data.financeSummary.netSavings, data.financeSummary.currency)} net this month.`,
    );
  }
  if (
    data.strongestHabit &&
    data.strongestHabit.percentage !== null &&
    data.strongestHabit.percentage >= 50
  ) {
    wins.push(
      `Consistent "${data.strongestHabit.name}" (${data.strongestHabit.doneDays}/${data.strongestHabit.dueDays} days).`,
    );
  }
  if (data.healthSummary.totalSteps >= data.healthSummary.stepsTargetMonthly) {
    wins.push(
      `Crossed ${data.healthSummary.totalSteps.toLocaleString()} steps this month.`,
    );
  }
  if ((data.streaks?.currentStreak ?? 0) >= 3) {
    wins.push(`Holding a ${data.streaks?.currentStreak}-day active streak.`);
  }
  if (wins.length === 0 && data.completedItems > 0) {
    wins.push(`Showed up and ticked ${data.completedItems} planned items.`);
  }
  return wins;
}

export function formatWrappedShareText(
  monthLabel: string,
  data: MonthlyResetData,
  rating: number,
): string {
  const habitScore =
    data.averagePct !== null ? `${Math.round(data.averagePct)}%` : "—";
  const sleepAvg =
    data.healthSummary.avgSleepHours !== null
      ? `${data.healthSummary.avgSleepHours}h`
      : "—";
  const savings = formatCurrencyAmount(
    data.financeSummary.netSavings,
    data.financeSummary.currency,
  );
  return [
    `TRCKR Month Wrapped · ${monthLabel}`,
    `Habit score: ${habitScore}`,
    `Steps: ${data.healthSummary.totalSteps.toLocaleString()}`,
    `Sleep avg: ${sleepAvg} / ${data.healthSummary.sleepTargetHours}h`,
    `Net savings: ${savings}`,
    `Rating: ${rating > 0 ? `${rating}/5` : "—"}`,
  ].join("\n");
}
