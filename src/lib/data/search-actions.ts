"use server";

import { createClient } from "@/lib/data/supabase/server";

export interface PlannerSearchHit {
  item_type: string;
  id: string;
  title: string;
  href: string;
}

const TYPE_TO_HREF: Readonly<Record<string, string>> = {
  todo: "/tasks",
  habit: "/habits",
  event: "/calendar",
  goal: "/goals",
  content: "/content",
  review: "/monthly-reset",
  resource: "/resources",
};

/**
 * Searches the authenticated user's planner records via Postgres `search_planner`.
 * Locked resource folders are naturally isolated by `/resources`.
 */
export async function quickSearchPlannerAction(
  query: string,
): Promise<PlannerSearchHit[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase.rpc("search_planner", {
    q: trimmed,
    p_limit: 8,
    p_offset: 0,
  });
  if (error || !data) return [];

  return (
    (data as unknown as Array<{ item_type: string; id: string; title: string }>) ?? []
  )
    .filter((row) => row && row.title)
    .map((row) => ({
      item_type: row.item_type,
      id: row.id,
      title: row.title,
      href: TYPE_TO_HREF[row.item_type] ?? "/dashboard",
    }));
}
