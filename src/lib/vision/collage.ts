import type { VisionBoardDisplayItem } from "@/types/vision";

export type VisionItemKind = "photo" | "note" | "quote";
export type VisionNoteAccent = "butter" | "blush" | "mint" | "mist";
export type VisionLayoutMode = "auto" | "organic" | "masonry" | "free";
export type VisionMoodPresetId = "warm-dawn" | "alpine-breeze" | "midnight-glow" | "sunset-lavender";
export type VisionPresetArtId = "bali" | "hike" | "provence" | "lanterns" | "studio" | "desert";

export interface VisionMoodPreset {
  id: VisionMoodPresetId;
  label: string;
  description: string;
  lightBg: string;
  darkBg: string;
  swatch: string;
  lightGlow: string;
  isDarkCanvas?: boolean;
}

export const VISION_MOOD_PRESETS: ReadonlyArray<VisionMoodPreset> = [
  {
    id: "warm-dawn",
    label: "Warm Dawn",
    description: "Peach, pale lavender, and morning sky",
    lightBg:
      "radial-gradient(ellipse at 18% 12%, #f8e5d8 0%, transparent 52%), radial-gradient(ellipse at 82% 18%, #e4dbf4 0%, transparent 50%), radial-gradient(ellipse at 52% 92%, #d8e9f2 0%, transparent 58%), linear-gradient(155deg, #f9f0e7 0%, #efe6f2 52%, #e3eef5 100%)",
    darkBg:
      "radial-gradient(ellipse at 20% 15%, rgba(233,161,120,0.22) 0%, transparent 50%), radial-gradient(ellipse at 80% 15%, rgba(167,139,250,0.18) 0%, transparent 50%), linear-gradient(160deg, #1b1f2c 0%, #232032 52%, #182328 100%)",
    swatch: "linear-gradient(135deg, #f6d3bd, #e1d4f6, #cfe5f3)",
    lightGlow: "#ffdfa8",
  },
  {
    id: "alpine-breeze",
    label: "Alpine Breeze",
    description: "Crisp mist blue, sage meadow, and snowlight",
    lightBg:
      "radial-gradient(ellipse at 15% 18%, #d7ecf5 0%, transparent 52%), radial-gradient(ellipse at 85% 20%, #d9eadf 0%, transparent 50%), linear-gradient(160deg, #ecf5f8 0%, #e7f1ec 55%, #f2f4ec 100%)",
    darkBg:
      "radial-gradient(ellipse at 22% 14%, rgba(143,179,201,0.22) 0%, transparent 52%), radial-gradient(ellipse at 82% 24%, rgba(95,141,110,0.2) 0%, transparent 50%), linear-gradient(160deg, #142228 0%, #172722 58%, #1a2127 100%)",
    swatch: "linear-gradient(135deg, #b8dae9, #c4e1cf, #e8f1eb)",
    lightGlow: "#e2f5ff",
  },
  {
    id: "midnight-glow",
    label: "Midnight Glow",
    description: "Starry twilight sky with warm lantern lights",
    lightBg:
      "radial-gradient(ellipse at 25% 18%, rgba(233,161,120,0.18) 0%, transparent 48%), radial-gradient(ellipse at 78% 14%, rgba(167,139,250,0.22) 0%, transparent 46%), linear-gradient(160deg, #1b2235 0%, #242138 55%, #17252b 100%)",
    darkBg:
      "radial-gradient(ellipse at 25% 18%, rgba(233,161,120,0.2) 0%, transparent 48%), radial-gradient(ellipse at 78% 14%, rgba(167,139,250,0.24) 0%, transparent 46%), linear-gradient(160deg, #111624 0%, #1a182b 55%, #111c21 100%)",
    swatch: "linear-gradient(135deg, #28304d, #4c3b6b, #8f6b56)",
    lightGlow: "#ffd38a",
    isDarkCanvas: true,
  },
  {
    id: "sunset-lavender",
    label: "Sunset Lavender",
    description: "Soft iris, rosewater, and golden dusk",
    lightBg:
      "radial-gradient(ellipse at 14% 20%, #f5d8e2 0%, transparent 50%), radial-gradient(ellipse at 86% 18%, #dfd5f7 0%, transparent 50%), radial-gradient(ellipse at 50% 90%, #fae5cd 0%, transparent 56%), linear-gradient(155deg, #f6e7ee 0%, #ebe3f7 52%, #f9ecdf 100%)",
    darkBg:
      "radial-gradient(ellipse at 16% 18%, rgba(236,155,180,0.2) 0%, transparent 50%), radial-gradient(ellipse at 84% 18%, rgba(167,139,250,0.22) 0%, transparent 50%), linear-gradient(160deg, #261a2c 0%, #2b1f38 54%, #2c211f 100%)",
    swatch: "linear-gradient(135deg, #f0c2d4, #d2c1f2, #f8d8b7)",
    lightGlow: "#ffe1bd",
  },
];

