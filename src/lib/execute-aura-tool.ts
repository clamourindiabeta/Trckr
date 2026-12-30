import { revalidatePath } from "next/cache";
import type { AgentActionModule, ExecutedActionChip } from "@/lib/ai/agent-tools";
import { resolveAuraPageRoute } from "@/lib/aura-workspace-tools";
import type { createClient } from "@/lib/data/supabase/server";
import { addDays, getToday, isValidCalendarDate, resolveSafeTimeZone } from "@/lib/dates";
import { parseMealNotesPayload } from "@/lib/health/health-smart";
import { isValidUuid } from "@/lib/validations/habit";

export type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export interface AuraToolContext {
  supabase: ServerSupabaseClient;
  userId: string;
  timeZone?: string;
  currency?: string;
}

export interface AuraToolResult {
  ok: boolean;
  action: string;
  item?: Record<string, unknown>;
  items?: Array<Record<string, unknown>>;
  matches?: Array<{ id: string; label: string }>;
  needsClarification?: boolean;
  message: string;
  error?: string;
  toast?: string;
  chip?: ExecutedActionChip;
  touchedPaths?: string[];
  mutated?: boolean;
}

const MATCH_STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "my",
  "this",
  "that",
  "for",
  "to",
  "of",
  "in",
  "on",
  "at",
  "task",
  "todo",
  "habit",
  "goal",
  "expense",
  "income",
  "transaction",
  "entry",
  "meal",
  "food",
  "event",
  "calendar",
  "please",
  "item",
]);

function normalizePriority(raw?: unknown): "critical" | "high" | "normal" | "low" {
  const v = typeof raw === "string" ? raw.toLowerCase() : "";
  if (v === "critical" || v === "urgent") return "critical";
  if (v === "high") return "high";
  if (v === "low") return "low";
  return "normal";
}

function parseHhMm(raw: unknown): { hh: number; mm: number } | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return { hh, mm };
}

function toIsoOnDate(dateStr: string, hh: number, mm: number): string {
  return `${dateStr}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`;
}

function formatCurrencySymbol(currency: string): string {
  const code = currency.toUpperCase();
  if (code === "INR") return "₹";
  if (code === "USD") return "$";
  if (code === "EUR") return "€";
  if (code === "GBP") return "£";
  return `${code} `;
}

function tokenizeQuery(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !MATCH_STOP_WORDS.has(tok));
}

function safeRevalidate(paths: ReadonlyArray<string>): void {
  for (const path of paths) {
    try {
      revalidatePath(path);
    } catch {
      // Safe outside Next.js request context (e.g. unit tests).
    }
  }
}

function makeChipId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export type MatchResult<T> =
  | { status: "matched"; item: T }
  | { status: "not_found"; query: string }
  | { status: "ambiguous"; query: string; candidates: Array<{ item: T; label: string }> };

/**
 * Case-insensitive record lookup by exact ID or fuzzy title/name match.
 * Returns structured ambiguity when multiple records tie on the best match score.
 */
export function matchWorkspaceRecord<T extends { id: string }>(
  records: ReadonlyArray<T>,
  idArg: unknown,
  matchArg: unknown,
  getLabel: (row: T) => string,
  opts?: { allowNonUuidId?: boolean },
): MatchResult<T> {
  const rawId = typeof idArg === "string" ? idArg.trim() : "";
  if (rawId && (opts?.allowNonUuidId || isValidUuid(rawId))) {
    const exactById = records.find((r) => r.id === rawId);
    if (exactById) return { status: "matched", item: exactById };
  }

  const rawQuery = (typeof matchArg === "string" ? matchArg : rawId).trim();
  if (!rawQuery) {
    return { status: "not_found", query: "" };
  }

  const qLower = rawQuery.toLowerCase();

  // 1. Exact case-insensitive label match.
  const exactMatches = records.filter((r) => getLabel(r).trim().toLowerCase() === qLower);
  if (exactMatches.length === 1) return { status: "matched", item: exactMatches[0]! };
  if (exactMatches.length > 1) {
    return {
      status: "ambiguous",
      query: rawQuery,
      candidates: exactMatches.slice(0, 5).map((item) => ({ item, label: getLabel(item) })),
    };
  }

  // 2. Direct substring match.
  const subMatches = records.filter((r) => {
    const lbl = getLabel(r).trim().toLowerCase();
    return lbl.includes(qLower) || (lbl.length >= 3 && qLower.includes(lbl));
  });
  if (subMatches.length === 1) return { status: "matched", item: subMatches[0]! };
  if (subMatches.length > 1) {
    // Prefer labels starting with query if unique.
    const starts = subMatches.filter((r) =>
      getLabel(r).trim().toLowerCase().startsWith(qLower),
    );
    if (starts.length === 1) return { status: "matched", item: starts[0]! };
    return {
      status: "ambiguous",
      query: rawQuery,
      candidates: subMatches.slice(0, 5).map((item) => ({ item, label: getLabel(item) })),
    };
  }

  // 3. Token overlap scoring (handles e.g. "the CS50 task" -> "Finish CS50 problem set").
  const qTokens = tokenizeQuery(rawQuery);
  if (qTokens.length === 0) {
    return { status: "not_found", query: rawQuery };
  }

  let bestScore = 0;
  let scored: Array<{ item: T; label: string; score: number }> = [];
  for (const r of records) {
    const label = getLabel(r);
    const lblLower = label.toLowerCase();
    const lblTokens = new Set(tokenizeQuery(label));
    let hits = 0;
    for (const tok of qTokens) {
      if (lblTokens.has(tok) || lblLower.includes(tok)) {
        hits += 1;
      }
    }
    if (hits > 0) {
      const score = hits / qTokens.length;
      if (score > bestScore) {
        bestScore = score;
        scored = [{ item: r, label, score }];
      } else if (score === bestScore) {
        scored.push({ item: r, label, score });
      }
    }
  }

  if (scored.length === 1 && bestScore >= 0.5) {
    return { status: "matched", item: scored[0]!.item };
  }
  if (scored.length > 1 && bestScore >= 0.5) {
    return {
      status: "ambiguous",
      query: rawQuery,
      candidates: scored.slice(0, 5).map(({ item, label }) => ({ item, label })),
    };
  }

  return { status: "not_found", query: rawQuery };
}

