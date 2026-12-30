"use client";

import { useCallback, useEffect, useState } from "react";

export type BuddyColorId =
  | "sky"
  | "ocean"
  | "lavender"
  | "violet"
  | "mint"
  | "gold"
  | "peach"
  | "coral"
  | "rose"
  | "slate";

export interface BuddyColorPreset {
  id: BuddyColorId;
  label: string;
  hex: string;
  hueRotateDeg: number;
  filter: string;
  glowRgba: string;
}

export const BUDDY_COLOR_STORAGE_KEY = "aura-buddy-color-v1";
export const DEFAULT_BUDDY_COLOR: BuddyColorId = "sky";
const BUDDY_COLOR_EVENT = "aura:buddy-color-changed";
export const BUDDY_COLOR_ALIAS_EVENT = "aura-buddy-color-change";

export const BUDDY_COLOR_PRESETS: ReadonlyArray<BuddyColorPreset> = [
  {
    id: "sky",
    label: "Sky",
    hex: "#38BDF8",
    hueRotateDeg: 0,
    filter: "hue-rotate(0deg) saturate(1.08)",
    glowRgba: "rgba(56, 189, 248, 0.38)",
  },
  {
    id: "ocean",
    label: "Ocean",
    hex: "#2563EB",
    hueRotateDeg: 22,
    filter: "hue-rotate(22deg) saturate(1.55) brightness(0.95)",
    glowRgba: "rgba(37, 99, 235, 0.4)",
  },
  {
    id: "lavender",
    label: "Lavender",
    hex: "#A78BFA",
    hueRotateDeg: 58,
    filter: "hue-rotate(58deg) saturate(1.42)",
    glowRgba: "rgba(167, 139, 250, 0.4)",
  },
  {
    id: "violet",
    label: "Violet",
    hex: "#8B5CF6",
    hueRotateDeg: 78,
    filter: "hue-rotate(78deg) saturate(1.58) brightness(0.95)",
    glowRgba: "rgba(139, 92, 246, 0.42)",
  },
  {
    id: "mint",
    label: "Mint",
    hex: "#34D399",
    hueRotateDeg: -48,
    filter: "hue-rotate(-48deg) saturate(1.42)",
    glowRgba: "rgba(52, 211, 153, 0.38)",
  },
  {
    id: "gold",
    label: "Gold",
    hex: "#FACC15",
    hueRotateDeg: 196,
    filter: "hue-rotate(196deg) saturate(1.65) brightness(1.06)",
    glowRgba: "rgba(250, 204, 21, 0.38)",
  },
  {
    id: "peach",
    label: "Peach",
    hex: "#FB923C",
    hueRotateDeg: 162,
    filter: "hue-rotate(162deg) saturate(1.55)",
    glowRgba: "rgba(251, 146, 60, 0.38)",
  },
  {
    id: "coral",
    label: "Coral",
    hex: "#F87171",
    hueRotateDeg: 142,
    filter: "hue-rotate(142deg) saturate(1.75) brightness(0.98)",
    glowRgba: "rgba(248, 113, 113, 0.42)",
  },
  {
    id: "rose",
    label: "Rose",
    hex: "#F472B6",
    hueRotateDeg: 112,
    filter: "hue-rotate(112deg) saturate(1.6)",
    glowRgba: "rgba(244, 114, 182, 0.4)",
  },
  {
    id: "slate",
    label: "Slate",
    hex: "#94A3B8",
    hueRotateDeg: 0,
    filter: "grayscale(0.88) contrast(1.06)",
    glowRgba: "rgba(148, 163, 184, 0.36)",
  },
];

export const UNKNOWN_BUDDY_COLOR_REPLY =
  "I can't find that color in settings. Try: Sky, Ocean, Lavender, Violet, Rose, Coral, Peach, Gold, Mint, or Slate.";

export type MatchedBuddyColorCommand =
  | {
      kind: "matched";
      preset: BuddyColorPreset;
      requestedTerm: string;
      exact: boolean;
      reply: string;
    }
  | {
      kind: "unknown";
      requestedTerm: string;
      reply: string;
    };

