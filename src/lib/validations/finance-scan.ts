import { isValidCalendarDate } from "@/lib/dates";
import type { CalendarDate } from "@/types/date";
import type {
  MoneyTxType,
  ScannedTransactionDraft,
} from "@/types/finances";

export const SCAN_MAX_FILE_BYTES = 5_242_880; // 5 MB
export const SCAN_ALLOWED_MIME_TYPES: ReadonlyArray<string> = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const FINANCE_CATEGORIES: ReadonlyArray<string> = [
  "Food",
  "Transport",
  "Shopping",
  "Bills",
  "Entertainment",
  "Health",
  "Education",
  "Income",
  "Transfer",
  "Other",
];

export function validateScanImageFile(file: {
  type: string;
  size: number;
}): string | null {
  const mime = file.type.trim().toLowerCase();
  if (!(SCAN_ALLOWED_MIME_TYPES as ReadonlyArray<string>).includes(mime)) {
    return "Upload a JPG, PNG, or WebP image.";
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return "The selected image file is empty.";
  }
  if (file.size > SCAN_MAX_FILE_BYTES) {
    return "Image must be 5 MB or smaller.";
  }
  return null;
}

export function normalizeFinanceCategory(raw: unknown, type: MoneyTxType): string {
  if (typeof raw !== "string" || !raw.trim()) {
    return type === "income" ? "Income" : "Other";
  }
  const lowered = raw.trim().toLowerCase();
  const match = FINANCE_CATEGORIES.find((cat) => cat.toLowerCase() === lowered);
  if (match) return match;
  if (/food|cafe|restaurant|swiggy|zomato|grocery|coffee|dinner|lunch|meal/.test(lowered)) return "Food";
  if (/uber|ola|cab|metro|bus|train|flight|fuel|petrol|travel|transport/.test(lowered)) return "Transport";
  if (/amazon|flipkart|mall|shop|clothes|myntra|store|purchase/.test(lowered)) return "Shopping";
  if (/bill|rent|electric|water|wifi|broadband|recharge|mobile|utility/.test(lowered)) return "Bills";
  if (/movie|netflix|spotify|game|concert|cinema|entertain/.test(lowered)) return "Entertainment";
  if (/pharmacy|hospital|doctor|clinic|gym|medicine|health/.test(lowered)) return "Health";
  if (/course|book|school|college|tuition|udemy|education/.test(lowered)) return "Education";
  if (/salary|refund|cashback|credit|dividend|received|income/.test(lowered)) return "Income";
  if (/transfer|person|upi circle|peer|sent to|received from/.test(lowered)) return "Transfer";
  return type === "income" ? "Income" : "Other";
}

/** Deterministic Indian UPI parent-company alias enrichment. */
export function applyIndianMerchantAlias(rawNote: string): {
  note: string;
  hintCategory: string | null;
} {
  const note = rawNote.trim();
  const lower = note.toLowerCase();

  if (lower.includes("bundl technologies") && !lower.includes("swiggy")) {
    return { note: `${note} (Swiggy)`, hintCategory: "Food" };
  }
  if (lower.includes("eternal") && !lower.includes("zomato")) {
    return { note: `${note} (Zomato)`, hintCategory: "Food" };
  }
  if (lower.includes("one97") && !lower.includes("paytm")) {
    return { note: `${note} (Paytm)`, hintCategory: "Bills" };
  }
  if (lower.includes("grofers") && !lower.includes("blinkit")) {
    return { note: `${note} (Blinkit)`, hintCategory: "Food" };
  }
  return { note, hintCategory: null };
}

function normalizeNoteForCompare(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export interface ExistingTransactionKey {
  local_date: string;
  amount: number;
  type: MoneyTxType;
  note: string | null;
}

/**
 * Exact duplicate check comparing local_date + exact amount + type + trimmed lowercase note.
 * Keeps distinct same-day transactions (e.g. Go Grab ₹40 and ₹25) cleanly separated.
 */
export function isPossibleDuplicateTransaction(
  candidate: { local_date: string; amount: number; type: MoneyTxType; note: string },
  existing: ReadonlyArray<ExistingTransactionKey>,
): boolean {
  const candNote = normalizeNoteForCompare(candidate.note);
  return existing.some((row) => {
    if (row.local_date !== candidate.local_date) return false;
    if (row.type !== candidate.type) return false;
    if (Math.abs(Number(row.amount) - candidate.amount) >= 0.005) return false;
    return normalizeNoteForCompare(row.note) === candNote;
  });
}

function extractJsonArrayString(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("[");
  const end = candidate.lastIndexOf("]");
  if (start !== -1 && end !== -1 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

export function sanitizeScannedTransactions(
  rawText: string,
  fallbackDate: CalendarDate,
  defaultCurrency: string,
  existingRows: ReadonlyArray<ExistingTransactionKey> = [],
): ScannedTransactionDraft[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonArrayString(rawText));
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];
  const safeCurrency = /^[A-Z]{3}$/.test(defaultCurrency.toUpperCase())
    ? defaultCurrency.toUpperCase()
    : "INR";

  const results: ScannedTransactionDraft[] = [];

  for (let i = 0; i < parsed.length && results.length < 100; i += 1) {
    const entry = parsed[i];
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;

    const rawAmount =
      typeof obj.amount === "number"
        ? obj.amount
        : typeof obj.amount === "string"
          ? Number(obj.amount.replace(/[^0-9.-]/g, ""))
          : Number.NaN;
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) continue;
    const amount = Math.round(rawAmount * 100) / 100;

    const rawType = typeof obj.type === "string" ? obj.type.trim().toLowerCase() : "";
    const type: MoneyTxType =
      rawType === "income" || rawType === "credit" || rawType === "received"
        ? "income"
        : "expense";

    const rawDate = typeof obj.local_date === "string" ? obj.local_date.trim() : "";
    const localDate: CalendarDate = isValidCalendarDate(rawDate)
      ? (rawDate as CalendarDate)
      : fallbackDate;

    const rawCur =
      typeof obj.currency === "string" ? obj.currency.trim().toUpperCase() : "";
    const currency = /^[A-Z]{3}$/.test(rawCur) ? rawCur : safeCurrency;

    const rawNote =
      typeof obj.note === "string" ? obj.note.trim().slice(0, 200) : "";
    const aliased = applyIndianMerchantAlias(rawNote);
    const note = aliased.note.slice(0, 240);

    const rawConf =
      typeof obj.confidence === "string" ? obj.confidence.trim().toLowerCase() : "";
    const confidence: "high" | "medium" | "low" =
      rawConf === "high" || rawConf === "low" ? rawConf : "medium";

    const category = normalizeFinanceCategory(
      obj.category || aliased.hintCategory,
      type,
    );
    const isDuplicate = isPossibleDuplicateTransaction(
      { local_date: localDate, amount, type, note },
      existingRows,
    );

    results.push({
      clientId: `scan-${i}-${localDate}-${amount}`,
      local_date: localDate,
      amount,
      currency,
      type,
      category,
      note,
      confidence,
      isDuplicate,
      selected: !isDuplicate,
    });
  }

  return results;
}
