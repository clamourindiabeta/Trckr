import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout";
import { ProgressRedesignClient } from "@/components/progress/progress-redesign-client";
import { getProgressData } from "@/lib/data/progress";
import { getProgressHeatmapData } from "@/lib/data/progress-heatmap";
import { isProgressPeriod } from "@/lib/data/progress-stats";
import { parseCalendarDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

interface ProgressPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ProgressPage({ searchParams }: ProgressPageProps) {
  const params = await searchParams;
  const rawPeriod = typeof params.period === "string" ? params.period : undefined;
  const rawDate = typeof params.date === "string" ? params.date : undefined;

  const period = isProgressPeriod(rawPeriod) ? rawPeriod : "month";
  const anchorDate = parseCalendarDate(rawDate) ?? undefined;

  const [result, preloadedHeatmap] = await Promise.all([
    getProgressData(period, anchorDate),
    anchorDate ? getProgressHeatmapData(anchorDate) : Promise.resolve(null),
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
          {result.error ?? "Could not load progress right now."}
        </div>
      </PageContainer>
    );
  }

  const heatmap =
    preloadedHeatmap ?? (await getProgressHeatmapData(result.data.today));

  return (
    <PageContainer size="wide">
      <ProgressRedesignClient data={result.data} heatmap={heatmap} />
    </PageContainer>
  );
}