const COLOR_ALIASES: ReadonlyArray<{ re: RegExp; id: BuddyColorId; exactTerm?: string }> = [
  { re: /\b(?:dark\s+blue|deep\s+blue|navy|royal(?:\s+blue)?|cobalt|ocean)\b/i, id: "ocean", exactTerm: "ocean" },
  { re: /\b(?:crimson|scarlet|maroon|ruby|cherry|red|coral)\b/i, id: "coral", exactTerm: "coral" },
  { re: /\b(?:blue|azure|cyan|aqua|teal|ice|sky|default|reset|original|normal)\b/i, id: "sky", exactTerm: "sky" },
  { re: /\b(?:dark\s+purple|indigo|violet|purple)\b/i, id: "violet", exactTerm: "violet" },
  { re: /\b(?:lilac|mauve|plum|lavender)\b/i, id: "lavender", exactTerm: "lavender" },
  { re: /\b(?:pink|magenta|fuchsia|blush|rose)\b/i, id: "rose", exactTerm: "rose" },
  { re: /\b(?:orange|amber|apricot|salmon|peach)\b/i, id: "peach", exactTerm: "peach" },
  { re: /\b(?:yellow|gold|golden|sun|sunny|cream|lemon)\b/i, id: "gold", exactTerm: "gold" },
  { re: /\b(?:green|emerald|lime|mint|sage|jade|leaf)\b/i, id: "mint", exactTerm: "mint" },
  { re: /\b(?:gray|grey|silver|white|black|slate|charcoal|mono|monochrome)\b/i, id: "slate", exactTerm: "slate" },
];

const UNMAPPED_COLOR_WORDS_RE =
  /^(?:brown|beige|tan|bronze|copper|burgundy|turquoise|ochre|taupe|umber|cerulean|chartreuse|periwinkle|rainbow|neon|transparent|invisible|mustard|mahogany|espresso|caramel|khaki|olive|chrome|matte|metallic|holographic|prism|iridescent|sepia|auburn|sienna|cinnamon|rust|orchid|terracotta|chestnut|mocha|pewter|graphite|ebony|onyx|alabaster|champagne|neon\s+green|hot\s+pink|light\s+brown|dark\s+brown|dark\s+green|light\s+green|baby\s+blue)$/i;

/**
 * Matches natural buddy color-change commands (e.g. "change to purple",
 * "change color to green", "turn blue", "make it pink", "switch to gold",
 * "be coral", "go orange", "reset your color").
 * Returns `kind: "unknown"` for unrecognized color requests so they never hit the LLM.
 * Returns `null` for non-color sentences like "change to the next page" or "make it shorter".
 */
