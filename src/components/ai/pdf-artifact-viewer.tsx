"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { ExportThemeId } from "@/lib/ai/export-design";
import {
  buildEditorialPrintHtml,
  buildProtocolPrintHtml,
  generatePdfBytes,
  generateProtocolPdfBytes,
  hasDevanagari,
  protocolDocHasDevanagari,
} from "@/lib/ai/export-pdf";
import { isNativePdfPlatform, openPdfInNativeApp } from "@/lib/ai/open-native-pdf";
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
  onNotify?: (message: string, tone?: "neutral" | "error") => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.0;
const ZOOM_STEP = 0.25;

function clampZoom(val: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(val * 100) / 100));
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
  registerPageEl: (pageNum: number, el: HTMLDivElement | null) => void;
}

function SinglePdfPage({
  docHandle,
  pageNum,
  containerWidth,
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
        const availW = Math.max(200, containerWidth - 28);
        const baseViewport = page.getViewport({ scale: 1 });
        const fitWidthScale = availW / baseViewport.width;
        // Render slightly higher resolution (capped) so pinch/wheel zooming stays razor crisp.
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const renderMultiplier = Math.max(1.5, dpr);

        const viewport = page.getViewport({ scale: fitWidthScale * renderMultiplier });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(fitWidthScale * baseViewport.width)}px`;
        canvas.style.height = `${Math.floor(fitWidthScale * baseViewport.height)}px`;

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
  }, [docHandle, pageNum, containerWidth]);

  return (
    <div
      ref={(el) => registerPageEl(pageNum, el)}
      data-page-number={pageNum}
      className="mx-auto flex w-fit max-w-none justify-center"
    >
      <canvas
        ref={canvasRef}
        className="block rounded-sm bg-white shadow-[0_8px_28px_rgba(0,0,0,0.22)] select-none"
      />
    </div>
  );
}

export function PdfArtifactViewer({
  content,
  title,
  filename,
  refreshKey = 0,
  themeId = "classic",
  dark = false,
  protocolDoc,
  localDate,
  onDownload,
  onNotify,
}: PdfArtifactViewerProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [docHandle, setDocHandle] = useState<PdfJsDocumentLike | null>(null);
  const [containerWidth, setContainerWidth] = useState(520);
  const [openingNative, setOpeningNative] = useState(false);

  // Free-hand zoom (0.5–4.0) & pan state (CSS transform for silky 60fps gestures).
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const isNative = isNativePdfPlatform();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pdfBytesRef = useRef<Uint8Array | null>(null);

  // Live pointer tracking for pinch-to-zoom, free-hand pan, and double-tap toggle.
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    distance: number;
    startZoom: number;
  } | null>(null);
  const panStartRef = useRef<{
    x: number;
    y: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);

  useEffect(() => {
    zoomRef.current = zoom;
    panRef.current = pan;
  }, [zoom, pan]);

  const isDevanagariDoc = protocolDoc
    ? protocolDocHasDevanagari(protocolDoc)
    : hasDevanagari(content);

  const resetToFit = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const clampPan = useCallback((nextX: number, nextY: number, z: number) => {
    const vp = scrollContainerRef.current;
    if (!vp || z <= 1.01) return { x: 0, y: 0 };
    const maxPanX = Math.max(0, (vp.clientWidth * (z - 1)) / 2 + 80);
    const maxPanY = Math.max(0, (vp.clientHeight * (z - 1)) / 2 + 240);
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, nextX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, nextY)),
    };
  }, []);

  const stepZoom = useCallback(
    (delta: number) => {
      setZoom((prev) => {
        const next = clampZoom(prev + delta);
        if (next <= 1.01) {
          setPan({ x: 0, y: 0 });
        } else {
          setPan((p) => clampPan(p.x, p.y, next));
        }
        return next;
      });
    },
    [clampPan],
  );

  // Measure viewport width continuously via ResizeObserver.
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

  // Ctrl/Meta + Mouse Wheel / Trackpad pinch smooth zooming on desktop.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const next = clampZoom(zoomRef.current * factor);
      setZoom(next);
      if (next <= 1.01) {
        setPan({ x: 0, y: 0 });
      } else {
        setPan((p) => clampPan(p.x, p.y, next));
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [clampPan]);

  // Build PDF bytes via jsPDF and load into PDF.js (zero native browser toolbar/iframe).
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
      setZoom(1);
      setPan({ x: 0, y: 0 });
      pdfBytesRef.current = null;
      pageElsRef.current.clear();

      try {
        const [{ bytes }, pdfjs] = await Promise.all([
          protocolDoc && localDate
            ? generateProtocolPdfBytes({ doc: protocolDoc, localDate, filename, themeId })
            : generatePdfBytes({ content, title: title.replace(/\.pdf$/i, ""), filename, themeId }),
          import("pdfjs-dist"),
        ]);

        if (!active) return;

        // Keep a copy of raw bytes for instant one-tap native PDF app launch on Android.
        pdfBytesRef.current = bytes;

        // Self-hosted worker copied to /public/pdf.worker.min.mjs (works offline & in Capacitor).
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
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

  // Track visible page number as user scrolls continuously through multi-page PDFs.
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

  const getPointerDistance = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return 0;
    const dx = pts[0]!.x - pts[1]!.x;
    const dy = pts[0]!.y - pts[1]!.y;
    return Math.hypot(dx, dy);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Allow pinch-to-zoom and free-hand drag-to-pan without browser text selection.
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      pinchStartRef.current = {
        distance: Math.max(10, getPointerDistance()),
        startZoom: zoomRef.current,
      };
      panStartRef.current = null;
      setDragging(false);
      return;
    }

    if (pointersRef.current.size === 1) {
      const now = Date.now();
      const prevTap = lastTapRef.current;
      const dist = Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y);
      if (now - prevTap.time < 280 && dist < 24) {
        // Double-tap / double-click toggles between Fit Width (100%) and 200% zoom.
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        if (zoomRef.current > 1.05) {
          resetToFit();
        } else {
          setZoom(2);
          setPan({ x: 0, y: 0 });
        }
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

      if (zoomRef.current > 1.01) {
        panStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          startPanX: panRef.current.x,
          startPanY: panRef.current.y,
        };
        setDragging(true);
      }
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const currentDist = Math.max(10, getPointerDistance());
      const scaleFactor = currentDist / pinchStartRef.current.distance;
      const nextZoom = clampZoom(pinchStartRef.current.startZoom * scaleFactor);
      setZoom(nextZoom);
      if (nextZoom <= 1.01) {
        setPan({ x: 0, y: 0 });
      } else {
        setPan((p) => clampPan(p.x, p.y, nextZoom));
      }
      return;
    }

    if (pointersRef.current.size === 1 && panStartRef.current && zoomRef.current > 1.01) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan(
        clampPan(
          panStartRef.current.startPanX + dx,
          panStartRef.current.startPanY + dy,
          zoomRef.current,
        ),
      );
    }
  };

  const handlePointerUpOrCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      panStartRef.current = null;
      setDragging(false);
    }
  };

  const handleOpenInNativeApp = async () => {
    if (openingNative) return;
    setOpeningNative(true);
    try {
      let bytes = pdfBytesRef.current;
      if (!bytes) {
        const res =
          protocolDoc && localDate
            ? await generateProtocolPdfBytes({ doc: protocolDoc, localDate, filename, themeId })
            : await generatePdfBytes({
                content,
                title: title.replace(/\.pdf$/i, ""),
                filename,
                themeId,
              });
        bytes = res.bytes;
        pdfBytesRef.current = bytes;
      }
      const opened = await openPdfInNativeApp(bytes, filename);
      if (!opened.ok) {
        onNotify?.(opened.error, "error");
      }
    } catch {
      onNotify?.("Could not open PDF in a viewer app.", "error");
    } finally {
      setOpeningNative(false);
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

  const zoomPercent = Math.round(zoom * 100);
  const pillBtnClass = cn(
    "inline-flex h-7 min-w-[28px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11.5px] font-medium transition cursor-pointer",
    dark
      ? "text-zinc-200 hover:bg-white/12 active:bg-white/18"
      : "text-neutral-800 hover:bg-black/[0.06] active:bg-black/10",
  );

  return (
    <div
      className={cn(
        "relative flex h-full min-h-0 flex-col overflow-hidden",
        dark ? "bg-[#111318]" : "bg-neutral-100/90",
      )}
    >
      {/* Continuous scrollable + pinch-zoomable + free-hand pannable PDF canvas viewport */}
      <div
        ref={scrollContainerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        style={{ touchAction: zoom > 1.01 ? "none" : "pan-y pinch-zoom" }}
        className={cn(
          "flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 pb-20 [-webkit-overflow-scrolling:touch]",
          zoom > 1.01 ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
        )}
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
          <div
            ref={contentRef}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: "top center",
            }}
            className={cn(
              "flex flex-col gap-4 will-change-transform",
              dragging ? "" : "transition-transform duration-100 ease-out",
            )}
          >
            {Array.from({ length: numPages }, (_, idx) => (
              <SinglePdfPage
                key={`${filename}-${idx + 1}`}
                docHandle={docHandle}
                pageNum={idx + 1}
                containerWidth={containerWidth}
                registerPageEl={registerPageEl}
              />
            ))}
          </div>
        ) : null}
      </div>

      {/* Minimalist floating glass control pill (bottom-center, zero native dropdowns) */}
      {!loading && !error && numPages > 0 ? (
        <div
          role="toolbar"
          aria-label="PDF viewer controls"
          className={cn(
            "absolute bottom-4 left-1/2 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-full border px-2 py-1 shadow-[0_8px_28px_rgba(0,0,0,0.2)] backdrop-blur-md no-scrollbar",
            dark
              ? "border-white/12 bg-[#1B1F27]/90 text-zinc-100"
              : "border-black/[0.08] bg-white/92 text-neutral-800",
          )}
        >
          <button
            type="button"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => stepZoom(-ZOOM_STEP)}
            aria-label="Zoom out"
            title="Zoom out"
            className={cn(pillBtnClass, "disabled:opacity-35")}
          >
            −
          </button>

          <button
            type="button"
            onClick={resetToFit}
            title="Reset to Fit width"
            aria-label={`Zoom ${zoomPercent} percent, tap to reset`}
            className={cn(pillBtnClass, "min-w-[46px] tabular-nums")}
          >
            {zoomPercent}%
          </button>

          <button
            type="button"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => stepZoom(ZOOM_STEP)}
            aria-label="Zoom in"
            title="Zoom in"
            className={cn(pillBtnClass, "disabled:opacity-35")}
          >
            +
          </button>

          <span
            aria-hidden="true"
            className={cn("mx-1 h-4 w-px shrink-0", dark ? "bg-white/12" : "bg-black/10")}
          />

          <button
            type="button"
            onClick={resetToFit}
            title="Fit width"
            aria-label="Fit width"
            className={pillBtnClass}
          >
            Fit
          </button>

          <span
            aria-live="polite"
            className={cn(
              "shrink-0 px-2 text-[11px] font-medium tabular-nums whitespace-nowrap",
              dark ? "text-zinc-300" : "text-neutral-600",
            )}
          >
            Page {currentPage} / {numPages}
          </span>

          <span
            aria-hidden="true"
            className={cn("mx-0.5 h-4 w-px shrink-0", dark ? "bg-white/12" : "bg-black/10")}
          />

          {isNative ? (
            <button
              type="button"
              disabled={openingNative}
              onClick={() => void handleOpenInNativeApp()}
              title="Open in PDF App"
              aria-label="Open in PDF App"
              className={cn(pillBtnClass, "px-2.5 font-semibold whitespace-nowrap disabled:opacity-50")}
            >
              {openingNative ? "Opening…" : "Open App"}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onDownload}
            title="Download PDF"
            aria-label="Download PDF"
            className={cn(pillBtnClass, "px-2")}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
            >
              <path d="M10 3.5v9" />
              <path d="M6.5 9.2L10 12.7l3.5-3.5" />
              <path d="M4 14.5v1.3A1.7 1.7 0 0 0 5.7 17.5h8.6a1.7 1.7 0 0 0 1.7-1.7v-1.3" />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}
