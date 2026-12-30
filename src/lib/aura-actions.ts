"use client";

import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import type { ColourPaletteId } from "@/config/tokens";
import {
  type BuddyColorId,
  matchBuddyColorCommand,
  saveBuddyColor,
} from "@/hooks/use-buddy-color";
import { saveBuddyName } from "@/hooks/use-buddy-name";
import type { ExecutedActionChip } from "@/lib/ai/agent-tools";
import { getTimeInTimezone } from "@/lib/dates/world-clock";
import { applyPaletteToDocument } from "@/lib/utils/theme";

export { getTimeInTimezone as get_time_in_timezone };

/** Validates an external URL and allows only http: / https: protocols. */
export function normalizeExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[/?#].*)?$/i.test(
          trimmed,
        )
      ? `https://${trimmed}`
      : "";
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Opens an external http(s) URL in the system browser on Capacitor Android/iOS,
 * or in a new tab with safe rel flags on web.
 */
export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const url = normalizeExternalUrl(rawUrl);
  if (!url) return false;

  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url });
      return true;
    } catch {
      // Fall through to window.open if the in-app browser plugin is unavailable.
    }
  }

  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

export { openExternalUrl as open_url };

export type BuddyCommandAction =
  | "walk"
  | "sit"
  | "wave"
  | "jump"
  | "idle"
  | "sleep"
  | "dizzy";

export type BuddyWalkDirection = "auto" | "left" | "right";

export type AuraClientAction =
  | { type: "navigate_to"; route: string; label: string }
  | { type: "open_url"; url: string; label: string }
  | { type: "open_incognito" }
  | { type: "start_new_chat" }
  | { type: "buddy_action"; action: BuddyCommandAction }
  | {
      type: "buddy_walk_action";
      action: "walk" | "stop";
      direction?: BuddyWalkDirection;
    }
  | { type: "update_buddy_name"; name: string }
  | { type: "update_buddy_color"; colorId: BuddyColorId; label: string }
  | { type: "unknown_buddy_color" }
  | { type: "update_theme"; paletteId: ColourPaletteId; label: string };

export interface MatchedBuddyActionCommand {
  action: "walk" | "stop";
  direction: BuddyWalkDirection;
  chipLabel: string;
  reply: string;
}

/**
 * Matches chat walk/stop commands (case-insensitive, typo-tolerant for walk|wlak|wak).
 * Intercepted locally before calling /api/ai/chat.
 */
export function matchBuddyActionCommand(
  rawText: string,
): MatchedBuddyActionCommand | null {
  const text = rawText.trim();
  if (!text || text.length > 120) return null;

  const prefix = String.raw`(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:(?:can|could)\s+you\s+)?(?:please\s+)?`;
  const walkWord = String.raw`(?:walk|wlak|wak|walking|wlaking)`;
  const suffix = String.raw`(?:\s+(?:please|now|for\s+me))?[.!]*$`;

  // Stop / stay / sit / freeze
  if (
    new RegExp(
      `^${prefix}(?:stop|stop\\s+${walkWord}|stop\\s+moving|stay(?:\\s+here|\\s+still)?|stand\\s+still|sit(?:\\s+down)?|freeze|halt)${suffix}`,
      "i",
    ).test(text)
  ) {
    return {
      action: "stop",
      direction: "auto",
      chipLabel: "Action → Stop",
      reply: "Okay, staying right here.",
    };
  }

  // Directional walk: left
  if (
    new RegExp(
      `^${prefix}(?:${walkWord}|go|move|stroll|pace)(?:\\s+to\\s+the)?\\s+left${suffix}`,
      "i",
    ).test(text)
  ) {
    return {
      action: "walk",
      direction: "left",
      chipLabel: "Action → Walk Left",
      reply: "Heading left!",
    };
  }

  // Directional walk: right
  if (
    new RegExp(
      `^${prefix}(?:${walkWord}|go|move|stroll|pace)(?:\\s+to\\s+the)?\\s+right${suffix}`,
      "i",
    ).test(text)
  ) {
    return {
      action: "walk",
      direction: "right",
      chipLabel: "Action → Walk Right",
      reply: "Heading right!",
    };
  }

  // General walk / stroll / pace
  if (
    new RegExp(
      `^${prefix}(?:${walkWord}(?:\\s+around)?|start\\s+${walkWord}|take\\s+a\\s+${walkWord}|go\\s+for\\s+a\\s+${walkWord}|pace(?:\\s+around)?|stroll(?:\\s+around)?|move\\s+around)${suffix}`,
      "i",
    ).test(text)
  ) {
    return {
      action: "walk",
      direction: "auto",
      chipLabel: "Action → Walk",
      reply: "On my way!",
    };
  }

  return null;
}

