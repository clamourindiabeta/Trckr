// Single source of truth for Aura workspace CRUD Gemini functionDeclarations.
// Reused identically by the text chat API route, Gemini Live voice client, and 3D Buddy.
// Client- and server-safe (no server imports or secrets).

export const AURA_WORKSPACE_PAGES = [
  "dashboard",
  "aura",
  "habits",
  "tasks",
  "calendar",
  "goals",
  "monthly-reset",
  "progress",
  "health",
  "finances",
  "year-garden",
  "content",
  "vision-board",
  "settings",
] as const;

export type AuraWorkspacePage = (typeof AURA_WORKSPACE_PAGES)[number];

export const AURA_PAGE_ROUTE_MAP: Readonly<Record<AuraWorkspacePage, string>> = {
  dashboard: "/dashboard",
  aura: "/ai",
  habits: "/habits",
  tasks: "/tasks",
  calendar: "/calendar",
  goals: "/goals",
  "monthly-reset": "/monthly-reset",
  progress: "/progress",
  health: "/health",
  finances: "/finances",
  "year-garden": "/year-garden",
  content: "/content",
  "vision-board": "/vision-board",
  settings: "/settings",
};

const AURA_PAGE_LABELS: Readonly<Record<AuraWorkspacePage, string>> = {
  dashboard: "Dashboard",
  aura: "Aura",
  habits: "Habits",
  tasks: "Tasks",
  calendar: "Calendar",
  goals: "Goals",
  "monthly-reset": "Monthly Reset",
  progress: "Progress",
  health: "Health",
  finances: "Finances",
  "year-garden": "Year Garden",
  content: "Content",
  "vision-board": "Vision Board",
  settings: "Settings",
};

export function resolveAuraPageRoute(raw: string): {
  page: AuraWorkspacePage;
  route: string;
  label: string;
} {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[?#].*$/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");

  const aliases: Record<string, AuraWorkspacePage> = {
    "": "dashboard",
    home: "dashboard",
    ai: "aura",
    chat: "aura",
    "aura ai": "aura",
    "aura chat": "aura",
    todo: "tasks",
    todos: "tasks",
    "to-do": "tasks",
    planner: "calendar",
    schedule: "calendar",
    money: "finances",
    finance: "finances",
    budget: "finances",
    expenses: "finances",
    nutrition: "health",
    meals: "health",
    vision: "vision-board",
    "vision board": "vision-board",
    "monthly reset": "monthly-reset",
    "year garden": "year-garden",
  };

  if (cleaned === "resources") {
    return { page: "dashboard", route: "/resources", label: "Resources" };
  }
  const normalized = (cleaned in aliases ? aliases[cleaned] : cleaned) as AuraWorkspacePage;
  const page: AuraWorkspacePage =
    normalized in AURA_PAGE_ROUTE_MAP ? normalized : "dashboard";
  return {
    page,
    route: AURA_PAGE_ROUTE_MAP[page],
    label: AURA_PAGE_LABELS[page],
  };
}

export type AuraWorkspaceToolName =
  | "navigate_to_page"
  | "list_tasks"
  | "add_task"
  | "toggle_task"
  | "delete_task"
  | "list_habits"
  | "add_habit"
  | "log_habit"
  | "delete_habit"
  | "list_goals"
  | "add_goal"
  | "update_goal_progress"
  | "delete_goal"
  | "list_finances"
  | "add_finance_entry"
  | "delete_finance_entry"
  | "log_meal"
  | "list_meals"
  | "delete_meal"
  | "add_calendar_event"
  | "delete_calendar_event";

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: {
    type: "OBJECT";
    properties: Record<string, unknown>;
    required?: ReadonlyArray<string>;
  };
}

export interface AuraPerformedAction {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  action: string;
  item?: Record<string, unknown>;
  message: string;
  needsClarification?: boolean;
}

