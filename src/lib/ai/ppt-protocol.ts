// PPT Generation Protocol validator, output contract schema, and unbranded filename builder.
// NOTE: The system prompt itself lives strictly in server-only `ppt-system-prompt.ts`
// so it can never be bundled into client JS or exposed to users.

export const PPT_SLIDE_LAYOUTS = [
  "title",
  "bullets",
  "two_column",
  "table",
  "big_number",
] as const;

export type PptSlideLayout = (typeof PPT_SLIDE_LAYOUTS)[number];

export interface PptTwoColumnItem {
  heading: string;
  bullets: string[];
}

export interface PptSlideBase {
  title: string;
  notes?: string;
}

export interface PptSlideTitle extends PptSlideBase {
  layout: "title";
  subtitle?: string;
}

export interface PptSlideBullets extends PptSlideBase {
  layout: "bullets";
  bullets: string[];
}

export interface PptSlideTwoColumn extends PptSlideBase {
  layout: "two_column";
  columns: [PptTwoColumnItem, PptTwoColumnItem];
}

export interface PptSlideTable extends PptSlideBase {
  layout: "table";
  header: string[];
  rows: string[][];
}

export interface PptSlideBigNumber extends PptSlideBase {
  layout: "big_number";
  number: string;
  caption: string;
}

export type PptSlide =
  | PptSlideTitle
  | PptSlideBullets
  | PptSlideTwoColumn
  | PptSlideTable
  | PptSlideBigNumber;

export interface ProtocolPptDeckOk {
  status: "ok";
  deck_title: string;
  slides: PptSlide[];
}

export interface ProtocolPptDeckNeedsInput {
  status: "needs_input";
  question: string;
}

export type ProtocolPptDeck = ProtocolPptDeckOk | ProtocolPptDeckNeedsInput;

export class PptValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PptValidationError";
  }
}

export const PPT_CHAT_FILLER_RE =
  /(let me know|if you'd like|would you like|hope this helps|here is your|here's your|as an ai|feel free to)/i;

export const PPT_PROTOCOL_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["status"],
  properties: {
    status: { enum: ["ok", "needs_input"] },
    question: { type: "string" },
    deck_title: { type: "string", maxLength: 70 },
    slides: {
      type: "array",
      maxItems: 30,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["layout", "title"],
        properties: {
          layout: { enum: [...PPT_SLIDE_LAYOUTS] },
          title: { type: "string", maxLength: 70 },
          subtitle: { type: "string", maxLength: 100 },
          bullets: {
            type: "array",
            maxItems: 5,
            items: { type: "string", maxLength: 90 },
          },
          columns: {
            type: "array",
            minItems: 2,
            maxItems: 2,
            items: {
              type: "object",
              required: ["heading", "bullets"],
              properties: {
                heading: { type: "string", maxLength: 30 },
                bullets: {
                  type: "array",
                  maxItems: 4,
                  items: { type: "string", maxLength: 70 },
                },
              },
            },
          },
          header: {
            type: "array",
            maxItems: 4,
            items: { type: "string", maxLength: 30 },
          },
          rows: {
            type: "array",
            maxItems: 6,
            items: {
              type: "array",
              items: { type: "string", maxLength: 30 },
            },
          },
          number: { type: "string", maxLength: 12 },
          caption: { type: "string", maxLength: 100 },
          notes: { type: "string" },
        },
      },
    },
  },
} as const;

const ROOT_ALLOWED_KEYS = new Set(["status", "question", "deck_title", "slides"]);
const SLIDE_ALLOWED_KEYS = new Set([
  "layout",
  "title",
  "subtitle",
  "bullets",
  "columns",
  "header",
  "rows",
  "number",
  "caption",
  "notes",
]);
const COLUMN_ALLOWED_KEYS = new Set(["heading", "bullets"]);
const LAYOUT_SET = new Set<string>(PPT_SLIDE_LAYOUTS);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Builds an unbranded .pptx filename from the deck title alone (never includes "Aura" or "Export").
 */
