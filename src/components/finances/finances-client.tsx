"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { FinanceInsightCard } from "@/components/ai/finance-insight-card";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  addMoneyTransactionAction,
  addSavingsTransactionAction,
  createSavingsJarAction,
  deleteMoneyTransactionAction,
  deleteSavingsJarAction,
  restoreMoneyTransactionAction,
  restoreSavingsJarAction,
  saveFinanceBudgetsAction,
  saveJarGoalLinkAction,
  updateSavingsJarAction,
} from "@/lib/data/finance-actions";
import { formatDateByPattern } from "@/lib/dates";
import {
  BUDGET_CATEGORIES,
  computeCategorySpend,
  computeNoSpendDays,
  formatMonthHeading,
  getPresetDepositAmounts,
  QUICK_ADD_CATEGORIES,
  shiftYearMonth,
} from "@/lib/finances/helpers";
import { cn } from "@/lib/utils/cn";
import {
  COMMON_CURRENCIES,
  formatCurrencyAmount,
  type SavingsJarFieldErrors,
} from "@/lib/validations/finances";
import type { SupportedDateFormat } from "@/types/date";
import type {
  FinancesSavingsData,
  MoneyTransaction,
  MoneyTxType,
  SavingsJar,
  SavingsJarWithProgress,
  SavingsTxType,
} from "@/types/finances";
import { SavingsJarSvg } from "./savings-jar-svg";
import { ScanPhotoModal } from "./scan-photo-modal";

export interface FinancesClientProps {
  data: FinancesSavingsData;
  dateFormat: SupportedDateFormat;
}