export const AURA_WORKSPACE_TOOL_NAMES: ReadonlySet<string> = new Set<AuraWorkspaceToolName>([
  "navigate_to_page",
  "list_tasks",
  "add_task",
  "toggle_task",
  "delete_task",
  "list_habits",
  "add_habit",
  "log_habit",
  "delete_habit",
  "list_goals",
  "add_goal",
  "update_goal_progress",
  "delete_goal",
  "list_finances",
  "add_finance_entry",
  "delete_finance_entry",
  "log_meal",
  "list_meals",
  "delete_meal",
  "add_calendar_event",
  "delete_calendar_event",
]);

export const AURA_WORKSPACE_FUNCTION_DECLARATIONS: ReadonlyArray<GeminiFunctionDeclaration> = [
  // ── Navigation ───────────────────────────────────────────────────────────
  {
    name: "navigate_to_page",
    description:
      "Navigate the app directly to one of the user's pages. Always call this tool whenever the user asks to open, go to, view, or navigate to a page, or says 'do it' after you offer to open a page.",
    parameters: {
      type: "OBJECT",
      properties: {
        page: {
          type: "STRING",
          enum: [...AURA_WORKSPACE_PAGES],
        },
      },
      required: ["page"],
    },
  },

  // ── Tasks ────────────────────────────────────────────────────────────────
  {
    name: "list_tasks",
    description: "List tasks from the user's Aura Tasks list. Optionally filter by status.",
    parameters: {
      type: "OBJECT",
      properties: {
        status: {
          type: "STRING",
          enum: ["all", "pending", "completed"],
          description: 'Filter tasks by status: "all", "pending", or "completed" (defaults to "all").',
        },
      },
    },
  },
  {
    name: "add_task",
    description: "Create a new task in the user's Aura Tasks list.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Clear, concise task title." },
        dueDate: {
          type: "STRING",
          description: "Optional due date in YYYY-MM-DD format.",
        },
        startTime: {
          type: "STRING",
          description: "Optional start time in 24-hour HH:MM format (e.g. '03:00' for 3 AM).",
        },
        durationMinutes: {
          type: "NUMBER",
          description: "Optional duration in minutes (e.g. 360 for 3 AM to 9 AM).",
        },
        priority: {
          type: "STRING",
          enum: ["low", "normal", "high", "critical"],
          description: "Optional task priority (defaults to normal).",
        },
        notes: { type: "STRING", description: "Optional short notes or details." },
      },
      required: ["title"],
    },
  },
  {
    name: "toggle_task",
    description: "Mark an existing task as completed or pending by ID or case-insensitive title match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact task UUID if known." },
        titleMatch: {
          type: "STRING",
          description: "Keywords or title fragment to match the task (e.g. 'CS50 problem set').",
        },
        completed: {
          type: "BOOLEAN",
          description: "true to mark completed, false to mark pending.",
        },
      },
      required: ["completed"],
    },
  },
  {
    name: "delete_task",
    description: "Delete a task from the user's Aura Tasks list by ID or title match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact task UUID if known." },
        titleMatch: {
          type: "STRING",
          description: "Keywords or title fragment to match the task to delete (e.g. 'CS50').",
        },
      },
    },
  },

  // ── Habits ───────────────────────────────────────────────────────────────
  {
    name: "list_habits",
    description: "List all active habits in the user's Aura Habits tracker along with today's completion status.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "add_habit",
    description: "Create a new habit in Aura Habits.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING", description: "Habit name (e.g. 'Gym', 'Read 20 pages')." },
        frequency: {
          type: "STRING",
          description: 'Schedule frequency: "daily" or "weekly" (defaults to "daily").',
        },
        targetPerDay: {
          type: "NUMBER",
          description: "Target count per day/period (defaults to 1).",
        },
        category: {
          type: "STRING",
          description: "Optional category such as Health, Wellness, Study, or Fitness.",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "log_habit",
    description: "Mark a habit as completed for today or a specified date by ID or name match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact habit UUID if known." },
        nameMatch: {
          type: "STRING",
          description: "Keywords or name fragment to match the habit (e.g. 'Gym').",
        },
        date: {
          type: "STRING",
          description: "Optional date in YYYY-MM-DD format (defaults to today).",
        },
      },
    },
  },
  {
    name: "delete_habit",
    description: "Delete a habit from Aura Habits by ID or name match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact habit UUID if known." },
        nameMatch: {
          type: "STRING",
          description: "Keywords or name fragment to match the habit to delete.",
        },
      },
    },
  },

  // ── Goals ────────────────────────────────────────────────────────────────
  {
    name: "list_goals",
    description: "List active goals from Aura Goals with current progress and target dates.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "add_goal",
    description: "Create a new goal in Aura Goals.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Goal title." },
        targetDate: {
          type: "STRING",
          description: "Optional target date in YYYY-MM-DD format.",
        },
        category: {
          type: "STRING",
          description: "Optional category such as Career, Fitness, Learning, or Personal.",
        },
        progress: {
          type: "NUMBER",
          description: "Optional initial progress percentage from 0 to 100 (defaults to 0).",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "update_goal_progress",
    description: "Update progress (0–100 or current value) on an existing goal by ID or title match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact goal UUID if known." },
        titleMatch: {
          type: "STRING",
          description: "Keywords or title fragment to match the goal.",
        },
        progress: {
          type: "NUMBER",
          description: "New progress value (e.g. percentage 0–100).",
        },
      },
      required: ["progress"],
    },
  },
  {
    name: "delete_goal",
    description: "Delete a goal from Aura Goals by ID or title match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact goal UUID if known." },
        titleMatch: {
          type: "STRING",
          description: "Keywords or title fragment to match the goal to delete.",
        },
      },
    },
  },

  // ── Finances ─────────────────────────────────────────────────────────────
  {
    name: "list_finances",
    description: "List recent income and/or expense entries from Aura Finances.",
    parameters: {
      type: "OBJECT",
      properties: {
        type: {
          type: "STRING",
          enum: ["all", "income", "expense"],
          description: 'Filter by type: "all", "income", or "expense" (defaults to "all").',
        },
        limit: {
          type: "NUMBER",
          description: "Maximum number of transactions to return (defaults to 20, max 50).",
        },
      },
    },
  },
  {
    name: "add_finance_entry",
    description: "Record a new expense or income transaction in Aura Finances.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Short description (e.g. 'Groceries', 'Salary')." },
        amount: { type: "NUMBER", description: "Positive numeric amount." },
        type: {
          type: "STRING",
          enum: ["income", "expense"],
          description: 'Transaction type: "income" or "expense".',
        },
        category: {
          type: "STRING",
          description: "Optional category such as Food, Groceries, Transport, Rent, or Salary.",
        },
        date: {
          type: "STRING",
          description: "Optional date in YYYY-MM-DD format (defaults to today).",
        },
      },
      required: ["title", "amount", "type"],
    },
  },
  {
    name: "delete_finance_entry",
    description: "Delete a transaction from Aura Finances by ID or title/note/category match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact transaction UUID if known." },
        titleMatch: {
          type: "STRING",
          description: "Keywords matching the transaction note, title, or category.",
        },
      },
    },
  },

  // ── Meals / Health ───────────────────────────────────────────────────────
  {
    name: "log_meal",
    description: "Log a meal into Aura Health/Meals tracker.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING", description: "Meal description (e.g. '3 rotis and daal')." },
        calories: { type: "NUMBER", description: "Optional estimated calories (kcal)." },
        protein: { type: "NUMBER", description: "Optional estimated protein in grams." },
        mealType: {
          type: "STRING",
          enum: ["breakfast", "lunch", "dinner", "snack"],
          description: "Optional meal slot: breakfast, lunch, dinner, or snack.",
        },
        date: {
          type: "STRING",
          description: "Optional date in YYYY-MM-DD format (defaults to today).",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "list_meals",
    description: "List logged meals from Aura Health/Meals for today or a specified date.",
    parameters: {
      type: "OBJECT",
      properties: {
        date: {
          type: "STRING",
          description: "Optional date in YYYY-MM-DD format (defaults to today).",
        },
      },
    },
  },
  {
    name: "delete_meal",
    description: "Delete a logged meal from Aura Health/Meals by ID or name match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact meal entry ID if known." },
        nameMatch: {
          type: "STRING",
          description: "Keywords matching the meal name/label.",
        },
        date: {
          type: "STRING",
          description: "Optional date in YYYY-MM-DD format (defaults to today, then recent days).",
        },
      },
    },
  },

  // ── Calendar ─────────────────────────────────────────────────────────────
  {
    name: "add_calendar_event",
    description: "Create an event or time-block in Aura Calendar.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Event title." },
        date: { type: "STRING", description: "Event date in YYYY-MM-DD format." },
        startTime: {
          type: "STRING",
          description: "Optional start time in 24-hour HH:MM format (e.g. '14:30').",
        },
        endTime: {
          type: "STRING",
          description: "Optional end time in 24-hour HH:MM format (e.g. '15:30').",
        },
        notes: { type: "STRING", description: "Optional event description or notes." },
      },
      required: ["title", "date"],
    },
  },
  {
    name: "delete_calendar_event",
    description: "Delete an event from Aura Calendar by ID or title match.",
    parameters: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", description: "Exact event UUID if known." },
        titleMatch: {
          type: "STRING",
          description: "Keywords matching the calendar event title.",
        },
      },
    },
  },
];

