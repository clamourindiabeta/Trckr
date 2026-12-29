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

/** Resolves a short-lived signed URL for a private `planner` bucket avatar path. */
export async function getSignedAvatarUrl(
  avatarPath: string | null | undefined,
): Promise<string | null> {
  if (!avatarPath || typeof avatarPath !== "string") return null;
  const trimmed = avatarPath.trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from("planner")
    .createSignedUrl(trimmed, 60 * 60);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}