export function FinancesClient({ data, dateFormat }: FinancesClientProps) {
  const router = useRouter();
  const prefersReduced = useReducedMotion();
  const { toasts, show, dismiss } = useToast();
  const [showCustomDeposit, setShowCustomDeposit] = useState(false);
  const [txFilter, setTxFilter] = useState<"all" | "expense" | "income">("all");

  // Sync local optimistic state when server props refresh / month switches
  const [prevDataRef, setPrevDataRef] = useState(data);
  const [jars, setJars] = useState<SavingsJarWithProgress[]>(data.jars);
  const [monthTransactions, setMonthTransactions] = useState<MoneyTransaction[]>(
    data.monthTransactions,
  );
  const [budgets, setBudgets] = useState<Record<string, number>>(data.budgets);
  const [jarGoalLinks, setJarGoalLinks] = useState<Record<string, string>>(
    data.jarGoalLinks,
  );

  if (data !== prevDataRef) {
    setPrevDataRef(data);
    setJars(data.jars);
    setMonthTransactions(data.monthTransactions);
    setBudgets(data.budgets);
    setJarGoalLinks(data.jarGoalLinks);
  }

  const [selectedJarId, setSelectedJarId] = useState<string>(
    data.jars[0]?.jar.id ?? "",
  );
  const activeJarItem = useMemo(
    () => jars.find((j) => j.jar.id === selectedJarId) ?? jars[0] ?? null,
    [jars, selectedJarId],
  );

  // Quick deposit input on Jar card
  const [customDepositText, setCustomDepositText] = useState("");
  const [jarBusy, setJarBusy] = useState(false);

  // Inline Quick Add transaction state (Card 2)
  const [quickType, setQuickType] = useState<MoneyTxType>("expense");
  const [quickNote, setQuickNote] = useState("");
  const [quickCategory, setQuickCategory] = useState("Food");
  const [quickAmount, setQuickAmount] = useState("");
  const [addingTx, setAddingTx] = useState(false);

  // Inline budget editing state (Card 3)
  const [editingBudgetCat, setEditingBudgetCat] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState("");

  // Jar create / edit modal
  const [jarDialogOpen, setJarDialogOpen] = useState(false);
  const [editingJar, setEditingJar] = useState<SavingsJar | null>(null);
  const [jarTitle, setJarTitle] = useState("");
  const [jarTargetAmount, setJarTargetAmount] = useState("");
  const [jarCurrency, setJarCurrency] = useState(data.defaultCurrency);
  const [jarTargetDate, setJarTargetDate] = useState("");
  const [jarNote, setJarNote] = useState("");
  const [jarLinkedGoalId, setJarLinkedGoalId] = useState("");
  const [jarErrors, setJarErrors] = useState<SavingsJarFieldErrors>({});
  const [jarFormError, setJarFormError] = useState<string | null>(null);
  const [savingJar, setSavingJar] = useState(false);

  // Withdrawal / Deposit modal
  const [txJar, setTxJar] = useState<SavingsJarWithProgress | null>(null);
  const [txType, setTxType] = useState<SavingsTxType>("withdrawal");
  const [txAmount, setTxAmount] = useState("");
  const [txDate, setTxDate] = useState<string>(data.today);
  const [txNote, setTxNote] = useState("");
  const [txError, setTxError] = useState<string | null>(null);
  const [savingModalTx, setSavingModalTx] = useState(false);

  // Smart Photo Scanner modal
  const [scanOpen, setScanOpen] = useState(false);

  const navigateMonth = (delta: number) => {
    const nextMonth = shiftYearMonth(data.selectedMonth, delta);
    router.push(`/finances?month=${nextMonth}`);
  };

  // Monthly totals computed live for optimistic updates (single currency: defaultCurrency)
  const { monthlyIncome, monthlyExpense } = useMemo(() => {
    let inc = 0;
    let exp = 0;
    for (const tx of monthTransactions) {
      if (tx.currency !== data.defaultCurrency) continue;
      if (tx.type === "income") inc += tx.amount;
      else exp += tx.amount;
    }
    return {
      monthlyIncome: Math.round(inc * 100) / 100,
      monthlyExpense: Math.round(exp * 100) / 100,
    };
  }, [monthTransactions, data.defaultCurrency]);

  const leftToSpend = Math.round((monthlyIncome - monthlyExpense) * 100) / 100;

  const categorySpend = useMemo(
    () => computeCategorySpend(monthTransactions, data.defaultCurrency),
    [monthTransactions, data.defaultCurrency],
  );

  const noSpendInfo = useMemo(
    () =>
      computeNoSpendDays({
        yearMonth: data.selectedMonth,
        today: data.today,
        transactions: monthTransactions,
        currency: data.defaultCurrency,
      }),
    [data.selectedMonth, data.today, monthTransactions, data.defaultCurrency],
  );

  // Optimistic savings deposit / withdrawal helper
  const applySavingsDelta = async (
    item: SavingsJarWithProgress,
    amount: number,
    type: SavingsTxType,
    localDate: string,
    note: string,
  ): Promise<boolean> => {
    if (!Number.isFinite(amount) || amount <= 0) {
      show({ message: "Enter an amount greater than 0.", tone: "error" });
      return false;
    }
    const delta = type === "deposit" ? amount : -amount;
    const prevJars = jars;
    setJarBusy(true);
    setJars((list) =>
      list.map((entry) => {
        if (entry.jar.id !== item.jar.id) return entry;
        const nextSaved = Math.max(0, Math.round((entry.saved + delta) * 100) / 100);
        const nextPct = Math.max(
          0,
          Math.min(100, (nextSaved / Math.max(1, entry.jar.target_amount)) * 100),
        );
        return { ...entry, saved: nextSaved, percentage: nextPct };
      }),
    );

    try {
      const res = await addSavingsTransactionAction({
        savings_id: item.jar.id,
        amount: String(amount),
        type,
        local_date: localDate,
        note,
      });

      if (!res.ok) {
        setJars(prevJars);
        show({
          message: res.error,
          tone: "error",
          actionLabel: "Retry",
          durationMs: 6000,
          onAction: () => {
            void applySavingsDelta(item, amount, type, localDate, note);
          },
        });
        return false;
      }

      const verb = type === "deposit" ? "Saved" : "Withdrew";
      const amtText = formatCurrencyAmount(amount, item.jar.currency);
      const goalSuffix = res.goalSync
        ? ` · "${res.goalSync.goalTitle}" is now ${res.goalSync.percentage}% complete`
        : "";
      show({ message: `${verb} ${amtText}${goalSuffix}`, tone: "success" });
      router.refresh();
      return true;
    } finally {
      setJarBusy(false);
    }
  };

  const handleQuickCustomDeposit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeJarItem || jarBusy) return;
    const amount = Number(customDepositText.trim());
    const ok = await applySavingsDelta(
      activeJarItem,
      amount,
      "deposit",
      data.today,
      "Quick deposit",
    );
    if (ok) setCustomDepositText("");
  };

  // Inline Quick Add transaction (Card 2)
  const handleQuickAddTransaction = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (addingTx) return;
    const parsedAmount = Number(quickAmount.trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      show({ message: "Enter a valid amount greater than 0.", tone: "error" });
      return;
    }

    const txDate =
      data.today.slice(0, 7) === data.selectedMonth
        ? data.today
        : `${data.selectedMonth}-01`;

    setAddingTx(true);
    try {
      const res = await addMoneyTransactionAction({
        local_date: txDate,
        amount: String(parsedAmount),
        currency: data.defaultCurrency,
        type: quickType,
        category: quickCategory,
        note: quickNote,
      });

      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }

      setMonthTransactions((prev) => [res.tx, ...prev]);
      setQuickNote("");
      setQuickAmount("");
      const amtText = formatCurrencyAmount(res.tx.amount, res.tx.currency);
      const goalSuffix = res.goalSync
        ? ` · "${res.goalSync.goalTitle}" is now ${res.goalSync.percentage}% complete`
        : "";
      show({
        message: `Added ${res.tx.type === "income" ? "+" : ""}${amtText}${goalSuffix}`,
        tone: "success",
      });
      router.refresh();
    } finally {
      setAddingTx(false);
    }
  };

  const handleDeleteTransaction = async (tx: MoneyTransaction) => {
    const prev = monthTransactions;
    setMonthTransactions((list) => list.filter((row) => row.id !== tx.id));
    const res = await deleteMoneyTransactionAction(tx.id);
    if (!res.ok) {
      setMonthTransactions(prev);
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Removed "${tx.note ?? tx.category ?? tx.type}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreMoneyTransactionAction(tx.id).then((restored) => {
          if (restored.ok) {
            setMonthTransactions((list) => [restored.tx, ...list]);
          }
        });
      },
    });
  };

  // Inline budget save
  const handleSaveBudget = async (category: string) => {
    const nextVal = Math.round(Number(budgetDraft));
    if (!Number.isFinite(nextVal) || nextVal <= 0) {
      show({ message: "Enter a monthly limit greater than 0.", tone: "error" });
      return;
    }
    const prevBudgets = budgets;
    const nextBudgets = { ...budgets, [category]: nextVal };
    setBudgets(nextBudgets);
    setEditingBudgetCat(null);

    const res = await saveFinanceBudgetsAction(nextBudgets);
    if (!res.ok) {
      setBudgets(prevBudgets);
      show({ message: res.error, tone: "error" });
      return;
    }
    show({ message: `Updated ${category} budget.`, tone: "success" });
  };

  // Jar modal openers
  const openNewJar = () => {
    setEditingJar(null);
    setJarTitle("");
    setJarTargetAmount("");
    setJarCurrency(data.defaultCurrency);
    setJarTargetDate("");
    setJarNote("");
    setJarLinkedGoalId("");
    setJarErrors({});
    setJarFormError(null);
    setJarDialogOpen(true);
  };

  const openEditJar = (jar: SavingsJar) => {
    setEditingJar(jar);
    setJarTitle(jar.title);
    setJarTargetAmount(String(jar.target_amount));
    setJarCurrency(jar.currency);
    setJarTargetDate(jar.target_date ?? "");
    setJarNote(jar.note ?? "");
    setJarLinkedGoalId(jarGoalLinks[jar.id] ?? "");
    setJarErrors({});
    setJarFormError(null);
    setJarDialogOpen(true);
  };

  const openTxDialog = (item: SavingsJarWithProgress, type: SavingsTxType) => {
    setTxJar(item);
    setTxType(type);
    setTxAmount("");
    setTxDate(data.today);
    setTxNote("");
    setTxError(null);
  };

  const handleSaveJar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (savingJar) return;
    setJarErrors({});
    setJarFormError(null);
    setSavingJar(true);

    try {
      const payload = {
        title: jarTitle,
        target_amount: jarTargetAmount,
        currency: jarCurrency,
        target_date: jarTargetDate,
        note: jarNote,
      };
      const res = editingJar
        ? await updateSavingsJarAction(editingJar.id, payload)
        : await createSavingsJarAction(payload);

      if (!res.ok) {
        setJarFormError(res.error);
        if (res.fieldErrors) setJarErrors(res.fieldErrors);
        return;
      }

      // Save optional explicit Link to Goal mapping in profiles.custom_colours
      const goalLinkRes = await saveJarGoalLinkAction(
        res.jar.id,
        jarLinkedGoalId.trim() || null,
      );
      if (goalLinkRes.ok) {
        setJarGoalLinks((prev) => {
          const next = { ...prev };
          if (jarLinkedGoalId.trim()) next[res.jar.id] = jarLinkedGoalId.trim();
          else delete next[res.jar.id];
          return next;
        });
      }

      setSelectedJarId(res.jar.id);
      setJarDialogOpen(false);
      show({
        message: editingJar
          ? `Updated "${res.jar.title}".`
          : `Created "${res.jar.title}".`,
        tone: "success",
      });
      router.refresh();
    } finally {
      setSavingJar(false);
    }
  };

  const handleDeleteJar = async (jar: SavingsJar) => {
    setJarDialogOpen(false);
    const res = await deleteSavingsJarAction(jar.id);
    if (!res.ok) {
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Removed "${jar.title}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreSavingsJarAction(jar.id).then((r) => {
          if (r.ok) router.refresh();
        });
      },
    });
    router.refresh();
  };

  const handleModalTxSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!txJar || savingModalTx) return;
    setTxError(null);
    setSavingModalTx(true);
    try {
      const amount = Number(txAmount.trim());
      if (!Number.isFinite(amount) || amount <= 0) {
        setTxError("Enter an amount greater than 0.");
        return;
      }
      const ok = await applySavingsDelta(txJar, amount, txType, txDate, txNote);
      if (ok) setTxJar(null);
    } finally {
      setSavingModalTx(false);
    }
  };

  const jarCurrencyCode = activeJarItem?.jar.currency ?? data.defaultCurrency;
  const depositPresets = getPresetDepositAmounts(jarCurrencyCode).slice(0, 2);

  // Disambiguate identical jar titles visually (e.g. "savings", "savings · 2")
  const jarDisplayLabels = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of jars) {
      const key = item.jar.title.trim().toLowerCase();
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    const map = new Map<string, string>();
    for (const item of jars) {
      const key = item.jar.title.trim().toLowerCase();
      const idx = (seen.get(key) ?? 0) + 1;
      seen.set(key, idx);
      const count = totals.get(key) ?? 1;
      map.set(item.jar.id, count > 1 ? `${item.jar.title} · ${idx}` : item.jar.title);
    }
    return map;
  }, [jars]);

  const activeJarLabel = activeJarItem
    ? (jarDisplayLabels.get(activeJarItem.jar.id) ?? activeJarItem.jar.title)
    : "";

  const filteredTransactions = useMemo(() => {
    if (txFilter === "all") return monthTransactions;
    return monthTransactions.filter((tx) => tx.type === txFilter);
  }, [monthTransactions, txFilter]);

  const filteredSubtotal = useMemo(() => {
    const defaultCur = data.defaultCurrency;
    let sum = 0;
    let hasOtherCurrency = false;
    for (const tx of filteredTransactions) {
      if (tx.currency !== defaultCur) {
        hasOtherCurrency = true;
        continue;
      }
      sum += tx.amount;
    }
    return { amount: Math.round(sum * 100) / 100, hasOtherCurrency };
  }, [filteredTransactions, data.defaultCurrency]);

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Subtle mountain header: Finances · [Month Year] + ←/→ + Scan photo */}
      <header className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-5 py-5 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-7 tablet:py-6">
        <svg
          aria-hidden="true"
          viewBox="0 0 900 110"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full opacity-35"
        >
          <path
            d="M0 110 L0 68 Q150 24 310 60 T620 46 T900 66 L900 110 Z"
            fill="var(--mist)"
            fillOpacity="0.4"
          />
          <path
            d="M0 110 L0 84 Q190 50 380 78 T740 62 L900 78 L900 110 Z"
            fill="var(--apricot)"
            fillOpacity="0.22"
          />
        </svg>

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-heading text-2xl font-medium tracking-tight text-ink tablet:text-4xl">
              Finances · {formatMonthHeading(data.selectedMonth)}
            </h1>

            <div className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-1 shadow-[var(--shadow-1)]">
              <IconButton
                aria-label="Previous month"
                variant="ghost"
                onClick={() => navigateMonth(-1)}
                className="rounded-full"
                icon={
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M12.5 5L7.5 10L12.5 15" />
                  </svg>
                }
              />
              <IconButton
                aria-label="Next month"
                variant="ghost"
                onClick={() => navigateMonth(1)}
                className="rounded-full"
                icon={
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M7.5 5L12.5 10L7.5 15" />
                  </svg>
                }
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScanOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-divider bg-surface px-4 text-sm font-semibold text-ink shadow-[var(--shadow-1)] transition hover:bg-surface-raised cursor-pointer"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 text-sage-deep"
              >
                <path d="M4 7a2 2 0 0 1 2-2h2l1.5-2h5L16 5h2a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" />
                <circle cx="12" cy="12.5" r="3.5" />
              </svg>
              <span>Scan photo</span>
            </button>
          </div>
        </div>
      </header>

      {data.errors.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* AI Spending Insight */}
      <FinanceInsightCard />

      {/* ROW 1: Savings Jar (1/3) + This Month Summary & Quick Add (2/3) */}
      <section
        aria-label="Savings jar and monthly summary"
        className="grid items-start gap-5 laptop:grid-cols-3"
      >
        {/* CARD 1 — Savings Jar (compact, top-aligned, zero wasted blank gap) */}
        <article className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl dark:border-white/12 dark:bg-[#0B1210]/65">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-heading text-xl font-medium text-ink dark:text-white/95">
              Savings jar
            </h2>
            <button
              type="button"
              onClick={openNewJar}
              className="inline-flex min-h-[36px] items-center rounded-full px-3 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-sage-soft dark:text-[#9BD5B8] dark:hover:bg-white/10 cursor-pointer"
            >
              + New jar
            </button>
          </div>

          {!activeJarItem ? (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <SavingsJarSvg percentage={0} label="Empty savings jar" idSuffix="empty" />
              <p className="text-xs text-muted dark:text-white/60">
                Create your first savings jar to track steady progress.
              </p>
              <Button size="sm" onClick={openNewJar} className="rounded-full">
                Create jar
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {/* Clean horizontal pill switcher with sliding Framer Motion layoutId */}
              {jars.length > 0 ? (
                <div
                  className="flex flex-wrap items-center gap-1 rounded-full bg-divider/35 p-1 dark:bg-white/[0.06]"
                  role="group"
                  aria-label="Select savings jar"
                >
                  {jars.map((item) => {
                    const isActive = item.jar.id === activeJarItem.jar.id;
                    const displayLabel = jarDisplayLabels.get(item.jar.id) ?? item.jar.title;
                    return (
                      <div key={item.jar.id} className="group relative flex items-center">
                        <button
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => setSelectedJarId(item.jar.id)}
                          className={cn(
                            "relative inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition cursor-pointer",
                            isActive
                              ? "text-ink dark:text-white"
                              : "text-muted hover:text-ink dark:text-white/65 dark:hover:text-white",
                          )}
                        >
                          {isActive ? (
                            <motion.span
                              layoutId="active-jar-pill"
                              transition={
                                prefersReduced
                                  ? { duration: 0 }
                                  : { type: "spring", stiffness: 360, damping: 30 }
                              }
                              className="absolute inset-0 rounded-full border border-divider/60 bg-surface shadow-xs dark:border-white/15 dark:bg-white/15"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="relative z-10 max-w-[130px] truncate">
                            {displayLabel}
                          </span>
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={`Edit ${displayLabel}`}
                            title="Edit or delete jar"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditJar(item.jar);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation();
                                openEditJar(item.jar);
                              }
                            }}
                            className={cn(
                              "relative z-10 -mr-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-muted transition hover:bg-divider/40 hover:text-ink dark:text-white/60 dark:hover:bg-white/15 dark:hover:text-white",
                              isActive ? "opacity-80" : "opacity-0 group-hover:opacity-85",
                            )}
                          >
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Large Translucent Glass Mason Jar + Balance Readout */}
              <div className="flex flex-col items-center gap-2 text-center">
                <SavingsJarSvg
                  percentage={activeJarItem.percentage}
                  label={activeJarLabel}
                  idSuffix={activeJarItem.jar.id.slice(0, 8)}
                />
                <span className="tabular-nums font-heading text-3xl font-medium leading-none tracking-tight text-ink dark:text-white/95">
                  {formatCurrencyAmount(activeJarItem.saved, activeJarItem.jar.currency)}
                </span>
                <span className="tabular-nums text-xs text-muted dark:text-white/60">
                  of {formatCurrencyAmount(activeJarItem.jar.target_amount, activeJarItem.jar.currency)} · {Math.round(activeJarItem.percentage)}%
                </span>

                {/* Slim frosted progress bar mirroring jar level */}
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-divider/55 dark:bg-white/10">
                  <motion.div
                    initial={prefersReduced ? false : { width: 0 }}
                    animate={{
                      width: `${Math.max(0, Math.min(100, activeJarItem.percentage))}%`,
                    }}
                    transition={
                      prefersReduced
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 70, damping: 18 }
                    }
                    className="h-full rounded-full bg-gradient-to-r from-[#E9BE78] to-[var(--accent-primary)]"
                  />
                </div>
              </div>

              {/* Compact Quick-Action Row: +₹100, +₹500, Custom, Withdraw */}
              <div className="flex flex-wrap items-center gap-1.5">
                {depositPresets.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={jarBusy}
                    onClick={() =>
                      void applySavingsDelta(
                        activeJarItem,
                        amt,
                        "deposit",
                        data.today,
                        "Quick deposit",
                      )
                    }
                    className="inline-flex min-h-[36px] flex-1 items-center justify-center whitespace-nowrap rounded-full border border-divider/80 bg-surface px-2.5 text-xs font-semibold tabular-nums text-ink transition hover:border-[var(--accent-primary)] hover:bg-sage-soft dark:border-white/12 dark:bg-white/[0.08] dark:text-white/90 dark:hover:bg-white/14 cursor-pointer disabled:opacity-50"
                  >
                    + {formatCurrencyAmount(amt, activeJarItem.jar.currency)}
                  </button>
                ))}
                <button
                  type="button"
                  aria-expanded={showCustomDeposit}
                  onClick={() => setShowCustomDeposit((prev) => !prev)}
                  className={cn(
                    "inline-flex min-h-[36px] items-center justify-center rounded-full border px-3 text-xs font-semibold transition cursor-pointer",
                    showCustomDeposit
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                      : "border-divider/80 bg-surface text-ink hover:border-[var(--accent-primary)] dark:border-white/12 dark:bg-white/[0.08] dark:text-white/90 dark:hover:bg-white/14",
                  )}
                >
                  Custom
                </button>
                <button
                  type="button"
                  onClick={() => openTxDialog(activeJarItem, "withdrawal")}
                  className="inline-flex min-h-[36px] items-center justify-center rounded-full px-2.5 text-xs font-medium text-muted transition hover:bg-divider/35 hover:text-ink dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
                >
                  Withdraw
                </button>
              </div>

              {/* Collapsible inline Custom deposit form (keeps card crisp above the fold) */}
              {showCustomDeposit ? (
                <form
                  onSubmit={(e) => {
                    void handleQuickCustomDeposit(e);
                    setShowCustomDeposit(false);
                  }}
                  className="flex items-center gap-2 pt-0.5"
                >
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    autoFocus
                    aria-label="Custom deposit amount"
                    placeholder="Enter amount"
                    value={customDepositText}
                    onChange={(e) => setCustomDepositText(e.target.value)}
                    disabled={jarBusy}
                    className="min-h-[38px] min-w-0 flex-1 rounded-full border border-divider/80 bg-bg px-3.5 text-xs tabular-nums text-ink placeholder:text-muted/75 outline-none transition focus:border-[var(--accent-primary)] focus:bg-surface focus:ring-2 focus:ring-[var(--accent-primary)]/20 dark:border-white/12 dark:bg-white/[0.06] dark:text-white dark:placeholder:text-white/40"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={jarBusy || !customDepositText.trim()}
                    className="min-h-[38px] rounded-full bg-[var(--accent-primary)] px-4 text-xs text-white"
                  >
                    Add
                  </Button>
                </form>
              ) : null}
            </div>
          )}
        </article>

        {/* CARD 2 — This Month Summary & Quick Add */}
        <article className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-2 tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-xl font-medium text-ink">
              This month
            </h2>
            <span className="text-xs font-medium text-muted">
              {data.defaultCurrency} summary
            </span>
          </div>

          {/* Two soft tinted stat tiles: In & Out */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-sage/20 bg-sage-soft/55 px-3.5 py-3 sm:px-4 sm:py-3.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-sage-deep">
                In
              </span>
              <span className="whitespace-nowrap tabular-nums font-heading text-xl font-medium text-ink sm:text-2xl lg:text-3xl">
                {formatCurrencyAmount(monthlyIncome, data.defaultCurrency)}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-apricot/25 bg-apricot-soft/45 px-3.5 py-3 sm:px-4 sm:py-3.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink/80">
                Out
              </span>
              <span className="whitespace-nowrap tabular-nums font-heading text-xl font-medium text-ink sm:text-2xl lg:text-3xl">
                {formatCurrencyAmount(monthlyExpense, data.defaultCurrency)}
              </span>
            </div>
          </div>

          {/* Hero strip: Left to spend or save */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-divider/70 bg-bg/65 px-4 py-3">
            <span className="text-xs font-semibold text-muted">
              Left to spend or save
            </span>
            <span
              className={cn(
                "whitespace-nowrap tabular-nums font-heading text-xl font-medium sm:text-2xl",
                leftToSpend >= 0 ? "text-ink" : "text-danger",
              )}
            >
              {formatCurrencyAmount(leftToSpend, data.defaultCurrency)}
            </span>
          </div>

          {/* Inline Quick Add bar */}
          <form
            onSubmit={handleQuickAddTransaction}
            className="flex flex-col gap-2.5 rounded-2xl border border-divider/60 bg-bg/45 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Transaction type"
                className="inline-flex rounded-full bg-divider/45 p-0.5"
              >
                {(
                  [
                    { id: "expense", label: "Expense" },
                    { id: "income", label: "Income" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={quickType === opt.id}
                    onClick={() => setQuickType(opt.id)}
                    className={cn(
                      "min-h-[44px] rounded-full px-4 text-xs font-semibold transition cursor-pointer",
                      quickType === opt.id
                        ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-muted">Quick add</span>
            </div>

            <div className="grid gap-2 tablet:grid-cols-12">
              <input
                type="text"
                aria-label="Description or merchant"
                placeholder={
                  quickType === "income" ? "Freelance payment" : "Mess snack"
                }
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                disabled={addingTx}
                className="min-h-[44px] min-w-0 rounded-xl border border-transparent bg-surface px-3.5 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:ring-4 focus:ring-sage/15 tablet:col-span-5"
              />
              <select
                aria-label="Category"
                value={quickCategory}
                onChange={(e) => setQuickCategory(e.target.value)}
                disabled={addingTx}
                className="min-h-[44px] min-w-0 rounded-xl border border-transparent bg-surface px-3 text-sm text-ink outline-none transition focus:border-sage focus:ring-4 focus:ring-sage/15 tablet:col-span-3"
              >
                {QUICK_ADD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0.01"
                step="any"
                aria-label="Amount"
                placeholder="Amount"
                value={quickAmount}
                onChange={(e) => setQuickAmount(e.target.value)}
                disabled={addingTx}
                className="min-h-[44px] min-w-0 rounded-xl border border-transparent bg-surface px-3.5 text-sm tabular-nums text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:ring-4 focus:ring-sage/15 tablet:col-span-2"
              />
              <Button
                type="submit"
                loading={addingTx}
                disabled={!quickAmount.trim()}
                className="w-full tablet:col-span-2"
              >
                Add
              </Button>
            </div>
          </form>

          {/* Recent transactions list with All | Expenses | Income filter toggle */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted dark:text-white/60">
                  {txFilter === "expense"
                    ? `Expenses (${filteredTransactions.length})`
                    : txFilter === "income"
                      ? `Income (${filteredTransactions.length})`
                      : `Recent transactions (${filteredTransactions.length})`}
                </span>
                {txFilter !== "all" && filteredTransactions.length > 0 && !filteredSubtotal.hasOtherCurrency ? (
                  <span
                    className={cn(
                      "tabular-nums text-[11px] font-semibold",
                      txFilter === "income" ? "text-success" : "text-ink dark:text-white/90",
                    )}
                  >
                    {txFilter === "income" ? "+ " : ""}
                    {formatCurrencyAmount(filteredSubtotal.amount, data.defaultCurrency)}
                  </span>
                ) : null}
              </div>

              <div
                role="tablist"
                aria-label="Filter recent transactions"
                className="inline-flex items-center rounded-full bg-divider/40 p-0.5 dark:bg-white/[0.06]"
              >
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "expense", label: "Expenses" },
                    { id: "income", label: "Income" },
                  ] as const
                ).map((tab) => {
                  const isActive = txFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setTxFilter(tab.id)}
                      className={cn(
                        "relative inline-flex min-h-[30px] items-center rounded-full px-3 text-[11px] font-semibold transition cursor-pointer",
                        isActive
                          ? "text-ink dark:text-white"
                          : "text-muted hover:text-ink dark:text-white/65 dark:hover:text-white",
                      )}
                    >
                      {isActive ? (
                        <motion.span
                          layoutId="tx-filter-pill"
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
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={txFilter}
                initial={prefersReduced ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: prefersReduced ? 0 : 0.16, ease: "easeOut" }}
              >
                {filteredTransactions.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-divider px-4 py-4 text-center text-xs text-muted dark:border-white/15 dark:text-white/60">
                    {txFilter === "income"
                      ? "No income transactions this month yet."
                      : txFilter === "expense"
                        ? "No expense transactions this month yet."
                        : `No transactions logged in ${formatMonthHeading(data.selectedMonth)} yet.`}
                  </p>
                ) : (
                  <ul className="trckr-thin-scroll max-h-[280px] divide-y divide-divider/65 overflow-y-auto border-y border-divider/65 pr-1.5 dark:divide-white/10 dark:border-white/10">
                    {filteredTransactions.map((tx) => (
                      <li
                        key={tx.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate font-medium text-ink dark:text-white/95">
                            {tx.note ?? tx.category ?? tx.type}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted dark:text-white/60">
                            <span className="tabular-nums">
                              {formatDateByPattern(tx.local_date, dateFormat)}
                            </span>
                            {tx.category ? (
                              <span className="rounded-full bg-divider/45 px-2 py-0.5 font-medium text-muted dark:bg-white/10 dark:text-white/75">
                                {tx.category}
                              </span>
                            ) : null}
                            {tx.source === "photo_scan" ? (
                              <span className="rounded-full bg-mist-soft px-2 py-0.5 font-medium text-ink dark:bg-white/12 dark:text-white/85">
                                Photo scan
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "tabular-nums text-sm font-semibold",
                              tx.type === "income" ? "text-success" : "text-ink dark:text-white/95",
                            )}
                          >
                            {tx.type === "income" ? "+ " : ""}
                            {formatCurrencyAmount(tx.amount, tx.currency)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Delete ${tx.note ?? tx.category ?? "transaction"}`}
                            onClick={() => void handleDeleteTransaction(tx)}
                            className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted transition hover:bg-divider/45 hover:text-danger dark:text-white/60 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3.5 w-3.5">
                              <path d="M4 4l8 8M12 4l-8 8" />
                            </svg>
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center justify-end pt-1">
              <Link
                href={`/finances/transactions?month=${encodeURIComponent(data.selectedMonth)}`}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-[var(--accent-primary)] transition hover:bg-sage-soft hover:underline dark:text-[#9BD5B8] dark:hover:bg-white/10"
              >
                <span>View all transactions</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </article>
      </section>

      {/* ROW 2: Category Budgets (2/3) + No-Spend Days Tracker (1/3) */}
      <section
        aria-label="Category budgets and no-spend days"
        className="grid gap-5 laptop:grid-cols-3"
      >
        {/* CARD 3 — Category Budgets */}
        <article className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl laptop:col-span-2 tablet:px-6">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-xl font-medium text-ink">
                Category budgets
              </h2>
              <p className="text-xs text-muted">
                Click any budget limit to customize it for {data.defaultCurrency}.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            {BUDGET_CATEGORIES.map((category) => {
              const spent = categorySpend[category] ?? 0;
              const limit = budgets[category] ?? 1000;
              const ratio = spent / Math.max(1, limit);
              const pct = Math.min(100, ratio * 100);
              const nearOrOver = ratio >= 0.85;
              const isEditing = editingBudgetCat === category;

              return (
                <div key={category} className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-semibold text-ink">{category}</span>
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          aria-label={`${category} monthly budget limit`}
                          value={budgetDraft}
                          onChange={(e) => setBudgetDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveBudget(category);
                            if (e.key === "Escape") setEditingBudgetCat(null);
                          }}
                          className="min-h-[44px] w-24 rounded-lg border border-sage bg-surface px-2.5 text-xs tabular-nums text-ink outline-none"
                        />
                        <Button
                          size="sm"
                          onClick={() => void handleSaveBudget(category)}
                        >
                          Save
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBudgetCat(category);
                          setBudgetDraft(String(limit));
                        }}
                        className="min-h-[44px] tabular-nums rounded-full px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
                      >
                        <span className={nearOrOver ? "font-semibold text-danger" : "text-ink"}>
                          {formatCurrencyAmount(spent, data.defaultCurrency)}
                        </span>{" "}
                        / {formatCurrencyAmount(limit, data.defaultCurrency)}
                      </button>
                    )}
                  </div>

                  <div className="h-3 w-full overflow-hidden rounded-full bg-divider/50">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-300 ease-[var(--ease-enter)] motion-reduce:transition-none",
                        nearOrOver ? "bg-apricot" : "bg-sage",
                      )}
                      style={{ width: `${Math.max(spent > 0 ? 4 : 0, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>

        {/* CARD 4 — No-Spend Days Tracker */}
        <article className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-5 pb-5 pt-3 shadow-[var(--shadow-1)] backdrop-blur-xl">
          <div className="mx-auto h-1.5 w-11 rounded-full bg-divider/90" aria-hidden="true" />

          <div className="flex items-center justify-between gap-2">
            <h2 className="font-heading text-xl font-medium text-ink">
              No-spend days
            </h2>
            <span className="tabular-nums rounded-full bg-apricot-soft px-3 py-1 text-xs font-semibold text-ink">
              {noSpendInfo.noSpendCount} no-spend days
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5" role="list" aria-label="No-spend days calendar">
            {noSpendInfo.days.map((d) => (
              <div
                key={d.date}
                role="listitem"
                title={
                  d.status === "no_spend"
                    ? `${d.date}: No spending`
                    : d.status === "spent"
                      ? `${d.date}: ${formatCurrencyAmount(d.expenseTotal, data.defaultCurrency)} spent`
                      : d.date
                }
                className={cn(
                  "flex aspect-square items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition-colors",
                  d.status === "no_spend" &&
                    "border border-[var(--gold-border)] bg-[var(--gold-surface)] text-[var(--gold-text)] shadow-[0_0_12px_rgba(217,174,91,0.22)]",
                  d.status === "spent" && "bg-divider/45 text-muted",
                  d.status === "future" && "border border-dashed border-divider/60 text-muted/45",
                )}
              >
                {d.day}
              </div>
            ))}
          </div>

          <p className="text-center text-[11px] text-muted">
            Glowing coins mark days with zero {data.defaultCurrency} expenses.
          </p>
        </article>
      </section>

      {/* Create / Edit Jar Dialog (with optional Link to goal selector) */}
      <Dialog
        open={jarDialogOpen}
        onClose={() => {
          if (!savingJar) setJarDialogOpen(false);
        }}
        variant="sheet"
        title={editingJar ? "Edit savings jar" : "New savings jar"}
        description="Set a target amount, currency, and optionally link it to a goal."
      >
        <form onSubmit={handleSaveJar} noValidate className="flex flex-col gap-4">
          {jarFormError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
            >
              {jarFormError}
            </div>
          ) : null}

          <Input
            id="jar-title"
            label="Jar title"
            placeholder="e.g. Emergency fund"
            value={jarTitle}
            onChange={(e) => setJarTitle(e.target.value)}
            error={jarErrors.title}
            disabled={savingJar}
            required
          />

          <div className="grid gap-3 tablet:grid-cols-2">
            <Input
              id="jar-target"
              type="number"
              min="0.01"
              step="any"
              label="Target amount"
              placeholder="e.g. 50000"
              value={jarTargetAmount}
              onChange={(e) => setJarTargetAmount(e.target.value)}
              error={jarErrors.target_amount}
              disabled={savingJar}
              required
            />
            <Select
              id="jar-currency"
              label="Currency"
              value={COMMON_CURRENCIES.includes(jarCurrency) ? jarCurrency : "INR"}
              onChange={(e) => setJarCurrency(e.target.value)}
              options={COMMON_CURRENCIES.map((code) => ({
                value: code,
                label: code,
              }))}
              error={jarErrors.currency}
              disabled={savingJar}
            />
          </div>

          <Select
            id="jar-linked-goal"
            label="Link to goal (auto-updates progress)"
            value={jarLinkedGoalId}
            onChange={(e) => setJarLinkedGoalId(e.target.value)}
            options={[
              { value: "", label: "Auto-match financial goal" },
              ...data.goals.map((g) => ({
                value: g.id,
                label: g.title,
              })),
            ]}
            disabled={savingJar}
          />

          <DateInput
            id="jar-target-date"
            label="Target date (optional)"
            value={jarTargetDate}
            onChange={(e) => setJarTargetDate(e.target.value)}
            error={jarErrors.target_date}
            disabled={savingJar}
          />

          <Textarea
            id="jar-note"
            label="Note (optional)"
            placeholder="What are you saving toward?"
            value={jarNote}
            onChange={(e) => setJarNote(e.target.value)}
            error={jarErrors.note}
            disabled={savingJar}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-divider pt-4">
            {editingJar ? (
              <Button
                variant="destructive"
                size="sm"
                disabled={savingJar}
                onClick={() => void handleDeleteJar(editingJar)}
              >
                Delete jar
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => setJarDialogOpen(false)}
                disabled={savingJar}
              >
                Cancel
              </Button>
              <Button type="submit" loading={savingJar}>
                {savingJar
                  ? "Saving…"
                  : editingJar
                    ? "Save changes"
                    : "Create jar"}
              </Button>
            </div>
          </div>
        </form>
      </Dialog>

      {/* Withdrawal / Deposit Dialog */}
      <Dialog
        open={Boolean(txJar)}
        onClose={() => {
          if (!savingModalTx) setTxJar(null);
        }}
        variant="dialog"
        title={
          txJar
            ? txType === "deposit"
              ? `Deposit to ${txJar.jar.title}`
              : `Take money out of ${txJar.jar.title}`
            : "Update jar"
        }
        description={
          txJar
            ? `Currently ${formatCurrencyAmount(txJar.saved, txJar.jar.currency)} of ${formatCurrencyAmount(txJar.jar.target_amount, txJar.jar.currency)}`
            : undefined
        }
      >
        {txJar ? (
          <form onSubmit={handleModalTxSubmit} className="flex flex-col gap-4">
            {txError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
              >
                {txError}
              </div>
            ) : null}

            <Input
              id="tx-amount"
              type="number"
              min="0.01"
              step="any"
              label={`Amount (${txJar.jar.currency})`}
              placeholder="e.g. 500"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              disabled={savingModalTx}
              required
            />

            <DateInput
              id="tx-date"
              label="Date"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              disabled={savingModalTx}
              required
            />

            <Input
              id="tx-note"
              label="Note (optional)"
              placeholder="e.g. Transfer back to bank"
              value={txNote}
              onChange={(e) => setTxNote(e.target.value)}
              disabled={savingModalTx}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => setTxJar(null)}
                disabled={savingModalTx}
              >
                Cancel
              </Button>
              <Button type="submit" loading={savingModalTx}>
                {savingModalTx
                  ? "Saving…"
                  : txType === "deposit"
                    ? "Save deposit"
                    : "Save withdrawal"}
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>

      {/* Smart Photo Receipt & Statement Scanner Modal */}
      <ScanPhotoModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        defaultCurrency={data.defaultCurrency}
        onSaved={(count) => {
          show({
            message: `Saved ${count} scanned ${count === 1 ? "transaction" : "transactions"}.`,
            tone: "success",
          });
          router.refresh();
        }}
      />

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
