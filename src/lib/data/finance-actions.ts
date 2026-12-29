"use server";

import { revalidatePath } from "next/cache";
import { syncLinkedGoals } from "@/lib/data/goalSync";
import { createClient } from "@/lib/data/supabase/server";
import { isValidCalendarDate } from "@/lib/dates";
import {
  mapSavingsDbError,
  validateSavingsJarInput,
  validateSavingsTxInput,
  type SavingsJarFieldErrors,
  type SavingsJarFormInput,
} from "@/lib/validations/finances";
import { isValidUuid } from "@/lib/validations/habit";
import {
  MONEY_TX_SELECT_COLUMNS,
  SAVINGS_SELECT_COLUMNS,
  type AutoGoalSyncNotice,
  type MoneyTransaction,
  type MoneyTxType,
  type SavingsJar,
} from "@/types/finances";

export type SavingsJarActionResult =
  | { ok: true; jar: SavingsJar }
  | { ok: false; error: string; fieldErrors?: SavingsJarFieldErrors };

export async function createSavingsJarAction(
  input: SavingsJarFormInput,
): Promise<SavingsJarActionResult> {
  const { errors, normalized } = validateSavingsJarInput(input);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("savings")
    .insert({
      user_id: user.id,
      title: normalized.title,
      target_amount: normalized.target_amount,
      currency: normalized.currency,
      target_date: normalized.target_date,
      note: normalized.note,
    })
    .select(SAVINGS_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapSavingsDbError(error.message) : "Could not create jar.",
    };
  }

  const jar = data as unknown as SavingsJar;
  revalidatePath("/finances");
  return {
    ok: true,
    jar: { ...jar, target_amount: Number(jar.target_amount) },
  };
}

