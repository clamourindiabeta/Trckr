// Universal client-side file exporter for Aura AI Chat.
// Parses :::file{name="..." format="..."}...::: blocks and triggers real browser/WebView downloads.

import { exportMessageToPdf } from "@/lib/ai/export-pdf";

export interface GeneratedFileBlock {
  id: string;
  name: string;
  format: string;
  content: string;
}

export interface ParsedFileResponse {
  cleanText: string;
  files: GeneratedFileBlock[];
  hasPendingFile: boolean;
  hasTruncatedFile?: boolean;
}

const MIME_MAP: Record<string, string> = {
  txt: "text/plain;charset=utf-8",
  sql: "application/sql;charset=utf-8",
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  markdown: "text/markdown;charset=utf-8",
  html: "text/html;charset=utf-8",
  htm: "text/html;charset=utf-8",
  css: "text/css;charset=utf-8",
  js: "application/javascript;charset=utf-8",
  mjs: "application/javascript;charset=utf-8",
  ts: "application/typescript;charset=utf-8",
  tsx: "application/typescript;charset=utf-8",
  jsx: "application/javascript;charset=utf-8",
  py: "text/x-python;charset=utf-8",
  xml: "application/xml;charset=utf-8",
  yaml: "application/x-yaml;charset=utf-8",
  yml: "application/x-yaml;charset=utf-8",
  sh: "application/x-sh;charset=utf-8",
  svg: "image/svg+xml;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

function sanitizeFilename(rawName: string, rawFormat: string): { filename: string; ext: string } {
  const cleanFormat = rawFormat.trim().toLowerCase().replace(/^\./, "").replace(/[^a-z0-9]/g, "");
  const base = rawName
    .trim()
    .replace(/[/\\:*?"<>|]/g, "-")
    .replace(/^\.+/, "")
    .replace(/\s+/g, "-")
    .slice(0, 100);

  const extMatch = base.match(/\.([a-z0-9]+)$/i);
  const ext = cleanFormat || (extMatch?.[1]?.toLowerCase() ?? "txt");
  const safeBase = base || `aura-file.${ext}`;
  const filename = safeBase.toLowerCase().endsWith(`.${ext}`)
    ? safeBase
    : `${safeBase.replace(/\.[a-z0-9]+$/i, "")}.${ext}`;
  return { filename, ext };
}

function titleFromFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[a-z0-9]+$/i, "");
  return (
    withoutExt
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase()) || "Document"
  );
}

