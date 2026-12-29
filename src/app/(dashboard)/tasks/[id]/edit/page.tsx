import Link from "next/link";
import { PageContainer, SectionHeader } from "@/components/layout";
import { TaskForm } from "@/components/tasks/task-form";
import { EmptyState } from "@/components/ui/empty-state";
import { listActiveGoalOptions } from "@/lib/data/goals";
import { getCurrentProfile } from "@/lib/data/profile";
import { getTodoById } from "@/lib/data/tasks";
import { getToday } from "@/lib/dates";

export const dynamic = "force-dynamic";

interface EditTaskPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditTaskPage({ params }: EditTaskPageProps) {
  const { id } = await params;
  const [{ todo, error }, { profile }, goalOptions] = await Promise.all([
    getTodoById(id),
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

  if (!todo) {
    return (
      <PageContainer size="narrow">
        <EmptyState
          title="Task not found"
          description="This task may have been deleted or belongs to another account."
          action={
            <Link
              href="/tasks"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-input)] border border-divider bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-raised"
            >
              Back to tasks
            </Link>
          }
        />
      </PageContainer>
    );
  }

  const defaultDueDate = getToday(profile?.timezone);
  const defaultPriority = profile?.default_priority ?? "normal";

  return (
    <PageContainer size="narrow">
      <div className="flex flex-col gap-6">
        <SectionHeader
          headingLevel="h1"
          title="Edit task"
          description="Update the details or change status and due date."
        />
        <TaskForm
          mode="edit"
          initialTask={todo}
          defaultDueDate={defaultDueDate}
          defaultPriority={defaultPriority}
          goalOptions={goalOptions}
        />
      </div>
    </PageContainer>
  );
}
