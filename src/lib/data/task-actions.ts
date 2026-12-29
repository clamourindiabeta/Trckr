"use server";

import { revalidatePath } from "next/cache";
import { syncLinkedGoals } from "@/lib/data/goalSync";
import { createClient } from "@/lib/data/supabase/server";
import { getToday } from "@/lib/dates";
import { computeTaskNextFireAt } from "@/lib/notifications";
import { isValidUuid } from "@/lib/validations/habit";
import {
  isTodoStatus,
  mapTaskDbError,
  toPostgresTime,
  validateTaskInput,
  type TodoFieldErrors,
} from "@/lib/validations/task";
import {
  TODO_SELECT_COLUMNS,
  type Todo,
  type TodoFormInput,
  type TodoStatus,
} from "@/types/task";

export type TodoActionResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: string; fieldErrors?: TodoFieldErrors };

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Keeps `public.reminders` rows (`item_type = 'todo'`) in sync with task changes
 * (docs/plan.txt Phase 5): recalculates `next_fire_at` when date/time changes and
 * switches the reminder back on when a completed task is unticked.
 */
async function syncTaskReminders(
  supabase: ServerSupabase,
  userId: string,
  todo: Todo,
  options: { timeZone?: string | null; disableOnly?: boolean; reenableIfOpen?: boolean } = {},
): Promise<void> {
  const { data: reminders } = await supabase
    .from("reminders")
    .select("id,offset_minutes,enabled")
    .eq("user_id", userId)
    .eq("item_type", "todo")
    .eq("item_id", todo.id)
    .is("deleted_at", null);

  if (!reminders || reminders.length === 0) return;

  if (options.disableOnly || todo.status === "done" || todo.status === "cancelled") {
    await supabase
      .from("reminders")
      .update({ enabled: false })
      .eq("user_id", userId)
      .eq("item_type", "todo")
      .eq("item_id", todo.id)
      .is("deleted_at", null);
    return;
  }

  let timeZone = options.timeZone;
  if (!timeZone) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("timezone")
      .eq("user_id", userId)
      .maybeSingle();
    timeZone = profile?.timezone ?? "UTC";
  }

  for (const r of reminders) {
    const nextFireAt = computeTaskNextFireAt({
      dueDate: todo.due_date,
      startTime: todo.start_time,
      offsetMinutes: r.offset_minutes ?? 0,
      timeZone,
    });
    if (!nextFireAt) continue;

    const updates: { next_fire_at: string; enabled?: boolean } = {
      next_fire_at: nextFireAt,
    };
    if (options.reenableIfOpen) {
      updates.enabled = true;
    }

    await supabase
      .from("reminders")
      .update(updates)
      .eq("id", r.id)
      .eq("user_id", userId);
  }
}

