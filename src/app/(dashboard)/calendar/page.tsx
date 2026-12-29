import { CalendarClient } from "@/components/calendar/calendar-client";
import { PageContainer } from "@/components/layout";
import { isCalendarViewMode } from "@/lib/calendar/helpers";
import { getCalendarData } from "@/lib/data/calendar";
import { getCurrentProfile } from "@/lib/data/profile";
import { getToday, parseCalendarDate } from "@/lib/dates";
import type { SupportedDateFormat, WeekStart } from "@/types/date";

export const dynamic = "force-dynamic";

interface CalendarPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CalendarPage({ searchParams }: CalendarPageProps) {
  const params = await searchParams;
  const rawDate = typeof params.date === "string" ? params.date : undefined;
  const rawView = typeof params.view === "string" ? params.view : undefined;

  const { profile } = await getCurrentProfile();
  const timeZone = profile?.timezone ?? "UTC";
  const weekStart = (
    profile?.week_start && profile.week_start >= 1 && profile.week_start <= 7
      ? profile.week_start
      : 1
  ) as WeekStart;
  const dateFormat = (profile?.date_format ?? "DD/MM/YYYY") as SupportedDateFormat;
  const defaultPriority = profile?.default_priority ?? "normal";

  const today = getToday(timeZone);
  const anchorDate = parseCalendarDate(rawDate) ?? today;
  const view = isCalendarViewMode(rawView)
    ? rawView
    : isCalendarViewMode(profile?.default_calendar_view)
      ? profile.default_calendar_view
      : "month";

  const data = await getCalendarData({
    anchorDate,
    view,
    weekStart,
    timeZone,
  });

  return (
    <PageContainer size="wide">
      <CalendarClient
        data={data}
        anchorDate={anchorDate}
        today={today}
        view={view}
        weekStart={weekStart}
        dateFormat={dateFormat}
        timeZone={timeZone}
        defaultPriority={defaultPriority}
      />
    </PageContainer>
  );
}
