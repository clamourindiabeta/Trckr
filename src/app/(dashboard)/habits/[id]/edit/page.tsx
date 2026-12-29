import Link from "next/link";
import { HabitForm } from "@/components/habits/habit-form";
import { PageContainer, SectionHeader } from "@/components/layout";
import { EmptyState } from "@/components/ui/empty-state";
import { listActiveGoalOptions } from "@/lib/data/goals";
import { getHabitById } from "@/lib/data/habits";
import { getCurrentProfile } from "@/lib/data/profile";
import { getToday } from "@/lib/dates";

export const dynamic = "force-dynamic";

interface EditHabitPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditHabitPage({ params }: EditHabitPageProps) {
  const { id } = await params;
  const [{ habit, error }, { profile }, goalOptions] = await Promise.all([
    getHabitById(id),
    getCurrentProfile(),
    listActiveGoalOptions(),
  ]);

  if (error) {
    return (
      <PageContainer size="narrow">
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg px-5 py-4 text-sm text-danger"
        >
          {error}
        </div>
      </PageContainer>
    );
  }

  if (!habit) {
    return (
      <PageContainer size="narrow">
        <EmptyState
          title="Habit not found"
          description="This habit may have been deleted or belongs to another account."
          action={
            <Link
              href="/habits"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] border border-divider bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-raised"
            >
              Back to habits
            </Link>
          }
        />
      </PageContainer>
    );
  }

  const defaultStartDate = getToday(profile?.timezone);
  const defaultPriority = profile?.default_priority ?? "normal";

  return (
    <PageContainer size="narrow">
      <div className="flex flex-col gap-6">
        <SectionHeader
          headingLevel="h1"
          title="Edit habit"
          description="Schedule changes apply from today forward and preserve your past history."
        />
        <HabitForm
          mode="edit"
          initialHabit={habit}
          defaultStartDate={defaultStartDate}
          defaultPriority={defaultPriority}
          goalOptions={goalOptions}
        />
      </div>
    </PageContainer>
  );
}
