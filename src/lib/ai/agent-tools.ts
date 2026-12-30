import { revalidatePath } from "next/cache";
import { generateJson, hasGeminiKey } from "@/lib/ai/gemini";
import type { createClient } from "@/lib/data/supabase/server";
import { getToday, isValidCalendarDate } from "@/lib/dates";
import { isValidUuid } from "@/lib/validations/habit";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

export type AgentActionModule =
  | "tasks"
  | "habits"
  | "finances"
  | "calendar"
  | "goals"
  | "health"
  | "resources";

export interface ExecutedActionChip {
  id: string;
  label: string;
  module: AgentActionModule;
  href: string;
  celebrate?: boolean;
}

interface PlannedToolCall {
  tool:
    | "none"
    | "task_create"
    | "task_complete"
    | "task_uncomplete"
    | "task_delete"
    | "habit_create"
    | "habit_check"
    | "habit_uncheck"
    | "habit_delete"
    | "finance_log"
    | "finance_delete"
    | "event_create"
    | "event_delete"
    | "goal_create"
    | "goal_update"
    | "resource_folder_create";
  title?: string;
  name?: string;
  target_id?: string;
  due_date?: string;
  start_time?: string;
  priority?: string;
  category?: string;
  notes?: string;
  amount?: number;
  tx_type?: "income" | "expense";
  local_date?: string;
  starts_at?: string;
  ends_at?: string;
  all_day?: boolean;
  location?: string;
  target_value?: number;
  current_value?: number;
  unit?: string;
  target_date?: string;
}

interface PlannerOutput {
  shouldAct: boolean;
  calls?: PlannedToolCall[];
  reply?: string;
}

const ACTION_INTENT_RE =
  /\b(?:add|create|new|make|schedule|book|log|record|spent|spend|paid|earned|received|bought|complete|completed|finish|finished|mark|check\s*off|tick|untick|uncheck|undo|delete|remove|cancel|erase|update|set|bump|raise|increase|folder)\b/i;

const WORKSPACE_NOUN_RE =
  /\b(?:task|todo|to-do|habit|streak|expense|income|transaction|spending|spent|paid|rs|inr|₹|\$|usd|rupee|budget|event|meeting|appointment|calendar|schedule|goal|target|milestone|folder|resource|file|note)\b/i;

export function looksLikeAuraWriteRequest(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 600) return false;
  // Pure math / questions starting with what/how/why/summarize rarely intend a write.
  if (
    /^(?:what|why|how|when|where|who|which|summarize|show|list|review|analyze|compare|explain)\b/i.test(
      trimmed,
    ) &&
    !/\b(?:and\s+(?:add|create|log|mark|delete|check|update|schedule))\b/i.test(trimmed)
  ) {
    return false;
  }
  return ACTION_INTENT_RE.test(trimmed) && WORKSPACE_NOUN_RE.test(trimmed);
}

function normalizePriority(raw?: string): "critical" | "high" | "normal" | "low" {
  const v = (raw ?? "").toLowerCase();
  if (v === "critical" || v === "urgent") return "critical";
  if (v === "high") return "high";
  if (v === "low") return "low";
  return "normal";
}