export async function createTaskAction(
  input: TodoFormInput,
): Promise<TodoActionResult> {
  const { errors, normalized } = validateTaskInput(input);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const cleanGoalId =
    input.goal_id && isValidUuid(input.goal_id) ? input.goal_id : null;
  const pgStartTime = toPostgresTime(normalized.start_time);

  const insertPayload = {
    user_id: user.id,
    title: normalized.title,
    notes: normalized.notes || null,
    category: normalized.category || null,
    due_date: normalized.due_date,
    start_time: pgStartTime,
    duration_minutes:
      typeof normalized.duration_minutes === "number" &&
      Number.isFinite(normalized.duration_minutes)
        ? Math.round(normalized.duration_minutes)
        : null,
    priority: normalized.priority,
    status: normalized.status,
    goal_id: cleanGoalId,
  };

  const { data, error } = await supabase
    .from("todos")
    .insert(insertPayload)
    .select(TODO_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    if (error) {
      console.error("[createTaskAction] Supabase insert error", {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
    }
    return {
      ok: false,
      error: error
        ? mapTaskDbError(error.message, error.code)
        : "Could not create this task.",
    };
  }

  try {
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    revalidatePath("/calendar");
    revalidatePath("/progress");
  } catch (revalErr) {
    console.error("[createTaskAction] revalidatePath failed", revalErr);
  }
  return { ok: true, todo: data as unknown as Todo };
}

export async function updateTaskAction(
  todoId: string,
  input: TodoFormInput,
): Promise<TodoActionResult> {
  if (!isValidUuid(todoId)) {
    return { ok: false, error: "This task could not be found." };
  }

  const { errors, normalized } = validateTaskInput(input);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const goalUpdatePatch =
    input.goal_id !== undefined
      ? {
          goal_id:
            input.goal_id && isValidUuid(input.goal_id) ? input.goal_id : null,
        }
      : {};

  // DB triggers automatically maintain original_due_date, completed_at, and todo_moves history.
  const { data, error } = await supabase
    .from("todos")
    .update({
      title: normalized.title,
      notes: normalized.notes || null,
      category: normalized.category || null,
      due_date: normalized.due_date,
      start_time: toPostgresTime(normalized.start_time),
      duration_minutes:
        typeof normalized.duration_minutes === "number" &&
        Number.isFinite(normalized.duration_minutes)
          ? Math.round(normalized.duration_minutes)
          : null,
      priority: normalized.priority,
      status: normalized.status,
      ...goalUpdatePatch,
    })
    .eq("id", todoId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(TODO_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    console.error("[updateTaskAction] Supabase update error", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    return { ok: false, error: mapTaskDbError(error.message, error.code) };
  }

  if (!data) {
    return {
      ok: false,
      error: "This task no longer exists or you do not have access to edit it.",
    };
  }

  const updatedTodo = data as unknown as Todo;
  await syncTaskReminders(supabase, user.id, updatedTodo, {
    reenableIfOpen: updatedTodo.status === "not_started" || updatedTodo.status === "in_progress",
  });

  revalidatePath("/tasks");
  revalidatePath(`/tasks/${todoId}/edit`);
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, todo: updatedTodo };
}

export async function setTaskStatusAction(
  todoId: string,
  status: TodoStatus,
): Promise<TodoActionResult> {
  if (!isValidUuid(todoId)) {
    return { ok: false, error: "This task could not be found." };
  }
  if (!isTodoStatus(status)) {
    return { ok: false, error: "Choose a valid task status." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("todos")
    .update({ status })
    .eq("id", todoId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(TODO_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapTaskDbError(error.message) : "This task could not be updated.",
    };
  }

  const updatedTodo = data as unknown as Todo;
  await syncTaskReminders(supabase, user.id, updatedTodo, {
    disableOnly: status === "done" || status === "cancelled",
    reenableIfOpen: status === "not_started" || status === "in_progress",
  });
  await syncLinkedGoals(supabase, user.id, { kind: "task", todoId });

  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, todo: updatedTodo };
}

export async function moveTaskToTodayAction(
  todoId: string,
): Promise<TodoActionResult> {
  if (!isValidUuid(todoId)) {
    return { ok: false, error: "This task could not be found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const today = getToday(profile?.timezone);

  const { data, error } = await supabase
    .from("todos")
    .update({ due_date: today })
    .eq("id", todoId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(TODO_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapTaskDbError(error.message) : "This task could not be moved.",
    };
  }

  const updatedTodo = data as unknown as Todo;
  await syncTaskReminders(supabase, user.id, updatedTodo, {
    timeZone: profile?.timezone ?? "UTC",
  });

  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, todo: updatedTodo };
}

export async function deleteTaskAction(
  todoId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(todoId)) {
    return { ok: false, error: "This task could not be found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  // Soft delete sets deleted_at so history is preserved and Undo can restore it.
  const { error } = await supabase
    .from("todos")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", todoId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapTaskDbError(error.message) };
  }

  await supabase
    .from("reminders")
    .update({ enabled: false })
    .eq("user_id", user.id)
    .eq("item_type", "todo")
    .eq("item_id", todoId)
    .is("deleted_at", null);

  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true };
}

export async function restoreTaskAction(
  todoId: string,
): Promise<TodoActionResult> {
  if (!isValidUuid(todoId)) {
    return { ok: false, error: "This task could not be found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("todos")
    .update({ deleted_at: null })
    .eq("id", todoId)
    .eq("user_id", user.id)
    .select(TODO_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapTaskDbError(error.message) : "Could not restore this task.",
    };
  }

  const restoredTodo = data as unknown as Todo;
  await syncTaskReminders(supabase, user.id, restoredTodo, {
    reenableIfOpen: restoredTodo.status === "not_started" || restoredTodo.status === "in_progress",
  });

  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, todo: restoredTodo };
}

/**
 * Partial safe update for timeline drag/drop, resizing, and unscheduling.
 * Never sets `completed_at` or `original_due_date` (Postgres triggers manage both).
 */
export async function scheduleTaskAction(
  todoId: string,
  patch: {
    due_date?: string;
    start_time?: string | null;
    duration_minutes?: number | null;
  },
): Promise<TodoActionResult> {
  if (!isValidUuid(todoId)) {
    return { ok: false, error: "This task could not be found." };
  }

  const updates: {
    due_date?: string;
    start_time?: string | null;
    duration_minutes?: number | null;
  } = {};

  if (patch.due_date !== undefined) {
    const trimmedDate = patch.due_date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      return { ok: false, error: "Choose a valid due date." };
    }
    updates.due_date = trimmedDate;
  }

  if (patch.start_time !== undefined) {
    if (patch.start_time === null || patch.start_time.trim() === "") {
      updates.start_time = null;
    } else {
      const m = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(
        patch.start_time.trim(),
      );
      if (!m) {
        return { ok: false, error: "Choose a valid start time (HH:MM)." };
      }
      updates.start_time = `${m[1]}:${m[2]}:00`;
    }
  }

  if (patch.duration_minutes !== undefined) {
    if (patch.duration_minutes === null) {
      updates.duration_minutes = null;
    } else {
      const mins = Math.round(patch.duration_minutes);
      if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
        return { ok: false, error: "Duration must be between 1 and 1440 minutes." };
      }
      updates.duration_minutes = mins;
    }
  }

  if (Object.keys(updates).length === 0) {
    return { ok: false, error: "Nothing to update." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("todos")
    .update(updates)
    .eq("id", todoId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(TODO_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapTaskDbError(error.message) : "Could not schedule this task.",
    };
  }

  const updatedTodo = data as unknown as Todo;
  await syncTaskReminders(supabase, user.id, updatedTodo);

  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/calendar");
  revalidatePath("/progress");
  return { ok: true, todo: updatedTodo };
}