export function buildPptFilename(deckTitle: string, localDate?: string): string {
  const cleanedSlug = deckTitle
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(?:aura|export|exported)\b/gi, "")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const dateSuffix =
    localDate && ISO_DATE_RE.test(localDate.trim()) ? `-${localDate.trim()}` : "";
  return `${cleanedSlug || "presentation"}${dateSuffix}.pptx`;
}

/**
 * Validates raw model JSON against the PPT Generation Protocol contract and all 6 checks.
 * Throws PptValidationError with an exact, model-actionable reason on failure.
 */
export function validateProtocolPptJson(raw: string): ProtocolPptDeck {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new PptValidationError("empty response");
  }
  if (/^```/.test(trimmed)) {
    throw new PptValidationError("output must be raw JSON with no code fences");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new PptValidationError(
      `invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
    );
  }

  if (!isPlainObject(parsed)) {
    throw new PptValidationError("root must be a JSON object");
  }

  for (const key of Object.keys(parsed)) {
    if (!ROOT_ALLOWED_KEYS.has(key)) {
      throw new PptValidationError(`unexpected property "${key}"`);
    }
  }

  const status = parsed.status;
  if (status !== "ok" && status !== "needs_input") {
    throw new PptValidationError('status must be "ok" or "needs_input"');
  }

  if (parsed.question !== undefined && typeof parsed.question !== "string") {
    throw new PptValidationError("question must be a string");
  }
  if (parsed.deck_title !== undefined) {
    if (typeof parsed.deck_title !== "string") {
      throw new PptValidationError("deck_title must be a string");
    }
    if (parsed.deck_title.length > 70) {
      throw new PptValidationError("deck_title exceeds maxLength 70");
    }
  }

  if (status === "needs_input") {
    const question = typeof parsed.question === "string" ? parsed.question.trim() : "";
    if (!question) {
      throw new PptValidationError("missing question");
    }
    return { status: "needs_input", question };
  }

  // Check 2: status === "ok" requires deck_title and at least one slide.
  const deckTitle = typeof parsed.deck_title === "string" ? parsed.deck_title.trim() : "";
  if (!deckTitle) {
    throw new PptValidationError("missing deck_title");
  }
  if (!Array.isArray(parsed.slides) || parsed.slides.length === 0) {
    throw new PptValidationError("slides must contain at least one slide");
  }
  if (parsed.slides.length > 30) {
    throw new PptValidationError("slides exceeds maxItems 30");
  }

  const validatedSlides: PptSlide[] = [];

  for (let i = 0; i < parsed.slides.length; i += 1) {
    const rawSlide = parsed.slides[i];
    if (!isPlainObject(rawSlide)) {
      throw new PptValidationError(`slides[${i}] must be an object`);
    }
    for (const key of Object.keys(rawSlide)) {
      if (!SLIDE_ALLOWED_KEYS.has(key)) {
        throw new PptValidationError(`unexpected property "slides[${i}].${key}"`);
      }
    }

    const layout = rawSlide.layout;
    if (typeof layout !== "string" || !LAYOUT_SET.has(layout)) {
      throw new PptValidationError(`slides[${i}].layout is invalid`);
    }
    if (layout === "title" && i !== 0) {
      throw new PptValidationError(`slides[${i}]: title layout is allowed on the first slide only`);
    }

    const title = typeof rawSlide.title === "string" ? rawSlide.title.trim() : "";
    if (!title) {
      throw new PptValidationError(`slides[${i}].title is required`);
    }
    if (title.length > 70) {
      throw new PptValidationError(`slides[${i}].title exceeds maxLength 70`);
    }

    let notes: string | undefined;
    if (rawSlide.notes !== undefined) {
      if (typeof rawSlide.notes !== "string") {
        throw new PptValidationError(`slides[${i}].notes must be a string`);
      }
      const trimmedNotes = rawSlide.notes.trim();
      if (trimmedNotes) notes = trimmedNotes;
    }

    // Check 3 & 4: layout-specific required fields, bounds, and table row width match.
    if (layout === "title") {
      let subtitle: string | undefined;
      if (rawSlide.subtitle !== undefined) {
        if (typeof rawSlide.subtitle !== "string") {
          throw new PptValidationError(`slides[${i}].subtitle must be a string`);
        }
        if (rawSlide.subtitle.length > 100) {
          throw new PptValidationError(`slides[${i}].subtitle exceeds maxLength 100`);
        }
        const s = rawSlide.subtitle.trim();
        if (s) subtitle = s;
      }
      validatedSlides.push({
        layout: "title",
        title,
        ...(subtitle ? { subtitle } : {}),
        ...(notes ? { notes } : {}),
      });
      continue;
    }

    if (layout === "bullets") {
      if (
        !Array.isArray(rawSlide.bullets) ||
        rawSlide.bullets.some((b) => typeof b !== "string")
      ) {
        throw new PptValidationError(`slides[${i}].bullets must be an array of strings`);
      }
      const bullets = (rawSlide.bullets as string[]).map((b) => b.trim()).filter(Boolean);
      if (bullets.length < 2) {
        throw new PptValidationError(`slides[${i}].bullets requires at least 2 items`);
      }
      if (bullets.length > 5) {
        throw new PptValidationError(`slides[${i}].bullets exceeds maxItems 5`);
      }
      for (let j = 0; j < bullets.length; j += 1) {
        if (bullets[j]!.length > 90) {
          throw new PptValidationError(`slides[${i}].bullets[${j}] exceeds maxLength 90`);
        }
      }
      validatedSlides.push({
        layout: "bullets",
        title,
        bullets,
        ...(notes ? { notes } : {}),
      });
      continue;
    }

    if (layout === "two_column") {
      if (!Array.isArray(rawSlide.columns) || rawSlide.columns.length !== 2) {
        throw new PptValidationError(`slides[${i}].columns must have exactly 2 columns`);
      }
      const cols: PptTwoColumnItem[] = [];
      for (let c = 0; c < 2; c += 1) {
        const rawCol = rawSlide.columns[c];
        if (!isPlainObject(rawCol)) {
          throw new PptValidationError(`slides[${i}].columns[${c}] must be an object`);
        }
        for (const key of Object.keys(rawCol)) {
          if (!COLUMN_ALLOWED_KEYS.has(key)) {
            throw new PptValidationError(
              `unexpected property "slides[${i}].columns[${c}].${key}"`,
            );
          }
        }
        const heading = typeof rawCol.heading === "string" ? rawCol.heading.trim() : "";
        if (!heading) {
          throw new PptValidationError(`slides[${i}].columns[${c}].heading is required`);
        }
        if (heading.length > 30) {
          throw new PptValidationError(
            `slides[${i}].columns[${c}].heading exceeds maxLength 30`,
          );
        }
        if (
          !Array.isArray(rawCol.bullets) ||
          rawCol.bullets.some((b) => typeof b !== "string")
        ) {
          throw new PptValidationError(
            `slides[${i}].columns[${c}].bullets must be an array of strings`,
          );
        }
        const colBullets = (rawCol.bullets as string[]).map((b) => b.trim()).filter(Boolean);
        if (colBullets.length === 0) {
          throw new PptValidationError(
            `slides[${i}].columns[${c}].bullets must not be empty`,
          );
        }
        if (colBullets.length > 4) {
          throw new PptValidationError(
            `slides[${i}].columns[${c}].bullets exceeds maxItems 4`,
          );
        }
        for (let b = 0; b < colBullets.length; b += 1) {
          if (colBullets[b]!.length > 70) {
            throw new PptValidationError(
              `slides[${i}].columns[${c}].bullets[${b}] exceeds maxLength 70`,
            );
          }
        }
        cols.push({ heading, bullets: colBullets });
      }
      validatedSlides.push({
        layout: "two_column",
        title,
        columns: [cols[0]!, cols[1]!],
        ...(notes ? { notes } : {}),
      });
      continue;
    }

    if (layout === "table") {
      if (
        !Array.isArray(rawSlide.header) ||
        rawSlide.header.some((h) => typeof h !== "string")
      ) {
        throw new PptValidationError(`slides[${i}].header must be an array of strings`);
      }
      const header = (rawSlide.header as string[]).map((h) => h.trim());
      if (header.length === 0) {
        throw new PptValidationError(`slides[${i}].header is required`);
      }
      if (header.length > 4) {
        throw new PptValidationError(`slides[${i}].header exceeds maxItems 4`);
      }
      for (let h = 0; h < header.length; h += 1) {
        if (header[h]!.length > 30) {
          throw new PptValidationError(`slides[${i}].header[${h}] exceeds maxLength 30`);
        }
      }
      if (!Array.isArray(rawSlide.rows) || rawSlide.rows.length === 0) {
        throw new PptValidationError(`slides[${i}].rows is required`);
      }
      if (rawSlide.rows.length > 6) {
        throw new PptValidationError(`slides[${i}].rows exceeds maxItems 6`);
      }
      const rows: string[][] = [];
      for (let r = 0; r < rawSlide.rows.length; r += 1) {
        const rawRow = rawSlide.rows[r];
        if (
          !Array.isArray(rawRow) ||
          rawRow.length !== header.length ||
          rawRow.some((cell) => typeof cell !== "string")
        ) {
          throw new PptValidationError(
            `slides[${i}].rows[${r}] table shape mismatch (expected ${header.length} cells)`,
          );
        }
        const cells = (rawRow as string[]).map((cell) => cell.trim());
        for (let c = 0; c < cells.length; c += 1) {
          if (cells[c]!.length > 30) {
            throw new PptValidationError(
              `slides[${i}].rows[${r}][${c}] exceeds maxLength 30`,
            );
          }
        }
        rows.push(cells);
      }
      validatedSlides.push({
        layout: "table",
        title,
        header,
        rows,
        ...(notes ? { notes } : {}),
      });
      continue;
    }

    // layout === "big_number"
    const number = typeof rawSlide.number === "string" ? rawSlide.number.trim() : "";
    const caption = typeof rawSlide.caption === "string" ? rawSlide.caption.trim() : "";
    if (!number) {
      throw new PptValidationError(`slides[${i}].number is required`);
    }
    if (number.length > 12) {
      throw new PptValidationError(`slides[${i}].number exceeds maxLength 12`);
    }
    if (!caption) {
      throw new PptValidationError(`slides[${i}].caption is required`);
    }
    if (caption.length > 100) {
      throw new PptValidationError(`slides[${i}].caption exceeds maxLength 100`);
    }
    validatedSlides.push({
      layout: "big_number",
      title,
      number,
      caption,
      ...(notes ? { notes } : {}),
    });
  }

  const deck: ProtocolPptDeckOk = {
    status: "ok",
    deck_title: deckTitle,
    slides: validatedSlides,
  };

  // Check 5: reject chat phrases in deck output.
  if (PPT_CHAT_FILLER_RE.test(JSON.stringify(deck))) {
    throw new PptValidationError("chat text in presentation");
  }

  return deck;
}

/**
 * Plain-text summary of a validated deck for copy / approximate size display.
 */
export function serializePptDeckToText(deck: ProtocolPptDeckOk): string {
  const lines: string[] = [deck.deck_title, ""];
  deck.slides.forEach((slide, idx) => {
    lines.push(`Slide ${idx + 1}: ${slide.title}`);
    if (slide.layout === "title" && slide.subtitle) {
      lines.push(slide.subtitle);
    } else if (slide.layout === "bullets") {
      for (const b of slide.bullets) lines.push(`• ${b}`);
    } else if (slide.layout === "two_column") {
      for (const col of slide.columns) {
        lines.push(col.heading);
        for (const b of col.bullets) lines.push(`• ${b}`);
      }
    } else if (slide.layout === "table") {
      lines.push(slide.header.join(" | "));
      for (const r of slide.rows) lines.push(r.join(" | "));
    } else if (slide.layout === "big_number") {
      lines.push(`${slide.number} — ${slide.caption}`);
    }
    if (slide.notes) lines.push(`Notes: ${slide.notes}`);
    lines.push("");
  });
  return lines.join("\n").trim();
}
