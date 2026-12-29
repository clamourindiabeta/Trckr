import { redirect } from "next/navigation";
import { HealthClient } from "@/components/health/health-client";
import { PageContainer } from "@/components/layout";
import { getHealthPageData } from "@/lib/data/health-data";
import { getCurrentProfile } from "@/lib/data/profile";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

interface HealthPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HealthPage({ searchParams }: HealthPageProps) {
  const params = await searchParams;
  const rawDate = typeof params.date === "string" ? params.date : undefined;

  const [result, { profile }] = await Promise.all([
    getHealthPageData(rawDate),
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
          {result.error ?? "Could not load health data right now."}
        </div>
      </PageContainer>
    );
  }

  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;

  return (
    <PageContainer size="wide">
      <HealthClient data={result.data} dateFormat={dateFormat} />
    </PageContainer>
  );
}
