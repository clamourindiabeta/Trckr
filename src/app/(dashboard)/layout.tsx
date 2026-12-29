import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { getCurrentProfile, getSignedAvatarUrl } from "@/lib/data/profile";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import type { BirthdayCalendarEventInput } from "@/lib/dates/celebrations";

export const dynamic = "force-dynamic";

function toLocalDateInZone(isoString: string, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: timeZone || "UTC",
    }).formatToParts(new Date(isoString));
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to raw ISO prefix if timezone formatting fails.
  }
  return isoString.slice(0, 10);
}

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { userId, email, profile, error } = await getCurrentProfile();

  if (!userId) {
    redirect("/sign-in");
  }

  if (error) {
    return (
      <main className="mx-auto flex min-h-[100svh] max-w-md flex-col justify-center px-6 py-12">
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg p-6 text-sm text-danger"
        >
          {error}
        </div>
      </main>
    );
  }

  if (!profile || !profile.onboarded_at) {
    redirect("/onboarding");
  }

  const timeZone = profile.timezone || "UTC";
  const supabase = await createClient();

  const [todayRes, bdayRes, avatarUrl] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("calendar_events")
      .select("id,title,starts_at")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .ilike("title", "%birthday%")
      .limit(50),
    getSignedAvatarUrl(profile.avatar_path),
  ]);

  const todayStr =
    !todayRes.error && typeof todayRes.data === "string"
      ? (parseCalendarDate(todayRes.data) ?? getToday(timeZone))
      : getToday(timeZone);

  const birthdayEvents: BirthdayCalendarEventInput[] = (
    (bdayRes.data as unknown as Array<{
      id: string;
      title: string;
      starts_at: string;
    }>) ?? []
  ).map((ev) => ({
    id: ev.id,
    title: ev.title,
    localDate: toLocalDateInZone(ev.starts_at, timeZone),
  }));

  return (
    <AppShell
      profile={profile}
      email={email}
      avatarUrl={avatarUrl}
      todayStr={todayStr}
      birthdayEvents={birthdayEvents}
    >
      {children}
    </AppShell>
  );
}