function normalizeTime(raw?: string): string | null {
  if (!raw) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00`;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function planAndExecuteAuraActions(params: {
  supabase: ServerSupabase;
  userId: string;
  message: string;
  buddyName: string;
}): Promise<{ actions: ExecutedActionChip[]; reply: string | null }> {
  if (!hasGeminiKey()) {
    return { actions: [], reply: null };
  }

  const { supabase, userId, message, buddyName } = params;

  // Load user profile + compact live snapshots concurrently for exact ID matching.
  const [profileRes, todosRes, habitsRes, txRes, eventsRes, goalsRes, foldersRes] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("timezone,currency")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("todos")
        .select("id,title,status,due_date,priority")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("habits")
        .select("id,name,category")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("money_transactions")
        .select("id,amount,type,category,note,local_date,currency")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("local_date", { ascending: false })
        .limit(15),
      supabase
        .from("calendar_events")
        .select("id,title,starts_at,all_day,location")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("starts_at", { ascending: true })
        .limit(15),
      supabase
        .from("goals")
        .select("id,title,current_value,target_value,unit,status,target_date")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(15),
      supabase
        .from("resource_folders")
        .select("id,name")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .limit(15),
    ]);

  const timeZone = profileRes.data?.timezone || "UTC";
  const currency = (profileRes.data?.currency || "INR").toUpperCase();
  const today = getToday(timeZone);

  const schemaPrompt = `You are ${buddyName}, an intelligent workspace action planner inside Aura.
Decide if the user's message explicitly asks to CREATE, COMPLETE/UNCOMPLETE, CHECK/UNCHECK, LOG, UPDATE, or DELETE an item in Aura.
If it is only a question or casual chat, return {"shouldAct":false,"calls":[]}.
Today: ${today} (timezone: ${timeZone}) | Default currency: ${currency}

Available tools:
- task_create: { title, due_date (YYYY-MM-DD, optional), start_time (HH:MM 24h optional), priority (low|normal|high|critical), category, notes }
- task_complete / task_uncomplete / task_delete: { target_id (exact UUID from TASKS), title }
- habit_create: { name, category (optional) }
- habit_check / habit_uncheck / habit_delete: { target_id (exact UUID from HABITS), name, local_date (defaults to today) }
- finance_log: { amount (positive number), tx_type ("expense"|"income"), category, notes, local_date (YYYY-MM-DD) }
- finance_delete: { target_id (exact UUID from FINANCES) }
- event_create: { title, starts_at (ISO UTC timestamp), ends_at (optional ISO UTC), all_day (boolean), location, notes }
- event_delete: { target_id (exact UUID from EVENTS), title }
- goal_create: { title, target_value (number), current_value (number), unit, target_date (YYYY-MM-DD), category }
- goal_update: { target_id (exact UUID from GOALS), current_value (number), title }
- resource_folder_create: { name }

EXISTING RECORDS:
TASKS: ${JSON.stringify(todosRes.data ?? [])}
HABITS: ${JSON.stringify(habitsRes.data ?? [])}
FINANCES: ${JSON.stringify(txRes.data ?? [])}
EVENTS: ${JSON.stringify(eventsRes.data ?? [])}
GOALS: ${JSON.stringify(goalsRes.data ?? [])}
FOLDERS: ${JSON.stringify(foldersRes.data ?? [])}

USER MESSAGE: "${message.replace(/"/g, '\\"')}"

