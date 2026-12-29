"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Dialog } from "@/components/ui/dialog";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  createStarterVisionBoardAction,
  deleteVisionItemAction,
  restoreVisionItemAction,
  saveVisionBatchLayoutAction,
  saveVisionBoardPrefsAction,
  updateVisionLayoutAction,
} from "@/lib/data/vision-actions";
import { cn } from "@/lib/utils/cn";
import {
  VISION_LAYOUT_MODES,
  VISION_MOOD_PRESETS,
  clampToCanvas,
  computeVisionLayout,
  getMoodPreset,
  isPresetArtPath,
  parseVisionMeta,
  serializeVisionMeta,
  type LayoutBox,
  type VisionLayoutMode,
  type VisionMoodPresetId,
  type VisionNoteAccent,
} from "@/lib/vision/collage";
import type { VisionBoardDisplayItem, VisionBoardPageData } from "@/types/vision";
import {
  BloomCenterpiece,
  CardSticker,
  FairyLightsGarland,
  VisionPresetArtwork,
} from "./vision-artwork";
const VisionPhotoModal = dynamic(
  () => import("./vision-modals").then((m) => m.VisionPhotoModal),
  { ssr: false },
);
const VisionNoteModal = dynamic(
  () => import("./vision-modals").then((m) => m.VisionNoteModal),
  { ssr: false },
);
const VisionGoalLinkModal = dynamic(
  () => import("./vision-modals").then((m) => m.VisionGoalLinkModal),
  { ssr: false },
);

export interface VisionClientProps {
  data: VisionBoardPageData;
}

const NOTE_SURFACE_CLASS: Readonly<Record<VisionNoteAccent, string>> = {
  butter: "bg-[#fdf3cf] text-[#2c2a21] border-[#e6d69d]",
  blush: "bg-[#fbe4e8] text-[#332227] border-[#e8c3cb]",
  mint: "bg-[#e3f2e6] text-[#223328] border-[#bfd9c4]",
  mist: "bg-[#e2eff7] text-[#21303a] border-[#bed4e3]",
};

