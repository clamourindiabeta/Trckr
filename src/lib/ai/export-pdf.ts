// Editorial-grade client-side PDF exporter for Aura using `marked`, `jsPDF`, and `jspdf-autotable`.
// - Zero raw Markdown symbols (real AST parsing via `marked.lexer`).
// - Auto-landscape (A4 297×210 mm) whenever any table has 5+ columns.
// - Repeats table headers across page breaks, keeps rows intact, prevents orphan headings.
// - Bundles Noto Sans TTF (₹ + Latin Unicode) from /fonts/NotoSans-*.ttf.
// - Routes Hindi/Devanagari (/[\u0900-\u097F]/) through browser HarfBuzz shaping for accurate conjuncts/matras.

import type { jsPDF as JsPDFType } from "jspdf";
import { marked, type Token, type Tokens } from "marked";
import {
  DEFAULT_EXPORT_THEME,
  getExportTheme,
  isNumericCell,
  PDF_DESIGN,
  type ExportThemeId,
} from "@/lib/ai/export-design";
import {
  buildProtocolFilename,
  formatProtocolDisplayDate,
  shouldUseLandscape,
  type ProtocolPdfDocOk,
} from "@/lib/ai/pdf-protocol";

export interface ExportFontBundle {
  regularBase64: string;
  boldBase64: string;
  serifRegularBase64?: string;
  serifBoldBase64?: string;
}

export interface ExportPdfOptions {
  content: string;
  title?: string;
  date?: Date;
  filename?: string;
  themeId?: ExportThemeId;
  fontData?: ExportFontBundle;
}

const ACCENT_RGB: [number, number, number] = [79, 70, 229]; // #4F46E5
const ALT_ROW_RGB: [number, number, number] = [248, 250, 252]; // #F8FAFC
const BORDER_RGB: [number, number, number] = [226, 232, 240]; // #E2E8F0
const TITLE_RGB: [number, number, number] = [17, 24, 39]; // #111827
const BODY_RGB: [number, number, number] = [31, 41, 55]; // #1F2937
const MUTED_RGB: [number, number, number] = [107, 114, 128]; // #6B7280

const MARGIN_MM = 18;
const DEVANAGARI_RE = /[\u0900-\u097F]/;

const GENERIC_TITLES = new Set([
  "",
  "document",
  "aura export",
  "aura document",
  "aura response",
  "aura file",
  "export",
]);

const FILLER_LEAD_RE =
  /^(?:certainly|sure|of course|absolutely|here(?:\s+is|'s)|below\s+is|i(?:\s+have|'ve)\s+(?:organized|prepared|created|formatted|structured))\b.{0,120}(?::|\.)?\s*$/i;