export const VISION_LAYOUT_MODES: ReadonlyArray<{
  id: VisionLayoutMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "auto",
    label: "Auto-Arrange (Collision Free)",
    shortLabel: "Auto-arranged",
    description: "Spreads out and balances items to avoid overlapping text.",
  },
  {
    id: "organic",
    label: "Organic Collage",
    shortLabel: "Organic",
    description: "Gentle overlaps and casual paper-layering tilts.",
  },
  {
    id: "masonry",
    label: "Fluid Masonry Grid",
    shortLabel: "Masonry",
    description: "Clean multi-column grid ideal for smaller screens.",
  },
  {
    id: "free",
    label: "Free Canvas",
    shortLabel: "Free canvas",
    description: "Full manual placement with free drag and rotation.",
  },
];

export const VISION_PRESET_ART_LIST: ReadonlyArray<{
  id: VisionPresetArtId;
  label: string;
  path: string;
  defaultCaption: string;
}> = [
  { id: "bali", label: "Bali Beach", path: "trckr-preset://bali", defaultCaption: "Bali in May" },
  { id: "hike", label: "Alpine Peak", path: "trckr-preset://hike", defaultCaption: "Hike more" },
  { id: "provence", label: "Provence Dusk", path: "trckr-preset://provence", defaultCaption: "Provence" },
  { id: "lanterns", label: "Lantern Night", path: "trckr-preset://lanterns", defaultCaption: "Lantern festival" },
  { id: "studio", label: "Sunlit Studio", path: "trckr-preset://studio", defaultCaption: "My startup studio" },
  { id: "desert", label: "Desert Mesa", path: "trckr-preset://desert", defaultCaption: "Desert retreat" },
];

export interface ParsedVisionMeta {
  kind: VisionItemKind;
  title: string;
  rotation: number;
  pinned: boolean;
  accent: VisionNoteAccent;
  alt: string;
  goalHint: string | null;
  sticker: "tape" | "pin" | "heart" | "none";
}

const META_MARKER_KEY = "__trckr_vision";

export function isPresetArtPath(path: string): VisionPresetArtId | null {
  if (!path.startsWith("trckr-preset://")) return null;
  const id = path.slice("trckr-preset://".length) as VisionPresetArtId;
  return VISION_PRESET_ART_LIST.some((p) => p.id === id) ? id : null;
}

export function isVirtualNotePath(path: string): boolean {
  return path.startsWith("trckr-note://") || path.startsWith("trckr-quote://");
}

/** Parses backward-compatible collage metadata stored inside `vision_board_items.alt_text`. */
export function parseVisionMeta(
  rawAltText: string | null | undefined,
  imagePath = "",
): ParsedVisionMeta {
  const defaultKind: VisionItemKind = imagePath.startsWith("trckr-note://")
    ? "note"
    : imagePath.startsWith("trckr-quote://")
      ? "quote"
      : "photo";

  const fallback: ParsedVisionMeta = {
    kind: defaultKind,
    title: "",
    rotation: 0,
    pinned: false,
    accent: "butter",
    alt: rawAltText ?? "",
    goalHint: null,
    sticker: "tape",
  };

  if (!rawAltText) return fallback;
  const trimmed = rawAltText.trim();
  if (!trimmed.startsWith("{")) return fallback;

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && parsed[META_MARKER_KEY] === 1) {
      const kind: VisionItemKind =
        parsed.kind === "note" || parsed.kind === "quote" || parsed.kind === "photo"
          ? parsed.kind
          : defaultKind;
      const accent: VisionNoteAccent =
        parsed.accent === "butter" ||
        parsed.accent === "blush" ||
        parsed.accent === "mint" ||
        parsed.accent === "mist"
          ? parsed.accent
          : "butter";
      const sticker: "tape" | "pin" | "heart" | "none" =
        parsed.sticker === "tape" ||
        parsed.sticker === "pin" ||
        parsed.sticker === "heart" ||
        parsed.sticker === "none"
          ? parsed.sticker
          : "tape";
      const rotationRaw = Number(parsed.rotation);
      return {
        kind,
        title: typeof parsed.title === "string" ? parsed.title.slice(0, 80) : "",
        rotation: Number.isFinite(rotationRaw)
          ? Math.max(-18, Math.min(18, Math.round(rotationRaw * 10) / 10))
          : 0,
        pinned: Boolean(parsed.pinned),
        accent,
        alt: typeof parsed.alt === "string" ? parsed.alt.slice(0, 260) : "",
        goalHint:
          typeof parsed.goalHint === "string" && parsed.goalHint.trim()
            ? parsed.goalHint.trim().slice(0, 64)
            : null,
        sticker,
      };
    }
  } catch {
    // Plain legacy alt text falls through cleanly.
  }

  return fallback;
}

