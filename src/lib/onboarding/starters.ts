export type FocusAreaId =
  | "fitness"
  | "career"
  | "studying"
  | "reading"
  | "finances"
  | "content"
  | "mindfulness";

export interface FocusAreaOption {
  id: FocusAreaId;
  label: string;
  starterHabit: {
    name: string;
    category: string;
    description: string;
    durationMinutes: number;
  };
  starterGoal: {
    title: string;
    category: string;
    targetValue: number;
    unit: string;
    description: string;
  };
}

export const FOCUS_AREA_OPTIONS: ReadonlyArray<FocusAreaOption> = [
  {
    id: "fitness",
    label: "Fitness & Health",
    starterHabit: {
      name: "Daily movement",
      category: "Health",
      description: "Walk, lift, stretch, or train for at least 30 minutes.",
      durationMinutes: 30,
    },
    starterGoal: {
      title: "Build a consistent workout rhythm",
      category: "Health",
      targetValue: 100,
      unit: "sessions",
      description: "Steady strength, movement, or cardio across the year.",
    },
  },
  {
    id: "career",
    label: "Career / Startup",
    starterHabit: {
      name: "Deep work block",
      category: "Career",
      description: "60 focused minutes on your highest-leverage project.",
      durationMinutes: 60,
    },
    starterGoal: {
      title: "Ship key project milestones",
      category: "Career",
      targetValue: 12,
      unit: "milestones",
      description: "One meaningful launch or milestone every month.",
    },
  },
  {
    id: "studying",
    label: "Studying",
    starterHabit: {
      name: "Focused study session",
      category: "Learning",
      description: "Active recall, problem sets, or review without distractions.",
      durationMinutes: 45,
    },
    starterGoal: {
      title: "Complete core study curriculum",
      category: "Learning",
      targetValue: 20,
      unit: "chapters",
      description: "Steady weekly progress through coursework and revision.",
    },
  },
  {
    id: "reading",
    label: "Reading",
    starterHabit: {
      name: "Read 20 minutes",
      category: "Learning",
      description: "A calm chapter before bed or with morning coffee.",
      durationMinutes: 20,
    },
    starterGoal: {
      title: "Read 12 books this year",
      category: "Learning",
      targetValue: 12,
      unit: "books",
      description: "One book a month, fiction or non-fiction.",
    },
  },
  {
    id: "finances",
    label: "Finances",
    starterHabit: {
      name: "Log daily spending",
      category: "Finances",
      description: "Quick 2-minute check-in on expenses and savings.",
      durationMinutes: 5,
    },
    starterGoal: {
      title: "Build an emergency savings cushion",
      category: "Finances",
      targetValue: 100000,
      unit: "INR",
      description: "Consistent monthly deposits toward peace of mind.",
    },
  },
  {
    id: "content",
    label: "Content",
    starterHabit: {
      name: "Capture one idea",
      category: "Creative",
      description: "Write down one hook, draft line, or visual note.",
      durationMinutes: 10,
    },
    starterGoal: {
      title: "Publish consistently each week",
      category: "Creative",
      targetValue: 52,
      unit: "posts",
      description: "Share work openly without overthinking perfection.",
    },
  },
  {
    id: "mindfulness",
    label: "Mindfulness",
    starterHabit: {
      name: "Evening wind-down",
      category: "Mindfulness",
      description: "Ten quiet minutes to breathe, stretch, or reflect.",
      durationMinutes: 10,
    },
    starterGoal: {
      title: "Practice calm daily reflection",
      category: "Mindfulness",
      targetValue: 180,
      unit: "days",
      description: "Protect mental clarity throughout the year.",
    },
  },
];

export const WORD_OF_YEAR_SUGGESTIONS = [
  "Productive",
  "Bloom",
  "Focused",
  "Build",
] as const;

export const QUIET_HOURS_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  start: string;
  end: string;
}> = [
  { id: "late", label: "11:00 PM – 7:00 AM", start: "23:00:00", end: "07:00:00" },
  { id: "early", label: "10:00 PM – 6:30 AM", start: "22:00:00", end: "06:30:00" },
  { id: "night-owl", label: "12:00 AM – 8:00 AM", start: "00:00:00", end: "08:00:00" },
  { id: "off", label: "Off (deliver anytime)", start: "", end: "" },
];

export function selectStarterItems(focusIds: ReadonlyArray<FocusAreaId>): {
  habits: FocusAreaOption["starterHabit"][];
  goals: FocusAreaOption["starterGoal"][];
} {
  const unique = Array.from(new Set(focusIds));
  const matched = unique
    .map((id) => FOCUS_AREA_OPTIONS.find((opt) => opt.id === id))
    .filter((opt): opt is FocusAreaOption => Boolean(opt));

  // Pre-seed up to 3 habits and 2 goals so /goals and /year-garden start calm, not cluttered.
  return {
    habits: matched.slice(0, 3).map((m) => m.starterHabit),
    goals: matched.slice(0, 2).map((m) => m.starterGoal),
  };
}
