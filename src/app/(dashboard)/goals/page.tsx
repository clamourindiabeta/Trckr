import { redirect } from "next/navigation";
import { GoalsClient } from "@/components/goals/goals-client";
import { PageContainer } from "@/components/layout";
import { getGoalsPageData } from "@/lib/data/goals";
import { getCurrentProfile } from "@/lib/data/profile";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

export default async function GoalsPage() {
  const [result, { profile }] = await Promise.all([
    getGoalsPageData(),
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
          {result.error ?? "Could not load goals right now."}
        </div>
      </PageContainer>
    );
  }

  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;
  const defaultPriority = profile?.default_priority ?? "normal";

  return (
    <PageContainer size="wide">
      <GoalsClient
        items={result.items}
        summary={result.summary}
        today={result.today}
        dateFormat={dateFormat}
        defaultPriority={defaultPriority}
        errors={result.errors}
      />
    </PageContainer>
  );
}
