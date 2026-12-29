import { PageContainer } from "@/components/layout";
import { Card } from "@/components/shared/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <PageContainer size="wide">
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading dashboard">
        <div className="flex flex-col gap-2 border-b border-divider pb-5">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-9 w-64" />
        </div>

        <div className="grid gap-3 tablet:grid-cols-2 laptop:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} padding="md" className="flex flex-col gap-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-2 w-full" />
            </Card>
          ))}
        </div>

        <div className="grid gap-6 laptop:grid-cols-3">
          <div className="flex flex-col gap-3 laptop:col-span-2">
            <Skeleton className="h-6 w-36" />
            <Card padding="md" className="flex flex-col gap-3">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </Card>
          </div>
          <div className="flex flex-col gap-3">
            <Skeleton className="h-6 w-28" />
            <Card padding="md" className="flex flex-col gap-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </Card>
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
