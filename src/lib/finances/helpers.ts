import type { CalendarDate } from "@/types/date";
import type { FinanceGoalOption, MoneyTransaction } from "@/types/finances";

export const BUDGET_CATEGORIES: ReadonlyArray<string> = [
  "Food",
  "Transport",
  "Shopping",
  "Bills",
  "Other",
];

export const QUICK_ADD_CATEGORIES: ReadonlyArray<string> = [
  "Food",
  "Transport",
  "Shopping",
  "Bills",
  "Salary",
  "Freelance",
  "Transfer",
  "Other",
];

export const DEFAULT_CATEGORY_BUDGETS_INR: Readonly<Record<string, number>> = {
  Food: 3000,
  Transport: 1500,
  Shopping: 2500,
  Bills: 2000,
  Other: 1500,
};

export const DEFAULT_CATEGORY_BUDGETS_OTHER: Readonly<Record<string, number>> = {
  Food: 300,
  Transport: 150,
  Shopping: 250,
  Bills: 200,
  Other: 150,
};

export function getDefaultBudgets(currency: string): Record<string, number> {
  const code = currency.trim().toUpperCase();
  return code === "INR" || code === "JPY"
    ? { ...DEFAULT_CATEGORY_BUDGETS_INR }
    : { ...DEFAULT_CATEGORY_BUDGETS_OTHER };
}

export function getPresetDepositAmounts(currency: string): number[] {
  const code = currency.trim().toUpperCase();
  return code === "INR" || code === "JPY" ? [100, 500, 1000] : [10, 50, 100];
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function isValidYearMonth(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.trim());
}

export function getMonthFromDate(dateStr: CalendarDate): string {
  return dateStr.slice(0, 7);
}

export function formatMonthHeading(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) return yearMonth;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  return `${MONTH_NAMES[monthIdx] ?? match[2]} ${year}`;
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) return yearMonth;
  const base = Number(match[1]) * 12 + (Number(match[2]) - 1) + deltaMonths;
  const nextYear = Math.floor(base / 12);
  const nextMonth = (base % 12) + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

export function getDaysInYearMonth(yearMonth: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) return 30;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getMonthDateBounds(yearMonth: string): {
  start: CalendarDate;
  end: CalendarDate;
} {
  const days = getDaysInYearMonth(yearMonth);
  return {
    start: `${yearMonth}-01` as CalendarDate,
    end: `${yearMonth}-${String(days).padStart(2, "0")}` as CalendarDate,
  };
}

/** Normalizes any transaction category into one of the 5 budget buckets. */
export function mapToBudgetBucket(category: string | null | undefined): string {
  const lower = (category ?? "").trim().toLowerCase();
  if (!lower) return "Other";
  if (lower.includes("food") || lower.includes("grocer") || lower.includes("mess") || lower.includes("dining") || lower.includes("cafe")) {
    return "Food";
  }
  if (lower.includes("transport") || lower.includes("travel") || lower.includes("uber") || lower.includes("metro") || lower.includes("fuel") || lower.includes("cab")) {
    return "Transport";
  }
  if (lower.includes("shop") || lower.includes("cloth") || lower.includes("amazon") || lower.includes("flipkart")) {
    return "Shopping";
  }
  if (lower.includes("bill") || lower.includes("rent") || lower.includes("utilit") || lower.includes("recharge") || lower.includes("subscr")) {
    return "Bills";
  }
  return "Other";
}

/** Computes monthly expense totals per budget bucket for a single currency. */
export function computeCategorySpend(
  transactions: ReadonlyArray<MoneyTransaction>,
  currency: string,
): Record<string, number> {
  const code = currency.trim().toUpperCase();
  const spend: Record<string, number> = {
    Food: 0,
    Transport: 0,
    Shopping: 0,
    Bills: 0,
    Other: 0,
  };

  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (tx.currency.trim().toUpperCase() !== code) continue;
    const bucket = mapToBudgetBucket(tx.category);
    spend[bucket] = Math.round(((spend[bucket] ?? 0) + tx.amount) * 100) / 100;
  }

  return spend;
}

export interface DaySpendState {
  day: number;
  date: CalendarDate;
  status: "no_spend" | "spent" | "future";
  expenseTotal: number;
}

/** Builds day-by-day no-spend tracker states (₹0 expense past/current days light up). */
export function computeNoSpendDays(params: {
  yearMonth: string;
  today: CalendarDate;
  transactions: ReadonlyArray<MoneyTransaction>;
  currency: string;
}): { days: DaySpendState[]; noSpendCount: number } {
  const totalDays = getDaysInYearMonth(params.yearMonth);
  const code = params.currency.trim().toUpperCase();
  const spentByDate = new Map<string, number>();

  for (const tx of params.transactions) {
    if (tx.type !== "expense") continue;
    if (tx.currency.trim().toUpperCase() !== code) continue;
    spentByDate.set(
      tx.local_date,
      (spentByDate.get(tx.local_date) ?? 0) + tx.amount,
    );
  }

  const days: DaySpendState[] = [];
  let noSpendCount = 0;

  for (let d = 1; d <= totalDays; d++) {
    const dateStr = `${params.yearMonth}-${String(d).padStart(2, "0")}` as CalendarDate;
    const spent = Math.round((spentByDate.get(dateStr) ?? 0) * 100) / 100;
    if (dateStr > params.today) {
      days.push({ day: d, date: dateStr, status: "future", expenseTotal: 0 });
    } else if (spent === 0) {
      noSpendCount += 1;
      days.push({ day: d, date: dateStr, status: "no_spend", expenseTotal: 0 });
    } else {
      days.push({ day: d, date: dateStr, status: "spent", expenseTotal: spent });
    }
  }

  return { days, noSpendCount };
}

const FINANCIAL_KEYWORDS = /\b(save|saving|savings|jar|fund|emergency|income|money|finance|budget|deposit|wealth|invest|corpus)\b/i;

export function isFinancialGoalCandidate(goal: {
  title: string;
  category: string | null;
}): boolean {
  const cat = (goal.category ?? "").trim().toLowerCase();
  if (cat === "finance" || cat === "finances" || cat === "savings" || cat === "money") {
    return true;
  }
  return FINANCIAL_KEYWORDS.test(goal.title);
}

/** Finds linked goal first; otherwise falls back to active financial goals by category/title. */
export function findTargetFinancialGoal(params: {
  goals: ReadonlyArray<FinanceGoalOption>;
  explicitGoalId?: string | null;
}): FinanceGoalOption | null {
  if (params.explicitGoalId) {
    const exact = params.goals.find((g) => g.id === params.explicitGoalId);
    if (exact) return exact;
  }
  return params.goals.find((g) => isFinancialGoalCandidate(g)) ?? null;
}
