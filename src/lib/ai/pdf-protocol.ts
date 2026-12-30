// PDF Generation Protocol — JSON contract, strict TypeScript validator, date helpers, and filename builder.
// NOTE: The system prompt itself lives strictly in server-only `pdf-system-prompt.ts`
// so it can never be bundled into client JS or exposed to users.

export const PDF_DOC_TYPES = [
  "schedule",
  "report",
  "plan",
  "letter",
  "checklist",
  "notes",
] as const;

export type PdfDocType = (typeof PDF_DOC_TYPES)[number];

export type PdfOrientation = "portrait" | "landscape";

export type PdfBlockKind = "heading" | "paragraph" | "bullets" | "table";

export interface PdfBlockHeading {
  kind: "heading";
  text: string;
}

export interface PdfBlockParagraph {
  kind: "paragraph";
  text: string;
}

export interface PdfBlockBullets {
  kind: "bullets";
  items: string[];
}

export interface PdfBlockTable {
  kind: "table";
  columns: string[];
  rows: string[][];
}

export type PdfBlock =
  | PdfBlockHeading
  | PdfBlockParagraph
  | PdfBlockBullets
  | PdfBlockTable;

export interface ProtocolPdfDocOk {
  status: "ok";
  doc_type?: PdfDocType;
  title: string;
  subtitle?: string;
  orientation?: PdfOrientation;
  blocks: PdfBlock[];
}

export interface ProtocolPdfDocNeedsInput {
  status: "needs_input";
  question: string;
}

export type ProtocolPdfDoc = ProtocolPdfDocOk | ProtocolPdfDocNeedsInput;

export class ProtocolValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolValidationError";
  }
}

// Exact chat-filler regex from the protocol specification.
export const PDF_CHAT_FILLER_RE =
  /(let me know|if you'd like|would you like|hope this helps|here is your|here's your|as an ai|feel free to)/i;