const WORKSPACE_CRUD_INTENT_RE =
  /\b(?:add|create|new|make|put|schedule|book|log|record|ate|eat|had|breakfast|lunch|dinner|snack|meal|spent|spend|paid|bought|earned|received|salary|rupees?|rs\.?|inr|₹|\$|usd|expense|income|transaction|habit|gym|workout|streak|check\s*off|tick|untick|uncheck|complete|completed|done|finish|finished|mark|reopen|undo|toggle|delete|remove|cancel|erase|drop|clear|update|set|bump|raise|increase|progress|goal|target|task|todo|to-do|calendar|event|meeting|appointment|list|show|what\s+are\s+my|my\s+(?:tasks?|todos?|habits?|goals?|finances?|expenses?|income|meals?|events?|schedule))\b/i;

const WORKSPACE_DOMAIN_RE =
  /\b(?:tasks?|todos?|to-dos?|habits?|streaks?|gym|goals?|targets?|progress|expenses?|income|finance|finances|transactions?|money|budget|spent|spend|paid|bought|earned|received|rupees?|rs\.?|inr|₹|\$|usd|grocer(?:y|ies)|meals?|food|breakfast|lunch|dinner|snacks?|calories?|protein|rotis?|daal|dal|rice|eggs?|chicken|paneer|oats?|salad|coffee|tea|calendar|events?|meetings?|appointments?|schedule|time\s*blocks?|reminders?)\b/i;

