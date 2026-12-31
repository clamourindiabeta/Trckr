export type MotivationSlot = "morning" | "afternoon" | "evening";

export const MOTIVATION_MESSAGES: Readonly<
  Record<MotivationSlot, ReadonlyArray<{ title: string; body: string }>>
> = {
  morning: [
    {
      title: "Morning focus",
      body: "Pick the single thing that makes today count before opening your feeds.",
    },
    {
      title: "Quiet start",
      body: "Momentum compounds in the first 60 minutes. Clear one meaningful block.",
    },
    {
      title: "Start steady",
      body: "You do not need a perfect day — just one honest step on your top priority.",
    },
  ],
  afternoon: [
    {
      title: "Afternoon reset",
      body: "Two minutes away from the screen, a glass of water, then finish strong.",
    },
    {
      title: "Midday check",
      body: "Protect the next hour for the task you have been quietly postponing.",
    },
    {
      title: "Stay deliberate",
      body: "Progress beats intensity. Close out one small open loop before evening.",
    },
  ],
  evening: [
    {
      title: "Evening wrap-up",
      body: "Log what actually moved forward today and leave tomorrow lighter.",
    },
    {
      title: "Close the day cleanly",
      body: "Check off your remaining habits and note one small win before switching off.",
    },
    {
      title: "Rest with clarity",
      body: "Consistency over weeks always beats occasional marathons. Good work today.",
    },
  ],
};

export function pickMotivationMessage(
  slot: MotivationSlot,
  daySeed: number,
): { title: string; body: string } {
  const bank = MOTIVATION_MESSAGES[slot];
  const idx = Math.abs(Math.trunc(daySeed)) % bank.length;
  return bank[idx] ?? bank[0]!;
}

export function getMotivationSlotForTime(hhmm: string): MotivationSlot {
  const hour = Number(hhmm.slice(0, 2));
  if (!Number.isFinite(hour) || hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

export function isTimeWithinDispatchWindow(
  currentHhMm: string,
  targetHhMm: string,
  windowMinutes = 15,
): boolean {
  const parseMin = (v: string): number | null => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim().slice(0, 5));
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const cur = parseMin(currentHhMm);
  const tgt = parseMin(targetHhMm);
  if (cur === null || tgt === null) return false;
  const diff = Math.abs(cur - tgt);
  return Math.min(diff, 1440 - diff) <= windowMinutes;
}

/**
 * Forward-only window check (`currentTime >= targetTime && currentTime < targetTime + windowMinutes`).
 * Ensures scheduled reminders never fire early while tolerating 1–5 min cron jitter (including midnight wrap).
 */
export function isTimeWithinForwardWindow(
  currentHhMm: string,
  targetHhMm: string,
  windowMinutes = 5,
): boolean {
  const parseMin = (v: string): number | null => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim().slice(0, 5));
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const cur = parseMin(currentHhMm);
  const tgt = parseMin(targetHhMm);
  if (cur === null || tgt === null) return false;
  const elapsed = (cur - tgt + 1440) % 1440;
  return elapsed >= 0 && elapsed < Math.max(1, windowMinutes);
}

/**
 * Parses a browser User-Agent string into a clean human-readable device label
 * like "Chrome on Windows" or "Safari on iPhone".
 */
export function formatBrowserDeviceLabel(userAgent?: string | null): string {
  const ua = (userAgent ?? "").trim();
  if (!ua) return "Web browser";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Chromium/i.test(ua))) {
    browser = "Chrome";
  } else if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) {
    browser = "Safari";
  }

  let os = "Device";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return `${browser} on ${os}`;
}

export function getLocalClockInTimeZone(
  instant: Date,
  timeZone: string,
): { localDate: string; localTime: string } {
  let safeZone = timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: safeZone }).format(instant);
  } catch {
    safeZone = "UTC";
  }

  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const year = dateParts.find((p) => p.type === "year")?.value ?? "2026";
  const month = dateParts.find((p) => p.type === "month")?.value ?? "01";
  const day = dateParts.find((p) => p.type === "day")?.value ?? "01";

  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: safeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const rawH = timeParts.find((p) => p.type === "hour")?.value ?? "00";
  const hour = rawH === "24" ? "00" : rawH;
  const minute = timeParts.find((p) => p.type === "minute")?.value ?? "00";

  return {
    localDate: `${year}-${month}-${day}`,
    localTime: `${hour}:${minute}`,
  };
}
