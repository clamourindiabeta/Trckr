import { HabitForm } from "@/components/habits/habit-form";
import { PageContainer, SectionHeader } from "@/components/layout";
import { listActiveGoalOptions } from "@/lib/data/goals";
import { getCurrentProfile } from "@/lib/data/profile";
import { getToday } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function NewHabitPage() {
  const [{ profile }, goalOptions] = await Promise.all([
    getCurrentProfile(),
    listActiveGoalOptions(),
  ]);
  const defaultStartDate = getToday(profile?.timezone);
  const defaultPriority = profile?.default_priority ?? "normal";

  return (
    <PageContainer size="narrow">
      <div className="flex flex-col gap-6">
        <SectionHeader
          headingLevel="h1"
          title="Add a habit"
          description="Set a clear name, schedule, and priority."
        />
        <HabitForm
          mode="create"
          defaultStartDate={defaultStartDate}
          defaultPriority={defaultPriority}
          goalOptions={goalOptions}
        />
      </div>
    </PageContainer>
  );
}