export function formatApproxFileSize(content: string): string {
  const bytes = new TextEncoder().encode(content).length;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/**
 * Extracts `:::file{name="..." format="..."}...:::` blocks from assistant output.
 * Supports single- or double-quoted attributes and optional whitespace before closing `:::`.
 * NEVER leaks raw `:::file{...}` syntax or truncated HTML/code into `cleanText` — if a block
 * is unclosed while streaming it sets `hasPendingFile: true`, and if unclosed after completion
 * it sets `hasTruncatedFile: true` while safely closing the preview payload.
 */
export function parseGeneratedFiles(rawText: string, streaming = false): ParsedFileResponse {
  if (!rawText.includes(":::file{")) {
    return { cleanText: rawText, files: [], hasPendingFile: false, hasTruncatedFile: false };
  }

  const files: GeneratedFileBlock[] = [];
  const blockRe = /:::file\{([^}\n]+)\}\r?\n?([\s\S]*?)\r?\n?:::(?=\s|$)/g;

  let clean = rawText.replace(blockRe, (_full, attrStr: string, body: string) => {
    const nameMatch = attrStr.match(/\bname\s*=\s*["']([^"']+)["']/i);
    const fmtMatch = attrStr.match(/\bformat\s*=\s*["']([^"']+)["']/i);
    const rawName = nameMatch?.[1] ?? `document-${files.length + 1}.txt`;
    const rawFmt = fmtMatch?.[1] ?? "";
    const { filename, ext } = sanitizeFilename(rawName, rawFmt);
    files.push({
      id: `file-${files.length}-${filename}`,
      name: filename,
      format: ext,
      content: body.replace(/^\r?\n/, "").replace(/\r?\n$/, ""),
    });
    return "";
  });

  let hasPendingFile = false;
  let hasTruncatedFile = false;
  const openIdx = clean.indexOf(":::file{");
  if (openIdx !== -1) {
    const tail = clean.slice(openIdx);
    clean = clean.slice(0, openIdx);

    if (streaming) {
      hasPendingFile = true;
    } else {
      hasTruncatedFile = true;
      const openMatch = /^:::file\{([^}\n]+)\}\r?\n?([\s\S]*)$/.exec(tail);
      if (openMatch) {
        const attrStr = openMatch[1] ?? "";
        const partialBody = (openMatch[2] ?? "").replace(/^\r?\n/, "").trimEnd();
        const nameMatch = attrStr.match(/\bname\s*=\s*["']([^"']+)["']/i);
        const fmtMatch = attrStr.match(/\bformat\s*=\s*["']([^"']+)["']/i);
        const rawName = nameMatch?.[1] ?? `document-${files.length + 1}.txt`;
        const rawFmt = fmtMatch?.[1] ?? "";
        const { filename, ext } = sanitizeFilename(rawName, rawFmt);
        if (partialBody.length > 0) {
          files.push({
            id: `file-${files.length}-${filename}`,
            name: filename,
            format: ext,
            content: partialBody,
          });
        }
      }
    }
  }

  return {
    cleanText: clean.replace(/\n{3,}/g, "\n\n").trim(),
    files,
    hasPendingFile,
    hasTruncatedFile,
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stripInlineMdForDocx(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function downloadDocxFile(filename: string, content: string): Promise<string> {
  try {
    const docx = await import("docx");
    const { Document, HeadingLevel, Packer, Paragraph, TextRun } = docx;
    const lines = content.replace(/\r\n/g, "\n").split("\n");
    const children: InstanceType<typeof Paragraph>[] = [];

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        children.push(new Paragraph({ text: "" }));
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        const level =
          hMatch[1]!.length === 1
            ? HeadingLevel.HEADING_1
            : hMatch[1]!.length === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3;
        children.push(
          new Paragraph({
            heading: level,
            spacing: { before: 180, after: 80 },
            children: [new TextRun({ text: stripInlineMdForDocx(hMatch[2]!), bold: true })],
          }),
        );
        continue;
      }

      const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            children: [new TextRun({ text: stripInlineMdForDocx(bulletMatch[1]!) })],
          }),
        );
        continue;
      }

      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [new TextRun({ text: stripInlineMdForDocx(trimmed) })],
        }),
      );
    }

    const doc = new Document({
      sections: [
        {
          properties: {},
          children: children.length > 0 ? children : [new Paragraph({ text: "" })],
        },
      ],
    });
    const blob = await Packer.toBlob(doc);
    triggerBlobDownload(blob, filename);
    return filename;
  } catch {
    // Graceful HTML-based Word fallback if docx fails to load dynamically.
    const docFilename = filename.replace(/\.docx$/i, ".doc");
    const htmlBody = content
      .split(/\r?\n/)
      .map((line) => `<p>${escapeHtml(stripInlineMdForDocx(line)) || "&nbsp;"}</p>`)
      .join("\n");
    const docHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(
      titleFromFilename(filename),
    )}</title></head><body>${htmlBody}</body></html>`;
    const blob = new Blob([docHtml], { type: "application/msword;charset=utf-8" });
    triggerBlobDownload(blob, docFilename);
    return docFilename;
  }
}

/**
 * Generates and triggers an immediate client-side download for any requested file type.
 */
export async function downloadGeneratedFile(
  rawFilename: string,
  rawFormat: string,
  content: string,
): Promise<string> {
  const { filename, ext } = sanitizeFilename(rawFilename, rawFormat);

  if (ext === "pdf") {
    return exportMessageToPdf({
      content,
      title: titleFromFilename(filename),
      filename,
    });
  }

  if (ext === "docx") {
    return downloadDocxFile(filename, content);
  }

  const mime = MIME_MAP[ext] ?? "text/plain;charset=utf-8";
  const blob = new Blob([content], { type: mime });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function isPreviewableFormat(format: string): boolean {
  const ext = format.toLowerCase().replace(/^\./, "");
  return ext !== "pdf" && ext !== "docx" && ext !== "xlsx" && ext !== "xls";
}
