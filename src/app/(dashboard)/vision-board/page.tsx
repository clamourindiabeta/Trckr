import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout";
import { VisionClient } from "@/components/vision/vision-client";
import { getVisionBoardData } from "@/lib/data/vision";

export const dynamic = "force-dynamic";

export default async function VisionBoardPage() {
  const result = await getVisionBoardData();

  if (!result.ok) {
    if (result.reason === "unauthenticated") redirect("/sign-in");
    if (result.reason === "not_onboarded") redirect("/onboarding");

    return (
      <PageContainer size="wide">
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
        >
          {result.error ?? "Could not load your vision board right now."}
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer size="wide">
      <VisionClient data={result.data} />
    </PageContainer>
  );
}
