import { isValidCalendarDate } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";
import type {
  CurrencySavedTotal,
  SavingsJarWithProgress,
  SavingsTxType,
} from "@/types/finances";

export const COMMON_CURRENCIES: ReadonlyArray<string> = [
  "INR",
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "AUD",
  "CAD",
];

export interface SavingsJarFormInput {
  title: string;
  target_amount: string;
  currency: string;
  target_date: string;
  note: string;
}

export interface SavingsJarFieldErrors {
  title?: string;
  target_amount?: string;
  currency?: string;
  target_date?: string;
  note?: string;
}

export function isSavingsTxType(value: string): value is SavingsTxType {
  return value === "deposit" || value === "withdrawal";
}

export function validateSavingsJarInput(input: SavingsJarFormInput): {
  errors: SavingsJarFieldErrors;
  normalized: {
    title: string;
    target_amount: number;
    currency: string;
    target_date: CalendarDate | null;
    note: string | null;
  } | null;
} {
  const errors: SavingsJarFieldErrors = {};

  const title = input.title.trim();
  if (!title) {
    errors.title = "Enter a jar title.";
  } else if (title.length > 120) {
    errors.title = "Title must be 120 characters or fewer.";
  }

  const target = Number(input.target_amount.trim());
  if (!input.target_amount.trim() || !Number.isFinite(target) || target <= 0) {
    errors.target_amount = "Target amount must be greater than 0.";
  }

  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    errors.currency = "Use a 3-letter currency code (e.g. INR, USD).";
  }

  let targetDate: CalendarDate | null = null;
  const rawDate = input.target_date.trim();
  if (rawDate) {
    if (!isValidCalendarDate(rawDate)) {
      errors.target_date = "Choose a valid target date.";
    } else {
      targetDate = rawDate as CalendarDate;
    }
  }

  const note = input.note.trim() || null;
  if (note && note.length > 1000) {
    errors.note = "Note must be 1,000 characters or fewer.";
  }

  if (Object.keys(errors).length > 0) {
    return { errors, normalized: null };
  }

  return {
    errors,
    normalized: {
      title,
      target_amount: Math.round(target * 100) / 100,
      currency,
      target_date: targetDate,
      note,
    },
  };
}

export function validateSavingsTxInput(input: {
  amount: string;
  type: string;
  local_date: string;
  note: string;
}): {
  error: string | null;
  normalized: {
    amount: number;
    type: SavingsTxType;
    local_date: CalendarDate;
    note: string | null;
  } | null;
} {
  if (!isSavingsTxType(input.type)) {
    return { error: "Choose deposit or withdrawal.", normalized: null };
  }
  const amount = Number(input.amount.trim());
  if (!input.amount.trim() || !Number.isFinite(amount) || amount <= 0) {
    return { error: "Enter an amount greater than 0.", normalized: null };
  }
  const rawDate = input.local_date.trim();
  if (!isValidCalendarDate(rawDate)) {
    return { error: "Choose a valid date (YYYY-MM-DD).", normalized: null };
  }
  const note = input.note.trim() || null;
  if (note && note.length > 500) {
    return { error: "Note must be 500 characters or fewer.", normalized: null };
  }

  return {
    error: null,
    normalized: {
      amount: Math.round(amount * 100) / 100,
      type: input.type,
      local_date: rawDate as CalendarDate,
      note,
    },
  };
}

/** Groups saved & target totals strictly per currency (never mixes currencies). */
export function calculateCurrencyTotals(
  jars: ReadonlyArray<SavingsJarWithProgress>,
): CurrencySavedTotal[] {
  const map = new Map<string, CurrencySavedTotal>();
  for (const item of jars) {
    const code = item.jar.currency.trim().toUpperCase();
    const existing = map.get(code) ?? {
      currency: code,
      totalSaved: 0,
      totalTarget: 0,
      jarCount: 0,
    };
    existing.totalSaved = Math.round((existing.totalSaved + item.saved) * 100) / 100;
    existing.totalTarget =
      Math.round((existing.totalTarget + item.jar.target_amount) * 100) / 100;
    existing.jarCount += 1;
    map.set(code, existing);
  }
  return [...map.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export function formatCurrencyAmount(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase() || "INR";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString()}`;
  }
}

export function mapSavingsDbError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No connection right now. Your text is still here — please try again.";
  }
  if (normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "You do not have permission to update this savings jar.";
  }
  if (normalized.includes("target_amount") || normalized.includes("amount")) {
    return "Amount must be greater than 0.";
  }
  return "Could not save right now. Please try again.";
}
