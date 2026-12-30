// Server-only grounded context retriever for Aura (/ai).
// Pulls real-time, user-scoped Supabase data and scores relevance by keyword/intent
// so replies stay strictly grounded without requiring pgvector to be enabled first.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, getToday, parseCalendarDate } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";

export type RagSourceType =
  | "Task"
  | "Habit"
  | "Expense"
  | "Income"
  | "Goal"
  | "Resource"
  | "Folder"
  | "Knowledge"
  | "Web";

export interface RagSource {
  id: string;
  type: RagSourceType;
  title: string;
  href: string;
  domain?: string;
}

export interface RagContextBlock {
  source: RagSource;
  text: string;
  score: number;
}

export interface RetrievedRagContext {
  today: string;
  currency: string;
  blocks: RagContextBlock[];
  promptContext: string;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "what", "from", "have", "your",
  "about", "into", "are", "was", "were", "can", "will", "just", "how", "why",
  "show", "give", "tell", "check", "list", "all", "any", "did", "does", "has",
  "been", "today", "week", "month", "please", "want", "need", "there", "their",
  "them", "which", "would", "could", "should", "summarize", "review",
]);

export function tokenizeQuery(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9\s&_-]/g, " ")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t)),
    ),
  );
}

/**
 * Lightweight intent check deciding whether a chat message needs live Supabase RAG.
 * Skips DB lookups completely for greetings, math, brainstorming, general planning,
 * coding, or advice so responses begin streaming immediately.
 */
export function needsWorkspaceRag(query: string): boolean {
  const q = query.toLowerCase().trim();
  if (!q) return false;

  // General how-to / advice / brainstorming questions skip DB lookups for instant streaming
  if (
    /^(how (can|do|should|to)|tips (for|to)|ways to|advice (on|for)|help me brainstorm|plan my (birthday|day|trip|weekend|vacation)|give me ideas)\b/.test(
      q,
    ) &&
    !/\b(today|this week|this month|last week|yesterday|due|overdue|folder|playbook|saved|uploaded)\b/.test(
      q,
    )
  ) {
    return false;
  }

  // Explicit personal-workspace possession cues
  if (
    /\b(my|mine)\s+(tasks?|todos?|to-dos?|habits?|streaks?|schedule|calendar|spending|spend|expenses?|income|money|budget|balance|finances?|savings?|jars?|goals?|milestones?|resources?|folders?|files?|documents?|docs?|notes?|workouts?|meals?|calories?|water|steps|health|content|posts?)\b/.test(
      q,
    )
  ) {
    return true;
  }

  // Personal lookup verbs/phrases referencing user's saved records
  if (
    /\b(what did i spend|how much did i spend|what's in my|what is in my|in my .* folder|pending tasks?|overdue tasks?|tasks? for today|today'?s tasks?|today'?s schedule|today'?s habits?|habit streaks?|saved files?|uploaded files?|my account|my data|my workspace|playbook|startup\s*&\s*venture)\b/.test(
      q,
    )
  ) {
    return true;
  }

  // General "review / summarize / analyze / search / check" + workspace nouns
  if (
    /\b(check|show|list|summarize|review|search|analyze|find|open|read)\b/.test(q) &&
    /\b(tasks?|todos?|habits?|streaks?|schedule|spending|expenses?|income|budget|balance|finances?|goals?|resources?|folders?|files?|playbook)\b/.test(
      q,
    )
  ) {
    return true;
  }

  return false;
}

export function scoreTextRelevance(
  queryTokens: string[],
  haystack: string,
  baseBoost = 0,
): number {
  const lower = haystack.toLowerCase();
  let score = baseBoost;
  for (const token of queryTokens) {
    if (lower.includes(token)) {
      score += token.length >= 4 ? 4 : 2;
    }
  }
  return score;
}

function detectIntentBoosts(query: string) {
  const q = query.toLowerCase();
  return {
    tasks: /task|todo|pending|due|overdue|deadline|work|submit|call|finish/.test(q),
    habits: /habit|streak|routine|daily|tick|consisten/.test(q),
    finances: /spend|spent|expense|income|money|budget|cost|paid|rupee|inr|upi|balance|finance|saving|jar/.test(q),
    resources: /resource|folder|file|doc|pdf|playbook|note|startup|venture|upload|saved/.test(q),
    goals: /goal|milestone|target|progress|aim|objective/.test(q),
  };
}

