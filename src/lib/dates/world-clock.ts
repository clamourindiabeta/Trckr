export interface WorldClockInfo {
  timeZone: string;
  time: string;
  date: string;
  tzAbbr: string;
  offsetLabel: string;
  offsetMinutes: number;
  formatted: string;
}

const CITY_TIMEZONES: ReadonlyArray<{ label: string; timeZone: string; pattern: RegExp }> = [
  { label: "New York", timeZone: "America/New_York", pattern: /\b(?:new\s*york|nyc|manhattan|brooklyn)\b/i },
  { label: "Los Angeles", timeZone: "America/Los_Angeles", pattern: /\b(?:los\s*angeles|la|san\s*francisco|sf|seattle|pacific\s*time|pst|pdt)\b/i },
  { label: "Chicago", timeZone: "America/Chicago", pattern: /\b(?:chicago|dallas|houston|austin|central\s*time|cst|cdt)\b/i },
  { label: "Toronto", timeZone: "America/Toronto", pattern: /\b(?:toronto|montreal|ottawa)\b/i },
  { label: "Vancouver", timeZone: "America/Vancouver", pattern: /\bvancouver\b/i },
  { label: "London", timeZone: "Europe/London", pattern: /\b(?:london|uk|united\s*kingdom|britain|england|gmt|bst)\b/i },
  { label: "Paris", timeZone: "Europe/Paris", pattern: /\b(?:paris|france)\b/i },
  { label: "Berlin", timeZone: "Europe/Berlin", pattern: /\b(?:berlin|germany|munich|frankfurt)\b/i },
  { label: "Amsterdam", timeZone: "Europe/Amsterdam", pattern: /\b(?:amsterdam|netherlands)\b/i },
  { label: "Zurich", timeZone: "Europe/Zurich", pattern: /\b(?:zurich|geneva|switzerland)\b/i },
  { label: "Madrid", timeZone: "Europe/Madrid", pattern: /\b(?:madrid|barcelona|spain)\b/i },
  { label: "Rome", timeZone: "Europe/Rome", pattern: /\b(?:rome|milan|italy)\b/i },
  { label: "Dubai", timeZone: "Asia/Dubai", pattern: /\b(?:dubai|abu\s*dhabi|uae)\b/i },
  { label: "India", timeZone: "Asia/Kolkata", pattern: /\b(?:india|mumbai|delhi|new\s*delhi|bangalore|bengaluru|kolkata|chennai|hyderabad|pune|ist)\b/i },
  { label: "Singapore", timeZone: "Asia/Singapore", pattern: /\bsingapore\b/i },
  { label: "Hong Kong", timeZone: "Asia/Hong_Kong", pattern: /\bhong\s*kong\b/i },
  { label: "Bangkok", timeZone: "Asia/Bangkok", pattern: /\b(?:bangkok|thailand)\b/i },
  { label: "Tokyo", timeZone: "Asia/Tokyo", pattern: /\b(?:tokyo|osaka|japan|jst)\b/i },
  { label: "Seoul", timeZone: "Asia/Seoul", pattern: /\b(?:seoul|korea|south\s*korea)\b/i },
  { label: "Shanghai", timeZone: "Asia/Shanghai", pattern: /\b(?:shanghai|beijing|china)\b/i },
  { label: "Sydney", timeZone: "Australia/Sydney", pattern: /\b(?:sydney|melbourne|canberra)\b/i },
  { label: "Brisbane", timeZone: "Australia/Brisbane", pattern: /\bbrisbane\b/i },
  { label: "Perth", timeZone: "Australia/Perth", pattern: /\bperth\b/i },
  { label: "Auckland", timeZone: "Pacific/Auckland", pattern: /\b(?:auckland|new\s*zealand)\b/i },
  { label: "Honolulu", timeZone: "Pacific/Honolulu", pattern: /\b(?:honolulu|hawaii)\b/i },
  { label: "São Paulo", timeZone: "America/Sao_Paulo", pattern: /\b(?:sao\s*paulo|são\s*paulo|rio|brazil)\b/i },
  { label: "Cairo", timeZone: "Africa/Cairo", pattern: /\b(?:cairo|egypt)\b/i },
  { label: "Johannesburg", timeZone: "Africa/Johannesburg", pattern: /\b(?:johannesburg|cape\s*town|south\s*africa)\b/i },
  { label: "UTC", timeZone: "UTC", pattern: /\b(?:utc|coordinated\s+universal\s+time)\b/i },
];

function parseOffsetMinutes(offsetToken: string): number {
  if (!offsetToken || offsetToken === "GMT" || offsetToken === "UTC") return 0;
  const m = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(offsetToken);
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  const hours = Number(m[2] ?? 0);
  const mins = Number(m[3] ?? 0);
  return sign * (hours * 60 + mins);
}

function formatOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `UTC${sign}${hh}:${mm}`;
}

export function getTimeInTimezone(
  timeZone: string,
  now: Date = new Date(),
): WorldClockInfo | null {
  try {
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(now);

    const date = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(now);

    const shortParts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(now);
    const tzAbbr =
      shortParts.find((p) => p.type === "timeZoneName")?.value || timeZone;

    const offsetParts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(now);
    const rawOffset =
      offsetParts.find((p) => p.type === "timeZoneName")?.value || "GMT";
    const offsetMinutes = parseOffsetMinutes(rawOffset);
    const offsetLabel = formatOffsetLabel(offsetMinutes);

    return {
      timeZone,
      time,
      date,
      tzAbbr,
      offsetLabel,
      offsetMinutes,
      formatted: `${time} (${date}, ${tzAbbr} · ${offsetLabel})`,
    };
  } catch {
    return null;
  }
}

export function buildLiveTimeContext(clientTimeZone?: string): {
  utcNow: string;
  userTimeZone: string;
  localTimeFormatted: string;
  block: string;
} {
  const now = new Date();
  const utcNow = now.toISOString();
  let userTimeZone = clientTimeZone?.trim() || "";
  if (!userTimeZone) {
    try {
      userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      userTimeZone = "UTC";
    }
  }

  let localTimeFormatted = utcNow;
  try {
    localTimeFormatted = new Intl.DateTimeFormat("en-US", {
      dateStyle: "full",
      timeStyle: "medium",
      timeZone: userTimeZone,
    }).format(now);
  } catch {
    userTimeZone = "UTC";
    localTimeFormatted = new Intl.DateTimeFormat("en-US", {
      dateStyle: "full",
      timeStyle: "medium",
      timeZone: "UTC",
    }).format(now);
  }

  return {
    utcNow,
    userTimeZone,
    localTimeFormatted,
    block: `Current real-time context:\n- UTC Time: ${utcNow}\n- User Local Time: ${localTimeFormatted} (${userTimeZone})`,
  };
}

function formatDiffHours(diffMinutes: number): string {
  const abs = Math.abs(diffMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/**
 * Resolves city/country world-clock questions deterministically using Intl.DateTimeFormat
 * (100% DST-accurate, zero external APIs, works offline on Capacitor Android).
 */
export function resolveWorldClockQuery(
  message: string,
  userTimeZone?: string,
  now: Date = new Date(),
): string | null {
  const trimmed = message.trim();
  if (
    !/\b(?:what(?:'s|\s+is)\s+(?:the\s+)?time|current\s+time|time\s+in|time\s+difference|time\s+now|local\s+time)\b/i.test(
      trimmed,
    )
  ) {
    return null;
  }

  const matched: Array<{ label: string; info: WorldClockInfo }> = [];
  const seenTz = new Set<string>();

  for (const entry of CITY_TIMEZONES) {
    if (entry.pattern.test(trimmed) && !seenTz.has(entry.timeZone)) {
      const info = getTimeInTimezone(entry.timeZone, now);
      if (info) {
        seenTz.add(entry.timeZone);
        matched.push({ label: entry.label, info });
      }
    }
  }

  // If no named city was specified, answer with the user's own local time.
  if (matched.length === 0) {
    const tz = userTimeZone || "UTC";
    const localInfo = getTimeInTimezone(tz, now);
    if (!localInfo) return null;
    return `It's currently **${localInfo.time}** (${localInfo.date}, ${localInfo.tzAbbr} · ${localInfo.offsetLabel}).`;
  }

  if (matched.length === 1) {
    const item = matched[0]!;
    return `- **${item.label}:** ${item.info.time} — ${item.info.date} (${item.info.tzAbbr} · ${item.info.offsetLabel})`;
  }

  const lines = matched.map(
    (m) =>
      `- **${m.label}:** ${m.info.time} — ${m.info.date} (${m.info.tzAbbr} · ${m.info.offsetLabel})`,
  );

  const first = matched[0]!;
  const second = matched[1]!;
  const diffMin = second.info.offsetMinutes - first.info.offsetMinutes;
  if (diffMin !== 0) {
    const relation = diffMin > 0 ? "ahead of" : "behind";
    lines.push(
      `\n**Time difference:** ${second.label} is **${formatDiffHours(diffMin)} ${relation}** ${first.label}.`,
    );
  } else {
    lines.push(
      `\n**Time difference:** ${first.label} and ${second.label} are on the same time right now.`,
    );
  }

  return lines.join("\n");
}
