import { describe, expect, it } from "vitest";
import {
  SCAN_MAX_FILE_BYTES,
  applyIndianMerchantAlias,
  isPossibleDuplicateTransaction,
  normalizeFinanceCategory,
  sanitizeScannedTransactions,
  validateScanImageFile,
} from "@/lib/validations/finance-scan";

describe("smart photo transaction scanner helpers", () => {
  it("validates scan image type and 5 MB limit", () => {
    expect(validateScanImageFile({ type: "image/jpeg", size: 2048 })).toBeNull();
    expect(validateScanImageFile({ type: "image/png", size: SCAN_MAX_FILE_BYTES })).toBeNull();
    expect(validateScanImageFile({ type: "image/webp", size: 1000 })).toBeNull();
    expect(validateScanImageFile({ type: "application/pdf", size: 1000 })).toBeTruthy();
    expect(validateScanImageFile({ type: "image/jpeg", size: SCAN_MAX_FILE_BYTES + 1 })).toMatch(/5 MB/);
  });

  it("maps merchant aliases and categories accurately including Transfer", () => {
    expect(applyIndianMerchantAlias("Bundl Technologies")).toEqual({
      note: "Bundl Technologies (Swiggy)",
      hintCategory: "Food",
    });
    expect(applyIndianMerchantAlias("One97")).toEqual({
      note: "One97 (Paytm)",
      hintCategory: "Bills",
    });
    expect(applyIndianMerchantAlias("Grofers India")).toEqual({
      note: "Grofers India (Blinkit)",
      hintCategory: "Food",
    });
    expect(normalizeFinanceCategory("Swiggy Dinner", "expense")).toBe("Food");
    expect(normalizeFinanceCategory("Transfer", "expense")).toBe("Transfer");
    expect(normalizeFinanceCategory("Salary credit", "income")).toBe("Income");
  });

  it("compares exact local_date + amount + type + trimmed lowercase note for duplicates", () => {
    const existing = [
      { local_date: "2026-12-28", amount: 40, type: "expense" as const, note: "Go Grab" },
    ];
    // Same date, same note, DIFFERENT amount -> NOT duplicate
    expect(
      isPossibleDuplicateTransaction(
        { local_date: "2026-12-28", amount: 25, type: "expense", note: "Go Grab" },
        existing,
      ),
    ).toBe(false);
    // Same date, same amount, DIFFERENT type -> NOT duplicate
    expect(
      isPossibleDuplicateTransaction(
        { local_date: "2026-12-28", amount: 40, type: "income", note: "Go Grab" },
        existing,
      ),
    ).toBe(false);
    // Exact match ignoring case & outer whitespace -> IS duplicate
    expect(
      isPossibleDuplicateTransaction(
        { local_date: "2026-12-28", amount: 40, type: "expense", note: "  go grab " },
        existing,
      ),
    ).toBe(true);
  });

  it("preserves exact decimals, sanitizes fenced JSON, and auto-unchecks exact duplicates", () => {
    const raw = `\`\`\`json
    [
      { "local_date": "2026-12-28", "amount": 478.80, "currency": "INR", "type": "expense", "category": "", "note": "Bundl Technologies", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 40, "type": "expense", "category": "Food", "note": "Go Grab" },
      { "local_date": "2026-12-28", "amount": 25, "type": "expense", "category": "Food", "note": "Go Grab" },
      { "local_date": "bad-date", "amount": "233", "type": "credit", "category": "Transfer", "note": "Amber Priyadarshi" }
    ]
    \`\`\``;

    const existing = [
      { local_date: "2026-12-28", amount: 40, type: "expense" as const, note: "Go Grab" },
    ];

    const out = sanitizeScannedTransactions(raw, "2026-12-29", "INR", existing);
    expect(out).toHaveLength(4);
    expect(out[0]).toMatchObject({
      amount: 478.8,
      note: "Bundl Technologies (Swiggy)",
      category: "Food",
      isDuplicate: false,
      selected: true,
    });
    expect(out[1]).toMatchObject({
      amount: 40,
      isDuplicate: true,
      selected: false,
    });
    expect(out[2]).toMatchObject({
      amount: 25,
      isDuplicate: false,
      selected: true,
    });
    expect(out[3]).toMatchObject({
      local_date: "2026-12-29",
      amount: 233,
      type: "income",
      category: "Transfer",
    });
  });

  it("parses all 9 dark-mode Google Pay transactions without merging duplicates", () => {
    const raw = `\`\`\`json
    [
      { "local_date": "2026-12-28", "amount": 1, "currency": "INR", "type": "income", "category": "Income", "note": "Google Pay rewards", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 40, "currency": "INR", "type": "expense", "category": "Food", "note": "Go Grab", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 25, "currency": "INR", "type": "expense", "category": "Food", "note": "Go Grab", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 10, "currency": "INR", "type": "expense", "category": "Transfer", "note": "Sachin Kumar", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 20, "currency": "INR", "type": "expense", "category": "Food", "note": "Go Grab", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 478.80, "currency": "INR", "type": "expense", "category": "Food", "note": "Dominos Pizza", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 233, "currency": "INR", "type": "income", "category": "Transfer", "note": "Amber Priyadarshi", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 460, "currency": "INR", "type": "expense", "category": "Food", "note": "Bundl Technologies pvt Ltd", "confidence": "high" },
      { "local_date": "2026-12-28", "amount": 60, "currency": "INR", "type": "income", "category": "Transfer", "note": "Shivam Yadav", "confidence": "high" }
    ]
    \`\`\``;

    const out = sanitizeScannedTransactions(raw, "2026-12-29", "INR", []);
    expect(out).toHaveLength(9);
    expect(out[0]).toMatchObject({ note: "Google Pay rewards", amount: 1, type: "income" });
    expect(out[1]).toMatchObject({ note: "Go Grab", amount: 40, type: "expense" });
    expect(out[2]).toMatchObject({ note: "Go Grab", amount: 25, type: "expense" });
    expect(out[3]).toMatchObject({ note: "Sachin Kumar", amount: 10, type: "expense", category: "Transfer" });
    expect(out[4]).toMatchObject({ note: "Go Grab", amount: 20, type: "expense" });
    expect(out[5]).toMatchObject({ note: "Dominos Pizza", amount: 478.8, type: "expense" });
    expect(out[6]).toMatchObject({ note: "Amber Priyadarshi", amount: 233, type: "income", category: "Transfer" });
    expect(out[7]).toMatchObject({ note: "Bundl Technologies pvt Ltd (Swiggy)", amount: 460, type: "expense", category: "Food" });
    expect(out[8]).toMatchObject({ note: "Shivam Yadav", amount: 60, type: "income", category: "Transfer" });
  });
});
