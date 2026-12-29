import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout";
import { ResourcesClient } from "@/components/resources/resources-client";
import { getResourcesPageData } from "@/lib/data/resources";

export const dynamic = "force-dynamic";

interface ResourcesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ResourcesPage({
  searchParams,
}: ResourcesPageProps) {
  const params = await searchParams;
  const view = typeof params.view === "string" ? params.view : undefined;
  const folderId = typeof params.folder === "string" ? params.folder : undefined;
  const search = typeof params.q === "string" ? params.q : undefined;
  const kind = typeof params.kind === "string" ? params.kind : undefined;

  const result = await getResourcesPageData({
    view,
    folderId,
    search,
    kind,
  });

  if (!result.ok) {
    if (result.reason === "unauthenticated") redirect("/sign-in");
    if (result.reason === "not_onboarded") redirect("/onboarding");

    return (
      <PageContainer size="wide">
        <div
          role="alert"
          className="rounded-[24px] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
        >
          {result.error ?? "Could not load resources right now."}
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer size="wide">
      <ResourcesClient data={result.data} />
    </PageContainer>
  );
}
