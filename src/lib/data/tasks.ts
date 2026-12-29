import { cache } from "react";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import { isValidUuid } from "@/lib/validations/habit";
import { mapTaskDbError } from "@/lib/validations/task";
import type { CalendarDate } from "@/types/date";
import { TODO_SELECT_COLUMNS, type Todo } from "@/types/task";

/** Authoritative user-local today via Postgres `rpc('my_today')` (never `toISOString()`). */
export const getAuthoritativeToday = cache(async function getAuthoritativeToday(
  fallbackTimeZone?: string | null,
): Promise<CalendarDate> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_today");
  if (!error && typeof data === "string") {
    const parsed = parseCalendarDate(data);
    if (parsed) return parsed;
  }
  return getToday(fallbackTimeZone);
});

export async function listTodos(): Promise<{
  todos: Todo[];
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { todos: [], error: "Please sign in to view your tasks." };
  }

  const { data, error } = await supabase
    .from("todos")
    .select(TODO_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("due_date", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    return { todos: [], error: mapTaskDbError(error.message) };
  }

  return {
    todos: (data as unknown as Todo[]) ?? [],
    error: null,
  };
}

export async function getTodoById(todoId: string): Promise<{
  todo: Todo | null;
  error: string | null;
}> {
  if (!isValidUuid(todoId)) {
    return { todo: null, error: null };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { todo: null, error: "Please sign in to edit this task." };
  }

  const { data, error } = await supabase
    .from("todos")
    .select(TODO_SELECT_COLUMNS)
    .eq("id", todoId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    return { todo: null, error: mapTaskDbError(error.message) };
  }

  return {
    todo: (data as unknown as Todo | null) ?? null,
    error: null,
  };
}