export type BuddyImageIntentResult =
  | { kind: "ask_subject"; reply: string }
  | { kind: "generate"; prompt: string }
  | { kind: "cancel"; reply: string };

const BARE_IMAGE_REQUEST_RE =
  /^(?:(?:hey|hi|aura|buddy)[,!\s]+)?(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:generate|create|make|draw|paint|sketch|render|illustrate|design)\s+(?:me\s+)?(?:(?:a|an|the|some|one)\s+)?(?:(?:cool|nice|new|awesome|cute|realistic|beautiful|quick)\s+)*(?:image|picture|pic|photo|photograph|illustration|artwork|art|drawing|sketch|poster|logo|wallpaper)(?:\s+(?:please|for\s+me|now))?[.!?,]*$/i;

const IMAGE_WITH_SUBJECT_RE =
  /\b(?:(?:generat(?:e|ed|ing)|creat(?:e|ed|ing)|mak(?:e|ing)|produc(?:e|ed)|render(?:ed|ing)?|design(?:ed|ing)?|paint(?:ed|ing)?|illustrat(?:e|ed|ing)|draw(?:ing)?|sketch(?:ed|ing)?)\s+(?:me\s+)?(?:an?\s+|the\s+|some\s+)?(?:[\w-]+\s+){0,4}(?:image|picture|pic|photo|photograph|illustration|artwork|art|poster|logo|wallpaper|drawing|sketch|portrait|banner|scene)|(?:draw|paint|sketch)\s+(?:me\s+)?(?:a|an|the)\s+\S+|(?:image|picture|pic|photo|photograph|illustration|drawing|portrait|wallpaper|artwork|sketch)\s+of\s+\S+)\b/i;

const CANCEL_FOLLOWUP_RE =
  /^(?:cancel|never\s*mind|nevermind|forget\s+it|no|nope|stop|skip)[.!]*$/i;

/**
 * Detects direct image-generation prompts and multi-turn follow-ups inside the
 * Aura Buddy panel so they are handed off to the main Aura AI chat instead of
 * receiving a fake text-only LLM reply.
 */
export function detectBuddyImagePrompt(
  rawText: string,
  awaitingImagePrompt: boolean,
): BuddyImageIntentResult | null {
  const text = rawText.trim();
  if (!text) return null;

  if (awaitingImagePrompt) {
    if (CANCEL_FOLLOWUP_RE.test(text)) {
      return { kind: "cancel", reply: "No problem—cancelled." };
    }
    if (BARE_IMAGE_REQUEST_RE.test(text)) {
      return { kind: "ask_subject", reply: "Sure—what should I create?" };
    }
    const prompt = IMAGE_WITH_SUBJECT_RE.test(text)
      ? text
      : `generate an image of ${text}`;
    return { kind: "generate", prompt };
  }

  if (BARE_IMAGE_REQUEST_RE.test(text)) {
    return { kind: "ask_subject", reply: "Sure—what should I create?" };
  }

  if (IMAGE_WITH_SUBJECT_RE.test(text)) {
    return { kind: "generate", prompt: text };
  }

  return null;
}

