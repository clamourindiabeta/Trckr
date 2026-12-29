import { createClient } from "@/lib/data/supabase/server";
import { isValidUuid, mapHabitDbError } from "@/lib/validations/habit";
import { HABIT_SELECT_COLUMNS, type Habit } from "@/types/habit";

export async function listHabits(): Promise<{
  habits: Habit[];
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { habits: [], error: "Please sign in to view your habits." };
  }

  // Always exclude soft-deleted rows and scope explicitly to the authenticated user (defense-in-depth with RLS).
  const { data, error } = await supabase
    .from("habits")
    .select(HABIT_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    return { habits: [], error: mapHabitDbError(error.message) };
  }

  return {
    habits: (data as unknown as Habit[]) ?? [],
    error: null,
  };
}

export async function getHabitById(habitId: string): Promise<{
  habit: Habit | null;
  error: string | null;
}> {
  if (!isValidUuid(habitId)) {
    return { habit: null, error: null };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { habit: null, error: "Please sign in to edit this habit." };
  }

  const { data, error } = await supabase
    .from("habits")
    .select(HABIT_SELECT_COLUMNS)
    .eq("id", habitId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    return { habit: null, error: mapHabitDbError(error.message) };
  }

  return {
    habit: (data as unknown as Habit | null) ?? null,
    error: null,
  };
}
