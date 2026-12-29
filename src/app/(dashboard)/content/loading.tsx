import { PageContainer } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";

export default function ContentLoading() {
  return (
    <PageContainer size="wide">
      <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading content calendar">
        <Skeleton className="h-36 w-full rounded-[28px]" />
        <Skeleton className="h-44 w-full rounded-[24px]" />
        <Skeleton className="h-36 w-full rounded-[24px]" />
        <Skeleton className="h-52 w-full rounded-[24px]" />

        <div className="grid gap-4 tablet:grid-cols-2 laptop:grid-cols-4">
          {[0, 1, 2, 3].map((col) => (
            <div
              key={col}
              className="flex min-h-[240px] flex-col gap-3 rounded-[24px] border border-divider bg-surface/60 p-4"
            >
              <Skeleton className="mx-auto h-1 w-10 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-lg" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ))}
        </div>
      </div>
    </PageContainer>
  );
}
