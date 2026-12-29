import { describe, expect, it } from "vitest";
import {
  calculateCurrencyTotals,
  formatCurrencyAmount,
  mapSavingsDbError,
  validateSavingsJarInput,
  validateSavingsTxInput,
} from "@/lib/validations/finances";
import type { SavingsJarWithProgress } from "@/types/finances";

function makeJar(
  id: string,
  currency: string,
  saved: number,
  target: number,
): SavingsJarWithProgress {
  return {
    jar: {
      id,
      user_id: "u1",
      title: `Jar ${id}`,
      target_amount: target,
      currency,
      target_date: null,
      note: null,
      created_at: "",
      updated_at: "",
      deleted_at: null,
      version: 1,
    },
    saved,
    percentage: Math.min(100, (saved / target) * 100),
  };
}

describe("savings jar validation and currency isolation", () => {
  it("validates jars and rejects empty title, non-positive target, and bad currency", () => {
    expect(
      validateSavingsJarInput({
        title: "  Trip fund ",
        target_amount: "50000",
        currency: "inr",
        target_date: "2027-06-01",
        note: "",
      }).normalized,
    ).toEqual({
      title: "Trip fund",
      target_amount: 50000,
      currency: "INR",
      target_date: "2027-06-01",
      note: null,
    });

    const bad = validateSavingsJarInput({
      title: "",
      target_amount: "0",
      currency: "RUPEE",
      target_date: "2026-02-30",
      note: "",
    });
    expect(bad.normalized).toBeNull();
    expect(bad.errors.title).toBeTruthy();
    expect(bad.errors.target_amount).toBeTruthy();
    expect(bad.errors.currency).toBeTruthy();
    expect(bad.errors.target_date).toBeTruthy();
  });

  it("validates deposits and withdrawals strictly", () => {
    expect(
      validateSavingsTxInput({
        amount: "1250.5",
        type: "deposit",
        local_date: "2026-12-29",
        note: "Transfer",
      }).normalized,
    ).toEqual({
      amount: 1250.5,
      type: "deposit",
      local_date: "2026-12-29",
      note: "Transfer",
    });
    expect(
      validateSavingsTxInput({
        amount: "-5",
        type: "deposit",
        local_date: "2026-12-29",
        note: "",
      }).error,
    ).toBeTruthy();
    expect(
      validateSavingsTxInput({
        amount: "10",
        type: "refund",
        local_date: "2026-12-29",
        note: "",
      }).error,
    ).toBeTruthy();
  });

  it("never adds different currencies together", () => {
    const totals = calculateCurrencyTotals([
      makeJar("1", "INR", 10000, 50000),
      makeJar("2", "INR", 5000, 20000),
      makeJar("3", "USD", 200, 1000),
    ]);
    expect(totals).toEqual([
      { currency: "INR", totalSaved: 15000, totalTarget: 70000, jarCount: 2 },
      { currency: "USD", totalSaved: 200, totalTarget: 1000, jarCount: 1 },
    ]);
    expect(formatCurrencyAmount(1000, "USD")).toContain("1,000");
    expect(mapSavingsDbError("Failed to fetch")).toMatch(/no connection/i);
  });
});
