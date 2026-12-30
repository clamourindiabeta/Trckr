"use client";

import { useEffect, useRef, useState } from "react";
import type { ExportThemeId } from "@/lib/ai/export-design";
import {
  buildEditorialPrintHtml,
  buildProtocolPrintHtml,
  generatePdfBytes,
  generateProtocolPdfBytes,
  hasDevanagari,
  protocolDocHasDevanagari,
} from "@/lib/ai/export-pdf";
import type { ProtocolPdfDocOk } from "@/lib/ai/pdf-protocol";
import { cn } from "@/lib/utils/cn";

export type PdfZoomPreset = "fit" | 0.75 | 1 | 1.25 | 1.5;

export interface PdfArtifactViewerProps {
  content: string;
  filename: string;
  title: string;
  refreshKey?: number;
  zoomPreset?: PdfZoomPreset;
  themeId?: ExportThemeId;
  dark?: boolean;
  protocolDoc?: ProtocolPdfDocOk;
  localDate?: string;
  onDownload: () => void;
}

interface PdfJsPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: {
    canvasContext: CanvasRenderingContext2D;
    viewport: { width: number; height: number };
  }) => { promise: Promise<void>; cancel: () => void };
}

interface PdfJsDocumentLike {
  numPages: number;
  getPage: (pageNum: number) => Promise<PdfJsPageLike>;
  destroy?: () => Promise<void> | void;
}

interface SinglePdfPageProps {
  docHandle: PdfJsDocumentLike;
  pageNum: number;
  containerWidth: number;
  zoomPreset: PdfZoomPreset;
  registerPageEl: (pageNum: number, el: HTMLDivElement | null) => void;
}

function SinglePdfPage({
  docHandle,
  pageNum,
  containerWidth,
  zoomPreset,
  registerPageEl,
}: SinglePdfPageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const renderPage = async () => {
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // Ignore cancel errors.
      }

      try {
        const page = await docHandle.getPage(pageNum);
        if (cancelled || !canvasRef.current) return;

        const canvas = canvasRef.current;
        const availW = Math.max(200, containerWidth - 32);
        const baseViewport = page.getViewport({ scale: 1 });
        const fitWidthScale = availW / baseViewport.width;
        const factor = zoomPreset === "fit" ? 1 : zoomPreset;
        const cssScale = Math.max(0.3, Math.min(3, fitWidthScale * factor));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const viewport = page.getViewport({ scale: cssScale * dpr });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "";
          if (!/cancel/i.test(msg)) {
            console.error("[Aura PDF.js Render Error]", err);
          }
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // Ignore cancel errors.
      }
    };
  }, [docHandle, pageNum, containerWidth, zoomPreset]);

  return (
    <div
      ref={(el) => registerPageEl(pageNum, el)}
      data-page-number={pageNum}
      className="mx-auto flex w-fit max-w-none justify-center"
    >
      <canvas
        ref={canvasRef}
        className="block rounded-sm bg-white shadow-[0_8px_28px_rgba(0,0,0,0.22)]"
      />
    </div>
  );
}