export function VisionClient({ data }: VisionClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();
  const canvasRef = useRef<HTMLDivElement>(null);

  const [layoutMode, setLayoutMode] = useState<VisionLayoutMode>(data.prefs.layoutMode);
  const [moodPreset, setMoodPreset] = useState<VisionMoodPresetId>(data.prefs.moodPreset);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [moodMenuOpen, setMoodMenuOpen] = useState(false);

  const [canvasSize, setCanvasSize] = useState({ width: 1080, height: 680 });
  const [posOverrides, setPosOverrides] = useState<Record<string, LayoutBox>>({});
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [arranging, setArranging] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Modals
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [photoModalKey, setPhotoModalKey] = useState(0);
  const [editingItem, setEditingItem] = useState<VisionBoardDisplayItem | null>(null);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteModalKey, setNoteModalKey] = useState(0);
  const [goalModalOpen, setGoalModalOpen] = useState(false);

  // Long-press / context-menu action sheet state
  const [actionSheetItem, setActionSheetItem] = useState<VisionBoardDisplayItem | null>(
    null,
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [hiddenDeletedIds, setHiddenDeletedIds] = useState<Set<string>>(() => new Set());

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    rotation: number;
    moved: boolean;
  } | null>(null);

  const longPressRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    id: string;
    startX: number;
    startY: number;
    fired: boolean;
  }>({ timer: null, id: "", startX: 0, startY: 0, fired: false });

  const clearLongPress = () => {
    if (longPressRef.current.timer !== null) {
      clearTimeout(longPressRef.current.timer);
      longPressRef.current.timer = null;
    }
  };

  useEffect(() => {
    return () => {
      if (longPressRef.current.timer !== null) {
        clearTimeout(longPressRef.current.timer);
        longPressRef.current.timer = null;
      }
    };
  }, []);

  const visibleItems = useMemo(
    () =>
      hiddenDeletedIds.size === 0
        ? data.items
        : data.items.filter((entry) => !hiddenDeletedIds.has(entry.item.id)),
    [data.items, hiddenDeletedIds],
  );

  // Measure canvas size for responsive auto-arrange & drag clamping
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute displayed layout boxes based on active mode
  const computedLayout = useMemo(() => {
    if (layoutMode === "free") {
      const manual: Record<string, LayoutBox> = {};
      data.items.forEach((entry, idx) => {
        const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
        const w = entry.item.width || 224;
        const h = meta.kind === "note" ? 152 : entry.item.height || 236;
        const clamped = clampToCanvas(
          entry.item.pos_x || (idx % 3) * 260 + 28,
          entry.item.pos_y || Math.floor(idx / 3) * 250 + 78,
          w,
          h,
          canvasSize.width,
          canvasSize.height,
        );
        manual[entry.item.id] = {
          id: entry.item.id,
          x: clamped.x,
          y: Math.max(66, clamped.y),
          width: w,
          height: h,
          rotation: meta.rotation,
        };
      });
      return manual;
    }
    return computeVisionLayout(
      data.items,
      layoutMode,
      canvasSize.width,
      canvasSize.height,
    );
  }, [data.items, layoutMode, canvasSize.width, canvasSize.height]);

  const getItemBox = (entry: VisionBoardDisplayItem): LayoutBox => {
    return (
      posOverrides[entry.item.id] ??
      computedLayout[entry.item.id] ?? {
        id: entry.item.id,
        x: 32,
        y: 80,
        width: 224,
        height: 236,
        rotation: 0,
      }
    );
  };

  const activeMood = getMoodPreset(moodPreset);
  const canvasBackground = activeMood.lightBg;
  const isDarkCanvas = Boolean(activeMood.isDarkCanvas);
  const activeLayoutMeta =
    VISION_LAYOUT_MODES.find((m) => m.id === layoutMode) ?? VISION_LAYOUT_MODES[0]!;
  const isCompactStack = canvasSize.width < 640 || layoutMode === "masonry";

  const isAbortError = (err: unknown): boolean =>
    err instanceof DOMException && err.name === "AbortError";

  const persistPrefs = async (nextLayout: VisionLayoutMode, nextMood: VisionMoodPresetId) => {
    setLayoutMode(nextLayout);
    setMoodPreset(nextMood);
    setPosOverrides({});
    try {
      await saveVisionBoardPrefsAction({ layoutMode: nextLayout, moodPreset: nextMood });
    } catch (err) {
      if (isAbortError(err)) return;
      show({ message: "No connection right now. Layout updated locally.", tone: "neutral" });
    }
  };

  const handleAutoFitArrange = async () => {
    if (data.items.length === 0 || arranging) return;
    setArranging(true);
    try {
      const next = computeVisionLayout(
        data.items,
        "auto",
        canvasSize.width,
        canvasSize.height,
      );
      setLayoutMode("auto");
      setPosOverrides(next);
      await Promise.all([
        saveVisionBatchLayoutAction(
          Object.values(next).map((b) => ({
            id: b.id,
            pos_x: b.x,
            pos_y: b.y,
            width: b.width,
            height: b.height,
          })),
        ),
        saveVisionBoardPrefsAction({ layoutMode: "auto", moodPreset }),
      ]);
      show({ message: "Auto-arranged collage without overlaps.", tone: "success" });
      router.refresh();
    } catch (err) {
      if (isAbortError(err)) return;
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setArranging(false);
    }
  };

  const handleLoadCuratedBoard = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      const res = await createStarterVisionBoardAction(canvasSize.width, canvasSize.height);
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      show({
        message:
          res.count > 0
            ? `Added ${res.count} curated 2027 vision items.`
            : "Curated items are already on your board.",
        tone: "success",
      });
      router.refresh();
    } catch (err) {
      if (isAbortError(err)) return;
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setSeeding(false);
    }
  };

  const openClipActionSheet = (entry: VisionBoardDisplayItem) => {
    setConfirmingDelete(false);
    setActionSheetItem(entry);
  };

  const handleClipPointerDown = (
    event: PointerEvent<HTMLElement>,
    entry: VisionBoardDisplayItem,
  ) => {
    if ((event.target as HTMLElement).closest("button, a, select, input")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    clearLongPress();
    longPressRef.current = {
      timer: setTimeout(() => {
        longPressRef.current.timer = null;
        longPressRef.current.fired = true;
        // Cancel any active canvas drag so releasing doesn't trigger a layout save.
        dragRef.current = null;
        setActiveDragId(null);
        if (typeof navigator !== "undefined") {
          navigator.vibrate?.(30);
        }
        openClipActionSheet(entry);
      }, 500),
      id: entry.item.id,
      startX: event.clientX,
      startY: event.clientY,
      fired: false,
    };

    startDrag(event, entry);
  };

  const handleClipPointerMove = (event: PointerEvent<HTMLElement>) => {
    const lp = longPressRef.current;
    if (lp.timer !== null) {
      const dist = Math.hypot(event.clientX - lp.startX, event.clientY - lp.startY);
      if (dist > 8) {
        clearLongPress();
      }
    }
    moveDrag(event);
  };

  const handleClipPointerEnd = (
    event: PointerEvent<HTMLElement>,
    entry: VisionBoardDisplayItem,
  ) => {
    const fired = longPressRef.current.fired;
    clearLongPress();
    longPressRef.current.fired = false;
    if (fired) {
      dragRef.current = null;
      setActiveDragId(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    void endDrag(event, entry);
  };

  const startDrag = (event: PointerEvent<HTMLElement>, entry: VisionBoardDisplayItem) => {
    if ((event.target as HTMLElement).closest("button, a, select, input")) return;
    if (isCompactStack) return;
    const box = getItemBox(entry);
    dragRef.current = {
      id: entry.item.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: box.x,
      originY: box.y,
      width: box.width,
      height: box.height,
      rotation: box.rotation,
      moved: false,
    };
    setActiveDragId(entry.item.id);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    const clamped = clampToCanvas(
      drag.originX + dx,
      drag.originY + dy,
      drag.width,
      drag.height,
      canvasSize.width,
      canvasSize.height,
      14,
    );
    setPosOverrides((prev) => ({
      ...prev,
      [drag.id]: {
        id: drag.id,
        x: clamped.x,
        y: Math.max(58, clamped.y),
        width: drag.width,
        height: drag.height,
        rotation: drag.rotation,
      },
    }));
  };

  const endDrag = async (event: PointerEvent<HTMLElement>, entry: VisionBoardDisplayItem) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== entry.item.id) return;
    dragRef.current = null;
    setActiveDragId(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag.moved) return;

    const latest = posOverrides[entry.item.id];
    if (!latest) return;

    // Switch silently to Free Canvas when dragging manually so positions stick.
    if (layoutMode !== "free") {
      setLayoutMode("free");
      void saveVisionBoardPrefsAction({ layoutMode: "free", moodPreset }).catch(() => {
        // Ignore transient offline errors for layout preference sync.
      });
    }

    const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
    try {
      const res = await updateVisionLayoutAction(entry.item.id, {
        pos_x: latest.x,
        pos_y: latest.y,
        width: latest.width,
        height: latest.height,
        alt_text: serializeVisionMeta({ ...meta, rotation: latest.rotation }),
      });
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
      }
    } catch (err) {
      if (isAbortError(err)) return;
      show({ message: "No connection right now. Position kept locally.", tone: "neutral" });
    }
  };

  const handleQuickRotate = async (entry: VisionBoardDisplayItem, delta: number) => {
    const box = getItemBox(entry);
    const nextRot = Math.max(-16, Math.min(16, Math.round((box.rotation + delta) * 2) / 2));
    const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
    setPosOverrides((prev) => ({
      ...prev,
      [entry.item.id]: { ...box, rotation: nextRot },
    }));
    try {
      await updateVisionLayoutAction(entry.item.id, {
        pos_x: box.x,
        pos_y: box.y,
        width: box.width,
        height: box.height,
        alt_text: serializeVisionMeta({ ...meta, rotation: nextRot }),
      });
    } catch (err) {
      if (isAbortError(err)) return;
      show({ message: "No connection right now. Rotation kept locally.", tone: "neutral" });
    }
  };

  const handleDelete = async (entry: VisionBoardDisplayItem) => {
    setPhotoModalOpen(false);
    setActionSheetItem(null);
    setConfirmingDelete(false);
    setHiddenDeletedIds((prev) => {
      const next = new Set(prev);
      next.add(entry.item.id);
      return next;
    });
    try {
      const res = await deleteVisionItemAction(entry.item.id);
      if (!res.ok) {
        setHiddenDeletedIds((prev) => {
          const next = new Set(prev);
          next.delete(entry.item.id);
          return next;
        });
        show({ message: res.error, tone: "error" });
        return;
      }
      show({
        message: "Removed from vision board.",
        tone: "neutral",
        actionLabel: "Undo",
        durationMs: 6000,
        onAction: () => {
          setHiddenDeletedIds((prev) => {
            const next = new Set(prev);
            next.delete(entry.item.id);
            return next;
          });
          void restoreVisionItemAction(entry.item.id)
            .then((r) => {
              if (r.ok) router.refresh();
              else show({ message: r.error, tone: "error" });
            })
            .catch((err) => {
              if (isAbortError(err)) return;
              show({ message: "No connection right now. Please try again.", tone: "error" });
            });
        },
      });
      router.refresh();
    } catch (err) {
      if (isAbortError(err)) return;
      setHiddenDeletedIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.item.id);
        return next;
      });
      show({ message: "No connection right now. Please try again.", tone: "error" });
    }
  };

  const handleExportPng = () => {
    if (exporting) return;
    setExporting(true);
    try {
      const w = 1400;
      const h = 900;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Background wash
      const grad = ctx.createLinearGradient(0, 0, w, h);
      if (isDarkCanvas) {
        grad.addColorStop(0, "#1a1e2e");
        grad.addColorStop(0.55, "#262238");
        grad.addColorStop(1, "#18252b");
      } else {
        grad.addColorStop(0, "#f9efe6");
        grad.addColorStop(0.52, "#ede4f4");
        grad.addColorStop(1, "#ddebf4");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Center title
      ctx.save();
      ctx.fillStyle = isDarkCanvas ? "rgba(237,242,238,0.88)" : "rgba(36,54,47,0.85)";
      ctx.textAlign = "center";
      ctx.font = "600 18px sans-serif";
      ctx.fillText("THIS IS THE YEAR I", w / 2, h / 2 - 22);
      ctx.font = "italic 86px Georgia, serif";
      ctx.fillText("Bloom", w / 2, h / 2 + 54);
      ctx.font = "600 14px sans-serif";
      ctx.fillText("2027 VISION BOARD · TRCKR", w / 2, h / 2 + 88);
      ctx.restore();

      // Render cards as Polaroid summaries
      const sx = w / Math.max(640, canvasSize.width);
      const sy = h / Math.max(520, canvasSize.height);
      data.items.forEach((entry) => {
        const box = getItemBox(entry);
        const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
        const cx = (box.x + box.width / 2) * sx;
        const cy = (box.y + box.height / 2) * sy;
        const cw = Math.max(150, box.width * sx * 0.9);
        const ch = Math.max(110, box.height * sy * 0.9);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((box.rotation * Math.PI) / 180);
        ctx.fillStyle = meta.kind === "note" ? "#fdf3cf" : "#ffffff";
        ctx.shadowColor = "rgba(0,0,0,0.16)";
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 8;
        ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
        ctx.shadowBlur = 0;

        if (meta.kind !== "note") {
          ctx.fillStyle = "#e2ece7";
          ctx.fillRect(-cw / 2 + 12, -ch / 2 + 12, cw - 24, ch - 52);
        }
        ctx.fillStyle = "#24362f";
        ctx.font = "600 14px Georgia, serif";
        ctx.textAlign = "center";
        const label = (entry.item.caption || meta.title || "Dream").slice(0, 34);
        ctx.fillText(label, 0, meta.kind === "note" ? 6 : ch / 2 - 18);
        ctx.restore();
      });

      const link = document.createElement("a");
      link.download = "trckr-vision-board-2027.png";
      link.href = canvas.toDataURL("image/png");
      link.click();
      show({ message: "Downloaded vision board PNG.", tone: "success" });
    } finally {
      setExporting(false);
    }
  };

  // Drag tether target (center of canvas)
  const draggedEntry = activeDragId
    ? data.items.find((entry) => entry.item.id === activeDragId) ?? null
    : null;
  const draggedBox = draggedEntry ? getItemBox(draggedEntry) : null;

  return (
    <div className="flex flex-col gap-4 pb-8">
      {/* Header + Floating Action Toolbar */}
      <header className="flex flex-col gap-4 laptop:flex-row laptop:items-end laptop:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
            Dreams &amp; Aspirations · 2027
          </p>
          <h1 className="font-heading text-3xl font-medium leading-tight tracking-tight text-ink tablet:text-[38px]">
            Vision board
          </h1>
          <p className="text-sm text-muted">
            This is the year I bloom. Drag, pin, and link your future.
          </p>
        </div>

        <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          {/* Primary row: Smart Layout + Auto-fit strictly inside mobile width (no scroll, no clipping) */}
          <div className="grid w-full min-w-0 grid-cols-[1fr_auto] items-center gap-2 overflow-visible sm:flex sm:w-auto sm:justify-start">
            {/* Smart Layout Dropdown */}
            <div className="relative min-w-0">
              <button
                type="button"
                aria-expanded={layoutMenuOpen}
                onClick={() => {
                  setLayoutMenuOpen((v) => !v);
                  setMoodMenuOpen(false);
                }}
                className="inline-flex min-h-[38px] w-full min-w-0 items-center justify-between gap-1.5 whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-3 text-xs font-semibold text-ink shadow-[var(--shadow-1)] backdrop-blur-md transition hover:border-sage/50 sm:min-h-[42px] sm:w-auto sm:justify-start sm:px-3.5 cursor-pointer"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0 text-sage-deep">
                    <path d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6L10 2.5Z" />
                  </svg>
                  <span className="truncate sm:hidden">Smart Layout</span>
                  <span className="hidden sm:inline">
                    Smart Layout ({activeLayoutMeta.shortLabel})
                  </span>
                </span>
                <span aria-hidden="true" className="shrink-0 text-muted">▾</span>
              </button>

              {layoutMenuOpen ? (
                <div className="absolute left-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--glass-border)] bg-surface p-2 shadow-xl sm:left-auto sm:right-0">
                  {VISION_LAYOUT_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setLayoutMenuOpen(false);
                        void persistPrefs(m.id, moodPreset);
                      }}
                      className={cn(
                        "flex w-full flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left transition cursor-pointer",
                        layoutMode === m.id ? "bg-sage-soft text-ink" : "hover:bg-bg text-ink",
                      )}
                    >
                      <span className="text-xs font-semibold">{m.label}</span>
                      <span className="text-[11px] text-muted">{m.description}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              disabled={arranging || visibleItems.length === 0}
              onClick={() => void handleAutoFitArrange()}
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-btn-primary-bg px-3.5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover sm:min-h-[42px] sm:px-4 cursor-pointer disabled:opacity-55"
            >
              <span className="sm:hidden">{arranging ? "Arranging…" : "Auto-fit"}</span>
              <span className="hidden sm:inline">
                {arranging ? "Arranging…" : "Auto-fit & Arrange"}
              </span>
            </button>
          </div>

          {/* Secondary actions: clean wrap inside viewport so zero labels clip mid-word */}
          <div className="flex w-full flex-wrap items-center gap-1.5 overflow-visible sm:w-auto sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setPhotoModalKey((k) => k + 1);
                setPhotoModalOpen(true);
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-2.5 py-1.5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] hover:border-sage/50 sm:min-h-[42px] sm:px-3.5 cursor-pointer"
            >
              + Add photo
            </button>

            <button
              type="button"
              onClick={() => {
                setNoteModalKey((k) => k + 1);
                setNoteModalOpen(true);
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-2.5 py-1.5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] hover:border-sage/50 sm:min-h-[42px] sm:px-3.5 cursor-pointer"
            >
              + Add note
            </button>

            <button
              type="button"
              onClick={() => setGoalModalOpen(true)}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-2.5 py-1.5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] hover:border-sage/50 sm:min-h-[42px] sm:px-3.5 cursor-pointer"
            >
              Link to goal
            </button>

            {/* Mood presets popover */}
            <div className="relative shrink-0">
              <button
                type="button"
                aria-expanded={moodMenuOpen}
                onClick={() => {
                  setMoodMenuOpen((v) => !v);
                  setLayoutMenuOpen(false);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-2.5 py-1.5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] hover:border-sage/50 sm:min-h-[42px] sm:px-3.5 cursor-pointer"
              >
                <span
                  className="h-3.5 w-3.5 rounded-full border border-white/60"
                  style={{ background: activeMood.swatch }}
                  aria-hidden="true"
                />
                <span>Mood</span>
              </button>

              {moodMenuOpen ? (
                <div className="absolute left-0 z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--glass-border)] bg-surface p-2 shadow-xl sm:left-auto sm:right-0">
                  {VISION_MOOD_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setMoodMenuOpen(false);
                        void persistPrefs(layoutMode, preset.id);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition cursor-pointer",
                        moodPreset === preset.id ? "bg-sage-soft" : "hover:bg-bg",
                      )}
                    >
                      <span
                        className="h-6 w-6 shrink-0 rounded-full border border-divider/70"
                        style={{ background: preset.swatch }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <span className="block text-xs font-semibold text-ink">{preset.label}</span>
                        <span className="block truncate text-[10px] text-muted">{preset.description}</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              disabled={exporting}
              onClick={handleExportPng}
              className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-2.5 py-1.5 text-xs font-semibold text-ink shadow-[var(--shadow-1)] hover:border-sage/50 sm:min-h-[42px] sm:px-3.5 cursor-pointer disabled:opacity-55"
            >
              {exporting ? "Exporting…" : "Share / Export"}
            </button>
          </div>
        </div>
      </header>

      {data.errors.length > 0 ? (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-bg px-4 py-3 text-xs text-danger">
          {data.errors.join(" ")}
        </div>
      ) : null}

      {/* DREAMLIKE VISION BOARD CANVAS */}
      <section
        ref={canvasRef}
        aria-label="Interactive vision board canvas"
        className={cn(
          "relative rounded-[24px] border border-[var(--glass-border)] shadow-[var(--shadow-2)] transition-colors duration-300",
          isCompactStack
            ? "min-h-[600px] p-4 pt-16"
            : "h-[calc(100vh-200px)] min-h-[660px] overflow-hidden",
        )}
        style={{ background: canvasBackground }}
      >
        <FairyLightsGarland glowColor={activeMood.lightGlow} />

        {/* Subtle sparkle / starry dust */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1000 600"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
        >
          {[
            [120, 140, 2.2],
            [260, 96, 1.6],
            [480, 120, 2],
            [720, 88, 1.8],
            [880, 160, 2.2],
            [160, 420, 1.8],
            [620, 480, 2],
            [840, 430, 1.7],
            [350, 520, 1.9],
          ].map(([cx, cy, r], i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={r}
              fill={isDarkCanvas ? "#fff6d8" : "#ffffff"}
              opacity={isDarkCanvas ? 0.68 : 0.72}
            />
          ))}
        </svg>

        {/* Smart layout floating status pill */}
        <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3 sm:top-9">
          <span
            className={cn(
              "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-medium shadow-[var(--shadow-1)] backdrop-blur-md sm:gap-2 sm:px-3.5 sm:py-1 sm:text-[11px]",
              isDarkCanvas
                ? "border-white/15 bg-black/35 text-white/90"
                : "border-[var(--glass-border)] bg-[var(--glass-bg-strong)] text-ink/85",
            )}
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sage" aria-hidden="true" />
            <span className="truncate">
              Smart layout {layoutMode === "free" ? "paused" : "active"}: Drag to re-cluster or link goals.
            </span>
          </span>
        </div>

        {/* Tether line shown when dragging a goal-linked card */}
        {!isCompactStack && draggedEntry?.item.goal_id && draggedBox ? (
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          >
            <line
              x1={draggedBox.x + draggedBox.width / 2}
              y1={draggedBox.y + draggedBox.height / 2}
              x2={canvasSize.width / 2}
              y2={canvasSize.height / 2}
              stroke="var(--sage)"
              strokeWidth="2"
              strokeDasharray="6 6"
              opacity="0.7"
            />
          </svg>
        ) : null}

        {/* Center Anchor "Bloom" focal piece */}
        <div
          className={cn(
            isCompactStack
              ? "mb-5 flex justify-center"
              : "pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2",
          )}
        >
          <div className={cn(isDarkCanvas && "[&_span]:text-[#f7f2ea]")}>
            <BloomCenterpiece yearLabel="2027" />
          </div>
        </div>

        {/* Empty state CTA */}
        {visibleItems.length === 0 ? (
          <div className="relative z-20 flex h-full min-h-[420px] flex-col items-center justify-center px-4 text-center">
            <div className="mt-44 flex max-w-md flex-col items-center gap-3 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-6 shadow-[var(--shadow-2)] backdrop-blur-xl">
              <p className="font-heading text-xl font-medium text-ink">
                Start your 2027 collage
              </p>
              <p className="text-xs leading-relaxed text-muted">
                Load the curated starter board (Bali in May, Hike more, Provence, Lantern festival, Startup studio, Desert retreat &amp; Daily Mantra) or upload your own photos.
              </p>
              <div className="mt-1 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleLoadCuratedBoard()}
                  className="min-h-[44px] rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
                >
                  {seeding ? "Loading…" : "Load curated 2027 board"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setPhotoModalKey((k) => k + 1);
                    setPhotoModalOpen(true);
                  }}
                  className="min-h-[44px] rounded-full border border-divider bg-surface px-4 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
                >
                  + Upload photo
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              isCompactStack
                ? "relative z-20 columns-1 gap-4 space-y-4 tablet:columns-2"
                : "contents",
            )}
          >
            {visibleItems.map((entry) => {
              const box = getItemBox(entry);
              const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
              const presetId = isPresetArtPath(entry.item.image_path);
              const isDragging = activeDragId === entry.item.id;
              const isNote = meta.kind === "note" || meta.kind === "quote";
              const goalLabel = entry.goalTitle || meta.goalHint;

              return (
                <article
                  key={entry.item.id}
                  onPointerDown={(e) => handleClipPointerDown(e, entry)}
                  onPointerMove={handleClipPointerMove}
                  onPointerUp={(e) => handleClipPointerEnd(e, entry)}
                  onPointerCancel={(e) => handleClipPointerEnd(e, entry)}
                  onPointerLeave={() => clearLongPress()}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    clearLongPress();
                    openClipActionSheet(entry);
                  }}
                  style={
                    isCompactStack
                      ? { WebkitTouchCallout: "none" }
                      : {
                          position: "absolute",
                          left: `${box.x}px`,
                          top: `${box.y}px`,
                          width: `${box.width}px`,
                          transform: `rotate(${box.rotation}deg)`,
                          zIndex: isDragging ? 40 : meta.pinned ? 22 : 20,
                          WebkitTouchCallout: "none",
                        }
                  }
                  className={cn(
                    "group relative break-inside-avoid select-none transition-shadow motion-reduce:transition-none",
                    !isCompactStack && "cursor-grab active:cursor-grabbing touch-none",
                    isDragging && "scale-[1.03] shadow-2xl",
                    isNote
                      ? cn(
                          "rounded-xl border p-4 shadow-[var(--shadow-2)]",
                          NOTE_SURFACE_CLASS[meta.accent],
                        )
                      : "rounded-sm border border-white/80 bg-[#fffdf9] p-2.5 pb-4 text-[#24362f] shadow-[0_12px_30px_rgba(24,36,30,0.18)]",
                  )}
                >
                  <CardSticker kind={meta.sticker} />

                  {/* Hover quick toolbar */}
                  <div className="pointer-events-none absolute -top-3 right-1.5 z-30 flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-surface/95 px-1.5 py-0.5 opacity-0 shadow-md transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                    <button
                      type="button"
                      aria-label="Rotate left"
                      onClick={() => void handleQuickRotate(entry, -2)}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] text-ink hover:bg-divider/50 cursor-pointer"
                    >
                      ↺
                    </button>
                    <button
                      type="button"
                      aria-label="Rotate right"
                      onClick={() => void handleQuickRotate(entry, 2)}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] text-ink hover:bg-divider/50 cursor-pointer"
                    >
                      ↻
                    </button>
                    <button
                      type="button"
                      aria-label="Edit item"
                      onClick={() => {
                        setEditingItem(entry);
                        setPhotoModalKey((k) => k + 1);
                        setPhotoModalOpen(true);
                      }}
                      className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-ink hover:bg-divider/50 cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>

                  {isNote ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
                        {meta.title || (meta.kind === "quote" ? "Quote" : "Daily Mantra")}
                      </span>
                      <p
                        className={cn(
                          "font-heading text-[15px] leading-snug",
                          meta.kind === "quote" && "italic",
                        )}
                      >
                        {entry.item.caption || meta.alt}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div className="relative h-[152px] w-full overflow-hidden rounded-[2px] bg-[#e9eee9]">
                        {presetId ? (
                          <VisionPresetArtwork id={presetId} />
                        ) : entry.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={entry.imageUrl}
                            alt={meta.alt || entry.item.caption || "Vision board photo"}
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-xs text-muted">
                            Image unavailable
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-1 px-0.5">
                        <p className="font-heading text-[15px] font-medium leading-tight text-[#24362f]">
                          {entry.item.caption || meta.title || "Untitled dream"}
                        </p>
                        {goalLabel ? (
                          entry.item.goal_id ? (
                            <Link
                              href="/goals"
                              className="inline-flex w-fit items-center gap-1 rounded-full bg-[#e6efe9] px-2 py-0.5 text-[10px] font-semibold text-[#325742] hover:underline"
                            >
                              <span>Goal: {goalLabel}</span>
                            </Link>
                          ) : (
                            <span className="inline-flex w-fit items-center gap-1 rounded-full bg-[#f0ede6] px-2 py-0.5 text-[10px] font-medium text-[#5a665f]">
                              <span>Goal: {goalLabel}</span>
                            </span>
                          )
                        ) : null}
                      </div>
                    </div>
                  )}

                  {isDragging ? (
                    <span className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 rounded-full bg-sage-deep px-2 py-0.5 text-[9px] font-semibold text-white shadow">
                      Auto-spaced
                    </span>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {photoModalOpen ? (
        <VisionPhotoModal
          key={`vision-photo-${photoModalKey}`}
          open={photoModalOpen}
          editing={editingItem}
          goals={data.goals}
          onClose={() => setPhotoModalOpen(false)}
          onSaved={(message) => {
            show({ message, tone: "success" });
            router.refresh();
          }}
          onDelete={handleDelete}
        />
      ) : null}

      {noteModalOpen ? (
        <VisionNoteModal
          key={`vision-note-${noteModalKey}`}
          open={noteModalOpen}
          goals={data.goals}
          onClose={() => setNoteModalOpen(false)}
          onSaved={(message) => {
            show({ message, tone: "success" });
            router.refresh();
          }}
        />
      ) : null}

      {goalModalOpen ? (
        <VisionGoalLinkModal
          key="vision-goal-link"
          open={goalModalOpen}
          items={visibleItems}
          goals={data.goals}
          onClose={() => setGoalModalOpen(false)}
          onUpdated={(message) => {
            show({ message, tone: "success" });
            router.refresh();
          }}
        />
      ) : null}

      {/* Long-press / right-click action sheet for vision clips */}
      <Dialog
        open={Boolean(actionSheetItem)}
        onClose={() => {
          setActionSheetItem(null);
          setConfirmingDelete(false);
        }}
        variant="sheet"
        title={
          actionSheetItem
            ? actionSheetItem.item.caption ||
              parseVisionMeta(
                actionSheetItem.item.alt_text,
                actionSheetItem.item.image_path,
              ).title ||
              "Vision clip"
            : "Vision clip"
        }
        description="Edit this clip or remove it from your vision board."
      >
        {actionSheetItem ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                const target = actionSheetItem;
                setActionSheetItem(null);
                setConfirmingDelete(false);
                setEditingItem(target);
                setPhotoModalKey((k) => k + 1);
                setPhotoModalOpen(true);
              }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-primary)] px-4 text-sm font-semibold text-white shadow-xs transition hover:brightness-110 cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5Z" />
              </svg>
              <span>Edit</span>
            </button>

            {confirmingDelete ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="flex min-h-[46px] items-center justify-center rounded-full border border-divider bg-surface px-4 text-sm font-semibold text-ink transition hover:bg-divider/30 cursor-pointer"
                >
                  Keep clip
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(actionSheetItem)}
                  className="flex min-h-[46px] items-center justify-center rounded-full bg-danger px-4 text-sm font-semibold text-white shadow-xs transition hover:brightness-110 cursor-pointer"
                >
                  Confirm delete
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full border border-danger/35 bg-danger-bg px-4 text-sm font-semibold text-danger transition hover:bg-danger/15 cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M4.5 6h11M8 6V4.2h4V6M6.5 6l.7 10h5.6l.7-10" />
                </svg>
                <span>Delete</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setActionSheetItem(null);
                setConfirmingDelete(false);
              }}
              className="mt-1 flex min-h-[44px] w-full items-center justify-center rounded-full border border-divider/80 bg-[var(--paper)] px-4 text-sm font-medium text-muted transition hover:text-ink cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : null}
      </Dialog>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
