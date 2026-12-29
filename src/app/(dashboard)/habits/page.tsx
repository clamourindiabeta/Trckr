import { HabitsRedesignClient } from "@/components/habits/habits-redesign-client";
import { PageContainer } from "@/components/layout";
import { getDailyHabits, getHabitsPageStats } from "@/lib/data/habit-tracking";
import { listHabits } from "@/lib/data/habits";
import { getCurrentProfile } from "@/lib/data/profile";
import { getAuthoritativeToday } from "@/lib/data/tasks";
import { parseCalendarDate } from "@/lib/dates";
import type { SupportedDateFormat } from "@/types/date";

export const dynamic = "force-dynamic";

interface HabitsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HabitsPage({ searchParams }: HabitsPageProps) {
  const params = await searchParams;
  const justSaved = params.saved === "1";
  const justDeleted = params.deleted === "1";
  const rawDate = typeof params.date === "string" ? params.date : undefined;

  const [{ profile }, today, listResult] = await Promise.all([
    getCurrentProfile(),
    getAuthoritativeToday(),
    listHabits(),
  ]);
  const timeZone = profile?.timezone ?? "UTC";
  const selectedDate = parseCalendarDate(rawDate) ?? today;
  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;

  const [dailyResult, stats] = await Promise.all([
    getDailyHabits(selectedDate, timeZone),
    getHabitsPageStats(selectedDate, today),
  ]);

  return (
    <PageContainer size="wide">
      <HabitsRedesignClient
        selectedDate={selectedDate}
        today={today}
        dateFormat={dateFormat}
        dailyItems={dailyResult.items}
        allHabits={listResult.habits}
        stats={stats}
        usingFallback={dailyResult.usingFallback}
        dailyError={dailyResult.error}
        listError={listResult.error}
        justSaved={justSaved}
        justDeleted={justDeleted}
      />
    </PageContainer>
  );
}
