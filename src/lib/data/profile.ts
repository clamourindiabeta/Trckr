import { createClient } from "@/lib/data/supabase/server";
import { mapProfileDbError } from "@/lib/validations/onboarding";
import { PROFILE_SELECT_COLUMNS, type UserProfile } from "@/types/profile";

export async function getCurrentProfile(): Promise<{
  userId: string | null;
  email: string | null;
  profile: UserProfile | null;
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { userId: null, email: null, profile: null, error: null };
  }

  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return {
      userId: user.id,
      email: user.email ?? null,
      profile: null,
      error: mapProfileDbError(error.message),
    };
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    profile: (data as UserProfile | null) ?? null,
    error: null,
  };
}