const FILLER_OUTRO_RE =
  /^(?:feel free to|let me know if|hope this helps|if you(?:'d| would) like any|please let me know|don't hesitate to|you can (?:request|ask for) any)\b/i;

export function hasDevanagari(text: string): boolean {
  return DEVANAGARI_RE.test(text);
}

function formatIsoDate(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .trim();
}

/** Strips chatty lead-in/outro paragraphs and inline `[SRC-N]` citation tags. */
export function stripChatFiller(raw: string): string {
  const cleaned = raw
    .replace(/\r\n/g, "\n")
    .replace(/\[SRC-\d+\]/g, "")
    .trim();

  const paragraphs = cleaned.split(/\n{2,}/);

  while (paragraphs.length > 1) {
    const first = paragraphs[0]!.trim();
    if (!first.startsWith("#") && !first.startsWith("|") && !first.startsWith("```") && FILLER_LEAD_RE.test(first)) {
      paragraphs.shift();
    } else {
      break;
    }
  }

  while (paragraphs.length > 1) {
    const last = paragraphs[paragraphs.length - 1]!.trim();
    if (!last.startsWith("#") && !last.startsWith("|") && !last.startsWith("```") && FILLER_OUTRO_RE.test(last)) {
      paragraphs.pop();
    } else {
      break;
    }
  }

  return paragraphs.join("\n\n").trim();
}

interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

/** Recursively converts `marked` inline tokens into clean styled runs (zero raw Markdown symbols). */
function extractInlineRuns(tokens: Token[] | undefined, inherited: { bold?: boolean; italic?: boolean } = {}): InlineRun[] {
  if (!tokens || tokens.length === 0) return [];
  const runs: InlineRun[] = [];

  for (const tok of tokens) {
    if (tok.type === "strong") {
      runs.push(...extractInlineRuns((tok as Tokens.Strong).tokens, { ...inherited, bold: true }));
    } else if (tok.type === "em") {
      runs.push(...extractInlineRuns((tok as Tokens.Em).tokens, { ...inherited, italic: true }));
    } else if (tok.type === "codespan") {
      runs.push({ text: decodeHtmlBasic((tok as Tokens.Codespan).text), code: true, ...inherited });
    } else if (tok.type === "link") {
      const linkTok = tok as Tokens.Link;
      const labelRuns = extractInlineRuns(linkTok.tokens, inherited);
      const label = labelRuns.map((r) => r.text).join("").trim();
      if (label && label !== linkTok.href) {
        runs.push(...labelRuns);
        runs.push({ text: ` (${linkTok.href})`, ...inherited });
      } else {
        runs.push({ text: linkTok.href, ...inherited });
      }
    } else if (tok.type === "br") {
      runs.push({ text: "\n" });
    } else if (tok.type === "del") {
      runs.push(...extractInlineRuns((tok as Tokens.Del).tokens, inherited));
    } else if (tok.type === "escape") {
      runs.push({ text: (tok as Tokens.Escape).text, ...inherited });
    } else if ("tokens" in tok && Array.isArray(tok.tokens)) {
      runs.push(...extractInlineRuns(tok.tokens, inherited));
    } else if ("text" in tok && typeof tok.text === "string") {
      runs.push({ text: decodeHtmlBasic(tok.text), ...inherited });
    }
  }

  return runs;
}

function decodeHtmlBasic(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function tokensToPlainText(tokens: Token[] | undefined): string {
  return extractInlineRuns(tokens)
    .map((r) => r.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function hasWideTable(tokens: Token[]): boolean {
  for (const tok of tokens) {
    if (tok.type === "table") {
      const t = tok as Tokens.Table;
      if (t.header.length >= 5) return true;
    }
  }
  return false;
}

/**
 * Resolves the document title and deduplicates a matching leading H1 heading from the token stream.
 */
function resolveTitleAndTokens(
  rawContent: string,
  passedTitle: string | undefined,
): { docTitle: string; tokens: Token[] } {
  const cleaned = stripChatFiller(rawContent);
  const tokens = marked.lexer(cleaned, { gfm: true, breaks: false }) as Token[];

  const trimmedPassed = (passedTitle ?? "").trim().replace(/\.pdf$/i, "");
  const isGeneric = GENERIC_TITLES.has(normalizeForMatch(trimmedPassed));

  const firstIdx = tokens.findIndex((t) => t.type !== "space");
  const firstTok = firstIdx >= 0 ? tokens[firstIdx] : undefined;

  if (firstTok && firstTok.type === "heading" && (firstTok as Tokens.Heading).depth === 1) {
    const h1Text = tokensToPlainText((firstTok as Tokens.Heading).tokens);
    if (isGeneric && h1Text) {
      tokens.splice(firstIdx, 1);
      return { docTitle: h1Text, tokens };
    }
    if (h1Text && normalizeForMatch(h1Text) === normalizeForMatch(trimmedPassed)) {
      tokens.splice(firstIdx, 1);
      return { docTitle: h1Text, tokens };
    }
  }

  return {
    docTitle: isGeneric ? "Document" : trimmedPassed,
    tokens,
  };
}

/**
 * Overwrites jsPDF/default branding tokens inside PDF Info dictionary string literals
 * using same-length ASCII spaces so all xref byte offsets stay 100% valid.
 */
function scrubPdfBrandingMetadata(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes);
  // Decode as latin1 (1 byte === 1 char) so indices map directly to raw byte offsets.
  let text = "";
  const chunk = 0x8000;
  for (let i = 0; i < out.length; i += chunk) {
    text += String.fromCharCode(...out.subarray(i, i + chunk));
  }

  const patterns = [
    /\/Producer\s*\(([^)]*)\)/g,
    /\/Creator\s*\(([^)]*)\)/g,
    /\/Author\s*\(([^)]*)\)/g,
  ];

  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const val = match[1] ?? "";
      if (/jspdf|aura|generated|pptxgenjs|python-pptx/i.test(val)) {
        const openParenIdx = match.index + match[0].indexOf("(") + 1;
        for (let k = 0; k < val.length; k += 1) {
          out[openParenIdx + k] = 0x20; // ASCII space — preserves exact byte length & xref offsets.
        }
      }
    }
  }

  return out;
}

let cachedFontBundle: ExportFontBundle | null = null;

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadBrowserNotoFonts(): Promise<ExportFontBundle | null> {
  if (cachedFontBundle) return cachedFontBundle;
  if (typeof window === "undefined" || typeof fetch !== "function") return null;

  try {
    const [regRes, boldRes, serifRegRes, serifBoldRes] = await Promise.all([
      fetch("/fonts/NotoSans-Regular.ttf"),
      fetch("/fonts/NotoSans-Bold.ttf"),
      fetch("/fonts/NotoSerif-Regular.ttf").catch(() => null),
      fetch("/fonts/NotoSerif-Bold.ttf").catch(() => null),
    ]);
    if (!regRes.ok || !boldRes.ok) return null;
    const [regBuf, boldBuf] = await Promise.all([regRes.arrayBuffer(), boldRes.arrayBuffer()]);
    const bundle: ExportFontBundle = {
      regularBase64: arrayBufferToBase64(regBuf),
      boldBase64: arrayBufferToBase64(boldBuf),
    };
    if (serifRegRes?.ok && serifBoldRes?.ok) {
      const [sReg, sBold] = await Promise.all([
        serifRegRes.arrayBuffer(),
        serifBoldRes.arrayBuffer(),
      ]);
      bundle.serifRegularBase64 = arrayBufferToBase64(sReg);
      bundle.serifBoldBase64 = arrayBufferToBase64(sBold);
    }
    cachedFontBundle = bundle;
    return cachedFontBundle;
  } catch {
    return null;
  }
}

function registerNotoFonts(
  doc: JsPDFType,
  fontData: ExportFontBundle | null,
): { sans: string; serif: string } {
  if (!fontData) return { sans: "helvetica", serif: "times" };
  let sans = "helvetica";
  let serif = "times";
  try {
    doc.addFileToVFS("NotoSans-Regular.ttf", fontData.regularBase64);
    doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
    doc.addFileToVFS("NotoSans-Bold.ttf", fontData.boldBase64);
    doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bold");
    // Reuse Regular/Bold cleanly so italic spans still render `₹` properly instead of tofu glyphs.
    doc.addFont("NotoSans-Regular.ttf", "NotoSans", "italic");
    doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bolditalic");
    sans = "NotoSans";
  } catch {
    sans = "helvetica";
  }
  if (fontData.serifRegularBase64 && fontData.serifBoldBase64) {
    try {
      doc.addFileToVFS("NotoSerif-Regular.ttf", fontData.serifRegularBase64);
      doc.addFont("NotoSerif-Regular.ttf", "NotoSerif", "normal");
      doc.addFileToVFS("NotoSerif-Bold.ttf", fontData.serifBoldBase64);
      doc.addFont("NotoSerif-Bold.ttf", "NotoSerif", "bold");
      serif = "NotoSerif";
    } catch {
      serif = "times";
    }
  }
  return { sans, serif };
}