export function PdfArtifactViewer({
  content,
  title,
  filename,
  refreshKey = 0,
  zoomPreset = "fit",
  themeId = "classic",
  dark = false,
  protocolDoc,
  localDate,
  onDownload,
}: PdfArtifactViewerProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [docHandle, setDocHandle] = useState<PdfJsDocumentLike | null>(null);
  const [containerWidth, setContainerWidth] = useState(520);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const isDevanagariDoc = protocolDoc
    ? protocolDocHasDevanagari(protocolDoc)
    : hasDevanagari(content);

  // Measure drawer width continuously via ResizeObserver so Fit Width stays crisp on resize.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextW = Math.floor(el.clientWidth);
      if (nextW > 0) {
        setContainerWidth((prev) => (prev === nextW ? prev : nextW));
      }
    };

    updateWidth();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => window.removeEventListener("resize", updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Build PDF bytes via jsPDF and load into PDF.js (skip for Devanagari, rendered via HarfBuzz HTML preview).
  useEffect(() => {
    if (isDevanagariDoc) return;
    let active = true;
    let loadedDoc: PdfJsDocumentLike | null = null;

    const loadPdf = async () => {
      setLoading(true);
      setError(null);
      setDocHandle(null);
      setCurrentPage(1);
      setNumPages(0);
      pageElsRef.current.clear();

      try {
        const [{ bytes }, pdfjs] = await Promise.all([
          protocolDoc && localDate
            ? generateProtocolPdfBytes({ doc: protocolDoc, localDate, filename, themeId })
            : generatePdfBytes({ content, title: title.replace(/\.pdf$/i, ""), filename, themeId }),
          import("pdfjs-dist"),
        ]);

        if (!active) return;

        // Self-hosted worker copied to /public/pdf.worker.min.mjs (works offline & in Capacitor).
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({ data: bytes });
        const doc = (await loadingTask.promise) as unknown as PdfJsDocumentLike;

        if (!active) {
          void doc.destroy?.();
          return;
        }

        loadedDoc = doc;
        setDocHandle(doc);
        setNumPages(doc.numPages);
      } catch (err) {
        if (!active) return;
        console.error("[Aura PDF.js Error]", err);
        setError(
          err instanceof Error
            ? `Could not preview PDF: ${err.message}`
            : "Could not render PDF preview. Use Download to save it directly.",
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      active = false;
      if (loadedDoc) {
        void loadedDoc.destroy?.();
      }
    };
  }, [content, title, filename, refreshKey, themeId, isDevanagariDoc, protocolDoc, localDate]);

  // Track the currently visible page as the user scrolls continuously through all pages.
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || numPages === 0 || typeof IntersectionObserver === "undefined") return;

    const ratios = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const raw = (entry.target as HTMLElement).dataset.pageNumber;
          const num = raw ? Number(raw) : NaN;
          if (!Number.isFinite(num)) continue;
          ratios.set(num, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        let bestPage = 1;
        let bestRatio = -1;
        for (const [p, r] of ratios.entries()) {
          if (r > bestRatio || (r === bestRatio && p < bestPage)) {
            bestRatio = r;
            bestPage = p;
          }
        }
        if (bestRatio > 0) {
          setCurrentPage(bestPage);
        }
      },
      {
        root,
        threshold: [0, 0.15, 0.35, 0.55, 0.75, 1],
      },
    );

    for (const el of pageElsRef.current.values()) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [docHandle, numPages]);

  const registerPageEl = (pageNum: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElsRef.current.set(pageNum, el);
    } else {
      pageElsRef.current.delete(pageNum);
    }
  };

  if (isDevanagariDoc) {
    const printHtml =
      protocolDoc && localDate
        ? buildProtocolPrintHtml(protocolDoc, localDate, themeId)
        : buildEditorialPrintHtml({ content, title: title.replace(/\.pdf$/i, "") });
    return (
      <div className={cn("flex h-full min-h-0 flex-col", dark ? "bg-[#111318]" : "bg-neutral-100/90")}>
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-1.5 text-[11px]",
            dark
              ? "border-white/10 bg-[#13161C] text-zinc-300"
              : "border-[var(--divider)]/70 bg-[var(--paper)]/70 text-ink",
          )}
        >
          <span className="font-medium">
            Devanagari shaping enabled (Noto Sans Devanagari)
          </span>
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex h-7 items-center rounded-full bg-[#4F46E5] px-3 text-[11px] font-semibold text-white hover:opacity-92 cursor-pointer"
          >
            Print / Save PDF
          </button>
        </div>
        <iframe
          key={`hi-${refreshKey}`}
          title={title}
          sandbox=""
          srcDoc={printHtml}
          className="h-full w-full flex-1 border-0 bg-white"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative flex h-full min-h-0 flex-col",
        dark ? "bg-[#111318]" : "bg-neutral-100/90",
      )}
    >
      {/* Continuous scrollable multi-page PDF reader */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-auto px-4 py-5 [-webkit-overflow-scrolling:touch]"
      >
        {loading ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-xs text-muted">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--accent-primary)]/30 border-t-[var(--accent-primary)]" />
            <span>Rendering PDF preview…</span>
          </div>
        ) : error ? (
          <div className="mx-auto my-8 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-4 text-center text-xs text-rose-700">
            <p>{error}</p>
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex h-8 items-center rounded-full bg-rose-600 px-4 font-semibold text-white hover:bg-rose-700 cursor-pointer"
            >
              Download PDF
            </button>
          </div>
        ) : docHandle ? (
          <div className="flex flex-col gap-4 pb-10">
            {Array.from({ length: numPages }, (_, idx) => (
              <SinglePdfPage
                key={`${filename}-${idx + 1}`}
                docHandle={docHandle}
                pageNum={idx + 1}
                containerWidth={containerWidth}
                zoomPreset={zoomPreset}
                registerPageEl={registerPageEl}
              />
            ))}
          </div>
        ) : null}
      </div>

      {/* Floating bottom-right page counter pill (non-blocking) */}
      {!loading && !error && numPages > 0 ? (
        <div
          aria-live="polite"
          className={cn(
            "pointer-events-none absolute bottom-4 right-4 z-10 rounded-full border px-3 py-1 text-xs font-medium tabular-nums shadow-md backdrop-blur-md",
            dark
              ? "border-white/10 bg-[#1B1F27]/90 text-zinc-100"
              : "border-black/[0.08] bg-white/90 text-neutral-800",
          )}
        >
          Page {currentPage} / {numPages}
        </div>
      ) : null}
    </div>
  );
}