function computeStreakFromDates(dates: Set<string>, today: CalendarDate): number {
  let streak = 0;
  let cursor: CalendarDate | null = dates.has(today) ? today : addDays(today, -1);
  while (cursor && dates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** Pure selector that ranks and trims context blocks cleanly within a tight token budget. */
export function selectTopContextBlocks(
  blocks: RagContextBlock[],
  maxBlocks = 28,
): RagContextBlock[] {
  return [...blocks]
    .sort((a, b) => b.score - a.score)
    .slice(0, maxBlocks);
}

export async function retrieveTrckrContext(
  supabase: SupabaseClient,
  userId: string,
  query: string,
): Promise<RetrievedRagContext> {
  const [todayRes, profileRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("profiles")
      .select("timezone,currency,display_name,word_of_year")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const timeZone = profileRes.data?.timezone || "UTC";
  const currency = profileRes.data?.currency?.trim().toUpperCase() || "INR";
  const today =
    !todayRes.error && typeof todayRes.data === "string"
      ? (parseCalendarDate(todayRes.data) ?? getToday(timeZone))
      : getToday(timeZone);
  const thirtyDaysAgo = addDays(today, -30) ?? today;

  const queryTokens = tokenizeQuery(query);
  const intent = detectIntentBoosts(query);

  const [
    todosRes,
    habitsRes,
    habitLogsRes,
    moneyRes,
    foldersRes,
    filesRes,
    goalsRes,
  ] = await Promise.all([
    supabase
      .from("todos")
      .select("id,title,status,due_date,start_time,priority,notes")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .neq("status", "cancelled")
      .order("due_date", { ascending: true })
      .limit(15),
    supabase
      .from("habits")
      .select("id,name,category,schedule_type")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .eq("status", "active")
      .limit(15),
    supabase
      .from("habit_logs")
      .select("habit_id,local_date")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", thirtyDaysAgo)
      .lte("local_date", today)
      .limit(200),
    supabase
      .from("money_transactions")
      .select("id,local_date,amount,currency,type,category,note")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", thirtyDaysAgo)
      .lte("local_date", today)
      .order("local_date", { ascending: false })
      .limit(15),
    supabase
      .from("resource_folders")
      .select("id,name")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .limit(15),
    supabase
      .from("resource_files")
      .select("id,folder_id,name,extension,size_bytes,description,tags")
      .eq("user_id", userId)
      .eq("status", "ready")
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(15),
    supabase
      .from("goals")
      .select("id,title,category,current_value,target_value,unit,target_date")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .eq("status", "active")
      .limit(12),
  ]);

  const rawBlocks: RagContextBlock[] = [];
  let srcCounter = 1;
  const nextId = () => `SRC-${srcCounter++}`;

  // 1. Tasks
  const todos = todosRes.data ?? [];
  for (const t of todos) {
    const overdueTag =
      t.status !== "done" && t.due_date && t.due_date < today ? " (OVERDUE)" : "";
    const text = `Task "${t.title}" | Status: ${t.status}${overdueTag} | Priority: ${t.priority} | Due: ${t.due_date || "no date"}${t.start_time ? ` at ${String(t.start_time).slice(0, 5)}` : ""}${t.notes ? ` | Notes: ${String(t.notes).slice(0, 140)}` : ""}`;
    rawBlocks.push({
      source: {
        id: nextId(),
        type: "Task",
        title: t.title,
        href: "/tasks",
      },
      text,
      score: scoreTextRelevance(
        queryTokens,
        text,
        intent.tasks ? 8 : t.status !== "done" ? 2.5 : 0.5,
      ),
    });
  }

  // 2. Habits + real streak counts
  const logsByHabit = new Map<string, Set<string>>();
  for (const log of habitLogsRes.data ?? []) {
    const set = logsByHabit.get(log.habit_id) ?? new Set<string>();
    set.add(log.local_date);
    logsByHabit.set(log.habit_id, set);
  }
  for (const h of habitsRes.data ?? []) {
    const dates = logsByHabit.get(h.id) ?? new Set<string>();
    const streak = computeStreakFromDates(dates, today);
    const doneToday = dates.has(today);
    const text = `Habit "${h.name}" | Current streak: ${streak} days | Completed today: ${doneToday ? "yes" : "no"} | Logged in last 30 days: ${dates.size} days | Schedule: ${h.schedule_type}${h.category ? ` | Category: ${h.category}` : ""}`;
    rawBlocks.push({
      source: {
        id: nextId(),
        type: "Habit",
        title: h.name,
        href: "/habits",
      },
      text,
      score: scoreTextRelevance(queryTokens, text, intent.habits ? 8 : 2),
    });
  }

  // 3. Recent Finances (last 30 days)
  const txRows = moneyRes.data ?? [];
  for (const tx of txRows) {
    const txCurrency = (tx.currency || currency).trim().toUpperCase();
    const text = `${tx.type === "income" ? "Income" : "Expense"}: ${txCurrency} ${Number(tx.amount).toFixed(2)} on ${tx.local_date} | Category: ${tx.category || "Other"} | Note: ${tx.note || "none"}`;
    const shortTitle = tx.note?.trim()
      ? `${tx.note.trim().slice(0, 28)} (${txCurrency} ${Number(tx.amount).toFixed(0)})`
      : `${tx.category || "Transaction"} (${txCurrency} ${Number(tx.amount).toFixed(0)})`;
    rawBlocks.push({
      source: {
        id: nextId(),
        type: tx.type === "income" ? "Income" : "Expense",
        title: shortTitle,
        href: "/finances",
      },
      text,
      score: scoreTextRelevance(queryTokens, text, intent.finances ? 8 : 1),
    });
  }

  // 4. Resources & Folders (only ready & non-deleted)
  const folderNameById = new Map<string, string>();
  for (const f of foldersRes.data ?? []) {
    folderNameById.set(f.id, f.name);
    const folderMatches = queryTokens.some((tok) => f.name.toLowerCase().includes(tok));
    rawBlocks.push({
      source: {
        id: nextId(),
        type: "Folder",
        title: f.name,
        href: "/resources",
      },
      text: `Resource Folder "${f.name}"`,
      score: scoreTextRelevance(
        queryTokens,
        f.name,
        intent.resources ? (folderMatches ? 12 : 4) : folderMatches ? 8 : 0.4,
      ),
    });
  }

  for (const file of filesRes.data ?? []) {
    const folderName = file.folder_id ? folderNameById.get(file.folder_id) ?? "Unfiled" : "Root";
    const sizeKb = Math.max(1, Math.round(Number(file.size_bytes || 0) / 1024));
    const tags = Array.isArray(file.tags) && file.tags.length > 0 ? file.tags.join(", ") : "none";
    const text = `Resource File "${file.name}" | Folder: "${folderName}" | Type: ${file.extension} | Size: ${sizeKb} KB | Tags: ${tags}${file.description ? ` | Description/Notes: ${String(file.description).slice(0, 350)}` : ""}`;
    rawBlocks.push({
      source: {
        id: nextId(),
        type: "Resource",
        title: file.name,
        href: "/resources",
      },
      text,
      score: scoreTextRelevance(
        queryTokens,
        `${text} ${folderName}`,
        intent.resources ? 8 : 1,
      ),
    });
  }

  // 5. Active Goals
  for (const g of goalsRes.data ?? []) {
    const pct = g.target_value > 0 ? Math.round((Number(g.current_value) / Number(g.target_value)) * 100) : 0;
    const text = `Goal "${g.title}" | Progress: ${g.current_value}/${g.target_value} ${g.unit || ""} (${pct}%) | Target date: ${g.target_date || "none"}${g.category ? ` | Category: ${g.category}` : ""}`;
    rawBlocks.push({
      source: {
        id: nextId(),
        type: "Goal",
        title: g.title,
        href: "/goals",
      },
      text,
      score: scoreTextRelevance(queryTokens, text, intent.goals ? 8 : 1),
    });
  }

  // 6. Optional pgvector / long-form knowledge chunks table (safe no-op if not migrated yet)
  try {
    const { data: chunks, error: chunkErr } = await supabase
      .from("ai_knowledge_chunks")
      .select("id,title,content,href")
      .eq("user_id", userId)
      .limit(20);
    if (!chunkErr && Array.isArray(chunks)) {
      for (const ch of chunks) {
        const text = `Knowledge "${ch.title}": ${String(ch.content).slice(0, 600)}`;
        rawBlocks.push({
          source: {
            id: nextId(),
            type: "Knowledge",
            title: ch.title,
            href: ch.href || "/resources",
          },
          text,
          score: scoreTextRelevance(queryTokens, text, 3),
        });
      }
    }
  } catch {
    // Table is optional until docs/ai-knowledge-chunks-migration.sql is executed.
  }

  const selected = selectTopContextBlocks(rawBlocks, 15);

  const promptContext =
    selected.length > 0
      ? selected.map((b) => `[${b.source.id}] (${b.source.type}) ${b.text}`).join("\n")
      : "(No matching records found in this user's Aura account yet.)";

  return {
    today,
    currency,
    blocks: selected,
    promptContext,
  };
}

/** Runs `retrieveTrckrContext` with a strict upper timeout so slow DB calls never freeze chat. */
export async function retrieveTrckrContextWithTimeout(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  timeoutMs = 1500,
): Promise<RetrievedRagContext> {
  const fallbackToday = getToday("UTC");
  const fallback: RetrievedRagContext = {
    today: fallbackToday,
    currency: "INR",
    blocks: [],
    promptContext: "(Workspace lookup timed out — no records retrieved for this turn.)",
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      retrieveTrckrContext(supabase, userId, query),
      new Promise<RetrievedRagContext>((resolve) => {
        timer = setTimeout(() => {
          console.warn(`[ai/rag] context lookup timed out after ${timeoutMs}ms`);
          resolve(fallback);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
