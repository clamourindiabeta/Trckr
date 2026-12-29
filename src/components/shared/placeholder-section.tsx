import { PageContainer, SectionHeader } from "@/components/layout";
import { EmptyState } from "@/components/ui/empty-state";

export interface PlaceholderSectionProps {
  title: string;
  description: string;
}

export function PlaceholderSection({
  title,
  description,
}: PlaceholderSectionProps) {
  return (
    <PageContainer size="wide">
      <div className="flex flex-col gap-6">
        <SectionHeader headingLevel="h1" title={title} />
        <EmptyState title={`${title} is coming soon`} description={description} />
      </div>
    </PageContainer>
  );
}