export async function updateSavingsJarAction(
  jarId: string,
  input: SavingsJarFormInput,
): Promise<SavingsJarActionResult> {
  if (!isValidUuid(jarId)) {
    return { ok: false, error: "Savings jar not found." };
  }

  const { errors, normalized } = validateSavingsJarInput(input);
  if (!normalized) {
    return {
      ok: false,
      error: "Please fix the highlighted fields and try again.",
      fieldErrors: errors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("savings")
    .update({
      title: normalized.title,
      target_amount: normalized.target_amount,
      currency: normalized.currency,
      target_date: normalized.target_date,
      note: normalized.note,
    })
    .eq("id", jarId)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .select(SAVINGS_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapSavingsDbError(error.message) : "Savings jar not found.",
    };
  }

  const jar = data as unknown as SavingsJar;
  revalidatePath("/finances");
  return {
    ok: true,
    jar: { ...jar, target_amount: Number(jar.target_amount) },
  };
}

export async function deleteSavingsJarAction(
  jarId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(jarId)) {
    return { ok: false, error: "Savings jar not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("savings")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", jarId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) {
    return { ok: false, error: mapSavingsDbError(error.message) };
  }

  revalidatePath("/finances");
  return { ok: true };
}

export async function restoreSavingsJarAction(
  jarId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(jarId)) {
    return { ok: false, error: "Savings jar not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("savings")
    .update({ deleted_at: null })
    .eq("id", jarId)
    .eq("user_id", user.id);

  if (error) {
    return { ok: false, error: mapSavingsDbError(error.message) };
  }

  revalidatePath("/finances");
  return { ok: true };
}

export async function addSavingsTransactionAction(input: {
  savings_id: string;
  amount: string;
  type: string;
  local_date: string;
  note: string;
}): Promise<
  { ok: true; goalSync: AutoGoalSyncNotice | null } | { ok: false; error: string }
> {
  if (!isValidUuid(input.savings_id)) {
    return { ok: false, error: "Savings jar not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  let dateToUse = input.local_date.trim();
  if (!dateToUse) {
    const { data: rpcToday } = await supabase.rpc("my_today");
    if (typeof rpcToday === "string") {
      dateToUse = rpcToday;
    }
  }

  const check = validateSavingsTxInput({
    amount: input.amount,
    type: input.type,
    local_date: dateToUse,
    note: input.note,
  });
  if (check.error || !check.normalized) {
    return { ok: false, error: check.error ?? "Invalid transaction." };
  }

  const { error } = await supabase.from("savings_transactions").insert({
    user_id: user.id,
    savings_id: input.savings_id,
    local_date: check.normalized.local_date,
    amount: check.normalized.amount,
    type: check.normalized.type,
    note: check.normalized.note,
  });

  if (error) {
    return { ok: false, error: mapSavingsDbError(error.message) };
  }

  const synced = await syncLinkedGoals(supabase, user.id, {
    kind: "savings",
    savingsId: input.savings_id,
  });
  const first = synced[0];
  const goalSync: AutoGoalSyncNotice | null = first
    ? {
        goalId: first.goalId,
        goalTitle: first.title,
        percentage: first.percentage,
      }
    : null;

  revalidatePath("/finances");
  return { ok: true, goalSync };
}

export async function addMoneyTransactionAction(input: {
  local_date: string;
  amount: string;
  currency: string;
  type: MoneyTxType;
  category: string;
  note: string;
}): Promise<
  | { ok: true; tx: MoneyTransaction; goalSync: AutoGoalSyncNotice | null }
  | { ok: false; error: string }
> {
  if (input.type !== "income" && input.type !== "expense") {
    return { ok: false, error: "Choose income or expense." };
  }
  const amount = Number(input.amount.trim());
  if (!input.amount.trim() || !Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: "Enter an amount greater than 0." };
  }
  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "Use a valid 3-letter currency code." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  let dateToUse = input.local_date.trim();
  if (!isValidCalendarDate(dateToUse)) {
    const { data: rpcToday } = await supabase.rpc("my_today");
    if (typeof rpcToday !== "string") {
      return { ok: false, error: "Choose a valid date." };
    }
    dateToUse = rpcToday;
  }

  const cleanAmount = Math.round(amount * 100) / 100;
  const { data, error } = await supabase
    .from("money_transactions")
    .insert({
      user_id: user.id,
      local_date: dateToUse,
      amount: cleanAmount,
      currency,
      type: input.type,
      category: input.category.trim().slice(0, 48) || null,
      note: input.note.trim().slice(0, 240) || null,
      source: "manual",
    })
    .select(MONEY_TX_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapSavingsDbError(error.message) : "Could not save transaction.",
    };
  }

  const rawTx = data as unknown as MoneyTransaction;
  const tx: MoneyTransaction = { ...rawTx, amount: Number(rawTx.amount) };

  const synced = await syncLinkedGoals(supabase, user.id, { kind: "money" });
  const first = synced[0];
  const goalSync: AutoGoalSyncNotice | null = first
    ? {
        goalId: first.goalId,
        goalTitle: first.title,
        percentage: first.percentage,
      }
    : null;

  revalidatePath("/finances");
  return { ok: true, tx, goalSync };
}

export async function deleteMoneyTransactionAction(
  txId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(txId)) {
    return { ok: false, error: "Transaction not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { error } = await supabase
    .from("money_transactions")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", txId)
    .eq("user_id", user.id)
    .is("deleted_at", null);

  if (error) return { ok: false, error: mapSavingsDbError(error.message) };
  revalidatePath("/finances");
  return { ok: true };
}

export async function restoreMoneyTransactionAction(
  txId: string,
): Promise<{ ok: true; tx: MoneyTransaction } | { ok: false; error: string }> {
  if (!isValidUuid(txId)) {
    return { ok: false, error: "Transaction not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await supabase
    .from("money_transactions")
    .update({ deleted_at: null })
    .eq("id", txId)
    .eq("user_id", user.id)
    .select(MONEY_TX_SELECT_COLUMNS)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      error: error ? mapSavingsDbError(error.message) : "Could not restore transaction.",
    };
  }
  const rawTx = data as unknown as MoneyTransaction;
  revalidatePath("/finances");
  return { ok: true, tx: { ...rawTx, amount: Number(rawTx.amount) } };
}

export async function saveFinanceBudgetsAction(
  budgets: Record<string, number>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const currentColours =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const sanitized: Record<string, number> = {};
  for (const [key, val] of Object.entries(budgets)) {
    if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
      sanitized[key] = Math.round(val);
    }
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...currentColours,
        finance_budgets: sanitized,
      },
    })
    .eq("user_id", user.id);

  if (error) return { ok: false, error: mapSavingsDbError(error.message) };
  revalidatePath("/finances");
  return { ok: true };
}

