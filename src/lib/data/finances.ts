import { getCurrentProfile } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import {
  getDefaultBudgets,
  getMonthDateBounds,
  getMonthFromDate,
  isValidYearMonth,
} from "@/lib/finances/helpers";
import {
  calculateCurrencyTotals,
  mapSavingsDbError,
} from "@/lib/validations/finances";
import {
  MONEY_TX_SELECT_COLUMNS,
  SAVINGS_SELECT_COLUMNS,
  type FinanceGoalOption,
  type FinancesSavingsData,
  type MoneyBalanceRow,
  type MoneyTransaction,
  type SavingsJar,
  type SavingsJarWithProgress,
} from "@/types/finances";

export type FinancesLoadResult =
  | { ok: true; data: FinancesSavingsData }
  | { ok: false; reason: "unauthenticated" | "not_onboarded" | "error"; error?: string };

export async function getFinancesSavingsData(
  rawMonth?: string | null,
): Promise<FinancesLoadResult> {
  const { userId, profile, error: profileError } = await getCurrentProfile();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (profileError) return { ok: false, reason: "error", error: profileError };
  if (!profile || !profile.onboarded_at) {
    return { ok: false, reason: "not_onboarded" };
  }

  const timeZone = profile.timezone || "UTC";
  const supabase = await createClient();
  const errors: string[] = [];

  // Resolve authoritative user-local date first via rpc('my_today') (never toISOString()).
  const { data: rpcToday, error: todayError } = await supabase.rpc("my_today");
  const today =
    !todayError && typeof rpcToday === "string"
      ? (parseCalendarDate(rpcToday) ?? getToday(timeZone))
      : getToday(timeZone);

  const selectedMonth = isValidYearMonth(rawMonth)
    ? rawMonth.trim()
    : getMonthFromDate(today);
  const { start: monthStart, end: monthEnd } = getMonthDateBounds(selectedMonth);

  const [
    profileFinRes,
    jarsRes,
    progressRes,
    balanceRes,
    monthTxRes,
    recentTxRes,
    goalsRes,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("currency,custom_colours")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("savings")
      .select(SAVINGS_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true }),
    supabase
      .from("savings_progress")
      .select("id,saved,percentage")
      .eq("user_id", userId),
    supabase
      .from("money_balance")
      .select("currency,income,expense,balance")
      .eq("user_id", userId),
    supabase
      .from("money_transactions")
      .select(MONEY_TX_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("local_date", monthStart)
      .lte("local_date", monthEnd)
      .order("local_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("money_transactions")
      .select(MONEY_TX_SELECT_COLUMNS)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("local_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("goals")
      .select("id,title,category,current_value,target_value,unit")
      .eq("user_id", userId)
      .eq("status", "active")
      .is("deleted_at", null)
      .order("created_at", { ascending: true }),
  ]);

  const defaultCurrency =
    profileFinRes.data?.currency?.trim().toUpperCase() || "INR";

  const customColours =
    profileFinRes.data?.custom_colours &&
    typeof profileFinRes.data.custom_colours === "object" &&
    !Array.isArray(profileFinRes.data.custom_colours)
      ? (profileFinRes.data.custom_colours as Record<string, unknown>)
      : {};

  const rawBudgets =
    customColours.finance_budgets &&
    typeof customColours.finance_budgets === "object" &&
    !Array.isArray(customColours.finance_budgets)
      ? (customColours.finance_budgets as Record<string, unknown>)
      : {};

  const budgets = getDefaultBudgets(defaultCurrency);
  for (const key of Object.keys(budgets)) {
    const val = Number(rawBudgets[key]);
    if (Number.isFinite(val) && val > 0) {
      budgets[key] = Math.round(val);
    }
  }

  const rawLinks =
    customColours.savings_goal_links &&
    typeof customColours.savings_goal_links === "object" &&
    !Array.isArray(customColours.savings_goal_links)
      ? (customColours.savings_goal_links as Record<string, unknown>)
      : {};
  const jarGoalLinks: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawLinks)) {
    if (typeof v === "string" && v.trim()) {
      jarGoalLinks[k] = v.trim();
    }
  }

  if (jarsRes.error) {
    return {
      ok: false,
      reason: "error",
      error: mapSavingsDbError(jarsRes.error.message),
    };
  }
  if (progressRes.error) {
    errors.push("Could not load calculated savings progress right now.");
  }

  const progressById = new Map<string, { saved: number; percentage: number }>();
  if (!progressRes.error && progressRes.data) {
    for (const row of progressRes.data as unknown as Array<{
      id: string;
      saved: number | string;
      percentage: number | string;
    }>) {
      progressById.set(row.id, {
        saved: Number(row.saved ?? 0),
        percentage: Math.max(0, Math.min(100, Number(row.percentage ?? 0))),
      });
    }
  }

  const jars: SavingsJarWithProgress[] = ((jarsRes.data as unknown as SavingsJar[]) ?? []).map(
    (raw) => {
      const jar: SavingsJar = {
        ...raw,
        target_amount: Number(raw.target_amount),
        currency: (raw.currency || defaultCurrency).trim().toUpperCase(),
      };
      const prog = progressById.get(jar.id) ?? { saved: 0, percentage: 0 };
      return { jar, saved: prog.saved, percentage: prog.percentage };
    },
  );

  const moneyBalances: MoneyBalanceRow[] =
    !balanceRes.error && balanceRes.data
      ? (balanceRes.data as unknown as Array<Record<string, unknown>>).map((row) => ({
          currency: String(row.currency ?? defaultCurrency).trim().toUpperCase(),
          income: Number(row.income ?? 0),
          expense: Number(row.expense ?? 0),
          balance: Number(row.balance ?? 0),
        }))
      : [];

  const normalizeTx = (tx: MoneyTransaction): MoneyTransaction => ({
    ...tx,
    amount: Number(tx.amount),
    currency: (tx.currency || defaultCurrency).trim().toUpperCase(),
  });

  const monthTransactions: MoneyTransaction[] =
    !monthTxRes.error && monthTxRes.data
      ? (monthTxRes.data as unknown as MoneyTransaction[]).map(normalizeTx)
      : [];

  const recentTransactions: MoneyTransaction[] =
    !recentTxRes.error && recentTxRes.data
      ? (recentTxRes.data as unknown as MoneyTransaction[]).map(normalizeTx)
      : [];

  let monthlyIncome = 0;
  let monthlyExpense = 0;
  for (const tx of monthTransactions) {
    if (tx.currency !== defaultCurrency) continue;
    if (tx.type === "income") monthlyIncome += tx.amount;
    else monthlyExpense += tx.amount;
  }

  const goals: FinanceGoalOption[] =
    !goalsRes.error && goalsRes.data
      ? (goalsRes.data as unknown as Array<Record<string, unknown>>).map((g) => ({
          id: String(g.id),
          title: String(g.title ?? ""),
          category: typeof g.category === "string" ? g.category : null,
          current_value: Number(g.current_value ?? 0),
          target_value: Math.max(1, Number(g.target_value ?? 1)),
          unit: typeof g.unit === "string" ? g.unit : null,
        }))
      : [];

  return {
    ok: true,
    data: {
      today,
      selectedMonth,
      defaultCurrency,
      jars,
      currencyTotals: calculateCurrencyTotals(jars),
      moneyBalances,
      recentTransactions,
      monthTransactions,
      monthlyIncome: Math.round(monthlyIncome * 100) / 100,
      monthlyExpense: Math.round(monthlyExpense * 100) / 100,
      budgets,
      goals,
      jarGoalLinks,
      errors,
    },
  };
}
