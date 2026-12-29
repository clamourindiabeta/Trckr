import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout";
import { MonthlyResetClient } from "@/components/reviews/monthly-reset-client";
import { getCurrentProfile } from "@/lib/data/profile";
import { getMonthlyResetData } from "@/lib/data/reviews";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

interface MonthlyResetPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function MonthlyResetPage({
  searchParams,
}: MonthlyResetPageProps) {
  const params = await searchParams;
  const rawMonth = typeof params.month === "string" ? params.month : undefined;
  const autoOpenWrap = params.wrap === "1";

  const [result, { profile }] = await Promise.all([
    getMonthlyResetData(rawMonth),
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
          {result.error ?? "Could not load monthly reset right now."}
        </div>
      </PageContainer>
    );
  }

  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;

  return (
    <PageContainer size="wide">
      <MonthlyResetClient
        data={result.data}
        dateFormat={dateFormat}
        autoOpenWrap={autoOpenWrap}
      />
    </PageContainer>
  );
}