export interface ParsedInstantAction {
  action: AuraClientAction;
  chip: ExecutedActionChip;
  reply: string;
}

const ROUTE_ALIASES: Array<{ match: RegExp; route: string; label: string }> = [
  { match: /\b(?:notifications?\s+settings?|notification\s+prefs?|push\s+settings?)\b/i, route: "/settings/notifications", label: "Notification Settings" },
  { match: /\b(?:settings?|preferences?)\b/i, route: "/settings", label: "Settings" },
  { match: /\b(?:year\s*garden|garden)\b/i, route: "/year-garden", label: "Year Garden" },
  { match: /\b(?:vision\s*board|vision)\b/i, route: "/vision-board", label: "Vision Board" },
  { match: /\b(?:monthly\s*reset|monthly\s*wrap|wrapped|reset)\b/i, route: "/monthly-reset", label: "Monthly Reset" },
  { match: /\b(?:finances?|money|expenses?|spending|budget|transactions?)\b/i, route: "/finances", label: "Finances" },
  { match: /\b(?:calendar|schedule|events?)\b/i, route: "/calendar", label: "Calendar" },
  { match: /\b(?:habits?|streaks?)\b/i, route: "/habits", label: "Habits" },
  { match: /\b(?:tasks?|to-?dos?)\b/i, route: "/tasks", label: "Tasks" },
  { match: /\b(?:goals?|milestones?)\b/i, route: "/goals", label: "Goals" },
  { match: /\b(?:progress|analytics|stats?)\b/i, route: "/progress", label: "Progress" },
  { match: /\b(?:health|vitals?|steps?|water|workout|calories?)\b/i, route: "/health", label: "Health" },
  { match: /\b(?:content|posts?|ideas?)\b/i, route: "/content", label: "Content" },
  { match: /\b(?:resources?|folders?|vault|files?)\b/i, route: "/resources", label: "Resources" },
  { match: /\b(?:aura\s*ai|ai\s*chat|chat\s*page|assistant)\b/i, route: "/ai", label: "Aura AI" },
  { match: /\b(?:dashboard|home|today)\b/i, route: "/dashboard", label: "Dashboard" },
];

const PALETTE_ALIASES: Array<{ match: RegExp; id: ColourPaletteId; label: string }> = [
  { match: /\baura\b/i, id: "aura", label: "Aura" },
  { match: /\bsage(?:\s+garden)?\b/i, id: "sage", label: "Sage Garden" },
  { match: /\b(?:emerald(?:\s+brass)?|matcha|malachite)\b/i, id: "matcha", label: "Emerald Brass" },
  { match: /\b(?:champagne(?:\s+obsidian)?|obsidian|bloom)\b/i, id: "bloom", label: "Champagne Obsidian" },
  { match: /\b(?:midnight(?:\s+sapphire)?|sapphire|ocean|navy)\b/i, id: "ocean", label: "Midnight Sapphire" },
  { match: /\b(?:bordeaux(?:\s+pearl)?|oxblood|burgundy|berry)\b/i, id: "berry", label: "Bordeaux Pearl" },
  { match: /\b(?:espresso(?:\s+cashmere)?|cashmere|cognac|amber)\b/i, id: "amber", label: "Espresso Cashmere" },
  { match: /\b(?:terracotta(?:\s+bronze)?|sienna|bronze|clay)\b/i, id: "terracotta", label: "Terracotta Bronze" },
  { match: /\b(?:nordic(?:\s+alabaster)?|alabaster|slate)\b/i, id: "slate", label: "Nordic Alabaster" },
  { match: /\b(?:imperial\s+amethyst|amethyst|violet|purple)\b/i, id: "amethyst", label: "Imperial Amethyst" },
  { match: /\b(?:aegean(?:\s+marble)?|marble|teal)\b/i, id: "aegean", label: "Aegean Marble" },
  { match: /\b(?:rosewood(?:\s+champagne)?|rosewood|rose)\b/i, id: "rosewood", label: "Rosewood Champagne" },
  { match: /\b(?:tuscan\s+olive|olive)\b/i, id: "olive", label: "Tuscan Olive" },
];