const READ_LIST_RE =
  /\b(?:list|show|view|check|get|see|what(?:'s|s|\s+is|\s+are)\s+(?:on\s+)?my)\b/i;

const NAV_INTENT_RE =
  /\b(?:open|go\s+to|navigate\s+(?:to)?|take\s+me\s+(?:to)?|switch\s+(?:to)?|head\s+to|jump\s+to|view|show\s+me)\b/i;

const NAV_PAGE_RE =
  /\b(?:dashboard|home|aura|chat|habits?|tasks?|todos?|to-dos?|calendar|planner|goals?|monthly[\s-]reset|progress|health|nutrition|meals?|finances?|money|budget|year[\s-]garden|content|vision[\s-]board|settings|page|tab)\b/i;

const CONFIRM_FOLLOWUP_RE =
  /^(?:do\s+it|yes(?:\s+please)?|yeah(?:\s+do\s+it)?|yep|sure|go\s+ahead|open\s+it|take\s+me\s+there|please\s+do|yes\s+open\s+it|okay\s+do\s+it|ok\s+do\s+it)\b[.!?]*$/i;

const FOLLOWUP_CONTEXT_RE =
  /\b(?:add|create|delete|remove|log|schedule|open|navigate|go\s+to|toggle|mark|complete|update)\b.{0,40}\b(?:tasks?|todos?|to-dos?|habits?|goals?|expenses?|income|finances?|transactions?|meals?|breakfast|lunch|dinner|snacks?|events?|calendar|pages?)\b|what\s+(?:task|habit|goal|meal|event|expense|page)|which\s+(?:task|habit|goal|meal|event|expense|page)/i;

/**
 * Broad detector for workspace CRUD & navigation turns (including multi-turn follow-ups
 * like "add a task" -> "sleep from 3 am to 9 am") so native Gemini function-calling
 * stays attached across the entire task/navigation flow.
 */
export function looksLikeWorkspaceToolRequest(
  message: string,
  history?: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 800) return false;
  if (NAV_INTENT_RE.test(trimmed) && NAV_PAGE_RE.test(trimmed)) {
    return true;
  }
  if (CONFIRM_FOLLOWUP_RE.test(trimmed)) {
    return true;
  }
  if (WORKSPACE_CRUD_INTENT_RE.test(trimmed) && WORKSPACE_DOMAIN_RE.test(trimmed)) {
    return true;
  }
  if (READ_LIST_RE.test(trimmed) && WORKSPACE_DOMAIN_RE.test(trimmed)) {
    return true;
  }
  // Handle short follow-ups like "delete it", "mark it done", "delete that task".
  if (/^(?:delete|remove|complete|finish|undo|toggle|mark)\s+(?:that|this|it)\b/i.test(trimmed)) {
    return true;
  }
  // Keep native tool declarations attached on follow-up turns right after a workspace prompt
  // (e.g. User: "add a task" -> Aura: "What task?" -> User: "sleep from 3 am to 9 am").
  if (Array.isArray(history) && history.length > 0) {
    const recent = history.slice(-3);
    if (recent.some((turn) => FOLLOWUP_CONTEXT_RE.test(turn.content))) {
      return true;
    }
  }
  return false;
}

export const WORKSPACE_TOOL_SYSTEM_POLICY = [
  "You have native function-calling tools for Tasks, Habits, Goals, Finances, Meals, Calendar, and Navigation. NEVER output JSON code blocks or tool-call snippets in your text reply—always invoke the actual function tool directly.",
  "Workspace tools available: navigate_to_page, list_tasks, add_task, toggle_task, delete_task, list_habits, add_habit, log_habit, delete_habit, list_goals, add_goal, update_goal_progress, delete_goal, list_finances, add_finance_entry, delete_finance_entry, log_meal, list_meals, delete_meal, add_calendar_event, delete_calendar_event.",
  "Navigation rule: Whenever the user asks to open, go to, view, or navigate to a page (or says 'do it' / 'yes' after you offer to open a page), ALWAYS call navigate_to_page with the matching page enum value. NEVER say 'Opening your ... page now' or 'I have navigated you to ...' without actually calling navigate_to_page first.",
  "Whenever the user asks to create, list, view, update, complete/toggle, log, schedule, or delete Tasks, Habits, Goals, Finances, Meals/Health entries, or Calendar events, ALWAYS call the appropriate tool immediately instead of saying you cannot access or modify data.",
  "For relative dates like 'today' or 'tomorrow', convert them to exact YYYY-MM-DD using the live date context before calling the tool.",
  "For meals (e.g. 'Log lunch: 3 rotis and daal'), pass the meal description, infer mealType when mentioned, and estimate reasonable calories/protein only when obvious (or omit them).",
  "For delete/toggle/update requests referring to an item by name/description, pass titleMatch or nameMatch directly; if the tool reports multiple matches or no match, clearly ask the user to clarify instead of pretending it succeeded.",
  "Only confirm an action succeeded after the tool returns ok: true, and state clearly what was added, updated, listed, or deleted.",
].join(" ");
