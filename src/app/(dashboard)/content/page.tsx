import { redirect } from "next/navigation";
import { ContentClient } from "@/components/content/content-client";
import { PageContainer } from "@/components/layout";
import { getContentCalendarData } from "@/lib/data/content";
import { getCurrentProfile } from "@/lib/data/profile";
import type { SupportedDateFormat, WeekStart } from "@/types/date";

export const dynamic = "force-dynamic";

export default async function ContentPage() {
  const { userId, profile } = await getCurrentProfile();

  if (!userId) redirect("/sign-in");
  if (!profile || !profile.onboarded_at) redirect("/onboarding");

  const data = await getContentCalendarData(userId, profile);
  const weekStart = (
    profile.week_start >= 1 && profile.week_start <= 7 ? profile.week_start : 1
  ) as WeekStart;
  const dateFormat = (profile.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;

  return (
    <PageContainer size="wide">
      <ContentClient
        initialPosts={data.posts}
        initialError={data.error}
        today={data.today}
        weekStart={weekStart}
        dateFormat={dateFormat}
        initialTopics={data.topics}
        initialRecommendations={data.initialRecommendations}
        recommendationContext={data.recommendationContext}
      />
    </PageContainer>
  );
}
