import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { PageContainer } from "@/components/layout";
import { getDashboardData } from "@/lib/data/dashboard";
import { getDashboardVitalsData } from "@/lib/data/dashboard-vitals";
import { getSignedAvatarUrl } from "@/lib/data/profile";
import {
  buildContributionHeatmap,
  getProgressHeatmapData,
} from "@/lib/data/progress-heatmap";
import { formatUpperDateTime, getHourInTimeZone } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const result = await getDashboardData();

  if (!result.ok) {
    if (result.reason === "unauthenticated") redirect("/sign-in");
    if (result.reason === "not_onboarded") redirect("/onboarding");

    return (
      <PageContainer size="wide">
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
        >
          {result.error ?? "Could not load your dashboard right now."}
        </div>
      </PageContainer>
    );
  }

  const timeZone = result.data.profile.timezone || "UTC";
  const now = new Date();
  const greetingHour = getHourInTimeZone(timeZone, now);
  const initialDateTimeLabel = formatUpperDateTime(timeZone, now);

  const [fetchedHeatmap, vitals, avatarUrl] = await Promise.all([
    getProgressHeatmapData(result.data.today),
    getDashboardVitalsData(result.data.today),
    getSignedAvatarUrl(result.data.profile.avatar_path),
  ]);

  // Always render the 52×7 Activity Matrix on /dashboard (clean Level-0 grid for 0 logs).
  const heatmap =
    fetchedHeatmap ?? buildContributionHeatmap(result.data.today, {});

  return (
    <DashboardClient
      data={result.data}
      greetingHour={greetingHour}
      initialDateTimeLabel={initialDateTimeLabel}
      avatarUrl={avatarUrl}
      heatmap={heatmap}
      vitals={vitals}
    />
  );
}
