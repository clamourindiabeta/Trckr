"use client";

import { useState } from "react";
import {
  downloadGeneratedFile,
  formatApproxFileSize,
  isPreviewableFormat,
  type GeneratedFileBlock,
} from "@/lib/file-exporter";
import { cn } from "@/lib/utils/cn";

export interface GeneratedFileCardProps {
  file: GeneratedFileBlock;
  dark?: boolean;
  onOpen?: () => void;
  onDownloaded?: (filename: string) => void;
  onError?: (message: string) => void;
}

function badgeColors(format: string, dark: boolean): string {
  const ext = format.toLowerCase();
  if (ext === "pdf") {
    return dark
      ? "bg-rose-500/15 text-rose-300 ring-rose-400/25"
      : "bg-rose-50 text-rose-700 ring-rose-200";
  }
  if (ext === "docx" || ext === "doc") {
    return dark
      ? "bg-sky-500/15 text-sky-300 ring-sky-400/25"
      : "bg-sky-50 text-sky-700 ring-sky-200";
  }
  if (ext === "sql") {
    return dark
      ? "bg-amber-500/15 text-amber-300 ring-amber-400/25"
      : "bg-amber-50 text-amber-700 ring-amber-200";
  }
  if (ext === "csv" || ext === "xlsx" || ext === "xls") {
    return dark
      ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25"
      : "bg-emerald-50 text-emerald-700 ring-emerald-200";
  }
  if (["json", "js", "ts", "tsx", "jsx", "py", "html", "css", "xml"].includes(ext)) {
    return dark
      ? "bg-violet-500/15 text-violet-300 ring-violet-400/25"
      : "bg-violet-50 text-violet-700 ring-violet-200";
  }
  return dark
    ? "bg-slate-700/60 text-slate-200 ring-white/10"
    : "bg-neutral-100 text-neutral-700 ring-black/[0.08]";
}

export function GeneratedFileCard({
  file,
  dark = false,
  onOpen,
  onDownloaded,
  onError,
}: GeneratedFileCardProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const canPreview = isPreviewableFormat(file.format);
  const sizeLabel = formatApproxFileSize(file.content);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const savedName = await downloadGeneratedFile(file.name, file.format, file.content);
      setDownloaded(true);
      onDownloaded?.(savedName);
      window.setTimeout(() => setDownloaded(false), 2200);
    } catch {
      onError?.(`Could not export "${file.name}". Please try again.`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className={cn(
        "mt-2 flex flex-col overflow-hidden rounded-2xl border transition-colors",
        dark
          ? "border-white/10 bg-[#13161C]"
          : "border-[var(--divider)]/80 bg-[var(--paper)]/55",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className={cn(
              "inline-flex h-9 min-w-[42px] shrink-0 items-center justify-center rounded-xl px-1.5 text-[10px] font-bold uppercase tracking-wide ring-1",
              badgeColors(file.format, dark),
            )}
          >
            {file.format.slice(0, 4)}
          </span>
          <div className="min-w-0">
            <p
              className={cn(
                "truncate text-[13px] font-semibold leading-tight",
                dark ? "text-[#E5E7EB]" : "text-ink",
              )}
              title={file.name}
            >
              {file.name}
            </p>
            <p
              className={cn(
                "mt-0.5 text-[11px]",
                dark ? "text-slate-400" : "text-muted",
              )}
            >
              {file.format.toUpperCase()} · {sizeLabel}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-[11px] font-semibold transition cursor-pointer",
                dark
                  ? "border-white/15 bg-[#1B1F27] text-zinc-100 hover:bg-[#252A35]"
                  : "border-[var(--divider)] bg-white text-ink hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]",
              )}
            >
              Open
            </button>
          ) : null}

          {canPreview ? (
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-[11px] font-semibold transition cursor-pointer",
                dark
                  ? "border-white/10 bg-[#1B1F27] text-slate-300 hover:bg-[#232834] hover:text-white"
                  : "border-[var(--divider)] bg-white text-ink hover:bg-neutral-50",
              )}
            >
              {previewOpen ? "Hide" : "Preview"}
            </button>
          ) : null}

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[11px] font-semibold shadow-xs transition disabled:opacity-55 cursor-pointer",
              dark
                ? "bg-white text-[#0F1115] hover:bg-slate-200"
                : "bg-[var(--accent-primary)] text-white hover:opacity-92",
            )}
          >
            {downloaded ? (
              <>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5"
                >
                  <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                </svg>
                <span>Saved</span>
              </>
            ) : (
              <>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-3.5 w-3.5"
                >
                  <path d="M10 3v9.5" />
                  <path d="M6.5 9.2L10 12.7l3.5-3.5" />
                  <path d="M4 14.5v1.3A1.7 1.7 0 0 0 5.7 17.5h8.6a1.7 1.7 0 0 0 1.7-1.7v-1.3" />
                </svg>
                <span>{downloading ? "Saving…" : "Download"}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {previewOpen && canPreview ? (
        <pre
          className={cn(
            "max-h-60 overflow-auto border-t p-3 text-[11.5px] leading-relaxed",
            dark
              ? "border-white/10 bg-[#0F1115] text-slate-300"
              : "border-[var(--divider)]/70 bg-white text-neutral-800",
          )}
        >
          <code>{file.content}</code>
        </pre>
      ) : null}
    </div>
  );
}