function buildMatchErrorResult<T>(
  entityName: string,
  pluralName: string,
  match: Exclude<MatchResult<T>, { status: "matched" }>,
): AuraToolResult {
  if (match.status === "ambiguous") {
    const names = match.candidates.map((c) => `'${c.label}'`).join(", ");
    return {
      ok: false,
      action: "ambiguous_match",
      needsClarification: true,
      matches: match.candidates.map((c) => ({
        id: (c.item as { id?: string }).id ?? "",
        label: c.label,
      })),
      message: `I found multiple matching ${pluralName}: ${names}. Which one did you mean?`,
    };
  }
  return {
    ok: false,
    action: "not_found",
    message: match.query
      ? `I couldn't find any ${entityName} matching '${match.query}'.`
      : `Please tell me which ${entityName} you'd like me to update or delete.`,
  };
}

function canonicalizeToolName(rawName: string): string {
  const name = rawName.trim();
  if (name === "create_task") return "add_task";
  if (name === "create_habit") return "add_habit";
  if (name === "log_expense_or_income") return "add_finance_entry";
  return name;
}

async function resolveProfileDefaults(ctx: AuraToolContext): Promise<{
  timeZone: string;
  currency: string;
  today: ReturnType<typeof getToday>;
}> {
  if (ctx.timeZone && ctx.currency) {
    const tz = resolveSafeTimeZone(ctx.timeZone);
    return {
      timeZone: tz,
      currency: ctx.currency.toUpperCase(),
      today: getToday(tz),
    };
  }
  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("timezone,currency")
    .eq("user_id", ctx.userId)
    .maybeSingle();

  const tz = resolveSafeTimeZone(ctx.timeZone || profile?.timezone || "Asia/Kolkata");
  const currency = (ctx.currency || profile?.currency || "INR").toUpperCase();
  return { timeZone: tz, currency, today: getToday(tz) };
}