/**
 * Generates clean editorial PDF bytes with `marked` AST parsing, `jspdf-autotable` tables,
 * auto-landscape for 5+ column tables, orphan-heading protection, and bundled Noto Sans Unicode TTF.
 */
export async function generatePdfBytes({
  content,
  title = "Aura Export",
  date = new Date(),
  filename,
  fontData,
}: ExportPdfOptions): Promise<{ bytes: Uint8Array; filename: string }> {
  const [{ jsPDF }, autoTableMod, resolvedFonts] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    fontData ? Promise.resolve(fontData) : loadBrowserNotoFonts(),
  ]);
  const autoTable = autoTableMod.default;

  const { docTitle, tokens } = resolveTitleAndTokens(content, title);
  const landscape = hasWideTable(tokens);

  const doc = new jsPDF({
    orientation: landscape ? "landscape" : "portrait",
    unit: "mm",
    format: "a4",
  });

  doc.setProperties({
    title: docTitle,
    author: "",
    subject: "",
    creator: "",
    keywords: "",
  });

  const fonts = registerNotoFonts(doc, resolvedFonts);
  const fontFamily = fonts.sans;
  doc.setFont(fontFamily, "normal");

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN_MM * 2;
  const bottomLimit = pageHeight - MARGIN_MM - 4; // room for footer

  let y = MARGIN_MM;

  const addPage = () => {
    doc.addPage();
    y = MARGIN_MM;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      addPage();
    }
  };

  // Draws wrapped styled inline runs cleanly across lines without raw Markdown symbols.
  const drawInlineRuns = (
    runs: InlineRun[],
    startX: number,
    maxWidth: number,
    fontSize: number,
    lineHeight: number,
    color: [number, number, number] = BODY_RGB,
  ) => {
    if (runs.length === 0) return;

    const fullText = runs.map((r) => r.text).join("");
    if (!fullText.trim()) return;

    // Fast path: uniform style paragraph
    const hasMixedStyle = runs.some((r) => r.bold || r.italic || r.code);
    if (!hasMixedStyle) {
      doc.setFont(fontFamily, "normal");
      doc.setFontSize(fontSize);
      doc.setTextColor(...color);
      const wrapped = doc.splitTextToSize(fullText.replace(/\s+/g, " ").trim(), maxWidth) as string[];
      for (const line of wrapped) {
        ensureSpace(lineHeight);
        doc.text(line, startX, y);
        y += lineHeight;
      }
      return;
    }

    // Word-level styled wrapping preserving bold/italic/code runs cleanly.
    const words: Array<{ text: string; bold?: boolean; italic?: boolean; code?: boolean; isSpace: boolean; isNewline: boolean }> = [];
    for (const run of runs) {
      const parts = run.text.split(/(\n|\s+)/);
      for (const p of parts) {
        if (!p) continue;
        if (p === "\n") {
          words.push({ text: "", isSpace: false, isNewline: true });
        } else if (/^\s+$/.test(p)) {
          words.push({ text: " ", bold: run.bold, italic: run.italic, code: run.code, isSpace: true, isNewline: false });
        } else {
          words.push({ text: p, bold: run.bold, italic: run.italic, code: run.code, isSpace: false, isNewline: false });
        }
      }
    }

    let cursorX = startX;
    let lineHasInk = false;
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);

    for (const w of words) {
      if (w.isNewline) {
        y += lineHeight;
        cursorX = startX;
        lineHasInk = false;
        ensureSpace(lineHeight);
        continue;
      }

      if (w.code) {
        doc.setFont("courier", w.bold ? "bold" : "normal");
        doc.setFontSize(fontSize - 0.8);
      } else {
        const style = w.bold && w.italic ? "bolditalic" : w.bold ? "bold" : w.italic ? "italic" : "normal";
        doc.setFont(fontFamily, style);
        doc.setFontSize(fontSize);
      }

      const wWidth = doc.getTextWidth(w.text);
      if (w.isSpace) {
        if (!lineHasInk) continue;
        if (cursorX + wWidth > startX + maxWidth) {
          y += lineHeight;
          cursorX = startX;
          lineHasInk = false;
          ensureSpace(lineHeight);
        } else {
          cursorX += wWidth;
        }
        continue;
      }

      if (lineHasInk && cursorX + wWidth > startX + maxWidth) {
        y += lineHeight;
        cursorX = startX;
        lineHasInk = false;
        ensureSpace(lineHeight);
      }

      if (y + lineHeight > bottomLimit) {
        addPage();
        cursorX = startX;
        lineHasInk = false;
      }

      if (w.code) {
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(cursorX - 0.6, y - fontSize * 0.31, wWidth + 1.2, lineHeight * 0.82, 0.8, 0.8, "F");
        doc.setTextColor(51, 65, 85);
        doc.text(w.text, cursorX, y);
        doc.setTextColor(...color);
      } else {
        doc.text(w.text, cursorX, y);
      }
      cursorX += wWidth;
      lineHasInk = true;
    }

    if (lineHasInk) {
      y += lineHeight;
    }
  };

  // --- Editorial Title Header ---
  doc.setFont(fontFamily, "bold");
  doc.setFontSize(22);
  doc.setTextColor(...TITLE_RGB);
  const titleLines = doc.splitTextToSize(docTitle, contentWidth) as string[];
  for (const line of titleLines) {
    doc.text(line, MARGIN_MM, y + 6);
    y += 9;
  }

  y += 1.5;
  doc.setFont(fontFamily, "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED_RGB);
  const readableDate = date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  doc.text(readableDate, MARGIN_MM, y + 3.5);
  y += 7;

  doc.setDrawColor(...ACCENT_RGB);
  doc.setLineWidth(0.5);
  doc.line(MARGIN_MM, y, pageWidth - MARGIN_MM, y);
  y += 9;

  // --- Recursive Block Renderer ---
  const renderList = (list: Tokens.List, depth: number) => {
    const baseIndent = depth * 6;
    const markerOffset = list.ordered ? 7 : 5;
    const startNum = typeof list.start === "number" ? list.start : 1;

    list.items.forEach((item, idx) => {
      const marker = list.ordered ? `${startNum + idx}.` : "•";
      const itemX = MARGIN_MM + baseIndent + markerOffset;
      const itemWidth = Math.max(40, contentWidth - baseIndent - markerOffset);

      ensureSpace(6);
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10.5);
      doc.setTextColor(...(list.ordered ? BODY_RGB : ACCENT_RGB));
      doc.text(marker, MARGIN_MM + baseIndent + 1, y);

      const nestedLists: Tokens.List[] = [];
      const inlineRuns: InlineRun[] = [];

      for (const child of item.tokens) {
        if (child.type === "list") {
          nestedLists.push(child as Tokens.List);
        } else if (child.type === "paragraph" || child.type === "text") {
          const childTokens = (child as { tokens?: Token[] }).tokens;
          if (childTokens) {
            if (inlineRuns.length > 0) inlineRuns.push({ text: "\n" });
            inlineRuns.push(...extractInlineRuns(childTokens));
          } else if ("text" in child && typeof child.text === "string") {
            if (inlineRuns.length > 0) inlineRuns.push({ text: "\n" });
            inlineRuns.push({ text: decodeHtmlBasic(child.text) });
          }
        }
      }

      if (inlineRuns.length > 0) {
        drawInlineRuns(inlineRuns, itemX, itemWidth, 10.5, 5.4, BODY_RGB);
      } else {
        y += 5.4;
      }

      y += 0.8;
      for (const nl of nestedLists) {
        renderList(nl, depth + 1);
      }
    });

    if (depth === 0) y += 2.5;
  };

  for (const token of tokens) {
    if (token.type === "space") {
      y += 2;
      continue;
    }

    if (token.type === "hr") {
      ensureSpace(8);
      doc.setDrawColor(...BORDER_RGB);
      doc.setLineWidth(0.3);
      doc.line(MARGIN_MM, y + 2, pageWidth - MARGIN_MM, y + 2);
      y += 6.5;
      continue;
    }

    if (token.type === "heading") {
      const h = token as Tokens.Heading;
      const fontSize = h.depth <= 1 ? 16 : h.depth === 2 ? 14 : h.depth === 3 ? 12 : 11;
      const lineHeight = h.depth <= 2 ? 6.5 : 5.6;
      const text = tokensToPlainText(h.tokens);

      // Orphan heading protection: keep heading with at least ~20 mm of following content.
      y += h.depth <= 2 ? 4 : 2.5;
      ensureSpace(lineHeight + 20);

      doc.setFont(fontFamily, "bold");
      doc.setFontSize(fontSize);
      doc.setTextColor(...TITLE_RGB);
      const wrapped = doc.splitTextToSize(text, contentWidth) as string[];
      for (const line of wrapped) {
        doc.text(line, MARGIN_MM, y);
        y += lineHeight;
      }
      y += 2;
      continue;
    }

    if (token.type === "paragraph") {
      const p = token as Tokens.Paragraph;
      drawInlineRuns(extractInlineRuns(p.tokens), MARGIN_MM, contentWidth, 10.5, 5.4, BODY_RGB);
      y += 2.8;
      continue;
    }

    if (token.type === "list") {
      renderList(token as Tokens.List, 0);
      continue;
    }

    if (token.type === "blockquote") {
      const bq = token as Tokens.Blockquote;
      const bqText = bq.tokens
        .map((sub) =>
          "tokens" in sub && Array.isArray(sub.tokens)
            ? tokensToPlainText(sub.tokens)
            : "text" in sub && typeof sub.text === "string"
              ? sub.text
              : "",
        )
        .filter(Boolean)
        .join("\n");

      doc.setFont(fontFamily, "italic");
      doc.setFontSize(10.2);
      const wrapped = doc.splitTextToSize(bqText, contentWidth - 10) as string[];
      const boxH = wrapped.length * 5.2 + 5;
      ensureSpace(boxH + 2);

      doc.setFillColor(...ALT_ROW_RGB);
      doc.rect(MARGIN_MM, y - 3.5, contentWidth, boxH, "F");
      doc.setFillColor(...ACCENT_RGB);
      doc.rect(MARGIN_MM, y - 3.5, 1.2, boxH, "F");
      doc.setTextColor(...MUTED_RGB);
      for (const line of wrapped) {
        doc.text(line, MARGIN_MM + 5, y + 0.5);
        y += 5.2;
      }
      y += 4;
      continue;
    }

    if (token.type === "code") {
      const codeTok = token as Tokens.Code;
      const rawLines = codeTok.text.replace(/\r\n/g, "\n").split("\n");
      doc.setFont("courier", "normal");
      doc.setFontSize(8.8);
      const wrapped: string[] = [];
      for (const cl of rawLines) {
        wrapped.push(...(doc.splitTextToSize(cl || " ", contentWidth - 8) as string[]));
      }

      const lh = 4.3;
      const pad = 3.5;
      let idx = 0;
      while (idx < wrapped.length) {
        const avail = Math.max(1, Math.floor((bottomLimit - y - pad * 2) / lh));
        if (y + pad * 2 + lh > bottomLimit) {
          addPage();
          continue;
        }
        const slice = wrapped.slice(idx, idx + avail);
        const boxH = slice.length * lh + pad * 2;
        doc.setFillColor(246, 246, 248);
        doc.setDrawColor(...BORDER_RGB);
        doc.roundedRect(MARGIN_MM, y - 3, contentWidth, boxH, 2, 2, "FD");
        doc.setTextColor(39, 39, 42);
        let cy = y + pad - 0.2;
        for (const s of slice) {
          doc.text(s, MARGIN_MM + 4, cy);
          cy += lh;
        }
        y += boxH + 3.5;
        idx += slice.length;
      }
      continue;
    }

    if (token.type === "table") {
      const tbl = token as Tokens.Table;
      const head = [tbl.header.map((cell) => tokensToPlainText(cell.tokens))];
      const body = tbl.rows.map((row) =>
        row.map((cell) => tokensToPlainText(cell.tokens)),
      );

      ensureSpace(22);
      autoTable(doc, {
        startY: y,
        head,
        body,
        theme: "grid",
        showHead: "everyPage",
        rowPageBreak: "avoid",
        margin: { left: MARGIN_MM, right: MARGIN_MM, top: MARGIN_MM, bottom: MARGIN_MM + 4 },
        styles: {
          font: fontFamily,
          fontSize: 9.2,
          textColor: BODY_RGB,
          lineColor: BORDER_RGB,
          lineWidth: 0.2,
          cellPadding: 2.5,
          overflow: "linebreak",
          valign: "top",
        },
        headStyles: {
          fillColor: ACCENT_RGB,
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 9.2,
          cellPadding: 2.8,
        },
        alternateRowStyles: {
          fillColor: ALT_ROW_RGB,
        },
      });

      const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
      y = (typeof finalY === "number" ? finalY : y) + 7;
    }
  }

  // --- Footer Page Numbers ("Page X of Y") ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED_RGB);
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 9,
      { align: "center" },
    );
  }

  const finalFilename =
    filename && filename.trim()
      ? filename.trim().endsWith(".pdf")
        ? filename.trim()
        : `${filename.trim()}.pdf`
      : `document-${formatIsoDate(date)}.pdf`;

  const arrayBuffer = doc.output("arraybuffer");
  return {
    bytes: scrubPdfBrandingMetadata(new Uint8Array(arrayBuffer)),
    filename: finalFilename,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Builds a clean A4 HTML document with Noto Sans Devanagari + Aura editorial styles
 * for accurate OpenType/HarfBuzz shaping of Hindi conjuncts, matras, and `₹` via browser print-to-PDF.
 */
export function buildEditorialPrintHtml({
  content,
  title,
  date = new Date(),
}: {
  content: string;
  title?: string;
  date?: Date;
}): string {
  const { docTitle, tokens } = resolveTitleAndTokens(content, title);
  const landscape = hasWideTable(tokens);
  const bodyHtml = marked.parser(tokens) as string;
  // Strip any raw <script>/<iframe>/on* handlers that might appear in pasted content.
  const safeBody = bodyHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*["'][^"']*["']/gi, "");

  const readableDate = date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return `<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docTitle)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700&family=Noto+Sans:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  @page {
    size: A4 ${landscape ? "landscape" : "portrait"};
    margin: 18mm;
  }
  * { box-sizing: border-box; }
  body {
    font-family: 'Noto Sans', 'Noto Sans Devanagari', sans-serif;
    color: #1F2937;
    font-size: 10.5pt;
    line-height: 1.5;
    margin: 0;
  }
  .doc-title {
    font-size: 22pt;
    font-weight: 700;
    color: #111827;
    margin: 0 0 4pt 0;
  }
  .doc-meta {
    font-size: 9pt;
    color: #6B7280;
    margin: 0 0 8pt 0;
    padding-bottom: 6pt;
    border-bottom: 1.5pt solid #4F46E5;
  }
  h2 { font-size: 14pt; color: #111827; margin: 14pt 0 6pt; break-after: avoid; }
  h3 { font-size: 12pt; color: #111827; margin: 10pt 0 4pt; break-after: avoid; }
  p { margin: 0 0 7pt; }
  ul, ol { margin: 4pt 0 8pt; padding-left: 18pt; }
  li { margin-bottom: 3pt; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 10pt 0;
    font-size: 9.2pt;
  }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th {
    background: #4F46E5 !important;
    color: #FFFFFF !important;
    font-weight: 700;
    text-align: left;
    padding: 6pt 7pt;
    border: 0.5pt solid #E2E8F0;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  td {
    padding: 5.5pt 7pt;
    border: 0.5pt solid #E2E8F0;
    vertical-align: top;
  }
  tbody tr:nth-child(even) td {
    background: #F8FAFC !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    background: #F1F5F9;
    padding: 1pt 3pt;
    border-radius: 3pt;
    font-size: 9pt;
  }
  pre {
    background: #F6F6F8;
    border: 0.5pt solid #E2E8F0;
    padding: 8pt;
    border-radius: 5pt;
    white-space: pre-wrap;
  }
  blockquote {
    border-left: 2.5pt solid #4F46E5;
    background: #F8FAFC;
    margin: 8pt 0;
    padding: 6pt 10pt;
    color: #4B5563;
  }
</style>
</head>
<body>
  <h1 class="doc-title">${escapeHtml(docTitle)}</h1>
  <p class="doc-meta">${escapeHtml(readableDate)}</p>
  ${safeBody}
</body>
</html>`;
}

