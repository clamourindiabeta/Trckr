import type { ReactNode } from "react";
import { QuickAddProvider } from "@/components/quick-add/quick-add-context";
import { DailyCelebrationTrigger } from "@/components/shared/daily-celebration-trigger";
import { getToday } from "@/lib/dates";
import type { BirthdayCalendarEventInput } from "@/lib/dates/celebrations";
import { normalizeColourPalette } from "@/lib/utils/theme";
import type { CalendarDate } from "@/types/date";
import type { UserProfile } from "@/types/profile";
import { AppHeader } from "./app-header";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { SidebarNav } from "./sidebar-nav";
import { ThemeSync } from "./theme-sync";

export interface AppShellProps {
  profile: UserProfile;
  email: string | null;
  avatarUrl?: string | null;
  todayStr?: CalendarDate;
  birthdayEvents?: BirthdayCalendarEventInput[];
  children: ReactNode;
}

export function AppShell({
  profile,
  email,
  avatarUrl = null,
  todayStr,
  birthdayEvents = [],
  children,
}: AppShellProps) {
  const defaultDate = todayStr ?? getToday(profile.timezone);
  const yearLabel = defaultDate.slice(0, 4);
  const palette = normalizeColourPalette(
    profile.custom_colours?.palette,
    profile.theme,
  );
  const dateOfBirth =
    typeof profile.custom_colours?.date_of_birth === "string"
      ? profile.custom_colours.date_of_birth
      : null;
  const celebrationPopupsEnabled =
    profile.custom_colours?.celebration_popups !== false;

  return (
    <QuickAddProvider
      defaultDate={defaultDate}
      defaultPriority={profile.default_priority}
    >
      <div
        className="relative flex min-h-[100dvh] w-full max-w-full overflow-x-hidden text-ink transition-colors duration-[var(--duration-standard)] has-[[data-ai-chat-shell]]:h-[100dvh] has-[[data-ai-chat-shell]]:max-h-[100dvh] has-[[data-ai-chat-shell]]:overflow-hidden"
        style={{ background: "var(--canvas-gradient)" }}
      >
        <ThemeSync
          theme="light"
          palette={palette}
          reducedMotion={profile.reduced_motion}
        />
        <SidebarNav
          yearLabel={yearLabel}
          wordOfYear={profile.word_of_year}
        />
        <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden has-[[data-ai-chat-shell]]:min-h-0 has-[[data-ai-chat-shell]]:overflow-hidden tablet:pl-[92px] laptop:pl-[268px]">
          <AppHeader
            displayName={profile.display_name}
            email={email}
            avatarUrl={avatarUrl}
            timezone={profile.timezone}
          />
          <main className="min-w-0 flex-1 pb-24 has-[[data-ai-chat-shell]]:min-h-0 has-[[data-ai-chat-shell]]:overflow-hidden has-[[data-ai-chat-shell]]:!pb-0 tablet:pb-10">
            {children}
          </main>
        </div>
        <MobileBottomNav />
        <DailyCelebrationTrigger
          todayStr={defaultDate}
          displayName={profile.display_name}
          dateOfBirth={dateOfBirth}
          celebrationPopupsEnabled={celebrationPopupsEnabled}
          birthdayEvents={birthdayEvents}
        />
      </div>
    </QuickAddProvider>
  );
}
