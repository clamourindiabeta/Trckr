import { describe, expect, it } from "vitest";
import { AURA_LIVE_FUNCTION_DECLARATIONS } from "@/lib/ai/live-tools";
import {
  AURA_WORKSPACE_FUNCTION_DECLARATIONS,
  looksLikeWorkspaceToolRequest,
} from "@/lib/aura-workspace-tools";
import {
  executeAuraTool,
  matchWorkspaceRecord,
  type ServerSupabaseClient,
} from "@/lib/execute-aura-tool";

type Row = Record<string, unknown>;

function createMockSupabase(seed?: Record<string, Row[]>) {
  let seq = 1;
  const tables: Record<string, Row[]> = {
    profiles: [{ user_id: "u1", timezone: "Asia/Kolkata", currency: "INR" }],
    todos: [],
    habits: [],
    habit_logs: [],
    goals: [],
    money_transactions: [],
    health_logs: [],
    calendar_events: [],
    ...seed,
  };

  const makeQuery = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let pendingAction: "select" | "insert" | "update" | "upsert" = "select";
    let payload: Row | Row[] | null = null;
    let maxRows: number | null = null;

    const getMatches = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));

    const execute = () => {
      if (!tables[table]) tables[table] = [];
      if (pendingAction === "insert") {
        const list = Array.isArray(payload) ? payload : payload ? [payload] : [];
        const inserted = list.map((item) => {
          const row: Row = {
            id: item.id ?? `00000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`,
            deleted_at: null,
            created_at: new Date().toISOString(),
            ...item,
          };
          tables[table]!.push(row);
          return row;
        });
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
      }

      if (pendingAction === "upsert") {
        const row = (payload ?? {}) as Row;
        const idx = tables[table]!.findIndex((r) =>
          table === "health_logs"
            ? r.user_id === row.user_id && r.local_date === row.local_date
            : table === "habit_logs"
              ? r.habit_id === row.habit_id && r.local_date === row.local_date
              : false,
        );
        if (idx >= 0) {
          tables[table]![idx] = { ...tables[table]![idx], ...row };
          return { data: tables[table]![idx], error: null };
        }
        const created: Row = {
          id: `00000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`,
          deleted_at: null,
          ...row,
        };
        tables[table]!.push(created);
        return { data: created, error: null };
      }

      if (pendingAction === "update") {
        const matched = getMatches();
        const patch = (payload ?? {}) as Row;
        for (const r of matched) {
          Object.assign(r, patch);
        }
        return { data: matched, error: null };
      }

      let rows = getMatches();
      if (maxRows !== null) rows = rows.slice(0, maxRows);
      return { data: rows, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(val: Row | Row[]) {
        pendingAction = "insert";
        payload = val;
        return builder;
      },
      update(val: Row) {
        pendingAction = "update";
        payload = val;
        return builder;
      },
      upsert(val: Row) {
        pendingAction = "upsert";
        payload = val;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return builder;
      },
      gte(col: string, val: string) {
        filters.push((r) => String(r[col] ?? "") >= val);
        return builder;
      },
      lte(col: string, val: string) {
        filters.push((r) => String(r[col] ?? "") <= val);
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        maxRows = n;
        return builder;
      },
      maybeSingle() {
        const res = execute();
        const arr = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
        return Promise.resolve({ data: arr[0] ?? null, error: res.error });
      },
      single() {
        const res = execute();
        const arr = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
        return Promise.resolve({ data: arr[0] ?? null, error: res.error });
      },
      then<TResult1 = { data: unknown; error: null }>(
        onfulfilled?: ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
      ) {
        return Promise.resolve(execute()).then(onfulfilled);
      },
    };
    return builder;
  };

  return {
    tables,
    client: { from: makeQuery } as unknown as ServerSupabaseClient,
  };
}