export async function saveJarGoalLinkAction(
  jarId: string,
  goalId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(jarId)) {
    return { ok: false, error: "Savings jar not found." };
  }
  if (goalId && !isValidUuid(goalId)) {
    return { ok: false, error: "Selected goal not found." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: existing } = await supabase
    .from("profiles")
    .select("custom_colours")
    .eq("user_id", user.id)
    .maybeSingle();

  const currentColours =
    existing?.custom_colours &&
    typeof existing.custom_colours === "object" &&
    !Array.isArray(existing.custom_colours)
      ? (existing.custom_colours as Record<string, unknown>)
      : {};

  const currentLinks =
    currentColours.savings_goal_links &&
    typeof currentColours.savings_goal_links === "object" &&
    !Array.isArray(currentColours.savings_goal_links)
      ? { ...(currentColours.savings_goal_links as Record<string, unknown>) }
      : {};

  if (goalId) {
    currentLinks[jarId] = goalId;
  } else {
    delete currentLinks[jarId];
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      custom_colours: {
        ...currentColours,
        savings_goal_links: currentLinks,
      },
    })
    .eq("user_id", user.id);

  if (error) return { ok: false, error: mapSavingsDbError(error.message) };
  revalidatePath("/finances");
  return { ok: true };
}

export interface SaveScannedTransactionInput {
  local_date: string;
  amount: number;
  currency: string;
  type: MoneyTxType;
  category: string;
  note: string;
}

/**
 * Bulk-inserts user-reviewed transactions into `public.money_transactions`
 * with `source = 'photo_scan'`, falling back to `rpc('my_today')` for blank dates.
 */
export async function saveScannedTransactionsAction(
  items: ReadonlyArray<SaveScannedTransactionInput>,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: "Select at least one transaction to save." };
  }
  if (items.length > 100) {
    return { ok: false, error: "You can save up to 100 transactions at once." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: "Your session expired. Please sign in again." };
  }

  const { data: rpcToday } = await supabase.rpc("my_today");
  const fallbackDate = typeof rpcToday === "string" ? rpcToday : null;

  const rows: Array<{
    user_id: string;
    local_date: string;
    amount: number;
    currency: string;
    type: MoneyTxType;
    category: string | null;
    note: string | null;
    source: string;
  }> = [];

  for (const item of items) {
    if (!Number.isFinite(item.amount) || item.amount <= 0) {
      return {
        ok: false,
        error: "Every selected transaction needs an amount greater than 0.",
      };
    }
    if (item.type !== "income" && item.type !== "expense") {
      return { ok: false, error: "Choose income or expense for every row." };
    }
    const rawDate = item.local_date.trim();
    const localDate = isValidCalendarDate(rawDate) ? rawDate : fallbackDate;
    if (!localDate) {
      return { ok: false, error: "Provide a valid YYYY-MM-DD date for every row." };
    }
    const currency = item.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      return {
        ok: false,
        error: "Use a valid 3-letter currency code (e.g. INR).",
      };
    }

    rows.push({
      user_id: user.id,
      local_date: localDate,
      amount: Math.round(item.amount * 100) / 100,
      currency,
      type: item.type,
      category: item.category.trim().slice(0, 48) || null,
      note: item.note.trim().slice(0, 240) || null,
      source: "photo_scan",
    });
  }

  const { error } = await supabase.from("money_transactions").insert(rows);
  if (error) {
    return { ok: false, error: mapSavingsDbError(error.message) };
  }

  await syncLinkedGoals(supabase, user.id, { kind: "money" });
  revalidatePath("/finances");
  return { ok: true, count: rows.length };
}
