import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout";
import { YearGardenExperience } from "@/components/year/year-garden-experience";
import { getCurrentProfile } from "@/lib/data/profile";
import { getYearGardenData } from "@/lib/data/year-garden";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

interface YearGardenRouteProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function YearGardenRoute({
  searchParams,
}: YearGardenRouteProps) {
  const params = await searchParams;
  const rawYear = typeof params.year === "string" ? params.year : undefined;

  const [result, { profile }] = await Promise.all([
    getYearGardenData(rawYear),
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
          {result.error ?? "Could not load your year garden right now."}
        </div>
      </PageContainer>
    );
  }

  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;

  return (
    <PageContainer size="wide">
      <YearGardenExperience
        data={result.data}
        dateFormat={dateFormat}
        routeBase="/year-garden"
      />
    </PageContainer>
  );
}