describe("aura workspace CRUD tools", () => {
  it("exposes all 20 CRUD tools in both text chat and Live voice schemas", () => {
    const expected = [
      "list_tasks",
      "add_task",
      "toggle_task",
      "delete_task",
      "list_habits",
      "add_habit",
      "log_habit",
      "delete_habit",
      "list_goals",
      "add_goal",
      "update_goal_progress",
      "delete_goal",
      "list_finances",
      "add_finance_entry",
      "delete_finance_entry",
      "log_meal",
      "list_meals",
      "delete_meal",
      "add_calendar_event",
      "delete_calendar_event",
    ];
    const chatNames = new Set(AURA_WORKSPACE_FUNCTION_DECLARATIONS.map((d) => d.name));
    const liveNames = new Set(AURA_LIVE_FUNCTION_DECLARATIONS.map((d) => d.name));
    for (const name of expected) {
      expect(chatNames.has(name), `Missing ${name} in chat schema`).toBe(true);
      expect(liveNames.has(name), `Missing ${name} in live schema`).toBe(true);
    }
    expect(liveNames.has("end_call")).toBe(true);
    expect(liveNames.has("navigate_to_page")).toBe(true);
    // Ensure navigate_to_page is never declared twice in Gemini Live.
    const liveNavCount = AURA_LIVE_FUNCTION_DECLARATIONS.filter(
      (d) => d.name === "navigate_to_page",
    ).length;
    expect(liveNavCount).toBe(1);
    expect(chatNames.has("navigate_to_page")).toBe(true);
  });

  it("resolves and executes navigate_to_page across chat, Live, and Buddy", async () => {
    expect(looksLikeWorkspaceToolRequest("Open my tasks page")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("go to finances")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("do it")).toBe(true);

    const mock = createMockSupabase();
    const ctx = { supabase: mock.client, userId: "u1", timeZone: "Asia/Kolkata", currency: "INR" };

    const tasksNav = await executeAuraTool("navigate_to_page", { page: "tasks" }, ctx);
    expect(tasksNav.ok).toBe(true);
    expect(tasksNav.action).toBe("navigate_to_page");
    expect(tasksNav.item?.route).toBe("/tasks");
    expect(tasksNav.chip?.href).toBe("/tasks");

    const auraNav = await executeAuraTool("navigate_to_page", { page: "aura" }, ctx);
    expect(auraNav.ok).toBe(true);
    expect(auraNav.item?.route).toBe("/ai");
  });

  it("matches natural CRUD commands in looksLikeWorkspaceToolRequest", () => {
    expect(looksLikeWorkspaceToolRequest("Add a task to finish CS50 problem set tomorrow")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("Delete the CS50 task")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("Add a daily habit: Gym")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("Log 500 rupee expense for groceries")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("Log lunch: 3 rotis and daal")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("Show my pending tasks")).toBe(true);
    expect(looksLikeWorkspaceToolRequest("What is the weather in Tokyo?")).toBe(false);
    // Multi-turn follow-up right after "add a task" must keep native tools attached.
    expect(
      looksLikeWorkspaceToolRequest("sleep from 3 am to 9 am", [
        { role: "user", content: "add a task" },
        { role: "assistant", content: "Sure, what task would you like to add?" },
      ]),
    ).toBe(true);
  });

  it("handles fuzzy, ambiguous, and missing record lookups", () => {
    const records = [
      { id: "1", title: "Finish CS50 problem set" },
      { id: "2", title: "Buy milk" },
    ];
    const hit = matchWorkspaceRecord(records, undefined, "the CS50 task", (r) => r.title);
    expect(hit.status).toBe("matched");
    if (hit.status === "matched") expect(hit.item.id).toBe("1");

    const miss = matchWorkspaceRecord(records, undefined, "taxes", (r) => r.title);
    expect(miss.status).toBe("not_found");

    const amb = matchWorkspaceRecord(
      [
        { id: "1", title: "CS50 week 1" },
        { id: "2", title: "CS50 week 2" },
      ],
      undefined,
      "CS50",
      (r) => r.title,
    );
    expect(amb.status).toBe("ambiguous");
  });

  it("executes full CRUD across tasks, habits, goals, finances, meals, and calendar", async () => {
    const mock = createMockSupabase();
    const ctx = { supabase: mock.client, userId: "u1", timeZone: "Asia/Kolkata", currency: "INR" };

    // Tasks
    const sleepTask = await executeAuraTool(
      "add_task",
      {
        title: "Sleep",
        dueDate: "2026-12-31",
        startTime: "03:00",
        durationMinutes: 360,
      },
      ctx,
    );
    expect(sleepTask.ok).toBe(true);
    expect(mock.tables.todos?.at(-1)?.start_time).toBe("03:00:00");
    expect(mock.tables.todos?.at(-1)?.duration_minutes).toBe(360);
    expect(mock.tables.todos?.at(-1)?.status).toBe("not_started");
    await executeAuraTool("delete_task", { id: sleepTask.item?.id }, ctx);

    const addedTask = await executeAuraTool(
      "add_task",
      { title: "Finish CS50 problem set", dueDate: "2026-12-31", priority: "high" },
      ctx,
    );
    expect(addedTask.ok).toBe(true);
    expect(addedTask.action).toBe("added_task");
    // Must use Postgres CHECK-constraint-valid status "not_started" (never "todo").
    expect(mock.tables.todos?.[0]?.status).toBe("not_started");

    const listedTasks = await executeAuraTool("list_tasks", { status: "pending" }, ctx);
    expect(listedTasks.items).toHaveLength(1);

    const toggledTask = await executeAuraTool(
      "toggle_task",
      { titleMatch: "CS50", completed: true },
      ctx,
    );
    expect(toggledTask.ok).toBe(true);
    expect(toggledTask.action).toBe("completed_task");

    const reopenedTask = await executeAuraTool(
      "toggle_task",
      { titleMatch: "CS50", completed: false },
      ctx,
    );
    expect(reopenedTask.ok).toBe(true);
    expect(mock.tables.todos?.[0]?.status).toBe("not_started");

    const deletedTask = await executeAuraTool("delete_task", { titleMatch: "the CS50 task" }, ctx);
    expect(deletedTask.ok).toBe(true);
    expect(deletedTask.action).toBe("deleted_task");

    // Habits
    const addedHabit = await executeAuraTool("add_habit", { name: "Gym", frequency: "daily" }, ctx);
    expect(addedHabit.ok).toBe(true);
    const loggedHabit = await executeAuraTool("log_habit", { nameMatch: "gym" }, ctx);
    expect(loggedHabit.ok).toBe(true);
    const listedHabits = await executeAuraTool("list_habits", {}, ctx);
    expect(listedHabits.items?.[0]?.doneToday).toBe(true);
    const deletedHabit = await executeAuraTool("delete_habit", { nameMatch: "gym" }, ctx);
    expect(deletedHabit.ok).toBe(true);

    // Goals
    const addedGoal = await executeAuraTool(
      "add_goal",
      { title: "Ship Aura v2", category: "Career", progress: 20 },
      ctx,
    );
    expect(addedGoal.ok).toBe(true);
    const updatedGoal = await executeAuraTool(
      "update_goal_progress",
      { titleMatch: "ship aura", progress: 75 },
      ctx,
    );
    expect(updatedGoal.ok).toBe(true);
    expect(updatedGoal.item?.progress).toBe(75);
    const deletedGoal = await executeAuraTool("delete_goal", { titleMatch: "aura v2" }, ctx);
    expect(deletedGoal.ok).toBe(true);

    // Finances
    const addedFin = await executeAuraTool(
      "add_finance_entry",
      { title: "Groceries", amount: 500, type: "expense", category: "Food" },
      ctx,
    );
    expect(addedFin.ok).toBe(true);
    expect(addedFin.item?.amount).toBe(500);
    const listedFin = await executeAuraTool("list_finances", { type: "expense", limit: 10 }, ctx);
    expect(listedFin.items).toHaveLength(1);
    const deletedFin = await executeAuraTool("delete_finance_entry", { titleMatch: "groceries" }, ctx);
    expect(deletedFin.ok).toBe(true);

    // Meals
    const loggedMeal = await executeAuraTool(
      "log_meal",
      { name: "3 rotis and daal", mealType: "lunch", calories: 420, protein: 16 },
      ctx,
    );
    expect(loggedMeal.ok).toBe(true);
    const listedMeals = await executeAuraTool("list_meals", {}, ctx);
    expect(listedMeals.items).toHaveLength(1);
    const deletedMeal = await executeAuraTool("delete_meal", { nameMatch: "rotis" }, ctx);
    expect(deletedMeal.ok).toBe(true);
    const mealsAfter = await executeAuraTool("list_meals", {}, ctx);
    expect(mealsAfter.items).toHaveLength(0);

    // Calendar
    const addedEvent = await executeAuraTool(
      "add_calendar_event",
      { title: "Dentist appointment", date: "2026-12-31", startTime: "15:00", endTime: "16:00" },
      ctx,
    );
    expect(addedEvent.ok).toBe(true);
    expect(mock.tables.calendar_events?.[0]?.status).toBe("planned");
    const deletedEvent = await executeAuraTool("delete_calendar_event", { titleMatch: "dentist" }, ctx);
    expect(deletedEvent.ok).toBe(true);

    // Weekly habit must map to Postgres-valid schedule_type "interval" + interval_days: 7.
    const weeklyHabit = await executeAuraTool(
      "add_habit",
      { name: "Weekly review", frequency: "weekly" },
      ctx,
    );
    expect(weeklyHabit.ok).toBe(true);
    expect(mock.tables.habits?.at(-1)?.schedule_type).toBe("interval");
    expect(mock.tables.habits?.at(-1)?.interval_days).toBe(7);
  });

  it("handles ambiguous and not_found responses gracefully with clarification flag", async () => {
    const mock = createMockSupabase({
      todos: [
        { id: "00000000-0000-4000-8000-000000000001", user_id: "u1", title: "CS50 week 1", deleted_at: null },
        { id: "00000000-0000-4000-8000-000000000002", user_id: "u1", title: "CS50 week 2", deleted_at: null },
      ],
    });
    const ctx = { supabase: mock.client, userId: "u1", timeZone: "Asia/Kolkata", currency: "INR" };

    const ambRes = await executeAuraTool("delete_task", { titleMatch: "CS50" }, ctx);
    expect(ambRes.ok).toBe(false);
    expect(ambRes.needsClarification).toBe(true);
    expect(ambRes.matches).toHaveLength(2);

    const missRes = await executeAuraTool("delete_task", { titleMatch: "nonexistent item" }, ctx);
    expect(missRes.ok).toBe(false);
    expect(missRes.action).toBe("not_found");
  });
});