const SITE_ALIASES: Array<{ match: RegExp; url: string; label: string }> = [
  { match: /^(?:youtube|yt)$/i, url: "https://www.youtube.com", label: "YouTube" },
  { match: /^(?:youtube\s+music|yt\s+music)$/i, url: "https://music.youtube.com", label: "YouTube Music" },
  { match: /^google\s+calendar$/i, url: "https://calendar.google.com", label: "Google Calendar" },
  { match: /^google\s+drive$/i, url: "https://drive.google.com", label: "Google Drive" },
  { match: /^google\s+docs$/i, url: "https://docs.google.com", label: "Google Docs" },
  { match: /^google\s+sheets$/i, url: "https://sheets.google.com", label: "Google Sheets" },
  { match: /^google\s+maps|maps$/i, url: "https://maps.google.com", label: "Google Maps" },
  { match: /^(?:gmail|google\s+mail)$/i, url: "https://mail.google.com", label: "Gmail" },
  { match: /^google$/i, url: "https://www.google.com", label: "Google" },
  { match: /^github$/i, url: "https://github.com", label: "GitHub" },
  { match: /^instagram|ig$/i, url: "https://www.instagram.com", label: "Instagram" },
  { match: /^(?:x|twitter)$/i, url: "https://x.com", label: "X" },
  { match: /^reddit$/i, url: "https://www.reddit.com", label: "Reddit" },
  { match: /^spotify$/i, url: "https://open.spotify.com", label: "Spotify" },
  { match: /^netflix$/i, url: "https://www.netflix.com", label: "Netflix" },
  { match: /^whatsapp(?:\s+web)?$/i, url: "https://web.whatsapp.com", label: "WhatsApp" },
  { match: /^linkedin$/i, url: "https://www.linkedin.com", label: "LinkedIn" },
  { match: /^notion$/i, url: "https://www.notion.so", label: "Notion" },
  { match: /^figma$/i, url: "https://www.figma.com", label: "Figma" },
  { match: /^discord$/i, url: "https://discord.com/app", label: "Discord" },
  { match: /^twitch$/i, url: "https://www.twitch.tv", label: "Twitch" },
  { match: /^chatgpt$/i, url: "https://chatgpt.com", label: "ChatGPT" },
  { match: /^claude$/i, url: "https://claude.ai", label: "Claude" },
  { match: /^wikipedia|wiki$/i, url: "https://www.wikipedia.org", label: "Wikipedia" },
  { match: /^amazon$/i, url: "https://www.amazon.com", label: "Amazon" },
  { match: /^stack\s*overflow$/i, url: "https://stackoverflow.com", label: "Stack Overflow" },
  { match: /^vercel$/i, url: "https://vercel.com", label: "Vercel" },
  { match: /^supabase$/i, url: "https://supabase.com/dashboard", label: "Supabase" },
  { match: /^pinterest$/i, url: "https://www.pinterest.com", label: "Pinterest" },
  { match: /^medium$/i, url: "https://medium.com", label: "Medium" },
  { match: /^hacker\s*news|hn$/i, url: "https://news.ycombinator.com", label: "Hacker News" },
  { match: /^canva$/i, url: "https://www.canva.com", label: "Canva" },
  { match: /^slack$/i, url: "https://app.slack.com", label: "Slack" },
  { match: /^dropbox$/i, url: "https://www.dropbox.com", label: "Dropbox" },
  { match: /^soundcloud$/i, url: "https://soundcloud.com", label: "SoundCloud" },
  { match: /^facebook|fb$/i, url: "https://www.facebook.com", label: "Facebook" },
  { match: /^tiktok$/i, url: "https://www.tiktok.com", label: "TikTok" },
  { match: /^threads$/i, url: "https://www.threads.net", label: "Threads" },
];

