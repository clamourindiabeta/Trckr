// Shared Gemini Live function declarations and route normalization helpers.
// Reuses the canonical workspace CRUD declarations from `src/lib/aura-workspace-tools.ts`.
// Used identically by `/api/ai/live-token` (ephemeral setup) and `gemini-live-client.ts` (WS setup).

import {
  AURA_WORKSPACE_FUNCTION_DECLARATIONS,
  resolveAuraPageRoute,
  WORKSPACE_TOOL_SYSTEM_POLICY,
  type GeminiFunctionDeclaration,
} from "@/lib/aura-workspace-tools";

export const AURA_LIVE_ALLOWED_ROUTES = [
  "/dashboard",
  "/tasks",
  "/habits",
  "/calendar",
  "/goals",
  "/health",
  "/finances",
  "/vision-board",
  "/resources",
  "/settings",
  "/ai",
  "/monthly-reset",
  "/progress",
  "/year-garden",
  "/content",
] as const;

export function normalizeLiveRoute(rawPath: string): string {
  return resolveAuraPageRoute(rawPath).route;
}

const AURA_LIVE_EXTRA_DECLARATIONS: ReadonlyArray<GeminiFunctionDeclaration> = [
  {
    name: "plan_day",
    description:
      "Add multiple structured time-blocks or events to the user's Aura Calendar/Planner for a specific date.",
    parameters: {
      type: "OBJECT",
      properties: {
        date: {
          type: "STRING",
          description: "Target date in YYYY-MM-DD format (defaults to today).",
        },
        blocks: {
          type: "ARRAY",
          description: "List of time-blocks to schedule.",
          items: {
            type: "OBJECT",
            properties: {
              title: { type: "STRING", description: "Block or event title." },
              startTime: {
                type: "STRING",
                description: "Start time in 24-hour HH:MM format (e.g. 09:00).",
              },
              endTime: {
                type: "STRING",
                description: "End time in 24-hour HH:MM format (e.g. 10:30).",
              },
              notes: { type: "STRING", description: "Optional short description." },
            },
            required: ["title", "startTime"],
          },
        },
      },
      required: ["blocks"],
    },
  },
  {
    name: "get_workspace_summary",
    description:
      "Read today's pending tasks, habits, and calendar events so you can accurately summarize or answer questions about the user's day.",
    parameters: {
      type: "OBJECT",
      properties: {
        scope: {
          type: "STRING",
          description: 'Scope to summarize: "today", "tasks", "habits", or "calendar".',
        },
      },
    },
  },
  {
    name: "end_call",
    description:
      "End the current live voice call when the user says goodbye, asks to hang up, dismisses the assistant, or indicates they are done (e.g., 'bye', 'end call', 'that's all', 'stop listening', 'sleep'). Always speak a brief friendly goodbye BEFORE calling this tool.",
    parameters: {
      type: "OBJECT",
      properties: {
        reason: {
          type: "STRING",
          description: "Optional short reason, e.g. 'user_goodbye'",
        },
      },
    },
  },
];

export const AURA_LIVE_FUNCTION_DECLARATIONS: ReadonlyArray<GeminiFunctionDeclaration> = [
  ...AURA_LIVE_EXTRA_DECLARATIONS,
  ...AURA_WORKSPACE_FUNCTION_DECLARATIONS,
];

export function buildLiveSystemInstruction(): string {
  return [
    "You are Aura, Sambhav's persistent personal voice companion inside the Aura productivity workspace.",
    "You have full workspace control via tools including navigate_to_page, plan_day, get_workspace_summary, end_call, and all workspace CRUD tools.",
    WORKSPACE_TOOL_SYSTEM_POLICY,
    "Whenever the user asks to open or go to a page, invoke navigate_to_page. When the user says goodbye, asks to hang up, or indicates they are done, speak a brief friendly goodbye first and then call end_call.",
    "After a tool response comes back, confirm what you did in one concise, warm spoken sentence without markdown symbols.",
    "Keep spoken replies short, natural, and conversational. Do not mention Gemini, Google, or LLMs.",
  ].join(" ");
}
