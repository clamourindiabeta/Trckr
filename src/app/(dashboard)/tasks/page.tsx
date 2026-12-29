import { PageContainer } from "@/components/layout";
import { TasksPageClient } from "@/components/tasks/tasks-page-client";
import type { PriorityLevel } from "@/config/tokens";
import { getCurrentProfile } from "@/lib/data/profile";
import { getAuthoritativeToday, listTodos } from "@/lib/data/tasks";
import { parseCalendarDate } from "@/lib/dates";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

interface TasksPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TasksPage({ searchParams }: TasksPageProps) {
  const params = await searchParams;
  const justSaved = params.saved === "1";
  const rawDate = typeof params.date === "string" ? params.date : undefined;

  const [{ todos, error }, { profile }] = await Promise.all([
    listTodos(),
    getCurrentProfile(),
  ]);

  const timeZone = profile?.timezone ?? "UTC";
  const today = await getAuthoritativeToday(timeZone);
  const selectedDate = parseCalendarDate(rawDate) ?? today;
  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;
  const defaultPriority = (profile?.default_priority ?? "normal") as PriorityLevel;

  return (
    <PageContainer size="wide">
      <TasksPageClient
        initialTodos={todos}
        today={today}
        selectedDate={selectedDate}
        timeZone={timeZone}
        dateFormat={dateFormat}
        defaultPriority={defaultPriority}
        error={error}
        justSaved={justSaved}
      />
    </PageContainer>
  );
}
