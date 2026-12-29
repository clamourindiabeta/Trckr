import { cache } from "react";
import { createClient } from "@/lib/data/supabase/server";
import { mapProfileDbError } from "@/lib/validations/onboarding";
import { PROFILE_SELECT_COLUMNS, type UserProfile } from "@/types/profile";

/**
 * Per-request memoized profile loader. Deduplicates auth + profile queries shared
 * between `(dashboard)/layout.tsx` and child page Server Components on navigation.
 */
export const getCurrentProfile = cache(async (): Promise<{
  userId: string | null;
  email: string | null;
  profile: UserProfile | null;
  error: string | null;
}> => {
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
});

/** Per-request memoized signed URL resolver for private `planner` bucket avatars. */
export const getSignedAvatarUrl = cache(
  async (avatarPath: string | null | undefined): Promise<string | null> => {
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
  },
);