Return strict JSON ONLY:
{"shouldAct":true|false,"calls":[...max 4 tool calls...],"reply":"Short friendly confirmation mentioning exact names/amounts created or updated."}`;

  let plan: PlannerOutput;
  try {
    const res = await generateJson<PlannerOutput>(
      schemaPrompt,
      `{"shouldAct":true|false,"calls":[{"tool":"task_create|task_complete|task_uncomplete|task_delete|habit_create|habit_check|habit_uncheck|habit_delete|finance_log|finance_delete|event_create|event_delete|goal_create|goal_update|resource_folder_create"}],"reply":"Short friendly confirmation."}`,
      {
        temperature: 0.1,
        maxOutputTokens: 900,
        thinkingLevel: "minimal",
        timeoutMs: 12000,
      },
    );
    plan = res.data;
  } catch {
    return { actions: [], reply: null };
  }

  if (!plan.shouldAct || !Array.isArray(plan.calls) || plan.calls.length === 0) {
    return { actions: [], reply: null };
  }

  const executed: ExecutedActionChip[] = [];
  const touchedPaths = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const call of plan.calls.slice(0, 4)) {
    if (!call || call.tool === "none") continue;
    const chipId = `act-${executed.length + 1}-${Date.now().toString(36)}`;

    try {
      switch (call.tool) {
        case "task_create": {
          const title = (call.title || call.name || "").trim().slice(0, 140);
          if (!title) break;
          const dueDate =
            call.due_date && isValidCalendarDate(call.due_date) ? call.due_date : today;
          const { error } = await supabase.from("todos").insert({
            user_id: userId,
            title,
            notes: call.notes?.trim().slice(0, 500) || null,
            category: call.category?.trim().slice(0, 48) || null,
            due_date: dueDate,
            start_time: normalizeTime(call.start_time),
            priority: normalizePriority(call.priority),
            status: "not_started",
          });
          if (!error) {
            executed.push({
              id: chipId,
              label: `Added task "${title}"`,
              module: "tasks",
              href: "/tasks",
            });
            touchedPaths.add("/tasks");
            touchedPaths.add("/dashboard");
            touchedPaths.add("/calendar");
          }
          break;
        }
        case "task_complete":
        case "task_uncomplete": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const done = call.tool === "task_complete";
          const { data, error } = await supabase
            .from("todos")
            .update({
              status: done ? "done" : "not_started",
              completed_at: done ? nowIso : null,
            })
            .eq("id", call.target_id)
            .eq("user_id", userId)
            .is("deleted_at", null)
            .select("title")
            .maybeSingle();
          if (!error && data) {
            executed.push({
              id: chipId,
              label: done
                ? `Completed "${data.title}"`
                : `Reopened "${data.title}"`,
              module: "tasks",
              href: "/tasks",
              celebrate: done,
            });
            touchedPaths.add("/tasks");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "task_delete": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const { data, error } = await supabase
            .from("todos")
            .update({ deleted_at: nowIso })
            .eq("id", call.target_id)
            .eq("user_id", userId)
            .is("deleted_at", null)
            .select("title")
            .maybeSingle();
          if (!error && data) {
            executed.push({
              id: chipId,
              label: `Deleted task "${data.title}"`,
              module: "tasks",
              href: "/tasks",
            });
            touchedPaths.add("/tasks");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "habit_create": {
          const name = (call.name || call.title || "").trim().slice(0, 80);
          if (!name) break;
          const { error } = await supabase.from("habits").insert({
            user_id: userId,
            name,
            category: call.category?.trim().slice(0, 40) || "Wellness",
            start_date: today,
            schedule_type: "daily",
            priority: "normal",
            target_count: 1,
          });
          if (!error) {
            executed.push({
              id: chipId,
              label: `Added habit "${name}"`,
              module: "habits",
              href: "/habits",
            });
            touchedPaths.add("/habits");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "habit_check":
        case "habit_uncheck": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const done = call.tool === "habit_check";
          const localDate =
            call.local_date && isValidCalendarDate(call.local_date)
              ? call.local_date
              : today;
          const { error } = await supabase.from("habit_logs").upsert(
            {
              user_id: userId,
              habit_id: call.target_id,
              local_date: localDate,
              done,
              deleted_at: null,
            },
            { onConflict: "habit_id,local_date" },
          );
          if (!error) {
            const labelName = call.name || call.title || "habit";
            executed.push({
              id: chipId,
              label: done
                ? `Checked off "${labelName}"`
                : `Unchecked "${labelName}"`,
              module: "habits",
              href: "/habits",
              celebrate: done,
            });
            touchedPaths.add("/habits");
            touchedPaths.add("/dashboard");
            touchedPaths.add("/progress");
          }
          break;
        }
        case "habit_delete": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const { data, error } = await supabase
            .from("habits")
            .update({ deleted_at: nowIso })
            .eq("id", call.target_id)
            .eq("user_id", userId)
            .is("deleted_at", null)
            .select("name")
            .maybeSingle();
          if (!error && data) {
            executed.push({
              id: chipId,
              label: `Deleted habit "${data.name}"`,
              module: "habits",
              href: "/habits",
            });
            touchedPaths.add("/habits");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "finance_log": {
          const amt = Number(call.amount);
          if (!Number.isFinite(amt) || amt <= 0) break;
          const txType = call.tx_type === "income" ? "income" : "expense";
          const localDate =
            call.local_date && isValidCalendarDate(call.local_date)
              ? call.local_date
              : today;
          const cleanAmount = Math.round(amt * 100) / 100;
          const category = call.category?.trim().slice(0, 48) || null;
          const note = (call.notes || call.title || "").trim().slice(0, 240) || null;
          const { error } = await supabase.from("money_transactions").insert({
            user_id: userId,
            local_date: localDate,
            amount: cleanAmount,
            currency,
            type: txType,
            category,
            note,
            source: "manual",
          });
          if (!error) {
            const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : `${currency} `;
            executed.push({
              id: chipId,
              label: `Logged ${txType} ${sym}${cleanAmount}${category ? ` · ${category}` : ""}`,
              module: "finances",
              href: "/finances",
            });
            touchedPaths.add("/finances");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "finance_delete": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const { error } = await supabase
            .from("money_transactions")
            .update({ deleted_at: nowIso })
            .eq("id", call.target_id)
            .eq("user_id", userId)
            .is("deleted_at", null);
          if (!error) {
            executed.push({
              id: chipId,
              label: "Deleted transaction",
              module: "finances",
              href: "/finances",
            });
            touchedPaths.add("/finances");
          }
          break;
        }
        case "event_create": {
          const title = (call.title || call.name || "").trim().slice(0, 120);
          if (!title) break;
          const startsAt =
            call.starts_at && !Number.isNaN(Date.parse(call.starts_at))
              ? new Date(call.starts_at).toISOString()
              : `${today}T09:00:00.000Z`;
          const endsAt =
            call.ends_at && !Number.isNaN(Date.parse(call.ends_at))
              ? new Date(call.ends_at).toISOString()
              : new Date(Date.parse(startsAt) + 60 * 60 * 1000).toISOString();
          const { error } = await supabase.from("calendar_events").insert({
            user_id: userId,
            title,
            description: call.notes?.trim().slice(0, 500) || null,
            location: call.location?.trim().slice(0, 120) || null,
            kind: "event",
            starts_at: startsAt,
            ends_at: endsAt,
            timezone: timeZone,
            all_day: Boolean(call.all_day),
            priority: normalizePriority(call.priority),
            status: "planned",
          });
          if (!error) {
            executed.push({
              id: chipId,
              label: `Scheduled "${title}"`,
              module: "calendar",
              href: "/calendar",
            });
            touchedPaths.add("/calendar");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "event_delete": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const { data, error } = await supabase
            .from("calendar_events")
            .update({ deleted_at: nowIso })
            .eq("id", call.target_id)
            .eq("user_id", userId)
            .is("deleted_at", null)
            .select("title")
            .maybeSingle();
          if (!error && data) {
            executed.push({
              id: chipId,
              label: `Deleted event "${data.title}"`,
              module: "calendar",
              href: "/calendar",
            });
            touchedPaths.add("/calendar");
          }
          break;
        }
        case "goal_create": {
          const title = (call.title || call.name || "").trim().slice(0, 120);
          if (!title) break;
          const targetVal = Number(call.target_value) > 0 ? Number(call.target_value) : 100;
          const currentVal = Number(call.current_value) >= 0 ? Number(call.current_value) : 0;
          const targetDate =
            call.target_date && isValidCalendarDate(call.target_date)
              ? call.target_date
              : addDays(today, 30);
          const { error } = await supabase.from("goals").insert({
            user_id: userId,
            title,
            category: call.category?.trim().slice(0, 40) || "Personal",
            start_date: today,
            target_date: targetDate,
            target_value: targetVal,
            current_value: currentVal,
            unit: call.unit?.trim().slice(0, 20) || "%",
            priority: normalizePriority(call.priority),
            status: "active",
          });
          if (!error) {
            executed.push({
              id: chipId,
              label: `Added goal "${title}"`,
              module: "goals",
              href: "/goals",
            });
            touchedPaths.add("/goals");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "goal_update": {
          if (!call.target_id || !isValidUuid(call.target_id)) break;
          const newVal = Number(call.current_value);
          if (!Number.isFinite(newVal) || newVal < 0) break;
          const { data, error } = await supabase
            .from("goals")
            .update({ current_value: newVal })
            .eq("id", call.target_id)
            .eq("user_id", userId)
            .is("deleted_at", null)
            .select("title,unit")
            .maybeSingle();
          if (!error && data) {
            executed.push({
              id: chipId,
              label: `Updated "${data.title}" → ${newVal}${data.unit ? ` ${data.unit}` : ""}`,
              module: "goals",
              href: "/goals",
              celebrate: true,
            });
            touchedPaths.add("/goals");
            touchedPaths.add("/dashboard");
          }
          break;
        }
        case "resource_folder_create": {
          const name = (call.name || call.title || "").trim().slice(0, 60);
          if (!name) break;
          // Omit user_id to satisfy column-level INSERT grant (DEFAULT auth.uid()).
          const { error } = await supabase.from("resource_folders").insert({
            parent_id: null,
            name,
            color: "#6366f1",
            icon: null,
          });
          if (!error) {
            executed.push({
              id: chipId,
              label: `Created folder "${name}"`,
              module: "resources",
              href: "/resources",
            });
            touchedPaths.add("/resources");
          }
          break;
        }
      }
    } catch (err) {
      console.error("[agent-tools] action failed:", call.tool, err);
    }
  }

  for (const path of touchedPaths) {
    try {
      revalidatePath(path);
    } catch {
      // Ignore revalidation errors outside page render contexts.
    }
  }

  return {
    actions: executed,
    reply:
      executed.length > 0
        ? plan.reply?.trim() ||
          `Done! I updated ${executed.length} item${executed.length === 1 ? "" : "s"} in your Aura workspace.`
        : null,
  };
}
