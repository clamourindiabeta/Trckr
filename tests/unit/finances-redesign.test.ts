import { describe, expect, it } from "vitest";
import {
  computeCategorySpend,
  computeNoSpendDays,
  findTargetFinancialGoal,
  formatMonthHeading,
  getDefaultBudgets,
  getPresetDepositAmounts,
  isFinancialGoalCandidate,
  mapToBudgetBucket,
  shiftYearMonth,
} from "@/lib/finances/helpers";
import type { FinanceGoalOption, MoneyTransaction } from "@/types/finances";

function makeTx(overrides: Partial<MoneyTransaction> = {}): MoneyTransaction {
  return {
    id: "tx-1",
    user_id: "u-1",
    local_date: "2026-12-03",
    amount: 250,
    currency: "INR",
    type: "expense",
    category: "Food",
    note: "Lunch",
    source: "manual",
    created_at: "2026-12-03T10:00:00Z",
    updated_at: "2026-12-03T10:00:00Z",
    deleted_at: null,
    version: 1,
    ...overrides,
  };
}

describe("finances redesign helpers", () => {
  it("formats and shifts year-months safely across Dec/Jan boundary", () => {
    expect(formatMonthHeading("2026-12")).toBe("December 2026");
    expect(shiftYearMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftYearMonth("2027-01", -1)).toBe("2026-12");
    expect(getPresetDepositAmounts("INR")).toEqual([100, 500, 1000]);
    expect(getPresetDepositAmounts("USD")).toEqual([10, 50, 100]);
    expect(getDefaultBudgets("INR").Food).toBe(3000);
  });

  it("buckets category spending strictly per currency", () => {
    expect(mapToBudgetBucket("Groceries")).toBe("Food");
    expect(mapToBudgetBucket("Uber ride")).toBe("Transport");
    expect(mapToBudgetBucket("Phone recharge")).toBe("Bills");
    expect(mapToBudgetBucket("Transfer")).toBe("Other");

    const spend = computeCategorySpend(
      [
        makeTx({ id: "1", category: "Food", amount: 500 }),
        makeTx({ id: "2", category: "Groceries", amount: 300 }),
        makeTx({ id: "3", category: "Food", amount: 999, currency: "USD" }),
        makeTx({ id: "4", category: "Food", amount: 1200, type: "income" }),
      ],
      "INR",
    );

    expect(spend.Food).toBe(800);
    expect(spend.Transport).toBe(0);
  });

  it("computes no-spend days up to today and leaves future days unmarked", () => {
    const { days, noSpendCount } = computeNoSpendDays({
      yearMonth: "2026-12",
      today: "2026-12-05",
      currency: "INR",
      transactions: [
        makeTx({ local_date: "2026-12-02", amount: 400 }),
        makeTx({ local_date: "2026-12-04", amount: 1000, type: "income" }),
      ],
    });

    expect(days).toHaveLength(31);
    expect(days[0]?.status).toBe("no_spend"); // Dec 1
    expect(days[1]?.status).toBe("spent"); // Dec 2
    expect(days[3]?.status).toBe("no_spend"); // Dec 4 (income only = ₹0 expense)
    expect(days[5]?.status).toBe("future"); // Dec 6
    expect(noSpendCount).toBe(4);
  });

  it("matches explicit linked goal first, then keyword/category fallback", () => {
    const goals: FinanceGoalOption[] = [
      { id: "g-1", title: "Read 24 books", category: "Learning", current_value: 4, target_value: 24, unit: "books" },
      { id: "g-2", title: "Emergency Fund", category: "Savings", current_value: 3000, target_value: 10000, unit: "INR" },
    ];

    expect(isFinancialGoalCandidate(goals[0])).toBe(false);
    expect(isFinancialGoalCandidate(goals[1])).toBe(true);
    expect(findTargetFinancialGoal({ goals })?.id).toBe("g-2");
    expect(findTargetFinancialGoal({ goals, explicitGoalId: "g-1" })?.id).toBe("g-1");
  });
});