export const PDF_PROTOCOL_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["status"],
  properties: {
    status: { enum: ["ok", "needs_input"] },
    question: { type: "string" },
    doc_type: { enum: [...PDF_DOC_TYPES] },
    title: { type: "string", maxLength: 70 },
    subtitle: { type: "string", maxLength: 120 },
    orientation: { enum: ["portrait", "landscape"] },
    blocks: {
      type: "array",
      items: {
        type: "object",
        required: ["kind"],
        properties: {
          kind: { enum: ["heading", "paragraph", "bullets", "table"] },
          text: { type: "string" },
          items: { type: "array", items: { type: "string" } },
          columns: { type: "array", maxItems: 5, items: { type: "string" } },
          rows: {
            type: "array",
            items: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
  },
} as const;

const ROOT_ALLOWED_KEYS = new Set([
  "status",
  "question",
  "doc_type",
  "title",
  "subtitle",
  "orientation",
  "blocks",
]);

const BLOCK_ALLOWED_KEYS = new Set(["kind", "text", "items", "columns", "rows"]);
const DOC_TYPE_SET = new Set<string>(PDF_DOC_TYPES);
const ORIENTATION_SET = new Set<string>(["portrait", "landscape"]);
const BLOCK_KIND_SET = new Set<string>(["heading", "paragraph", "bullets", "table"]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Returns YYYY-MM-DD in the user's IANA time zone so the PDF content and filename share one local date.
 */
export function getUserLocalDateString(timeZone?: string, now = new Date()): string {
  const safeTz = timeZone?.trim();
  if (safeTz) {
    try {
      const formatted = new Intl.DateTimeFormat("en-CA", {
        timeZone: safeTz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(now);
      if (ISO_DATE_RE.test(formatted)) return formatted;
    } catch {
      // Invalid time zone string — fall through to runtime local date.
    }
  }
  const formatted = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  if (ISO_DATE_RE.test(formatted)) return formatted;
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats an ISO YYYY-MM-DD date string without timezone conversion so day never shifts.
 */
export function formatProtocolDisplayDate(localDate: string): string {
  const match = ISO_DATE_RE.exec(localDate.trim());
  if (!match) return localDate.trim();
  const [y, m, d] = localDate.trim().split("-");
  const monthIdx = Number(m) - 1;
  const dayNum = Number(d);
  const monthName = MONTH_NAMES[monthIdx];
  if (!monthName || !Number.isFinite(dayNum)) return localDate.trim();
  return `${dayNum} ${monthName} ${y}`;
}

/**
 * Builds the PDF filename from the document title and single app-supplied local date.
 * Example: "Weekly Work and Life Schedule", "2026-12-31" -> "weekly-work-and-life-schedule-2026-12-31.pdf"
 */
export function buildProtocolFilename(title: string, localDate: string): string {
  const safeDate = ISO_DATE_RE.test(localDate.trim())
    ? localDate.trim()
    : getUserLocalDateString();
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(?:aura|export|exported)\b/gi, "")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "document"}-${safeDate}.pdf`;
}

/**
 * Returns true if the document should render in A4 landscape:
 * explicit orientation === "landscape" OR any table with 4 or more columns.
 */
export function shouldUseLandscape(doc: ProtocolPdfDocOk): boolean {
  if (doc.orientation === "landscape") return true;
  return doc.blocks.some(
    (b) => b.kind === "table" && b.columns.length >= 4,
  );
}

/**
 * Strict TypeScript port of the protocol's Python `check(raw, schema)` validator.
 * Throws ProtocolValidationError with a clear, model-actionable message on any violation.
 */
export function validateProtocolPdfJson(raw: string): ProtocolPdfDoc {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ProtocolValidationError("empty response");
  }
  if (/^```/.test(trimmed)) {
    throw new ProtocolValidationError("output must be raw JSON with no code fences");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new ProtocolValidationError(
      `invalid JSON: ${err instanceof Error ? err.message : "parse error"}`,
    );
  }

  if (!isPlainObject(parsed)) {
    throw new ProtocolValidationError("root must be a JSON object");
  }

  for (const key of Object.keys(parsed)) {
    if (!ROOT_ALLOWED_KEYS.has(key)) {
      throw new ProtocolValidationError(`unexpected property "${key}"`);
    }
  }

  const status = parsed.status;
  if (status !== "ok" && status !== "needs_input") {
    throw new ProtocolValidationError('status must be "ok" or "needs_input"');
  }

  if (parsed.question !== undefined && typeof parsed.question !== "string") {
    throw new ProtocolValidationError("question must be a string");
  }
  if (
    parsed.doc_type !== undefined &&
    (typeof parsed.doc_type !== "string" || !DOC_TYPE_SET.has(parsed.doc_type))
  ) {
    throw new ProtocolValidationError("invalid doc_type");
  }
  if (parsed.title !== undefined) {
    if (typeof parsed.title !== "string") {
      throw new ProtocolValidationError("title must be a string");
    }
    if (parsed.title.length > 70) {
      throw new ProtocolValidationError("title exceeds maxLength 70");
    }
  }
  if (parsed.subtitle !== undefined) {
    if (typeof parsed.subtitle !== "string") {
      throw new ProtocolValidationError("subtitle must be a string");
    }
    if (parsed.subtitle.length > 120) {
      throw new ProtocolValidationError("subtitle exceeds maxLength 120");
    }
  }
  if (
    parsed.orientation !== undefined &&
    (typeof parsed.orientation !== "string" || !ORIENTATION_SET.has(parsed.orientation))
  ) {
    throw new ProtocolValidationError('orientation must be "portrait" or "landscape"');
  }

  if (status === "needs_input") {
    const question = typeof parsed.question === "string" ? parsed.question.trim() : "";
    if (!question) {
      throw new ProtocolValidationError("missing question");
    }
    return { status: "needs_input", question };
  }

  // status === "ok"
  const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
  if (!title || !Array.isArray(parsed.blocks) || parsed.blocks.length === 0) {
    throw new ProtocolValidationError("empty document");
  }

  const validatedBlocks: PdfBlock[] = [];
  for (let i = 0; i < parsed.blocks.length; i += 1) {
    const rawBlock = parsed.blocks[i];
    if (!isPlainObject(rawBlock)) {
      throw new ProtocolValidationError(`blocks[${i}] must be an object`);
    }
    for (const key of Object.keys(rawBlock)) {
      if (!BLOCK_ALLOWED_KEYS.has(key)) {
        throw new ProtocolValidationError(`unexpected property "blocks[${i}].${key}"`);
      }
    }
    const kind = rawBlock.kind;
    if (typeof kind !== "string" || !BLOCK_KIND_SET.has(kind)) {
      throw new ProtocolValidationError(`blocks[${i}].kind is invalid`);
    }

    if (rawBlock.text !== undefined && typeof rawBlock.text !== "string") {
      throw new ProtocolValidationError(`blocks[${i}].text must be a string`);
    }

    if (kind === "heading" || kind === "paragraph") {
      const text = typeof rawBlock.text === "string" ? rawBlock.text.trim() : "";
      if (!text) {
        throw new ProtocolValidationError(`blocks[${i}].text must be non-empty`);
      }
      validatedBlocks.push({ kind, text });
      continue;
    }

    if (kind === "bullets") {
      if (
        !Array.isArray(rawBlock.items) ||
        rawBlock.items.some((it) => typeof it !== "string")
      ) {
        throw new ProtocolValidationError(`blocks[${i}].items must be an array of strings`);
      }
      const items = rawBlock.items.map((it) => (it as string).trim()).filter(Boolean);
      if (items.length === 0) {
        throw new ProtocolValidationError(`blocks[${i}].items must not be empty`);
      }
      validatedBlocks.push({ kind: "bullets", items });
      continue;
    }

    // kind === "table"
    if (
      !Array.isArray(rawBlock.columns) ||
      rawBlock.columns.some((c) => typeof c !== "string")
    ) {
      throw new ProtocolValidationError("table shape mismatch");
    }
    const columns = (rawBlock.columns as string[]).map((c) => c.trim());
    if (columns.length === 0) {
      throw new ProtocolValidationError("table shape mismatch");
    }
    if (columns.length > 5) {
      throw new ProtocolValidationError("table columns exceed maxItems 5");
    }
    if (
      !Array.isArray(rawBlock.rows) ||
      rawBlock.rows.some(
        (r) =>
          !Array.isArray(r) ||
          r.length !== columns.length ||
          r.some((cell) => typeof cell !== "string"),
      )
    ) {
      throw new ProtocolValidationError("table shape mismatch");
    }
    const rows = (rawBlock.rows as string[][]).map((r) => r.map((cell) => cell.trim()));
    validatedBlocks.push({ kind: "table", columns, rows });
  }

  const doc: ProtocolPdfDocOk = {
    status: "ok",
    ...(typeof parsed.doc_type === "string"
      ? { doc_type: parsed.doc_type as PdfDocType }
      : {}),
    title,
    ...(typeof parsed.subtitle === "string" && parsed.subtitle.trim()
      ? { subtitle: parsed.subtitle.trim() }
      : {}),
    ...(typeof parsed.orientation === "string"
      ? { orientation: parsed.orientation as PdfOrientation }
      : {}),
    blocks: validatedBlocks,
  };

  if (PDF_CHAT_FILLER_RE.test(JSON.stringify(doc))) {
    throw new ProtocolValidationError("chat text in document");
  }

  return doc;
}

/**
 * Produces a deterministic plain-text representation for clipboard copy & approx byte size.
 */
export function serializeProtocolDocToText(
  doc: ProtocolPdfDocOk,
  localDate: string,
): string {
  const lines: string[] = [doc.title];
  if (doc.subtitle) lines.push(doc.subtitle);
  lines.push(formatProtocolDisplayDate(localDate));
  lines.push("");

  for (const b of doc.blocks) {
    if (b.kind === "heading") {
      lines.push(b.text);
    } else if (b.kind === "paragraph") {
      lines.push(b.text);
    } else if (b.kind === "bullets") {
      for (const item of b.items) {
        lines.push(`• ${item}`);
      }
    } else if (b.kind === "table") {
      lines.push(b.columns.join(" | "));
      for (const row of b.rows) {
        lines.push(row.join(" | "));
      }
    }
    lines.push("");
  }

  return lines.join("\n").trim();
}
