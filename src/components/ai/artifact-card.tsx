"use client";

import { useState, type MouseEvent } from "react";
import type { ChatArtifact } from "@/lib/ai/artifacts";
import { readStoredExportTheme } from "@/lib/ai/export-design";
import { exportProtocolPdf } from "@/lib/ai/export-pdf";
import { exportProtocolPpt } from "@/lib/ai/export-ppt";
import {
  downloadGeneratedFile,
  formatApproxFileSize,
} from "@/lib/file-exporter";
import { cn } from "@/lib/utils/cn";

export interface ArtifactCardProps {
  artifact: ChatArtifact;
  active?: boolean;
  dark?: boolean;
  onOpen: (artifact: ChatArtifact) => void;
  onDownloaded?: (filename: string) => void;
  onError?: (message: string) => void;
}

function getBadgeStyle(artifact: ChatArtifact, dark: boolean): string {
  const ext = (artifact.filename.split(".").pop() || artifact.language || "").toLowerCase();
  if (ext === "pdf" || artifact.kind === "pdf") {
    return dark
      ? "bg-rose-500/15 text-rose-300 ring-rose-400/20"
      : "bg-rose-50 text-rose-700 ring-rose-200/80";
  }
  if (ext === "pptx" || ext === "ppt" || artifact.pptDeck) {
    return dark
      ? "bg-orange-500/15 text-orange-300 ring-orange-400/20"
      : "bg-orange-50 text-orange-700 ring-orange-200/80";
  }
  if (ext === "docx" || ext === "doc") {
    return dark
      ? "bg-sky-500/15 text-sky-300 ring-sky-400/20"
      : "bg-sky-50 text-sky-700 ring-sky-200/80";
  }
  if (ext === "html" || ext === "htm" || artifact.kind === "html") {
    return dark
      ? "bg-orange-500/15 text-orange-300 ring-orange-400/20"
      : "bg-orange-50 text-orange-700 ring-orange-200/80";
  }
  if (ext === "sql") {
    return dark
      ? "bg-amber-500/15 text-amber-300 ring-amber-400/20"
      : "bg-amber-50 text-amber-700 ring-amber-200/80";
  }
  if (ext === "svg" || ext === "csv" || ext === "xlsx" || ext === "xls") {
    return dark
      ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/20"
      : "bg-emerald-50 text-emerald-700 ring-emerald-200/80";
  }
  if (["jsx", "tsx", "react", "md", "markdown", "json", "py", "ts", "js"].includes(ext)) {
    return dark
      ? "bg-violet-500/15 text-violet-300 ring-violet-400/20"
      : "bg-violet-50 text-violet-700 ring-violet-200/80";
  }
  return dark
    ? "bg-white/10 text-zinc-200 ring-white/10"
    : "bg-neutral-100 text-neutral-700 ring-black/[0.06]";
}

function getBadgeLabel(artifact: ChatArtifact): string {
  const ext = (artifact.filename.split(".").pop() || artifact.language || "file")
    .toUpperCase()
    .slice(0, 4);
  return ext;
}

export function ArtifactCard({
  artifact,
  active = false,
  dark = false,
  onOpen,
  onDownloaded,
  onError,
}: ArtifactCardProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const extLabel = getBadgeLabel(artifact);
  const sizeLabel = formatApproxFileSize(artifact.content);

  const handleDownload = async (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (downloading) return;
    setDownloading(true);
    try {
      const themeId = readStoredExportTheme();
      const saved =
        artifact.pptDeck
          ? await exportProtocolPpt({
              deck: artifact.pptDeck,
              localDate: artifact.localDate,
              filename: artifact.filename,
              themeId,
            })
          : artifact.protocolDoc && artifact.localDate
            ? await exportProtocolPdf({
                doc: artifact.protocolDoc,
                localDate: artifact.localDate,
                filename: artifact.filename,
                themeId,
              })
            : await downloadGeneratedFile(
                artifact.filename,
                artifact.filename.split(".").pop() || artifact.language || "txt",
                artifact.content,
              );
      setDownloaded(true);
      onDownloaded?.(saved);
      window.setTimeout(() => setDownloaded(false), 1800);
    } catch {
      onError?.(`Could not download ${artifact.filename}.`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(artifact)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(artifact);
        }
      }}
      title={`Open ${artifact.filename}`}
      className={cn(
        "group my-1 flex w-fit max-w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors sm:min-w-[280px] sm:max-w-[360px]",
        dark
          ? active
            ? "border-sky-400/50 bg-[#252A35]"
            : "border-white/10 bg-[#1B1F27] hover:bg-[#252A35]"
          : active
            ? "border-[var(--accent-primary)]/45 bg-[var(--accent-primary)]/5"
            : "border-[var(--divider)]/85 bg-white hover:bg-[var(--paper)]/70 shadow-[0_1px_3px_rgba(15,23,42,0.04)]",
      )}
    >
      {/* Left: rounded-square type badge */}
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex h-9 min-w-[40px] shrink-0 items-center justify-center rounded-lg px-1.5 text-[10px] font-bold uppercase tracking-wide ring-1",
          getBadgeStyle(artifact, dark),
        )}
      >
        {extLabel}
      </span>

      {/* Middle: filename + compact metadata */}
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "truncate text-sm font-medium leading-tight",
            dark ? "text-zinc-100" : "text-ink",
          )}
        >
          {artifact.filename}
        </p>
        <p
          className={cn(
            "mt-0.5 flex items-center gap-1.5 truncate text-xs",
            dark ? "text-zinc-400" : "text-muted",
          )}
        >
          {artifact.streaming ? (
            <>
              <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-400" aria-hidden="true" />
              <span>Generating…</span>
            </>
          ) : (
            <span>
              {extLabel} · {sizeLabel}
            </span>
          )}
        </p>
      </div>

      {/* Right: compact Preview + Download actions */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(artifact);
          }}
          aria-label={`Preview ${artifact.filename}`}
          title="Preview"
          className={cn(
            "inline-flex h-7 items-center rounded-lg px-2 text-[11px] font-medium transition cursor-pointer",
            dark
              ? "text-zinc-300 hover:bg-white/10 hover:text-white"
              : "text-neutral-600 hover:bg-black/[0.06] hover:text-ink",
          )}
        >
          Preview
        </button>
        <button
          type="button"
          disabled={downloading || artifact.streaming}
          onClick={(e) => void handleDownload(e)}
          aria-label="Download file"
          title="Download"
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-35 cursor-pointer",
            dark
              ? "text-zinc-300 hover:bg-white/10 hover:text-white"
              : "text-neutral-500 hover:bg-black/[0.06] hover:text-ink",
          )}
        >
          {downloaded ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4 text-emerald-500"
            >
              <path d="M4.5 10.5l3.5 3.5 7.5-8" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <path d="M10 3.5v9" />
              <path d="M6.5 9.2L10 12.7l3.5-3.5" />
              <path d="M4 14.5v1.3A1.7 1.7 0 0 0 5.7 17.5h8.6a1.7 1.7 0 0 0 1.7-1.7v-1.3" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}