export function matchBuddyColorCommand(rawText: string): MatchedBuddyColorCommand | null {
  const text = rawText.trim();
  if (!text || text.length > 140) return null;

  // Never hijack image generation, general questions, or explicit Aura palette names.
  if (
    /\b(?:image|photo|picture|wallpaper|poster|logo|draw|sketch|illustration|video|palette)\b/i.test(text) ||
    /^(?:what|why|how|which|who|when|where|is|are|do|does|tell\s+me)\b/i.test(text) ||
    /\b(?:sage\s+garden|emerald\s+brass|champagne\s+obsidian|midnight\s+sapphire|bordeaux\s+pearl|espresso\s+cashmere|terracotta\s+bronze|nordic\s+alabaster|imperial\s+amethyst|aegean\s+marble|rosewood\s+champagne|tuscan\s+olive)\b/i.test(
      text,
    )
  ) {
    return null;
  }

  // Handle reset phrasing ("reset color", "reset your color", "default buddy color").
  if (
    /^(?:(?:hey|hi|aura|buddy)[,!\s]+)?(?:reset|restore|default)(?:\s+(?:your|the\s+buddy'?s?|buddy'?s?|aura\s+buddy'?s?|aura'?s?|it))?(?:\s+colou?r)?(?:\s+please)?[.!]*$/i.test(
      text,
    )
  ) {
    const preset = getBuddyColorPreset("sky");
    return {
      kind: "matched",
      preset,
      requestedTerm: "default",
      exact: true,
      reply: `Back to my default ${preset.label} look!`,
    };
  }

  const commandRe =
    /^(?:(?:hey|hi|aura|buddy)[,!\s]+)?(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:change|chane|chnage|chang|chng|cahnge|switch|swich|swtich|swth|turn|tunr|trun|make|mke|mak|set|st|become|go|be)\s+(?:(?:the\s+|your\s+|my\s+|aura\s+buddy(?:'s)?\s+|aura(?:'s)?\s+|buddy(?:'s)?\s+|companion(?:'s)?\s+|mascot(?:'s)?\s+|it\s+|yourself\s+))?((?:(?:fur\s+|body\s+|skin\s+)?(?:colou?r|colr|clor|shade|hue)\s+)|(?:theme\s+))?(?:(?:to|into|as)\s+)?([a-z\s-]+?)(?:\s+(?:please|now|for\s+me))?[.!]*$/i;

  const match = commandRe.exec(text);
  if (!match) return null;

  const explicitColorNoun = Boolean(match[1] && /colou?r|colr|clor|shade|hue/i.test(match[1]));
  const candidate = match[2]!
    .replace(/^(?:a|an|the)\s+/i, "")
    .replace(/\s+(?:colou?r|colr|clor|shade|hue|tone)$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  if (!candidate) return null;

  for (const alias of COLOR_ALIASES) {
    const aliasMatch = alias.re.exec(candidate);
    // Require the ENTIRE extracted phrase to be the matched color term
    // (prevents false matches like "change to the next page" or "make it shorter").
    if (aliasMatch && aliasMatch[0].trim().toLowerCase() === candidate) {
      const preset = getBuddyColorPreset(alias.id);
      const exact =
        candidate === preset.id ||
        candidate === alias.exactTerm ||
        candidate === "default" ||
        candidate === "reset";
      return {
        kind: "matched",
        preset,
        requestedTerm: candidate,
        exact,
        reply: exact
          ? `Switched to ${preset.label}!`
          : `I don't have exact ${candidate}, so I picked the closest match: ${preset.label}!`,
      };
    }
  }

  // Intercept unknown color requests locally instead of letting the LLM hallucinate.
  if (explicitColorNoun || UNMAPPED_COLOR_WORDS_RE.test(candidate)) {
    return {
      kind: "unknown",
      requestedTerm: candidate,
      reply: UNKNOWN_BUDDY_COLOR_REPLY,
    };
  }

  return null;
}

export function normalizeBuddyColor(raw: string | null | undefined): BuddyColorId {
  const candidate = (raw ?? "").trim().toLowerCase();
  const match = BUDDY_COLOR_PRESETS.find((p) => p.id === candidate);
  return match ? match.id : DEFAULT_BUDDY_COLOR;
}

export function getBuddyColorPreset(id: BuddyColorId): BuddyColorPreset {
  return BUDDY_COLOR_PRESETS.find((p) => p.id === id) ?? BUDDY_COLOR_PRESETS[0]!;
}

export function readBuddyColor(): BuddyColorId {
  if (typeof window === "undefined") return DEFAULT_BUDDY_COLOR;
  try {
    return normalizeBuddyColor(window.localStorage.getItem(BUDDY_COLOR_STORAGE_KEY));
  } catch {
    return DEFAULT_BUDDY_COLOR;
  }
}

export function saveBuddyColor(id: BuddyColorId): BuddyColorId {
  const normalized = normalizeBuddyColor(id);
  if (typeof window === "undefined") return normalized;
  try {
    window.localStorage.setItem(BUDDY_COLOR_STORAGE_KEY, normalized);
    window.dispatchEvent(
      new CustomEvent(BUDDY_COLOR_EVENT, { detail: { color: normalized } }),
    );
    window.dispatchEvent(
      new CustomEvent(BUDDY_COLOR_ALIAS_EVENT, { detail: normalized }),
    );
  } catch {
    // Ignore storage errors in restricted WebViews.
  }
  return normalized;
}

export function useBuddyColor(): {
  buddyColor: BuddyColorId;
  colorPreset: BuddyColorPreset;
  setBuddyColor: (next: BuddyColorId) => BuddyColorId;
} {
  const [buddyColor, setBuddyColorState] = useState<BuddyColorId>(DEFAULT_BUDDY_COLOR);

  useEffect(() => {
    const hydrateTimer = window.setTimeout(() => {
      setBuddyColorState(readBuddyColor());
    }, 0);

    const onCustom = (ev: Event) => {
      const next = (ev as CustomEvent<{ color?: string }>).detail?.color;
      setBuddyColorState(normalizeBuddyColor(next));
    };

    const onAlias = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (typeof detail === "string") {
        setBuddyColorState(normalizeBuddyColor(detail));
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === BUDDY_COLOR_STORAGE_KEY) {
        setBuddyColorState(normalizeBuddyColor(ev.newValue));
      }
    };

    window.addEventListener(BUDDY_COLOR_EVENT, onCustom);
    window.addEventListener(BUDDY_COLOR_ALIAS_EVENT, onAlias);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(hydrateTimer);
      window.removeEventListener(BUDDY_COLOR_EVENT, onCustom);
      window.removeEventListener(BUDDY_COLOR_ALIAS_EVENT, onAlias);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setBuddyColor = useCallback((next: BuddyColorId) => {
    const saved = saveBuddyColor(next);
    setBuddyColorState(saved);
    return saved;
  }, []);

  return {
    buddyColor,
    colorPreset: getBuddyColorPreset(buddyColor),
    setBuddyColor,
  };
}