/**
 * Opens the HarfBuzz-shaped A4 print-to-PDF sheet so Hindi/Devanagari conjuncts and matras
 * shape accurately using Noto Sans Devanagari.
 */
export function exportDevanagariPdfViaPrint(options: ExportPdfOptions): void {
  if (typeof window === "undefined") return;
  const html = buildEditorialPrintHtml(options);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.srcdoc = html;
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      try {
        document.body.removeChild(iframe);
      } catch {
        // Ignore cleanup errors.
      }
    }, 1500);
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    const triggerPrint = () => {
      try {
        win.focus();
        win.print();
      } finally {
        cleanup();
      }
    };
    const fonts = win.document.fonts;
    if (fonts?.ready) {
      void fonts.ready.then(() => window.setTimeout(triggerPrint, 120));
    } else {
      window.setTimeout(triggerPrint, 250);
    }
  };
}

export async function exportMessageToPdf(options: ExportPdfOptions): Promise<string> {
  const filename =
    options.filename && options.filename.trim()
      ? options.filename.trim().endsWith(".pdf")
        ? options.filename.trim()
        : `${options.filename.trim()}.pdf`
      : `document-${formatIsoDate(options.date ?? new Date())}.pdf`;

  // Route Hindi/Devanagari documents through browser/HarfBuzz print-to-PDF so conjuncts & matras shape accurately.
  if (typeof window !== "undefined" && hasDevanagari(options.content)) {
    exportDevanagariPdfViaPrint({ ...options, filename });
    return filename;
  }

  const { bytes } = await generatePdfBytes({ ...options, filename });
  const blob = new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: "application/pdf" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

// =============================================================================
// PDF Generation Protocol Fixed Template Renderer
// Renders strictly from validated ProtocolPdfDocOk JSON — never raw chat replies.
// Rules:
//   - A4 page, 18 mm margins.
//   - Landscape when any table has 4+ columns (or orientation === "landscape").
//   - One font family (Noto Sans; Noto Sans Devanagari for Hindi).
//   - Title 22 pt, headings 14 pt, body 10.5 pt, table 9.5 pt.
//   - One accent color (#4F46E5) for the title rule and table header.
//   - Repeated table headers per page, unsplit rows, orphan-heading guard.
//   - Page numbers ONLY when there are 2 or more pages.
//   - Same app-supplied local date in both the document and filename.
// =============================================================================

export interface ProtocolPdfRenderOptions {
  doc: ProtocolPdfDocOk;
  localDate: string;
  filename?: string;
  themeId?: ExportThemeId;
  fontData?: ExportFontBundle;
}

export function protocolDocHasDevanagari(doc: ProtocolPdfDocOk): boolean {
  if (DEVANAGARI_RE.test(doc.title) || (doc.subtitle && DEVANAGARI_RE.test(doc.subtitle))) {
    return true;
  }
  for (const b of doc.blocks) {
    if (b.kind === "heading" || b.kind === "paragraph") {
      if (DEVANAGARI_RE.test(b.text)) return true;
    } else if (b.kind === "bullets") {
      if (b.items.some((item) => DEVANAGARI_RE.test(item))) return true;
    } else if (b.kind === "table") {
      if (
        b.columns.some((c) => DEVANAGARI_RE.test(c)) ||
        b.rows.some((r) => r.some((cell) => DEVANAGARI_RE.test(cell)))
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function generateProtocolPdfBytes({
  doc: spec,
  localDate,
  filename,
  themeId = DEFAULT_EXPORT_THEME,
  fontData,
}: ProtocolPdfRenderOptions): Promise<{ bytes: Uint8Array; filename: string }> {
  const [{ jsPDF }, autoTableMod, resolvedFonts] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    fontData ? Promise.resolve(fontData) : loadBrowserNotoFonts(),
  ]);
  const autoTable = autoTableMod.default;
  const theme = getExportTheme(themeId);

  const accentRgb: [number, number, number] = [...theme.accentRgb];
  const tintRgb: [number, number, number] = [...theme.tintRgb];
  const textRgb: [number, number, number] = [...theme.textRgb];
  const mutedRgb: [number, number, number] = [...theme.mutedRgb];
  const borderRgb: [number, number, number] = [...theme.borderRgb];
  const margin = PDF_DESIGN.marginMm;
  const pt4 = (PDF_DESIGN.spaceStepPt * 25.4) / 72; // 4 pt step in mm (~1.41 mm)

  const landscape = shouldUseLandscape(spec);
  const pdf = new jsPDF({
    orientation: landscape ? "landscape" : "portrait",
    unit: "mm",
    format: "a4",
  });

  pdf.setProperties({
    title: spec.title,
    author: "",
    subject: "",
    creator: "",
    keywords: "",
  });

  const fonts = registerNotoFonts(pdf, resolvedFonts);
  const headingFont = theme.headingFontKey === "NotoSerif" ? fonts.serif : fonts.sans;
  const bodyFont = fonts.sans;
  pdf.setFont(bodyFont, "normal");

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - margin - pt4 * 4;

  let y = margin;

  const addPage = () => {
    pdf.addPage();
    y = margin;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      addPage();
    }
  };

  // --- Title (22 pt, accent color, theme heading font) + optional subtitle + single local date + thin accent rule ---
  pdf.setFont(headingFont, "bold");
  pdf.setFontSize(PDF_DESIGN.titlePt);
  pdf.setTextColor(...accentRgb);
  const titleLines = pdf.splitTextToSize(spec.title, contentWidth) as string[];
  for (const line of titleLines) {
    pdf.text(line, margin, y + 6);
    y += pt4 * 6.5;
  }

  const displayDate = formatProtocolDisplayDate(localDate);
  const metaText = spec.subtitle ? `${spec.subtitle} · ${displayDate}` : displayDate;
  y += pt4;
  pdf.setFont(bodyFont, "normal");
  pdf.setFontSize(PDF_DESIGN.metaPt);
  pdf.setTextColor(...mutedRgb);
  const metaLines = pdf.splitTextToSize(metaText, contentWidth) as string[];
  for (const line of metaLines) {
    pdf.text(line, margin, y + 3);
    y += pt4 * 3.2;
  }
  y += pt4 * 1.5;

  pdf.setDrawColor(...accentRgb);
  pdf.setLineWidth(0.45);
  pdf.line(margin, y, pageWidth - margin, y);
  y += pt4 * 5;

  // --- Structured Blocks (left-aligned, spacing in 4 pt steps, no heavy boxes) ---
  for (let i = 0; i < spec.blocks.length; i += 1) {
    const block = spec.blocks[i]!;

    if (block.kind === "heading") {
      // More space above a heading than below it + orphan-heading protection.
      if (i > 0) y += pt4 * 3;
      const lineHeight = pt4 * 4.5;
      ensureSpace(lineHeight + 22);
      pdf.setFont(headingFont, "bold");
      pdf.setFontSize(PDF_DESIGN.headingPt);
      pdf.setTextColor(...accentRgb);
      const wrapped = pdf.splitTextToSize(block.text, contentWidth) as string[];
      for (const line of wrapped) {
        pdf.text(line, margin, y);
        y += lineHeight;
      }
      y += pt4 * 1.5;
      continue;
    }

    if (block.kind === "paragraph") {
      pdf.setFont(bodyFont, "normal");
      pdf.setFontSize(PDF_DESIGN.bodyPt);
      pdf.setTextColor(...textRgb);
      const lineHeight = pt4 * 3.8;
      const wrapped = pdf.splitTextToSize(block.text, contentWidth) as string[];
      for (const line of wrapped) {
        ensureSpace(lineHeight);
        pdf.text(line, margin, y);
        y += lineHeight;
      }
      y += pt4 * 2;
      continue;
    }

    if (block.kind === "bullets") {
      const lineHeight = pt4 * 3.8;
      const itemX = margin + 4.5;
      const itemWidth = Math.max(40, contentWidth - 4.5);

      for (const item of block.items) {
        pdf.setFont(bodyFont, "normal");
        pdf.setFontSize(PDF_DESIGN.bodyPt);
        const wrapped = pdf.splitTextToSize(item, itemWidth) as string[];
        ensureSpace(lineHeight);
        pdf.setFont(bodyFont, "bold");
        pdf.setTextColor(...accentRgb);
        pdf.text("•", margin + 0.5, y);

        pdf.setFont(bodyFont, "normal");
        pdf.setTextColor(...textRgb);
        for (const line of wrapped) {
          ensureSpace(lineHeight);
          pdf.text(line, itemX, y);
          y += lineHeight;
        }
        y += pt4 * 0.7;
      }
      y += pt4 * 2;
      continue;
    }

    if (block.kind === "table") {
      ensureSpace(22);

      // Identify numeric columns so numbers right-align consistently (headers match column alignment).
      const numericCols = block.columns.map((_col, colIdx) => {
        const values = block.rows.map((r) => (r[colIdx] ?? "").trim()).filter(Boolean);
        return values.length > 0 && values.every((v) => isNumericCell(v));
      });

      autoTable(pdf, {
        startY: y,
        head: [block.columns],
        body: block.rows,
        theme: "plain",
        showHead: "everyPage",
        rowPageBreak: "avoid",
        margin: {
          left: margin,
          right: margin,
          top: margin,
          bottom: margin + pt4 * 4,
        },
        styles: {
          font: bodyFont,
          fontSize: PDF_DESIGN.tablePt,
          textColor: textRgb,
          lineColor: borderRgb,
          lineWidth: { top: 0, right: 0, bottom: 0.2, left: 0 },
          cellPadding: { top: 2.6, right: 3, bottom: 2.6, left: 3 },
          overflow: "linebreak",
          valign: "top",
          halign: "left",
        },
        headStyles: {
          fillColor: accentRgb,
          textColor: [255, 255, 255],
          font: bodyFont,
          fontStyle: "bold",
          fontSize: PDF_DESIGN.tablePt,
          lineWidth: { top: 0, right: 0, bottom: 0.35, left: 0 },
          lineColor: accentRgb,
          cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
        },
        alternateRowStyles: {
          fillColor: tintRgb,
        },
        didParseCell: (data) => {
          if (numericCols[data.column.index]) {
            data.cell.styles.halign = "right";
          }
        },
      });

      const finalY = (
        pdf as unknown as { lastAutoTable?: { finalY?: number } }
      ).lastAutoTable?.finalY;
      y = (typeof finalY === "number" ? finalY : y) + pt4 * 4;
    }
  }

  // --- Page numbers ONLY when there are 2 or more pages ---
  const totalPages = pdf.getNumberOfPages();
  if (totalPages >= 2) {
    for (let p = 1; p <= totalPages; p += 1) {
      pdf.setPage(p);
      pdf.setFont(bodyFont, "normal");
      pdf.setFontSize(PDF_DESIGN.pageNumberPt);
      pdf.setTextColor(...mutedRgb);
      pdf.text(`Page ${p} of ${totalPages}`, pageWidth / 2, pageHeight - 9, {
        align: "center",
      });
    }
  }

  const finalFilename =
    filename && filename.trim()
      ? filename.trim().endsWith(".pdf")
        ? filename.trim()
        : `${filename.trim()}.pdf`
      : buildProtocolFilename(spec.title, localDate);

  const arrayBuffer = pdf.output("arraybuffer");
  return {
    bytes: scrubPdfBrandingMetadata(new Uint8Array(arrayBuffer)),
    filename: finalFilename,
  };
}

/**
 * Builds an A4 HTML print sheet strictly from validated ProtocolPdfDocOk JSON
 * using the selected Design Protocol theme and Noto Sans Devanagari for Hindi shaping.
 */
export function buildProtocolPrintHtml(
  spec: ProtocolPdfDocOk,
  localDate: string,
  themeId: ExportThemeId = DEFAULT_EXPORT_THEME,
): string {
  const theme = getExportTheme(themeId);
  const landscape = shouldUseLandscape(spec);
  const displayDate = formatProtocolDisplayDate(localDate);
  const metaText = spec.subtitle
    ? `${spec.subtitle} · ${displayDate}`
    : displayDate;
  const headingFamily =
    theme.headingFont === "Noto Serif"
      ? "'Noto Serif', 'Noto Sans Devanagari', serif"
      : "'Noto Sans', 'Noto Sans Devanagari', sans-serif";

  const bodyParts: string[] = [];
  for (const b of spec.blocks) {
    if (b.kind === "heading") {
      bodyParts.push(`<h2>${escapeHtml(b.text)}</h2>`);
    } else if (b.kind === "paragraph") {
      bodyParts.push(`<p>${escapeHtml(b.text)}</p>`);
    } else if (b.kind === "bullets") {
      const itemsHtml = b.items.map((it) => `<li>${escapeHtml(it)}</li>`).join("");
      bodyParts.push(`<ul>${itemsHtml}</ul>`);
    } else if (b.kind === "table") {
      const numericCols = b.columns.map((_col, colIdx) => {
        const vals = b.rows.map((r) => (r[colIdx] ?? "").trim()).filter(Boolean);
        return vals.length > 0 && vals.every((v) => isNumericCell(v));
      });
      const thHtml = b.columns
        .map((c, idx) => `<th${numericCols[idx] ? ' class="num"' : ""}>${escapeHtml(c)}</th>`)
        .join("");
      const trHtml = b.rows
        .map(
          (row) =>
            `<tr>${row
              .map((cell, idx) => `<td${numericCols[idx] ? ' class="num"' : ""}>${escapeHtml(cell)}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      bodyParts.push(`<table><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table>`);
    }
  }

  return `<!DOCTYPE html>
<html lang="${protocolDocHasDevanagari(spec) ? "hi" : "en"}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(spec.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700&family=Noto+Sans:wght@400;600;700&family=Noto+Serif:wght@600;700&display=swap" rel="stylesheet" />
<style>
  @page {
    size: A4 ${landscape ? "landscape" : "portrait"};
    margin: 18mm;
  }
  * { box-sizing: border-box; }
  body {
    background: #FFFFFF;
    font-family: 'Noto Sans', 'Noto Sans Devanagari', sans-serif;
    color: ${theme.textHex};
    font-size: 10.5pt;
    line-height: 1.5;
    margin: 0;
  }
  .doc-title {
    font-family: ${headingFamily};
    font-size: 22pt;
    font-weight: 700;
    color: ${theme.accentHex};
    margin: 0 0 4pt 0;
  }
  .doc-meta {
    font-size: 9.5pt;
    color: ${theme.mutedHex};
    margin: 0 0 12pt 0;
    padding-bottom: 6pt;
    border-bottom: 1.25pt solid ${theme.accentHex};
  }
  h2 {
    font-family: ${headingFamily};
    font-size: 14pt;
    color: ${theme.accentHex};
    margin: 16pt 0 6pt;
    break-after: avoid;
  }
  p { margin: 0 0 8pt; }
  ul { margin: 4pt 0 8pt; padding-left: 16pt; }
  li { margin-bottom: 4pt; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 8pt 0 12pt;
    font-size: 9.5pt;
  }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th {
    background: ${theme.accentHex} !important;
    color: #FFFFFF !important;
    font-weight: 700;
    text-align: left;
    padding: 7pt 8pt;
    border-bottom: 1pt solid ${theme.accentHex};
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  td {
    padding: 6.5pt 8pt;
    border-bottom: 0.5pt solid ${theme.borderHex};
    vertical-align: top;
    text-align: left;
  }
  th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) td {
    background: ${theme.tintHex} !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
</style>
</head>
<body>
  <h1 class="doc-title">${escapeHtml(spec.title)}</h1>
  <p class="doc-meta">${escapeHtml(metaText)}</p>
  ${bodyParts.join("\n")}
</body>
</html>`;
}

function printHtmlViaHiddenIframe(html: string): void {
  if (typeof window === "undefined") return;
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.srcdoc = html;
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      try {
        document.body.removeChild(iframe);
      } catch {
        // Ignore cleanup errors.
      }
    }, 1500);
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    const triggerPrint = () => {
      try {
        win.focus();
        win.print();
      } finally {
        cleanup();
      }
    };
    const fonts = win.document.fonts;
    if (fonts?.ready) {
      void fonts.ready.then(() => window.setTimeout(triggerPrint, 120));
    } else {
      window.setTimeout(triggerPrint, 250);
    }
  };
}

export async function exportProtocolPdf(
  options: ProtocolPdfRenderOptions,
): Promise<string> {
  const filename =
    options.filename && options.filename.trim()
      ? options.filename.trim().endsWith(".pdf")
        ? options.filename.trim()
        : `${options.filename.trim()}.pdf`
      : buildProtocolFilename(options.doc.title, options.localDate);

  if (typeof window !== "undefined" && protocolDocHasDevanagari(options.doc)) {
    printHtmlViaHiddenIframe(
      buildProtocolPrintHtml(options.doc, options.localDate, options.themeId),
    );
    return filename;
  }

  const { bytes } = await generateProtocolPdfBytes({ ...options, filename });
  const blob = new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: "application/pdf" },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
