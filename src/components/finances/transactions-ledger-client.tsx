"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  deleteMoneyTransactionAction,
  restoreMoneyTransactionAction,
} from "@/lib/data/finance-actions";
import { formatDateByPattern } from "@/lib/dates";
import {
  formatMonthHeading,
  shiftYearMonth,
} from "@/lib/finances/helpers";
import { cn } from "@/lib/utils/cn";
import { formatCurrencyAmount } from "@/lib/validations/finances";
import type { SupportedDateFormat } from "@/types/date";
import type { MoneyTransaction } from "@/types/finances";

export interface TransactionsLedgerClientProps {
  initialTransactions: MoneyTransaction[];
  selectedMonth: string;
  defaultCurrency: string;
  dateFormat: SupportedDateFormat;
}

type TxTypeFilter = "all" | "expense" | "income";
type TxSortOption = "newest" | "oldest" | "highest" | "lowest";

export function TransactionsLedgerClient({
  initialTransactions,
  selectedMonth,
  defaultCurrency,
  dateFormat,
}: TransactionsLedgerClientProps) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();
  const { toasts, show, dismiss } = useToast();

  const [transactions, setTransactions] = useState<MoneyTransaction[]>(initialTransactions);
  const [prevMonth, setPrevMonth] = useState(selectedMonth);
  if (selectedMonth !== prevMonth) {
    setPrevMonth(selectedMonth);
    setTransactions(initialTransactions);
  }

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TxTypeFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sortBy, setSortBy] = useState<TxSortOption>("newest");

  const summary = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const tx of transactions) {
      if (tx.currency !== defaultCurrency) continue;
      if (tx.type === "income") totalIn += tx.amount;
      else totalOut += tx.amount;
    }
    return {
      totalIn: Math.round(totalIn * 100) / 100,
      totalOut: Math.round(totalOut * 100) / 100,
      net: Math.round((totalIn - totalOut) * 100) / 100,
    };
  }, [transactions, defaultCurrency]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      if (tx.category?.trim()) set.add(tx.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const visibleTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = transactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (categoryFilter !== "all" && (tx.category ?? "") !== categoryFilter) return false;
      if (q) {
        const hay = `${tx.note ?? ""} ${tx.category ?? ""} ${tx.source ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "oldest") {
        return a.local_date.localeCompare(b.local_date) || a.created_at.localeCompare(b.created_at);
      }
      if (sortBy === "highest") {
        return b.amount - a.amount || b.local_date.localeCompare(a.local_date);
      }
      if (sortBy === "lowest") {
        return a.amount - b.amount || b.local_date.localeCompare(a.local_date);
      }
      return b.local_date.localeCompare(a.local_date) || b.created_at.localeCompare(a.created_at);
    });
  }, [transactions, searchQuery, typeFilter, categoryFilter, sortBy]);

  const handleDelete = async (tx: MoneyTransaction) => {
    const prev = transactions;
    setTransactions((list) => list.filter((row) => row.id !== tx.id));
    const res = await deleteMoneyTransactionAction(tx.id);
    if (!res.ok) {
      setTransactions(prev);
      show({ message: res.error, tone: "error" });
      return;
    }
    router.refresh();
    show({
      message: `Deleted ${tx.note ?? tx.category ?? "transaction"}.`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreMoneyTransactionAction(tx.id).then((restored) => {
          if (restored.ok) {
            setTransactions((list) => [restored.tx, ...list]);
            router.refresh();
          }
        });
      },
    });
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || typeFilter !== "all" || categoryFilter !== "all";

  return (
    <div className="flex flex-col gap-5 pb-10">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl dark:border-white/12 dark:bg-[#0B1210]/65 tablet:p-6">
        <div className="flex flex-col gap-3 laptop:flex-row laptop:items-center laptop:justify-between">
          <div className="flex flex-col gap-1.5">
            <Link
              href={`/finances?month=${encodeURIComponent(selectedMonth)}`}
              className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:underline dark:text-[#9BD5B8]"
            >
              <span aria-hidden="true">←</span>
              <span>Back to Finances</span>
            </Link>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-heading text-3xl font-medium tracking-tight text-ink dark:text-white/95">
                All transactions
              </h1>
              <div className="inline-flex min-h-[38px] items-center gap-0.5 rounded-full border border-divider/80 bg-[var(--paper)]/80 px-1 dark:border-white/12 dark:bg-white/[0.08]">
                <IconButton
                  aria-label="Previous month"
                  variant="ghost"
                  className="h-8 w-8 min-h-0 rounded-full p-0 dark:text-white/80 dark:hover:bg-white/10"
                  onClick={() =>
                    router.push(
                      `/finances/transactions?month=${encodeURIComponent(shiftYearMonth(selectedMonth, -1))}`,
                    )
                  }
                  icon={
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                      <path d="M12.5 5L7.5 10L12.5 15" />
                    </svg>
                  }
                />
                <span className="px-2 tabular-nums text-xs font-semibold text-ink dark:text-white">
                  {formatMonthHeading(selectedMonth)}
                </span>
                <IconButton
                  aria-label="Next month"
                  variant="ghost"
                  className="h-8 w-8 min-h-0 rounded-full p-0 dark:text-white/80 dark:hover:bg-white/10"
                  onClick={() =>
                    router.push(
                      `/finances/transactions?month=${encodeURIComponent(shiftYearMonth(selectedMonth, 1))}`,
                    )
                  }
                  icon={
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                      <path d="M7.5 5L12.5 10L7.5 15" />
                    </svg>
                  }
                />
              </div>
            </div>
          </div>

          {/* Summary Pills: IN, OUT, Net */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-divider/70 bg-surface px-3.5 py-2 text-xs dark:border-white/12 dark:bg-white/[0.06]">
              <span className="font-semibold uppercase tracking-wider text-muted dark:text-white/55">
                In
              </span>
              <span className="tabular-nums font-semibold text-success">
                + {formatCurrencyAmount(summary.totalIn, defaultCurrency)}
              </span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-divider/70 bg-surface px-3.5 py-2 text-xs dark:border-white/12 dark:bg-white/[0.06]">
              <span className="font-semibold uppercase tracking-wider text-muted dark:text-white/55">
                Out
              </span>
              <span className="tabular-nums font-semibold text-ink dark:text-white/95">
                {formatCurrencyAmount(summary.totalOut, defaultCurrency)}
              </span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-divider/70 bg-surface px-3.5 py-2 text-xs dark:border-white/12 dark:bg-white/[0.06]">
              <span className="font-semibold uppercase tracking-wider text-muted dark:text-white/55">
                Net
              </span>
              <span
                className={cn(
                  "tabular-nums font-semibold",
                  summary.net >= 0 ? "text-success" : "text-danger",
                )}
              >
                {summary.net >= 0 ? "+ " : ""}
                {formatCurrencyAmount(summary.net, defaultCurrency)}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Search & Filters Card */}
      <section className="flex flex-col gap-3 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-4 shadow-[var(--shadow-1)] backdrop-blur-xl dark:border-white/12 dark:bg-[#0B1210]/65 tablet:p-5">
        <div className="flex flex-col gap-3 laptop:flex-row laptop:items-center laptop:justify-between">
          {/* Search Input */}
          <div className="relative min-w-0 flex-1 laptop:max-w-sm">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted dark:text-white/50"
            >
              <circle cx="9" cy="9" r="5.5" />
              <path d="M13.2 13.2L17 17" />
            </svg>
            <input
              type="search"
              aria-label="Search transactions"
              placeholder="Search merchant, person, or note…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 w-full rounded-full border border-divider/80 bg-bg pl-10 pr-4 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-[var(--accent-primary)] focus:bg-surface focus:ring-2 focus:ring-[var(--accent-primary)]/20 dark:border-white/12 dark:bg-white/[0.06] dark:text-white dark:placeholder:text-white/40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Filter Toggle */}
            <div
              role="tablist"
              aria-label="Filter by transaction type"
              className="inline-flex items-center rounded-full bg-divider/40 p-0.5 dark:bg-white/[0.06]"
            >
              {(
                [
                  { id: "all", label: "All" },
                  { id: "expense", label: "Expenses" },
                  { id: "income", label: "Income" },
                ] as const
              ).map((tab) => {
                const isActive = typeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setTypeFilter(tab.id)}
                    className={cn(
                      "relative inline-flex min-h-[34px] items-center rounded-full px-3 text-xs font-semibold transition cursor-pointer",
                      isActive
                        ? "text-ink dark:text-white"
                        : "text-muted hover:text-ink dark:text-white/65 dark:hover:text-white",
                    )}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="ledger-tx-filter"
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : { type: "spring", stiffness: 380, damping: 32 }
                        }
                        className="absolute inset-0 rounded-full border border-divider/60 bg-surface shadow-xs dark:border-white/15 dark:bg-white/18"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Category Dropdown */}
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 rounded-full border border-divider/80 bg-surface px-3.5 text-xs font-medium text-ink outline-none transition focus:border-[var(--accent-primary)] dark:border-white/12 dark:bg-white/[0.08] dark:text-white"
            >
              <option value="all">All categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            {/* Sort Dropdown */}
            <select
              aria-label="Sort transactions"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as TxSortOption)}
              className="h-10 rounded-full border border-divider/80 bg-surface px-3.5 text-xs font-medium text-ink outline-none transition focus:border-[var(--accent-primary)] dark:border-white/12 dark:bg-white/[0.08] dark:text-white"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="highest">Highest amount</option>
              <option value="lowest">Lowest amount</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted dark:text-white/60">
          <span className="tabular-nums">
            Showing <strong className="text-ink dark:text-white/95">{visibleTransactions.length}</strong> of{" "}
            <strong className="text-ink dark:text-white/95">{transactions.length}</strong> transactions
          </span>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setTypeFilter("all");
                setCategoryFilter("all");
              }}
              className="font-semibold text-[var(--accent-primary)] hover:underline dark:text-[#9BD5B8] cursor-pointer"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </section>

      {/* Full-Width Ledger Table / List */}
      <section className="overflow-hidden rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] shadow-[var(--shadow-1)] backdrop-blur-xl dark:border-white/12 dark:bg-[#0B1210]/65">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${typeFilter}-${categoryFilter}-${sortBy}-${selectedMonth}`}
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: prefersReduced ? 0 : 0.14 }}
          >
            {visibleTransactions.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                <p className="text-sm font-medium text-ink dark:text-white/90">
                  No matching transactions found.
                </p>
                <p className="text-xs text-muted dark:text-white/60">
                  Try another search term, switch filters, or select a different month.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-divider/70 text-[11px] font-semibold uppercase tracking-wider text-muted dark:border-white/10 dark:text-white/50">
                      <th className="px-5 py-3.5">Date</th>
                      <th className="px-4 py-3.5">Description</th>
                      <th className="px-4 py-3.5">Category</th>
                      <th className="px-4 py-3.5">Source</th>
                      <th className="px-4 py-3.5 text-right">Amount</th>
                      <th className="px-4 py-3.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider/60 dark:divide-white/10">
                    {visibleTransactions.map((tx) => (
                      <tr
                        key={tx.id}
                        className="transition hover:bg-divider/20 dark:hover:bg-white/[0.04]"
                      >
                        <td className="whitespace-nowrap px-5 py-3 tabular-nums text-xs text-muted dark:text-white/65">
                          {formatDateByPattern(tx.local_date, dateFormat)}
                        </td>
                        <td className="max-w-[280px] truncate px-4 py-3 font-medium text-ink dark:text-white/95">
                          {tx.note ?? tx.category ?? tx.type}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {tx.category ? (
                            <span className="rounded-full bg-divider/45 px-2.5 py-0.5 text-[11px] font-medium text-muted dark:bg-white/10 dark:text-white/80">
                              {tx.category}
                            </span>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                              tx.source === "photo_scan"
                                ? "bg-mist-soft text-ink dark:bg-white/12 dark:text-white/90"
                                : "bg-divider/35 text-muted dark:bg-white/[0.06] dark:text-white/65",
                            )}
                          >
                            {tx.source === "photo_scan" ? "Photo scan" : "Manual"}
                          </span>
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-4 py-3 text-right tabular-nums font-semibold",
                            tx.type === "income" ? "text-success" : "text-ink dark:text-white/95",
                          )}
                        >
                          {tx.type === "income" ? "+ " : ""}
                          {formatCurrencyAmount(tx.amount, tx.currency)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          <button
                            type="button"
                            aria-label={`Delete ${tx.note ?? tx.category ?? "transaction"}`}
                            onClick={() => void handleDelete(tx)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-divider/45 hover:text-danger dark:text-white/60 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3.5 w-3.5">
                              <path d="M4 4l8 8M12 4l-8 8" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </section>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
