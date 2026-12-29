import {
  countPostedInMonth,
  generateContentRecommendations,
  sanitizeContentTopics,
  type ContentRecommendation,
  type ContentRecommendationContext,
} from "@/lib/content/recommendations";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, isValidCalendarDate } from "@/lib/dates";
import { mapContentDbError } from "@/lib/validations/content";
import {
  CONTENT_POST_SELECT_COLUMNS,
  type ContentPost,
} from "@/types/content";
import type { CalendarDate } from "@/types/date";
import type { UserProfile } from "@/types/profile";

export async function listContentPosts(): Promise<{
  posts: ContentPost[];
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { posts: [], error: "Please sign in to view your content planner." };
  }

  // Always exclude soft-deleted rows and scope explicitly to the authenticated user.
  const { data, error } = await supabase
    .from("content_posts")
    .select(CONTENT_POST_SELECT_COLUMNS)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("publish_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (error) {
    return { posts: [], error: mapContentDbError(error.message) };
  }

  return {
    posts: (data as unknown as ContentPost[]) ?? [],
    error: null,
  };
}

export interface ContentCalendarData {
  today: CalendarDate;
  posts: ContentPost[];
  postedThisMonth: number;
  topics: string[];
  recommendationContext: ContentRecommendationContext;
  initialRecommendations: ContentRecommendation[];
  error: string | null;
}

export async function getContentCalendarData(
  userId: string,
  profile: UserProfile,
): Promise<ContentCalendarData> {
  const supabase = await createClient();

  const [rpcTodayRes, postsRes, habitsRes, goalsRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("content_posts")
      .select(CONTENT_POST_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("publish_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("habits")
      .select("name")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(12),
    supabase
      .from("goals")
      .select("title")
      .eq("user_id", userId)
      .eq("status", "active")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const rawToday =
    typeof rpcTodayRes.data === "string" ? rpcTodayRes.data : "";
  const today = isValidCalendarDate(rawToday)
    ? (rawToday as CalendarDate)
    : getToday(profile.timezone || "UTC");

  const posts = (postsRes.data as unknown as ContentPost[]) ?? [];
  const habits = ((habitsRes.data as unknown as Array<{ name: string }>) ?? [])
    .map((h) => h.name)
    .filter(Boolean);
  const goals = ((goalsRes.data as unknown as Array<{ title: string }>) ?? [])
    .map((g) => g.title)
    .filter(Boolean);

  const customColours =
    profile.custom_colours &&
    typeof profile.custom_colours === "object" &&
    !Array.isArray(profile.custom_colours)
      ? (profile.custom_colours as Record<string, unknown>)
      : {};
  const topics = sanitizeContentTopics(customColours.content_topics);

  const recommendationContext: ContentRecommendationContext = {
    today,
    habits,
    goals,
    wordOfYear: profile.word_of_year,
    annualTheme: profile.annual_theme,
    topics,
    recentTitles: posts.slice(0, 12).map((p) => p.title),
  };

  return {
    today,
    posts,
    postedThisMonth: countPostedInMonth(posts, today),
    topics,
    recommendationContext,
    initialRecommendations: generateContentRecommendations(
      recommendationContext,
      0,
    ),
    error: postsRes.error ? mapContentDbError(postsRes.error.message) : null,
  };
}