export async function executeAuraTool(
  rawName: string,
  rawArgs: Record<string, unknown> | undefined,
  ctx: AuraToolContext,
): Promise<AuraToolResult> {
  const name = canonicalizeToolName(rawName);
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  const { supabase, userId } = ctx;
  const { timeZone, currency, today } = await resolveProfileDefaults(ctx);
  const nowIso = new Date().toISOString();

  try {
    switch (name) {
      // ── Navigation ───────────────────────────────────────────────────────
      case "navigate_to_page": {
        const rawTarget =
          typeof args.page === "string"
            ? args.page
            : typeof args.path === "string"
              ? args.path
              : "";
        const resolved = resolveAuraPageRoute(rawTarget);
        const navModule: AgentActionModule =
          resolved.page === "tasks" ||
          resolved.page === "habits" ||
          resolved.page === "finances" ||
          resolved.page === "calendar" ||
          resolved.page === "goals" ||
          resolved.page === "health"
            ? resolved.page
            : "resources";
        return {
          ok: true,
          action: "navigate_to_page",
          mutated: false,
          item: { page: resolved.page, route: resolved.route, label: resolved.label },
          message: `Opened ${resolved.label} (${resolved.route}).`,
          toast: `Opened ${resolved.label}`,
          chip: {
            id: makeChipId("nav"),
            label: `Opened ${resolved.label}`,
            module: navModule,
            href: resolved.route,
          },
        };
      }

      // ── Tasks ────────────────────────────────────────────────────────────
      case "list_tasks": {
        const statusFilter =
          args.status === "pending" || args.status === "completed" ? args.status : "all";
        let query = supabase
          .from("todos")
          .select("id,title,status,due_date,priority,notes")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("due_date", { ascending: true })
          .order("created_at", { ascending: false })
          .limit(30);

        if (statusFilter === "pending") query = query.neq("status", "done");
        if (statusFilter === "completed") query = query.eq("status", "done");

        const { data, error } = await query;
        if (error) return { ok: false, action: "list_tasks_error", error: error.message, message: error.message };
        const items = (data ?? []).map((t) => ({
          id: t.id,
          title: t.title,
          completed: t.status === "done",
          status: t.status,
          dueDate: t.due_date,
          priority: t.priority,
          ...(t.notes ? { notes: t.notes } : {}),
        }));
        return {
          ok: true,
          action: "listed_tasks",
          items,
          message:
            items.length === 0
              ? `You have no ${statusFilter === "all" ? "" : `${statusFilter} `}tasks right now.`
              : `Found ${items.length} ${statusFilter === "all" ? "" : `${statusFilter} `}task${items.length === 1 ? "" : "s"}.`,
        };
      }

      case "add_task": {
        const title = typeof args.title === "string" ? args.title.trim().slice(0, 140) : "";
        if (!title) {
          return { ok: false, action: "invalid_args", message: "Task title is required." };
        }
        const dueDate =
          typeof args.dueDate === "string" && isValidCalendarDate(args.dueDate)
            ? args.dueDate
            : today;
        const parsedStart = parseHhMm(args.startTime);
        const startTimePg = parsedStart
          ? `${String(parsedStart.hh).padStart(2, "0")}:${String(parsedStart.mm).padStart(2, "0")}:00`
          : null;
        const durationMinutes =
          typeof args.durationMinutes === "number" &&
          Number.isFinite(args.durationMinutes) &&
          args.durationMinutes > 0
            ? Math.min(1440, Math.round(args.durationMinutes))
            : null;
        const priority = normalizePriority(args.priority);
        const notes =
          typeof args.notes === "string" ? args.notes.trim().slice(0, 500) || null : null;

        const { data, error } = await supabase
          .from("todos")
          .insert({
            user_id: userId,
            title,
            due_date: dueDate,
            start_time: startTimePg,
            duration_minutes: durationMinutes,
            priority,
            notes,
            status: "not_started",
          })
          .select("id,title,due_date,start_time,duration_minutes,priority,status")
          .single();

        if (error || !data) {
          console.error("[executeAuraTool]", name, error);
          const errMsg = error?.message || "Could not add task.";
          return {
            ok: false,
            action: "add_task_error",
            error: errMsg,
            message:
              process.env.NODE_ENV !== "production"
                ? `Could not add task: ${errMsg}`
                : "Could not add task right now.",
          };
        }
        const touchedPaths = ["/tasks", "/dashboard", "/calendar", "/progress"];
        safeRevalidate(touchedPaths);
        const timeSuffix = startTimePg
          ? ` at ${startTimePg.slice(0, 5)}${durationMinutes ? ` (${durationMinutes} min)` : ""}`
          : "";
        const msg = `Added task '${data.title}' due ${data.due_date}${timeSuffix}.`;
        return {
          ok: true,
          action: "added_task",
          mutated: true,
          item: {
            id: data.id,
            title: data.title,
            dueDate: data.due_date,
            ...(data.start_time ? { startTime: data.start_time.slice(0, 5) } : {}),
            ...(data.duration_minutes ? { durationMinutes: data.duration_minutes } : {}),
            priority: data.priority,
          },
          message: msg,
          toast: `Added task: ${data.title}`,
          touchedPaths,
          chip: {
            id: makeChipId("task-add"),
            label: `Added task "${data.title}"`,
            module: "tasks",
            href: "/tasks",
          },
        };
      }

      case "toggle_task": {
        const completed = typeof args.completed === "boolean" ? args.completed : true;
        const { data: rows, error: listErr } = await supabase
          .from("todos")
          .select("id,title,status,due_date")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(60);

        if (listErr) return { ok: false, action: "toggle_task_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.titleMatch, (r) => r.title);
        if (match.status !== "matched") {
          return buildMatchErrorResult("task", "tasks", match);
        }

        const { data, error } = await supabase
          .from("todos")
          .update({
            status: completed ? "done" : "not_started",
            completed_at: completed ? nowIso : null,
          })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null)
          .select("id,title,status")
          .single();

        if (error || !data) {
          console.error("[executeAuraTool] toggle_task error:", error);
          return { ok: false, action: "toggle_task_error", error: error?.message, message: error?.message || "Could not update task." };
        }
        const touchedPaths = ["/tasks", "/dashboard", "/calendar"];
        safeRevalidate(touchedPaths);
        const msg = completed
          ? `Marked task '${data.title}' as completed.`
          : `Reopened task '${data.title}'.`;
        return {
          ok: true,
          action: completed ? "completed_task" : "reopened_task",
          mutated: true,
          item: { id: data.id, title: data.title, completed },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("task-toggle"),
            label: completed ? `Completed "${data.title}"` : `Reopened "${data.title}"`,
            module: "tasks",
            href: "/tasks",
            celebrate: completed,
          },
        };
      }

      case "delete_task": {
        const { data: rows, error: listErr } = await supabase
          .from("todos")
          .select("id,title")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(60);

        if (listErr) return { ok: false, action: "delete_task_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.titleMatch, (r) => r.title);
        if (match.status !== "matched") {
          return buildMatchErrorResult("task", "tasks", match);
        }

        const { error } = await supabase
          .from("todos")
          .update({ deleted_at: nowIso })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null);

        if (error) {
          console.error("[executeAuraTool]", name, error);
          return { ok: false, action: "delete_task_error", error: error.message, message: error.message };
        }
        const touchedPaths = ["/tasks", "/dashboard", "/calendar"];
        safeRevalidate(touchedPaths);
        const msg = `Deleted task '${match.item.title}'.`;
        return {
          ok: true,
          action: "deleted_task",
          mutated: true,
          item: { id: match.item.id, title: match.item.title },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("task-del"),
            label: `Deleted task "${match.item.title}"`,
            module: "tasks",
            href: "/tasks",
          },
        };
      }

      // ── Habits ───────────────────────────────────────────────────────────
      case "list_habits": {
        const [habitsRes, logsRes] = await Promise.all([
          supabase
            .from("habits")
            .select("id,name,category,schedule_type,target_count")
            .eq("user_id", userId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(40),
          supabase
            .from("habit_logs")
            .select("habit_id,done")
            .eq("user_id", userId)
            .eq("local_date", today)
            .is("deleted_at", null),
        ]);
        if (habitsRes.error) {
          return { ok: false, action: "list_habits_error", error: habitsRes.error.message, message: habitsRes.error.message };
        }
        const doneSet = new Set(
          (logsRes.data ?? []).filter((l) => l.done).map((l) => l.habit_id),
        );
        const items = (habitsRes.data ?? []).map((h) => ({
          id: h.id,
          name: h.name,
          category: h.category,
          frequency: h.schedule_type,
          targetPerDay: h.target_count,
          doneToday: doneSet.has(h.id),
        }));
        return {
          ok: true,
          action: "listed_habits",
          items,
          message:
            items.length === 0
              ? "You don't have any habits yet."
              : `Found ${items.length} habit${items.length === 1 ? "" : "s"}.`,
        };
      }

      case "add_habit": {
        const habitName = typeof args.name === "string" ? args.name.trim().slice(0, 80) : "";
        if (!habitName) {
          return { ok: false, action: "invalid_args", message: "Habit name is required." };
        }
        const freqRaw = typeof args.frequency === "string" ? args.frequency.toLowerCase() : "daily";
        const isWeekly = freqRaw.includes("week");
        const scheduleType: "daily" | "interval" = isWeekly ? "interval" : "daily";
        const intervalDays = isWeekly ? 7 : null;
        const rawTarget = args.targetPerDay ?? args.target;
        const target =
          typeof rawTarget === "number" && Number.isFinite(rawTarget) && rawTarget > 0
            ? Math.max(1, Math.min(20, Math.round(rawTarget)))
            : 1;
        const category =
          typeof args.category === "string" && args.category.trim()
            ? args.category.trim().slice(0, 40)
            : "Wellness";

        const { data, error } = await supabase
          .from("habits")
          .insert({
            user_id: userId,
            name: habitName,
            category,
            start_date: today,
            schedule_type: scheduleType,
            weekdays: [],
            interval_days: intervalDays,
            priority: "normal",
            target_count: target,
          })
          .select("id,name,category,schedule_type,target_count")
          .single();

        if (error || !data) {
          console.error("[executeAuraTool] add_habit error:", error);
          return { ok: false, action: "add_habit_error", error: error?.message, message: error?.message || "Could not create habit." };
        }
        const touchedPaths = ["/habits", "/dashboard"];
        safeRevalidate(touchedPaths);
        const freqLabel = isWeekly ? "weekly" : "daily";
        const msg = `Added ${freqLabel} habit '${data.name}'.`;
        return {
          ok: true,
          action: "added_habit",
          mutated: true,
          item: {
            id: data.id,
            name: data.name,
            category: data.category,
            frequency: data.schedule_type,
            targetPerDay: data.target_count,
          },
          message: msg,
          toast: `Created habit: ${data.name}`,
          touchedPaths,
          chip: {
            id: makeChipId("habit-add"),
            label: `Added habit "${data.name}"`,
            module: "habits",
            href: "/habits",
          },
        };
      }

      case "log_habit": {
        const localDate =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : today;
        const { data: rows, error: listErr } = await supabase
          .from("habits")
          .select("id,name")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .limit(60);

        if (listErr) return { ok: false, action: "log_habit_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.nameMatch, (r) => r.name);
        if (match.status !== "matched") {
          return buildMatchErrorResult("habit", "habits", match);
        }

        const { error } = await supabase.from("habit_logs").upsert(
          {
            user_id: userId,
            habit_id: match.item.id,
            local_date: localDate,
            done: true,
            deleted_at: null,
          },
          { onConflict: "habit_id,local_date" },
        );
        if (error) return { ok: false, action: "log_habit_error", error: error.message, message: error.message };
        const touchedPaths = ["/habits", "/dashboard", "/progress"];
        safeRevalidate(touchedPaths);
        const msg = `Logged habit '${match.item.name}' for ${localDate}.`;
        return {
          ok: true,
          action: "logged_habit",
          mutated: true,
          item: { id: match.item.id, name: match.item.name, date: localDate },
          message: msg,
          toast: `Checked off "${match.item.name}"`,
          touchedPaths,
          chip: {
            id: makeChipId("habit-log"),
            label: `Checked off "${match.item.name}"`,
            module: "habits",
            href: "/habits",
            celebrate: true,
          },
        };
      }

      case "delete_habit": {
        const { data: rows, error: listErr } = await supabase
          .from("habits")
          .select("id,name")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .limit(60);

        if (listErr) return { ok: false, action: "delete_habit_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.nameMatch, (r) => r.name);
        if (match.status !== "matched") {
          return buildMatchErrorResult("habit", "habits", match);
        }

        const { error } = await supabase
          .from("habits")
          .update({ deleted_at: nowIso })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null);

        if (error) return { ok: false, action: "delete_habit_error", error: error.message, message: error.message };
        const touchedPaths = ["/habits", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Deleted habit '${match.item.name}'.`;
        return {
          ok: true,
          action: "deleted_habit",
          mutated: true,
          item: { id: match.item.id, name: match.item.name },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("habit-del"),
            label: `Deleted habit "${match.item.name}"`,
            module: "habits",
            href: "/habits",
          },
        };
      }

      // ── Goals ────────────────────────────────────────────────────────────
      case "list_goals": {
        const { data, error } = await supabase
          .from("goals")
          .select("id,title,category,target_date,current_value,target_value,unit,status")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(30);

        if (error) return { ok: false, action: "list_goals_error", error: error.message, message: error.message };
        const items = (data ?? []).map((g) => ({
          id: g.id,
          title: g.title,
          category: g.category,
          targetDate: g.target_date,
          currentValue: g.current_value,
          targetValue: g.target_value,
          unit: g.unit,
          status: g.status,
          progress:
            g.target_value > 0
              ? Math.round((Number(g.current_value) / Number(g.target_value)) * 100)
              : 0,
        }));
        return {
          ok: true,
          action: "listed_goals",
          items,
          message:
            items.length === 0
              ? "You don't have any goals yet."
              : `Found ${items.length} goal${items.length === 1 ? "" : "s"}.`,
        };
      }

      case "add_goal": {
        const title = typeof args.title === "string" ? args.title.trim().slice(0, 120) : "";
        if (!title) {
          return { ok: false, action: "invalid_args", message: "Goal title is required." };
        }
        const targetDate =
          typeof args.targetDate === "string" && isValidCalendarDate(args.targetDate)
            ? args.targetDate
            : addDays(today, 30);
        const category =
          typeof args.category === "string" && args.category.trim()
            ? args.category.trim().slice(0, 40)
            : "Personal";
        const progress =
          typeof args.progress === "number" && Number.isFinite(args.progress)
            ? Math.max(0, Math.min(100, Math.round(args.progress)))
            : 0;

        const { data, error } = await supabase
          .from("goals")
          .insert({
            user_id: userId,
            title,
            category,
            start_date: today,
            target_date: targetDate,
            target_value: 100,
            current_value: progress,
            unit: "%",
            priority: "normal",
            status: progress >= 100 ? "completed" : "active",
          })
          .select("id,title,category,target_date,current_value,target_value,unit")
          .single();

        if (error || !data) {
          return { ok: false, action: "add_goal_error", error: error?.message, message: error?.message || "Could not add goal." };
        }
        const touchedPaths = ["/goals", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Added goal '${data.title}' (${progress}%).`;
        return {
          ok: true,
          action: "added_goal",
          mutated: true,
          item: {
            id: data.id,
            title: data.title,
            category: data.category,
            targetDate: data.target_date,
            progress,
          },
          message: msg,
          toast: `Added goal: ${data.title}`,
          touchedPaths,
          chip: {
            id: makeChipId("goal-add"),
            label: `Added goal "${data.title}"`,
            module: "goals",
            href: "/goals",
          },
        };
      }

      case "update_goal_progress": {
        const rawProgress = Number(args.progress);
        if (!Number.isFinite(rawProgress) || rawProgress < 0) {
          return { ok: false, action: "invalid_args", message: "A valid non-negative progress number is required." };
        }
        const { data: rows, error: listErr } = await supabase
          .from("goals")
          .select("id,title,target_value,unit")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .limit(60);

        if (listErr) return { ok: false, action: "update_goal_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.titleMatch, (r) => r.title);
        if (match.status !== "matched") {
          return buildMatchErrorResult("goal", "goals", match);
        }

        const isPercentGoal = match.item.unit === "%" || match.item.target_value === 100;
        const nextVal = isPercentGoal
          ? Math.max(0, Math.min(100, Math.round(rawProgress)))
          : rawProgress;
        const completed = nextVal >= Number(match.item.target_value);

        const { data, error } = await supabase
          .from("goals")
          .update({
            current_value: nextVal,
            status: completed ? "completed" : "active",
          })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null)
          .select("id,title,current_value,target_value,unit,status")
          .single();

        if (error || !data) {
          return { ok: false, action: "update_goal_error", error: error?.message, message: error?.message || "Could not update goal." };
        }
        const touchedPaths = ["/goals", "/dashboard"];
        safeRevalidate(touchedPaths);
        const unitLabel = data.unit === "%" ? "%" : data.unit ? ` ${data.unit}` : "";
        const msg = `Updated goal '${data.title}' to ${data.current_value}${unitLabel}.`;
        return {
          ok: true,
          action: "updated_goal_progress",
          mutated: true,
          item: {
            id: data.id,
            title: data.title,
            progress: data.current_value,
            targetValue: data.target_value,
            unit: data.unit,
          },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("goal-upd"),
            label: `Updated "${data.title}" → ${data.current_value}${unitLabel}`,
            module: "goals",
            href: "/goals",
            celebrate: true,
          },
        };
      }

      case "delete_goal": {
        const { data: rows, error: listErr } = await supabase
          .from("goals")
          .select("id,title")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .limit(60);

        if (listErr) return { ok: false, action: "delete_goal_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.titleMatch, (r) => r.title);
        if (match.status !== "matched") {
          return buildMatchErrorResult("goal", "goals", match);
        }

        const { error } = await supabase
          .from("goals")
          .update({ deleted_at: nowIso })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null);

        if (error) return { ok: false, action: "delete_goal_error", error: error.message, message: error.message };
        const touchedPaths = ["/goals", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Deleted goal '${match.item.title}'.`;
        return {
          ok: true,
          action: "deleted_goal",
          mutated: true,
          item: { id: match.item.id, title: match.item.title },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("goal-del"),
            label: `Deleted goal "${match.item.title}"`,
            module: "goals",
            href: "/goals",
          },
        };
      }

      // ── Finances ─────────────────────────────────────────────────────────
      case "list_finances": {
        const typeFilter =
          args.type === "income" || args.type === "expense" ? args.type : "all";
        const limit =
          typeof args.limit === "number" && Number.isFinite(args.limit)
            ? Math.max(1, Math.min(50, Math.round(args.limit)))
            : 20;

        let query = supabase
          .from("money_transactions")
          .select("id,amount,currency,type,category,note,local_date")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("local_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(limit);

        if (typeFilter !== "all") query = query.eq("type", typeFilter);
        const { data, error } = await query;
        if (error) return { ok: false, action: "list_finances_error", error: error.message, message: error.message };
        const items = (data ?? []).map((tx) => ({
          id: tx.id,
          title: tx.note || tx.category || tx.type,
          amount: tx.amount,
          currency: tx.currency,
          type: tx.type,
          category: tx.category,
          date: tx.local_date,
        }));
        return {
          ok: true,
          action: "listed_finances",
          items,
          message:
            items.length === 0
              ? `No ${typeFilter === "all" ? "" : `${typeFilter} `}transactions found.`
              : `Found ${items.length} transaction${items.length === 1 ? "" : "s"}.`,
        };
      }

      case "add_finance_entry": {
        const txType = args.type === "income" ? "income" : "expense";
        const rawAmount = Number(args.amount);
        const amount =
          Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount * 100) / 100 : 0;
        if (amount <= 0) {
          return { ok: false, action: "invalid_args", message: "Amount must be greater than zero." };
        }
        const title =
          (typeof args.title === "string" && args.title.trim()) ||
          (typeof args.note === "string" && args.note.trim()) ||
          (typeof args.category === "string" && args.category.trim()) ||
          (txType === "income" ? "Income" : "Expense");
        const category =
          typeof args.category === "string" && args.category.trim()
            ? args.category.trim().slice(0, 48)
            : title.slice(0, 48);
        const note = title.slice(0, 240);
        const localDate =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : today;

        const { data, error } = await supabase
          .from("money_transactions")
          .insert({
            user_id: userId,
            local_date: localDate,
            amount,
            currency,
            type: txType,
            category,
            note,
            source: "manual",
          })
          .select("id,amount,currency,type,category,note,local_date")
          .single();

        if (error || !data) {
          return { ok: false, action: "add_finance_error", error: error?.message, message: error?.message || "Could not log transaction." };
        }
        const touchedPaths = ["/finances", "/dashboard"];
        safeRevalidate(touchedPaths);
        const sym = formatCurrencySymbol(data.currency || currency);
        const msg = `Logged ${data.type} of ${sym}${data.amount} for '${data.note || data.category}'.`;
        return {
          ok: true,
          action: "added_finance_entry",
          mutated: true,
          item: {
            id: data.id,
            title: data.note || data.category,
            amount: data.amount,
            currency: data.currency,
            type: data.type,
            category: data.category,
            date: data.local_date,
          },
          message: msg,
          toast: `Logged ${data.type}: ${sym}${data.amount} · ${data.note || data.category}`,
          touchedPaths,
          chip: {
            id: makeChipId("fin-add"),
            label: `Logged ${data.type} ${sym}${data.amount}${data.category ? ` · ${data.category}` : ""}`,
            module: "finances",
            href: "/finances",
          },
        };
      }

      case "delete_finance_entry": {
        const { data: rows, error: listErr } = await supabase
          .from("money_transactions")
          .select("id,amount,currency,type,category,note,local_date")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("local_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(60);

        if (listErr) return { ok: false, action: "delete_finance_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(
          rows ?? [],
          args.id,
          args.titleMatch,
          (r) => [r.note, r.category, r.type].filter(Boolean).join(" "),
        );
        if (match.status !== "matched") {
          return buildMatchErrorResult("transaction", "transactions", match);
        }

        const { error } = await supabase
          .from("money_transactions")
          .update({ deleted_at: nowIso })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null);

        if (error) return { ok: false, action: "delete_finance_error", error: error.message, message: error.message };
        const touchedPaths = ["/finances", "/dashboard"];
        safeRevalidate(touchedPaths);
        const sym = formatCurrencySymbol(match.item.currency || currency);
        const label = match.item.note || match.item.category || match.item.type;
        const msg = `Deleted ${match.item.type} '${label}' (${sym}${match.item.amount}).`;
        return {
          ok: true,
          action: "deleted_finance_entry",
          mutated: true,
          item: { id: match.item.id, title: label, amount: match.item.amount, type: match.item.type },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("fin-del"),
            label: `Deleted "${label}"`,
            module: "finances",
            href: "/finances",
          },
        };
      }

      // ── Meals / Health ───────────────────────────────────────────────────
      case "log_meal": {
        const mealName = typeof args.name === "string" ? args.name.trim().slice(0, 120) : "";
        if (!mealName) {
          return { ok: false, action: "invalid_args", message: "Meal name is required." };
        }
        const localDate =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : today;
        const kcal =
          typeof args.calories === "number" && Number.isFinite(args.calories) && args.calories >= 0
            ? Math.round(args.calories)
            : 0;
        const protein =
          typeof args.protein === "number" && Number.isFinite(args.protein) && args.protein >= 0
            ? Math.round(args.protein)
            : 0;
        const mealTypeRaw =
          typeof args.mealType === "string" ? args.mealType.trim().toLowerCase() : "";
        const mealTypeLabel = mealTypeRaw
          ? `${mealTypeRaw.charAt(0).toUpperCase()}${mealTypeRaw.slice(1)}: `
          : "";
        const fullLabel = `${mealTypeLabel}${mealName}`.slice(0, 120);

        const { data: existing } = await supabase
          .from("health_logs")
          .select("water_value,water_unit,sleep_hours,steps,meal_notes,weight")
          .eq("user_id", userId)
          .eq("local_date", localDate)
          .maybeSingle();

        const payload = parseMealNotesPayload(existing?.meal_notes);
        const mealId = `meal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        payload.meals.push({
          id: mealId,
          label: fullLabel,
          kcal,
          protein_g: protein,
          carbs_g: 0,
          fats_g: 0,
          source: "ai",
        });

        const { error } = await supabase.from("health_logs").upsert(
          {
            user_id: userId,
            local_date: localDate,
            water_value: existing?.water_value ?? null,
            water_unit: existing?.water_unit ?? "glass",
            sleep_hours: existing?.sleep_hours ?? null,
            steps: existing?.steps ?? null,
            meal_notes: JSON.stringify(payload),
            weight: existing?.weight ?? null,
            deleted_at: null,
          },
          { onConflict: "user_id,local_date" },
        );

        if (error) return { ok: false, action: "log_meal_error", error: error.message, message: error.message };
        const touchedPaths = ["/health", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Logged meal '${fullLabel}'${kcal > 0 ? ` (${kcal} kcal)` : ""} for ${localDate}.`;
        return {
          ok: true,
          action: "logged_meal",
          mutated: true,
          item: {
            id: mealId,
            name: mealName,
            label: fullLabel,
            calories: kcal,
            protein,
            ...(mealTypeRaw ? { mealType: mealTypeRaw } : {}),
            date: localDate,
          },
          message: msg,
          toast: `Logged meal: ${fullLabel}${kcal > 0 ? ` (${kcal} kcal)` : ""}`,
          touchedPaths,
          chip: {
            id: makeChipId("meal-add"),
            label: `Logged meal "${fullLabel}"`,
            module: "health",
            href: "/health",
          },
        };
      }

      case "list_meals": {
        const localDate =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : today;
        const { data, error } = await supabase
          .from("health_logs")
          .select("meal_notes")
          .eq("user_id", userId)
          .eq("local_date", localDate)
          .is("deleted_at", null)
          .maybeSingle();

        if (error) return { ok: false, action: "list_meals_error", error: error.message, message: error.message };
        const payload = parseMealNotesPayload(data?.meal_notes);
        const items = payload.meals.map((m) => ({
          id: m.id,
          label: m.label,
          calories: m.kcal,
          protein: m.protein_g,
          date: localDate,
        }));
        return {
          ok: true,
          action: "listed_meals",
          items,
          message:
            items.length === 0
              ? `No meals logged for ${localDate}.`
              : `Found ${items.length} meal${items.length === 1 ? "" : "s"} for ${localDate}.`,
        };
      }

      case "delete_meal": {
        const explicitDate =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : null;

        let query = supabase
          .from("health_logs")
          .select("local_date,water_value,water_unit,sleep_hours,steps,meal_notes,weight")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("local_date", { ascending: false });

        if (explicitDate) {
          query = query.eq("local_date", explicitDate);
        } else {
          query = query.limit(7);
        }

        const { data: dayRows, error: listErr } = await query;
        if (listErr) return { ok: false, action: "delete_meal_error", error: listErr.message, message: listErr.message };

        const flatMeals = (dayRows ?? []).flatMap((day) => {
          const payload = parseMealNotesPayload(day.meal_notes);
          return payload.meals.map((meal) => ({
            id: meal.id,
            label: meal.label,
            day,
            payload,
          }));
        });

        const match = matchWorkspaceRecord(
          flatMeals,
          args.id,
          args.nameMatch,
          (r) => r.label,
          { allowNonUuidId: true },
        );
        if (match.status !== "matched") {
          return buildMatchErrorResult("meal", "meals", match);
        }

        const nextMeals = match.item.payload.meals.filter((m) => m.id !== match.item.id);
        const nextPayload = { ...match.item.payload, meals: nextMeals };

        const { error } = await supabase
          .from("health_logs")
          .update({ meal_notes: JSON.stringify(nextPayload) })
          .eq("user_id", userId)
          .eq("local_date", match.item.day.local_date);

        if (error) return { ok: false, action: "delete_meal_error", error: error.message, message: error.message };
        const touchedPaths = ["/health", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Deleted meal '${match.item.label}' from ${match.item.day.local_date}.`;
        return {
          ok: true,
          action: "deleted_meal",
          mutated: true,
          item: { id: match.item.id, label: match.item.label, date: match.item.day.local_date },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("meal-del"),
            label: `Deleted meal "${match.item.label}"`,
            module: "health",
            href: "/health",
          },
        };
      }

      // ── Calendar ─────────────────────────────────────────────────────────
      case "add_calendar_event": {
        const title = typeof args.title === "string" ? args.title.trim().slice(0, 120) : "";
        if (!title) {
          return { ok: false, action: "invalid_args", message: "Event title is required." };
        }
        const dateStr =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : today;
        const startParsed = parseHhMm(args.startTime);
        const endParsed = parseHhMm(args.endTime);
        const allDay = !startParsed;
        const startsAt = startParsed
          ? toIsoOnDate(dateStr, startParsed.hh, startParsed.mm)
          : `${dateStr}T00:00:00.000Z`;
        const endsAt = endParsed
          ? toIsoOnDate(dateStr, endParsed.hh, endParsed.mm)
          : allDay
            ? `${dateStr}T23:59:59.000Z`
            : new Date(Date.parse(startsAt) + 60 * 60 * 1000).toISOString();
        const description =
          typeof args.notes === "string" ? args.notes.trim().slice(0, 500) || null : null;

        const { data, error } = await supabase
          .from("calendar_events")
          .insert({
            user_id: userId,
            title,
            description,
            kind: "event",
            starts_at: startsAt,
            ends_at: endsAt,
            timezone: timeZone,
            all_day: allDay,
            priority: "normal",
            status: "planned",
          })
          .select("id,title,starts_at,ends_at,all_day")
          .single();

        if (error || !data) {
          console.error("[executeAuraTool] add_calendar_event error:", error);
          return { ok: false, action: "add_event_error", error: error?.message, message: error?.message || "Could not add calendar event." };
        }
        const touchedPaths = ["/calendar", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Added event '${data.title}' on ${dateStr}${startParsed ? ` at ${String(startParsed.hh).padStart(2, "0")}:${String(startParsed.mm).padStart(2, "0")}` : ""}.`;
        return {
          ok: true,
          action: "added_calendar_event",
          mutated: true,
          item: { id: data.id, title: data.title, date: dateStr, startsAt: data.starts_at, endsAt: data.ends_at },
          message: msg,
          toast: `Scheduled: ${data.title}`,
          touchedPaths,
          chip: {
            id: makeChipId("cal-add"),
            label: `Scheduled "${data.title}"`,
            module: "calendar",
            href: "/calendar",
          },
        };
      }

      case "delete_calendar_event": {
        const { data: rows, error: listErr } = await supabase
          .from("calendar_events")
          .select("id,title,starts_at")
          .eq("user_id", userId)
          .is("deleted_at", null)
          .order("starts_at", { ascending: false })
          .limit(60);

        if (listErr) return { ok: false, action: "delete_event_error", error: listErr.message, message: listErr.message };
        const match = matchWorkspaceRecord(rows ?? [], args.id, args.titleMatch, (r) => r.title);
        if (match.status !== "matched") {
          return buildMatchErrorResult("calendar event", "calendar events", match);
        }

        const { error } = await supabase
          .from("calendar_events")
          .update({ deleted_at: nowIso })
          .eq("id", match.item.id)
          .eq("user_id", userId)
          .is("deleted_at", null);

        if (error) return { ok: false, action: "delete_event_error", error: error.message, message: error.message };
        const touchedPaths = ["/calendar", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Deleted calendar event '${match.item.title}'.`;
        return {
          ok: true,
          action: "deleted_calendar_event",
          mutated: true,
          item: { id: match.item.id, title: match.item.title },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("cal-del"),
            label: `Deleted event "${match.item.title}"`,
            module: "calendar",
            href: "/calendar",
          },
        };
      }

      // ── Live-only convenience tools ──────────────────────────────────────
      case "plan_day": {
        const dateStr =
          typeof args.date === "string" && isValidCalendarDate(args.date) ? args.date : today;
        const rawBlocks = Array.isArray(args.blocks) ? args.blocks : [];
        if (rawBlocks.length === 0) {
          return { ok: false, action: "invalid_args", message: "No time-blocks provided." };
        }
        const inserts = rawBlocks
          .slice(0, 12)
          .map((raw) => {
            if (!raw || typeof raw !== "object") return null;
            const b = raw as Record<string, unknown>;
            const title = typeof b.title === "string" ? b.title.trim().slice(0, 120) : "";
            const startParsed = parseHhMm(b.startTime);
            if (!title || !startParsed) return null;
            const endParsed = parseHhMm(b.endTime);
            const startsAt = toIsoOnDate(dateStr, startParsed.hh, startParsed.mm);
            const endsAt = endParsed
              ? toIsoOnDate(dateStr, endParsed.hh, endParsed.mm)
              : new Date(Date.parse(startsAt) + 60 * 60 * 1000).toISOString();
            const description =
              typeof b.notes === "string" ? b.notes.trim().slice(0, 500) || null : null;
            return {
              user_id: userId,
              title,
              description,
              kind: "event",
              starts_at: startsAt,
              ends_at: endsAt,
              timezone: timeZone,
              all_day: false,
              priority: "normal",
              status: "planned",
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item));

        if (inserts.length === 0) {
          return { ok: false, action: "invalid_args", message: "Could not parse any valid time-blocks." };
        }
        const { error } = await supabase.from("calendar_events").insert(inserts);
        if (error) {
          console.error("[executeAuraTool] plan_day error:", error);
          return { ok: false, action: "plan_day_error", error: error.message, message: error.message };
        }
        const touchedPaths = ["/calendar", "/dashboard"];
        safeRevalidate(touchedPaths);
        const msg = `Planned ${inserts.length} block${inserts.length === 1 ? "" : "s"} for ${dateStr}.`;
        return {
          ok: true,
          action: "planned_day",
          mutated: true,
          item: { planned: inserts.length, date: dateStr },
          message: msg,
          toast: msg,
          touchedPaths,
          chip: {
            id: makeChipId("plan"),
            label: `Planned ${inserts.length} block${inserts.length === 1 ? "" : "s"}`,
            module: "calendar",
            href: "/calendar",
          },
        };
      }

      case "get_workspace_summary": {
        const [tasksRes, habitsRes, eventsRes] = await Promise.all([
          supabase
            .from("todos")
            .select("id,title,due_date,priority,status")
            .eq("user_id", userId)
            .is("deleted_at", null)
            .neq("status", "done")
            .order("due_date", { ascending: true })
            .limit(10),
          supabase
            .from("habits")
            .select("id,name,schedule_type,target_count")
            .eq("user_id", userId)
            .is("deleted_at", null)
            .limit(10),
          supabase
            .from("calendar_events")
            .select("id,title,starts_at,ends_at")
            .eq("user_id", userId)
            .is("deleted_at", null)
            .gte("starts_at", `${today}T00:00:00.000Z`)
            .lte("starts_at", `${today}T23:59:59.999Z`)
            .order("starts_at", { ascending: true })
            .limit(10),
        ]);
        return {
          ok: true,
          action: "workspace_summary",
          item: {
            today,
            pendingTasks: tasksRes.data ?? [],
            habits: habitsRes.data ?? [],
            todaysEvents: eventsRes.data ?? [],
          },
          message: "Loaded today's workspace summary.",
        };
      }

      default:
        return {
          ok: false,
          action: "unknown_tool",
          error: `Unknown tool: ${name}`,
          message: `Unknown workspace tool: ${name}`,
        };
    }
  } catch (err) {
    console.error("[executeAuraTool] Error executing", name, err);
    const errMsg = err instanceof Error ? err.message : "Could not complete workspace action.";
    return {
      ok: false,
      action: "tool_exception",
      error: errMsg,
      message: errMsg,
    };
  }
}
