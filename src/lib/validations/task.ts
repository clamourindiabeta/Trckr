import { isValidCalendarDate } from "@/lib/dates";
import { compareDayItems, isPriorityLevel, type PriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";
import type { NormalizedTodoWrite, Todo, TodoFormInput, TodoStatus } from "@/types/task";

export const TODO_STATUSES: ReadonlyArray<TodoStatus> = [
  "not_started",
  "in_progress",
  "done",
  "cancelled",
];

export const TODO_STATUS_LABELS: Readonly<Record<TodoStatus, string>> = {
  not_started: "Not started",
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

const STATUS_LABEL_TO_ENUM: Readonly<Record<string, TodoStatus>> = {
  "not started": "not_started",
  "not_started": "not_started",
  "in progress": "in_progress",
  "in_progress": "in_progress",
  done: "done",
  completed: "done",
  cancelled: "cancelled",
  canceled: "cancelled",
};

const PRIORITY_LABEL_TO_ENUM: Readonly<Record<string, PriorityLevel>> = {
  critical: "critical",
  high: "high",
  normal: "normal",
  low: "low",
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export interface TodoFieldErrors {
  title?: string;
  notes?: string;
  category?: string;
  due_date?: string;
  start_time?: string;
  duration_minutes?: string;
  priority?: string;
  status?: string;
}

export function isTodoStatus(value: string): value is TodoStatus {
  return (TODO_STATUSES as ReadonlyArray<string>).includes(value);
}

export function coerceTodoStatus(raw: string): TodoStatus | null {
  const key = raw.trim().toLowerCase();
  if (isTodoStatus(key)) return key;
  return STATUS_LABEL_TO_ENUM[key] ?? null;
}

export function coercePriorityLevel(raw: string): PriorityLevel | null {
  const key = raw.trim().toLowerCase();
  if (isPriorityLevel(key)) return key;
  return PRIORITY_LABEL_TO_ENUM[key] ?? null;
}

export function normalizeStartTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (!TIME_PATTERN.test(trimmed)) return null;
  return trimmed.slice(0, 5);
}

/** Converts normalized `HH:MM` (or `HH:MM:SS`) into Postgres `time` format `HH:MM:SS`. */
export function toPostgresTime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const hhmm = normalizeStartTime(raw);
  return hhmm ? `${hhmm}:00` : null;
}

export function validateTaskInput(input: TodoFormInput): {
  errors: TodoFieldErrors;
  normalized: NormalizedTodoWrite | null;
} {
  const errors: TodoFieldErrors = {};

  const title = input.title.trim();
  if (title.length === 0) {
    errors.title = "Enter a task title.";
  } else if (title.length > 200) {
    errors.title = "Task title must be 200 characters or fewer.";
  }

  const notes = input.notes.trim();
  if (notes.length > 5000) {
    errors.notes = "Notes must be 5,000 characters or fewer.";
  }

  const category = input.category.trim();
  if (category.length > 60) {
    errors.category = "Category must be 60 characters or fewer.";
  }

  const dueDateRaw = input.due_date.trim();
  const validDueDate = isValidCalendarDate(dueDateRaw);
  if (!validDueDate) {
    errors.due_date = "Choose a valid due date.";
  }

  const startTimeRaw = input.start_time.trim();
  let normalizedTime: string | null = null;
  if (startTimeRaw.length > 0) {
    const parsedTime = normalizeStartTime(startTimeRaw);
    if (!parsedTime) {
      errors.start_time = "Use 24-hour HH:MM time format.";
    } else {
      normalizedTime = parsedTime;
    }
  }

  let normalizedDuration: number | null = null;
  const durationRaw = input.duration_minutes.trim();
  if (durationRaw.length > 0) {
    if (!/^-?\d+$/.test(durationRaw)) {
      errors.duration_minutes = "Duration must be a whole number between 1 and 1440 minutes.";
    } else {
      const parsed = Number.parseInt(durationRaw, 10);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1440) {
        errors.duration_minutes = "Duration must be a whole number between 1 and 1440 minutes.";
      } else {
        normalizedDuration = parsed;
      }
    }
  }

  const coercedPriority = coercePriorityLevel(input.priority);
  if (!coercedPriority) {
    errors.priority = "Choose a valid priority.";
  }

  const coercedStatus = isTodoStatus(input.status)
    ? input.status
    : STATUS_LABEL_TO_ENUM[input.status.trim().toLowerCase()] ?? null;
  if (!coercedStatus || input.status.trim().toLowerCase() === "completed") {
    errors.status = "Choose a valid task status.";
  }

  if (
    Object.keys(errors).length > 0 ||
    !validDueDate ||
    !coercedPriority ||
    !coercedStatus
  ) {
    return { errors, normalized: null };
  }

  return {
    errors,
    normalized: {
      title,
      notes: notes || null,
      category: category || null,
      due_date: dueDateRaw as CalendarDate,
      start_time: normalizedTime,
      duration_minutes: normalizedDuration,
      priority: coercedPriority,
      status: coercedStatus,
    },
  };
}

/**
 * Sorts tasks using the authoritative Phase 3.1 / spec §9.2 day comparator:
 * overdue -> timed -> untimed by priority/creation -> done/cancelled last.
 */
export function sortTodos(
  todos: ReadonlyArray<Todo>,
  today: CalendarDate,
): Todo[] {
  return [...todos].sort((a, b) =>
    compareDayItems(
      {
        dueDate: a.due_date,
        startTime: a.start_time,
        priority: a.priority,
        done: a.status === "done" || a.status === "cancelled",
        createdAt: a.created_at,
      },
      {
        dueDate: b.due_date,
        startTime: b.start_time,
        priority: b.priority,
        done: b.status === "done" || b.status === "cancelled",
        createdAt: b.created_at,
      },
      today,
    ),
  );
}

/** Returns true ONLY for genuine offline/network failures. */
export function isGenuineNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    return /failed to fetch|networkerror|load failed|fetch failed|err_network/i.test(
      err.message,
    );
  }
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") {
    return /failed to fetch|networkerror|err_network|fetch failed/i.test(err.message);
  }
  return false;
}

export function mapTaskDbError(message: string, code?: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("networkerror")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (
    code === "42501" ||
    code === "PGRST301" ||
    normalized.includes("permission denied") ||
    normalized.includes("row-level security")
  ) {
    return "You do not have permission to save this task. Please sign in again.";
  }
  if (code === "23503" || normalized.includes("foreign key")) {
    return "The linked goal is no longer available. Clear the goal link and try again.";
  }
  if (code === "23514" || normalized.includes("check constraint")) {
    return "One of the task fields (duration, priority, or status) is invalid.";
  }
  if (code === "22P02" || code === "22007" || normalized.includes("invalid input syntax")) {
    return "Check the due date, start time, or duration format and try again.";
  }
  if (normalized.includes("schema cache") || code === "PGRST204") {
    return "Database schema mismatch while saving the task. Please refresh and try again.";
  }
  return message.trim()
    ? `Could not save this task: ${message}`
    : "Could not save this task right now. Please try again.";
}