export function serializeVisionMeta(meta: Partial<ParsedVisionMeta>): string {
  const payload = {
    [META_MARKER_KEY]: 1,
    kind: meta.kind ?? "photo",
    title: (meta.title ?? "").trim().slice(0, 80),
    rotation: Number.isFinite(meta.rotation)
      ? Math.max(-18, Math.min(18, Math.round((meta.rotation ?? 0) * 10) / 10))
      : 0,
    pinned: Boolean(meta.pinned),
    accent: meta.accent ?? "butter",
    alt: (meta.alt ?? "").trim().slice(0, 260),
    goalHint: meta.goalHint ? meta.goalHint.trim().slice(0, 64) : null,
    sticker: meta.sticker ?? "tape",
  };
  return JSON.stringify(payload);
}

export interface VisionBoardPrefs {
  layoutMode: VisionLayoutMode;
  moodPreset: VisionMoodPresetId;
}

export function parseVisionBoardPrefs(raw: unknown): VisionBoardPrefs {
  const fallback: VisionBoardPrefs = {
    layoutMode: "auto",
    moodPreset: "warm-dawn",
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const layoutMode: VisionLayoutMode =
    obj.layoutMode === "auto" ||
    obj.layoutMode === "organic" ||
    obj.layoutMode === "masonry" ||
    obj.layoutMode === "free"
      ? obj.layoutMode
      : "auto";
  const moodPreset: VisionMoodPresetId =
    obj.moodPreset === "warm-dawn" ||
    obj.moodPreset === "alpine-breeze" ||
    obj.moodPreset === "midnight-glow" ||
    obj.moodPreset === "sunset-lavender"
      ? obj.moodPreset
      : "warm-dawn";
  return { layoutMode, moodPreset };
}

export function getMoodPreset(id: VisionMoodPresetId): VisionMoodPreset {
  return VISION_MOOD_PRESETS.find((m) => m.id === id) ?? VISION_MOOD_PRESETS[0]!;
}

export interface CuratedVisionSeed {
  image_path: string;
  caption: string;
  meta: ParsedVisionMeta;
  width: number;
  height: number;
  /** Relative coordinates (0–1) inside desktop canvas for balanced initial clustering. */
  relX: number;
  relY: number;
}

export const CURATED_VISION_SEEDS: ReadonlyArray<CuratedVisionSeed> = [
  {
    image_path: "trckr-preset://bali",
    caption: "Bali in May",
    width: 224,
    height: 236,
    relX: 0.04,
    relY: 0.09,
    meta: {
      kind: "photo",
      title: "Bali in May",
      rotation: -4,
      pinned: false,
      accent: "butter",
      alt: "Sunny beach with sailboats, palm frond, and wooden sunbeds",
      goalHint: "Bali May 2027",
      sticker: "tape",
    },
  },
  {
    image_path: "trckr-preset://hike",
    caption: "Hike more",
    width: 218,
    height: 232,
    relX: 0.39,
    relY: 0.05,
    meta: {
      kind: "photo",
      title: "Hike more",
      rotation: 2.5,
      pinned: false,
      accent: "mint",
      alt: "Hiker standing on an alpine ridge overlooking misty mountain peaks",
      goalHint: "Summit Stok Kangri",
      sticker: "tape",
    },
  },
  {
    image_path: "trckr-preset://provence",
    caption: "Provence",
    width: 224,
    height: 236,
    relX: 0.74,
    relY: 0.08,
    meta: {
      kind: "photo",
      title: "Provence",
      rotation: 4,
      pinned: false,
      accent: "mist",
      alt: "Lavender fields and hot air balloons floating at golden sunset",
      goalHint: "Summer Europe trip",
      sticker: "pin",
    },
  },
  {
    image_path: "trckr-preset://lanterns",
    caption: "Lantern festival",
    width: 220,
    height: 230,
    relX: 0.06,
    relY: 0.56,
    meta: {
      kind: "photo",
      title: "Lantern festival",
      rotation: -3,
      pinned: true,
      accent: "blush",
      alt: "Warm paper lanterns drifting across a soft twilight sky",
      goalHint: "Cultural festivals",
      sticker: "heart",
    },
  },
  {
    image_path: "trckr-preset://studio",
    caption: "My startup studio",
    width: 232,
    height: 234,
    relX: 0.38,
    relY: 0.58,
    meta: {
      kind: "photo",
      title: "My startup studio",
      rotation: -1.5,
      pinned: false,
      accent: "mint",
      alt: "Sunlit desk workspace with potted plants, sketchbooks, and monitors",
      goalHint: "Build trckr",
      sticker: "tape",
    },
  },
  {
    image_path: "trckr-preset://desert",
    caption: "Desert retreat",
    width: 220,
    height: 232,
    relX: 0.73,
    relY: 0.56,
    meta: {
      kind: "photo",
      title: "Desert retreat",
      rotation: 3.5,
      pinned: false,
      accent: "butter",
      alt: "Warm desert mesa at sunset framed by silhouettes of cacti",
      goalHint: "Road trip",
      sticker: "pin",
    },
  },
  {
    image_path: "trckr-note://daily-mantra",
    caption: "Stay curious, build with peace, and celebrate milestones.",
    width: 204,
    height: 148,
    relX: 0.24,
    relY: 0.44,
    meta: {
      kind: "note",
      title: "Daily Mantra",
      rotation: -3.5,
      pinned: true,
      accent: "butter",
      alt: "Handwritten sticky note reminder",
      goalHint: null,
      sticker: "pin",
    },
  },
];

export interface LayoutBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export function clampToCanvas(
  x: number,
  y: number,
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number,
  pad = 16,
): { x: number; y: number } {
  const maxX = Math.max(pad, canvasWidth - width - pad);
  const maxY = Math.max(pad, canvasHeight - height - pad);
  return {
    x: Math.round(Math.max(pad, Math.min(maxX, x))),
    y: Math.round(Math.max(pad, Math.min(maxY, y))),
  };
}

/**
 * Pure deterministic layout engine supporting `auto` (collision-free repulsion
 * around the central Bloom focal area), `organic` (gently overlapped collage),
 * and `masonry` (balanced responsive grid).
 */
export function computeVisionLayout(
  entries: ReadonlyArray<VisionBoardDisplayItem>,
  mode: Exclude<VisionLayoutMode, "free">,
  canvasWidth: number,
  canvasHeight: number,
): Record<string, LayoutBox> {
  const result: Record<string, LayoutBox> = {};
  if (entries.length === 0) return result;

  const safeW = Math.max(320, canvasWidth);
  const safeH = Math.max(520, canvasHeight);
  const pad = 20;

  if (mode === "masonry" || safeW < 640) {
    const cols = safeW >= 1024 ? 4 : safeW >= 640 ? 3 : safeW >= 480 ? 2 : 1;
    const gap = 18;
    const colW = Math.max(180, Math.floor((safeW - pad * 2 - gap * (cols - 1)) / cols));
    const colY = new Array<number>(cols).fill(78);

    entries.forEach((entry) => {
      const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
      const h = meta.kind === "note" ? 168 : meta.kind === "quote" ? 156 : 238;
      let minCol = 0;
      for (let c = 1; c < cols; c += 1) {
        if ((colY[c] ?? 0) < (colY[minCol] ?? 0)) minCol = c;
      }
      const x = pad + minCol * (colW + gap);
      const y = colY[minCol] ?? 78;
      result[entry.item.id] = {
        id: entry.item.id,
        x,
        y,
        width: colW,
        height: h,
        rotation: 0,
      };
      colY[minCol] = y + h + gap;
    });
    return result;
  }

  // Initial anchor ring positions keeping the center "Bloom" banner breathable on desktop.
  const isWide = safeW >= 960;
  const centerBox = isWide
    ? {
        x: safeW * 0.5 - 150,
        y: safeH * 0.48 - 64,
        w: 300,
        h: 128,
      }
    : null;

  const slotPresets: ReadonlyArray<{ rx: number; ry: number; rot: number }> = isWide
    ? [
        { rx: 0.04, ry: 0.1, rot: -4 },
        { rx: 0.39, ry: 0.06, rot: 2.5 },
        { rx: 0.74, ry: 0.1, rot: 4 },
        { rx: 0.05, ry: 0.56, rot: -3 },
        { rx: 0.38, ry: 0.6, rot: -1.5 },
        { rx: 0.73, ry: 0.56, rot: 3.5 },
        { rx: 0.21, ry: 0.36, rot: -2.5 },
        { rx: 0.61, ry: 0.35, rot: 2.5 },
      ]
    : [
        { rx: 0.05, ry: 0.09, rot: -3 },
        { rx: 0.52, ry: 0.09, rot: 2.5 },
        { rx: 0.06, ry: 0.39, rot: 2 },
        { rx: 0.52, ry: 0.39, rot: -2.5 },
        { rx: 0.05, ry: 0.69, rot: -2 },
        { rx: 0.52, ry: 0.69, rot: 3 },
      ];

  const boxes: LayoutBox[] = entries.map((entry, idx) => {
    const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
    const baseW = Math.min(entry.item.width || 224, isWide ? 240 : 214);
    const baseH =
      meta.kind === "note"
        ? 156
        : meta.kind === "quote"
          ? 148
          : Math.min(entry.item.height || 232, 244);

    const slot = slotPresets[idx % slotPresets.length]!;
    const layerOffset = Math.floor(idx / slotPresets.length) * 34;
    const rawX = slot.rx * safeW + layerOffset;
    const rawY = slot.ry * safeH + layerOffset;
    const clamped = clampToCanvas(rawX, rawY, baseW, baseH, safeW, safeH, pad);
    const rot =
      mode === "organic"
        ? slot.rot * 1.15
        : Number.isFinite(meta.rotation) && meta.rotation !== 0
          ? meta.rotation * 0.75
          : slot.rot * 0.6;

    return {
      id: entry.item.id,
      x: clamped.x,
      y: Math.max(66, clamped.y),
      width: Math.round(baseW),
      height: Math.round(baseH),
      rotation: Math.round(rot * 10) / 10,
    };
  });

  if (mode === "auto") {
    const gap = 16;
    // Gentle deterministic 2D bounding-box repulsion pass.
    for (let iter = 0; iter < 36; iter += 1) {
      let moved = false;

      // Push items gently away from the central "Bloom" focal ribbon on wide viewports.
      if (centerBox) {
        for (const b of boxes) {
          const overlapX =
            Math.min(b.x + b.width, centerBox.x + centerBox.w) -
            Math.max(b.x, centerBox.x);
          const overlapY =
            Math.min(b.y + b.height, centerBox.y + centerBox.h) -
            Math.max(b.y, centerBox.y);
          if (overlapX > 0 && overlapY > 0) {
            const bCenterY = b.y + b.height / 2;
            const cCenterY = centerBox.y + centerBox.h / 2;
            const dirY = bCenterY < cCenterY ? -1 : 1;
            b.y += dirY * Math.min(overlapY * 0.45 + 2, 18);
            moved = true;
          }
        }
      }

      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          const ax2 = a.x + a.width + gap;
          const ay2 = a.y + a.height + gap;
          const bx2 = b.x + b.width + gap;
          const by2 = b.y + b.height + gap;

          const overlapX = Math.min(ax2, bx2) - Math.max(a.x, b.x);
          const overlapY = Math.min(ay2, by2) - Math.max(a.y, b.y);
          if (overlapX > 0 && overlapY > 0) {
            const acx = a.x + a.width / 2;
            const bcx = b.x + b.width / 2;
            const acy = a.y + a.height / 2;
            const bcy = b.y + b.height / 2;
            if (overlapX < overlapY) {
              const push = Math.min(overlapX / 2 + 1, 14);
              const dir = acx <= bcx ? -1 : 1;
              a.x += dir * push;
              b.x -= dir * push;
            } else {
              const push = Math.min(overlapY / 2 + 1, 14);
              const dir = acy <= bcy ? -1 : 1;
              a.y += dir * push;
              b.y -= dir * push;
            }
            moved = true;
          }
        }
      }

      for (const b of boxes) {
        const clamped = clampToCanvas(b.x, b.y, b.width, b.height, safeW, safeH, pad);
        b.x = clamped.x;
        b.y = Math.max(66, clamped.y);
      }

      if (!moved) break;
    }
  }

  for (const b of boxes) {
    result[b.id] = b;
  }
  return result;
}
