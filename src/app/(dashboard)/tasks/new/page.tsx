import { PageContainer, SectionHeader } from "@/components/layout";
import { TaskForm } from "@/components/tasks/task-form";
import { listActiveGoalOptions } from "@/lib/data/goals";
import { getCurrentProfile } from "@/lib/data/profile";
import { getAuthoritativeToday } from "@/lib/data/tasks";
import { parseCalendarDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

interface NewTaskPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function NewTaskPage({ searchParams }: NewTaskPageProps) {
  const params = await searchParams;
  const rawDate = typeof params.date === "string" ? params.date : undefined;
  const [{ profile }, goalOptions] = await Promise.all([
    getCurrentProfile(),
    listActiveGoalOptions(),
  ]);
  const today = await getAuthoritativeToday(profile?.timezone);
  const defaultDueDate = parseCalendarDate(rawDate) ?? today;
  const defaultPriority = profile?.default_priority ?? "normal";

  return (
    <PageContainer size="narrow">
      <div className="flex flex-col gap-6">
        <SectionHeader
          headingLevel="h1"
          title="Add a task"
          description="Give it a clear title, date, and priority."
        />
        <TaskForm
          mode="create"
          defaultDueDate={defaultDueDate}
          defaultPriority={defaultPriority}
          goalOptions={goalOptions}
        />
      </div>
    </PageContainer>
  );
}
