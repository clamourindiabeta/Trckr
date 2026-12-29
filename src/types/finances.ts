import type { CalendarDate } from "@/types/date";

export type SavingsTxType = "deposit" | "withdrawal";
export type MoneyTxType = "income" | "expense";

/** Exact columns of `public.money_transactions` from docs/schema.sql. */
export interface MoneyTransaction {
  id: string;
  user_id: string;
  local_date: CalendarDate;
  amount: number;
  currency: string;
  type: MoneyTxType;
  category: string | null;
  note: string | null;
  source: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Calculated row from `public.money_balance` view. */
export interface MoneyBalanceRow {
  currency: string;
  income: number;
  expense: number;
  balance: number;
}

export interface ScannedTransactionDraft {
  clientId: string;
  local_date: CalendarDate;
  amount: number;
  currency: string;
  type: MoneyTxType;
  category: string;
  note: string;
  confidence: "high" | "medium" | "low";
  isDuplicate: boolean;
  selected: boolean;
}

/** Exact columns of `public.savings` from docs/schema.sql. */
export interface SavingsJar {
  id: string;
  user_id: string;
  title: string;
  target_amount: number;
  currency: string;
  target_date: CalendarDate | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}

/** Calculated fields from `public.savings_progress` view. */
export interface SavingsJarWithProgress {
  jar: SavingsJar;
  saved: number;
  percentage: number;
}

export interface CurrencySavedTotal {
  currency: string;
  totalSaved: number;
  totalTarget: number;
  jarCount: number;
}

export interface FinanceGoalOption {
  id: string;
  title: string;
  category: string | null;
  current_value: number;
  target_value: number;
  unit: string | null;
}

export interface AutoGoalSyncNotice {
  goalId: string;
  goalTitle: string;
  percentage: number;
}

export interface FinancesSavingsData {
  today: CalendarDate;
  selectedMonth: string; // YYYY-MM
  defaultCurrency: string;
  jars: SavingsJarWithProgress[];
  currencyTotals: CurrencySavedTotal[];
  moneyBalances: MoneyBalanceRow[];
  recentTransactions: MoneyTransaction[];
  monthTransactions: MoneyTransaction[];
  monthlyIncome: number;
  monthlyExpense: number;
  budgets: Record<string, number>;
  goals: FinanceGoalOption[];
  jarGoalLinks: Record<string, string>;
  errors: string[];
}

export const MONEY_TX_SELECT_COLUMNS = [
  "id",
  "user_id",
  "local_date",
  "amount",
  "currency",
  "type",
  "category",
  "note",
  "source",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");

export const SAVINGS_SELECT_COLUMNS = [
  "id",
  "user_id",
  "title",
  "target_amount",
  "currency",
  "target_date",
  "note",
  "created_at",
  "updated_at",
  "deleted_at",
  "version",
].join(",");
