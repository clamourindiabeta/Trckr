"use client";

import { useEffect, useState } from "react";
import {
  getTodayCelebration,
  hasSeenCelebrationToday,
  type BirthdayCalendarEventInput,
  type TodayCelebration,
} from "@/lib/dates/celebrations";
import { ExtraordinaryMilestoneModal } from "./extraordinary-milestone-modal";

export interface DailyCelebrationTriggerProps {
  todayStr: string;
  displayName: string | null;
  dateOfBirth: string | null;
  celebrationPopupsEnabled: boolean;
  birthdayEvents: BirthdayCalendarEventInput[];
}

export function DailyCelebrationTrigger({
  todayStr,
  displayName,
  dateOfBirth,
  celebrationPopupsEnabled,
  birthdayEvents,
}: DailyCelebrationTriggerProps) {
  const [occasion, setOccasion] = useState<TodayCelebration | null>(null);

  useEffect(() => {
    const candidate = getTodayCelebration(
      todayStr,
      {
        display_name: displayName,
        date_of_birth: dateOfBirth,
        celebration_popups: celebrationPopupsEnabled,
      },
      birthdayEvents,
    );
    if (!candidate) return;
    if (hasSeenCelebrationToday(candidate.id, todayStr)) return;
    // Slight calm delay after mount so layout settles cleanly before revealing modal.
    const timer = setTimeout(() => {
      setOccasion(candidate);
    }, 350);
    return () => clearTimeout(timer);
  }, [todayStr, displayName, dateOfBirth, celebrationPopupsEnabled, birthdayEvents]);

  if (!occasion) return null;

  return (
    <ExtraordinaryMilestoneModal
      open={Boolean(occasion)}
      occasion={occasion}
      todayStr={todayStr}
      onClose={() => setOccasion(null)}
    />
  );
}
