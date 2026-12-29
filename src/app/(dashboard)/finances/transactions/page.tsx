import { redirect } from "next/navigation";
import { TransactionsLedgerClient } from "@/components/finances/transactions-ledger-client";
import { PageContainer } from "@/components/layout";
import { getFinancesSavingsData } from "@/lib/data/finances";
import { getCurrentProfile } from "@/lib/data/profile";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

interface TransactionsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function FinancesTransactionsPage({
  searchParams,
}: TransactionsPageProps) {
  const params = await searchParams;
  const rawMonth = typeof params.month === "string" ? params.month : undefined;

  const [result, { profile }] = await Promise.all([
    getFinancesSavingsData(rawMonth),
    getCurrentProfile(),
  ]);

  if (!result.ok) {
    if (result.reason === "unauthenticated") redirect("/sign-in");
    if (result.reason === "not_onboarded") redirect("/onboarding");

    return (
      <PageContainer size="wide">
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
        >
          {result.error ?? "Could not load transactions right now."}
        </div>
      </PageContainer>
    );
  }

  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;

  return (
    <PageContainer size="wide">
      <TransactionsLedgerClient
        initialTransactions={result.data.monthTransactions}
        selectedMonth={result.data.selectedMonth}
        defaultCurrency={result.data.defaultCurrency}
        dateFormat={dateFormat}
      />
    </PageContainer>
  );
}