const NAV_VERB_RE =
  /^(?:(?:hey|hi|aura|buddy)[,!\s]+)?(?:can\s+you\s+|could\s+you\s+|please\s+)?(?:open|go\s+to|take\s+me\s+to|navigate\s+to|jump\s+to|switch\s+to|show\s+me|view|visit|launch)\s+(.+)$/i;

function formatUrlLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, "");
    return host || url;
  } catch {
    return url;
  }
}

function makeChipId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Fast, offline-safe intent matcher for instant app navigation, 3D buddy control,
 * Incognito mode, new chat, buddy renaming, and theme switching.
 */
export function parseInstantClientAction(rawText: string): ParsedInstantAction | null {
  const text = rawText.trim();
  if (!text || text.length > 160) return null;

  // 1. Incognito mode
  if (
    /^(?:(?:hey|hi|aura|please)[,!\s]+)?(?:open|start|enter|enable|turn\s+on|go)\s+(?:an?\s+)?(?:incognito|private)(?:\s+chat|\s+mode)?[.!]?$/i.test(
      text,
    ) ||
    /^incognito(?:\s+mode)?[.!]?$/i.test(text)
  ) {
    return {
      action: { type: "open_incognito" },
      chip: {
        id: makeChipId("incog"),
        label: "Incognito opened",
        module: "tasks",
        href: "/ai",
      },
      reply: "Switching to Incognito now.",
    };
  }

  // 2. Start new chat
  if (
    /^(?:(?:hey|hi|aura|please)[,!\s]+)?(?:start\s+(?:a\s+)?new\s+chat|new\s+chat|clear\s+(?:the\s+)?chat|fresh\s+chat)[.!]?$/i.test(
      text,
    )
  ) {
    return {
      action: { type: "start_new_chat" },
      chip: {
        id: makeChipId("new"),
        label: "Started new chat",
        module: "tasks",
        href: "/ai",
      },
      reply: "Starting a fresh chat.",
    };
  }

  // 3. Rename buddy
  const renameMatch =
    /^(?:(?:hey|hi|aura|please)[,!\s]+)?(?:call\s+yourself|rename\s+(?:yourself|buddy|companion)(?:\s+to)?|change\s+(?:your|buddy'?s?)\s+name\s+to|your\s+name\s+is)\s+["']?([A-Za-z0-9][A-Za-z0-9 _-]{0,26})["']?[.!]?$/i.exec(
      text,
    );
  if (renameMatch) {
    const name = renameMatch[1]!.trim();
    return {
      action: { type: "update_buddy_name", name },
      chip: {
        id: makeChipId("name"),
        label: `Renamed to "${name}"`,
        module: "tasks",
        href: "/settings",
        celebrate: true,
      },
      reply: `Got it—I'll go by ${name} from now on!`,
    };
  }

  // 3b. Change 3D Buddy color (fuzzy + unknown-color guard, intercepted before LLM)
  const buddyColorMatch = matchBuddyColorCommand(text);
  if (buddyColorMatch) {
    if (buddyColorMatch.kind === "unknown") {
      return {
        action: { type: "unknown_buddy_color" },
        chip: {
          id: makeChipId("bcol-miss"),
          label: "Color options",
          module: "tasks",
          href: "/settings",
        },
        reply: buddyColorMatch.reply,
      };
    }
    return {
      action: {
        type: "update_buddy_color",
        colorId: buddyColorMatch.preset.id,
        label: buddyColorMatch.preset.label,
      },
      chip: {
        id: makeChipId("bcol"),
        label: `Color → ${buddyColorMatch.preset.label}`,
        module: "tasks",
        href: "/settings",
        celebrate: true,
      },
      reply: buddyColorMatch.reply,
    };
  }

  // 4. Switch theme / palette
  const themeMatch =
    /^(?:(?:hey|hi|aura|please)[,!\s]+)?(?:change|switch|set|use|apply)\s+(?:the\s+)?(?:theme|palette|colou?rs?)(?:\s+to)?\s+(.+?)[.!]?$/i.exec(
      text,
    );
  if (themeMatch) {
    const candidate = themeMatch[1]!;
    const found = PALETTE_ALIASES.find((p) => p.match.test(candidate));
    if (found) {
      return {
        action: { type: "update_theme", paletteId: found.id, label: found.label },
        chip: {
          id: makeChipId("theme"),
          label: `Theme → ${found.label}`,
          module: "tasks",
          href: "/settings",
        },
        reply: `Switched your palette to ${found.label}.`,
      };
    }
  }

  // 5. Direct 3D Buddy walk / directional walk / stop commands (typo-tolerant)
  const buddyWalkMatch = matchBuddyActionCommand(text);
  if (buddyWalkMatch) {
    return {
      action: {
        type: "buddy_walk_action",
        action: buddyWalkMatch.action,
        direction: buddyWalkMatch.direction,
      },
      chip: {
        id: makeChipId("bact"),
        label: buddyWalkMatch.chipLabel,
        module: "tasks",
        href: "/ai",
      },
      reply: buddyWalkMatch.reply,
    };
  }
  if (
    /^(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:take\s+a\s+seat|rest|chill)[.!]?$/i.test(
      text,
    )
  ) {
    return {
      action: { type: "buddy_action", action: "sit" },
      chip: { id: makeChipId("b"), label: "Buddy sat down", module: "tasks", href: "/ai" },
      reply: "Taking a cozy seat.",
    };
  }
  if (
    /^(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:wave|say\s+hi|wiggle|dance|celebrate|be\s+happy)[.!]?$/i.test(
      text,
    )
  ) {
    return {
      action: { type: "buddy_action", action: "wave" },
      chip: {
        id: makeChipId("b"),
        label: "Buddy waved",
        module: "tasks",
        href: "/ai",
        celebrate: true,
      },
      reply: "Hey there! *waves*",
    };
  }
  if (
    /^(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:jump|hop|bounce|leap)[.!]?$/i.test(text)
  ) {
    return {
      action: { type: "buddy_action", action: "jump" },
      chip: { id: makeChipId("b"), label: "Buddy jumped", module: "tasks", href: "/ai" },
      reply: "Boing!",
    };
  }
  if (
    /^(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:sleep|go\s+to\s+sleep|take\s+a\s+nap|nap)[.!]?$/i.test(
      text,
    )
  ) {
    return {
      action: { type: "buddy_action", action: "sleep" },
      chip: { id: makeChipId("b"), label: "Buddy is napping", module: "tasks", href: "/ai" },
      reply: "Goodnight... zZz.",
    };
  }
  if (
    /^(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:spin|get\s+dizzy|dizzy)[.!]?$/i.test(text)
  ) {
    return {
      action: { type: "buddy_action", action: "dizzy" },
      chip: { id: makeChipId("b"), label: "Whoa, dizzy!", module: "tasks", href: "/ai" },
      reply: "Whoa... room is spinning!",
    };
  }
  if (
    /^(?:(?:hey|hi|aura|buddy|please)[,!\s]+)?(?:idle|stop\s+walking|stay|freeze)[.!]?$/i.test(
      text,
    )
  ) {
    return {
      action: { type: "buddy_action", action: "idle" },
      chip: { id: makeChipId("b"), label: "Buddy is resting", module: "tasks", href: "/ai" },
      reply: "Staying right here.",
    };
  }

  // 6. Direct page navigation & external URL / website launching
  const navMatch = NAV_VERB_RE.exec(text);
  if (navMatch) {
    const rawTarget = navMatch[1]!
      .replace(/\s+(?:for\s+me|please|now|in\s+(?:a\s+)?new\s+tab|in\s+(?:the\s+)?browser)\b/gi, "")
      .replace(/[.!?]+$/, "")
      .trim();

    const cleanedAura = rawTarget
      .replace(/\s+(?:in|on|inside)\s+(?:aura|the\s+app)\b/i, "")
      .replace(/^(?:the\s+)?(.+?)\s+(?:website|site|webpage|page|app)$/i, "$1")
      .trim();

    // 6a. Explicit URL or bare domain (e.g. "open https://youtube.com", "open github.com/openai")
    const strippedQuotes = rawTarget.replace(/^["'`<]+|["'`>]+$/g, "").trim();
    if (!/\s/.test(strippedQuotes)) {
      const normalized = normalizeExternalUrl(strippedQuotes);
      if (normalized) {
        const label = formatUrlLabel(normalized);
        return {
          action: { type: "open_url", url: normalized, label },
          chip: {
            id: makeChipId("url"),
            label: `Opened ${label}`,
            module: "tasks",
            href: normalized,
          },
          reply: `Opening [${label}](${normalized}).`,
        };
      }
    }

    // 6b. Known external websites/apps ("open YouTube", "open Google Calendar", "open GitHub")
    const knownSite = SITE_ALIASES.find((s) => s.match.test(cleanedAura));
    if (knownSite) {
      return {
        action: { type: "open_url", url: knownSite.url, label: knownSite.label },
        chip: {
          id: makeChipId("url"),
          label: `Opened ${knownSite.label}`,
          module: "tasks",
          href: knownSite.url,
        },
        reply: `Opening [${knownSite.label}](${knownSite.url}).`,
      };
    }

    // 6c. Internal Aura routes ("open settings", "go to finances", etc.)
    // Don't hijack "add/create task" or broad questions.
    if (
      !/\b(?:and|summarize|explain|what|why|how|list\s+all|tell\s+me)\b/i.test(cleanedAura)
    ) {
      const target = ROUTE_ALIASES.find((r) => r.match.test(cleanedAura));
      if (target) {
        return {
          action: { type: "navigate_to", route: target.route, label: target.label },
          chip: {
            id: makeChipId("nav"),
            label: `Opened ${target.label}`,
            module: "tasks",
            href: target.route,
          },
          reply: `Opening ${target.label} now.`,
        };
      }
    }
  }

  return null;
}

export interface ClientActionHelpers {
  pushRoute: (route: string) => void;
  openIncognito?: () => void;
  startNewChat?: () => void;
}

export function executeClientAction(
  action: AuraClientAction,
  helpers: ClientActionHelpers,
): void {
  if (typeof window === "undefined") return;

  switch (action.type) {
    case "navigate_to":
      helpers.pushRoute(action.route);
      break;
    case "open_url":
      void openExternalUrl(action.url);
      break;
    case "open_incognito":
      if (helpers.openIncognito) {
        helpers.openIncognito();
      } else {
        window.dispatchEvent(new CustomEvent("aura:open-incognito"));
        helpers.pushRoute("/ai");
      }
      break;
    case "start_new_chat":
      if (helpers.startNewChat) {
        helpers.startNewChat();
      } else {
        window.dispatchEvent(new CustomEvent("aura:new-chat"));
      }
      break;
    case "buddy_action":
      window.dispatchEvent(
        new CustomEvent("aura:buddy-command", {
          detail: { action: action.action },
        }),
      );
      break;
    case "buddy_walk_action":
      window.dispatchEvent(
        new CustomEvent("aura-buddy-action", {
          detail: {
            action: action.action,
            direction: action.direction ?? "auto",
          },
        }),
      );
      break;
    case "update_buddy_name":
      saveBuddyName(action.name);
      break;
    case "update_buddy_color":
      saveBuddyColor(action.colorId);
      window.dispatchEvent(
        new CustomEvent("aura:buddy-command", { detail: { action: "jump" } }),
      );
      break;
    case "unknown_buddy_color":
      // Local reply already shown; leave current buddy color unchanged.
      break;
    case "update_theme":
      try {
        window.localStorage.setItem("trckr-palette", action.paletteId);
      } catch {
        // Ignore storage errors.
      }
      applyPaletteToDocument(action.paletteId);
      break;
  }
}
