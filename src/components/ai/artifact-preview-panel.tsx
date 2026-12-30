"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { CodeBlock } from "@/components/ai/code-block";
import {
  PdfArtifactViewer,
  type PdfZoomPreset,
} from "@/components/ai/pdf-artifact-viewer";
import {
  buildSandboxedSrcDoc,
  formatArtifactLanguage,
  isPreviewableArtifact,
  type ChatArtifact,
} from "@/lib/ai/artifacts";
import {
  DEFAULT_EXPORT_THEME,
  EXPORT_THEME_LIST,
  getExportTheme,
  readStoredExportTheme,
  writeStoredExportTheme,
  type ExportThemeId,
} from "@/lib/ai/export-design";
import { exportProtocolPdf } from "@/lib/ai/export-pdf";
import { exportProtocolPpt } from "@/lib/ai/export-ppt";
import { downloadGeneratedFile } from "@/lib/file-exporter";
import { cn } from "@/lib/utils/cn";

export interface ArtifactPreviewPanelProps {
  artifact: ChatArtifact;
  openArtifacts: ChatArtifact[];
  allArtifacts: ChatArtifact[];
  widthPx: number;
  dark?: boolean;
  onWidthChange: (nextPx: number) => void;
  onSelectArtifact: (artifact: ChatArtifact) => void;
  onCloseTab: (artifactId: string) => void;
  onClose: () => void;
  onNotify?: (message: string, tone?: "neutral" | "error") => void;
}

/**
 * Pure React Markdown renderer with raw HTML strictly disabled (no dangerouslySetInnerHTML).
 */
function SafeArtifactMarkdown({ text, dark }: { text: string; dark: boolean }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  let ordered: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeLines: string[] = [];

  const renderInline = (raw: string, prefix: string): ReactNode[] => {
    const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
    return raw.split(tokenRe).map((part, idx) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={`${prefix}-b-${idx}`}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith("`") && part.endsWith("`")) {
        return (
          <code
            key={`${prefix}-c-${idx}`}
            className={cn(
              "rounded px-1.5 py-0.5 font-mono text-[0.88em]",
              dark ? "bg-white/10 text-sky-300" : "bg-neutral-100 text-neutral-800",
            )}
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
      if (link) {
        return (
          <a
            key={`${prefix}-l-${idx}`}
            href={link[2]}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "underline underline-offset-2",
              dark ? "text-sky-400 hover:text-sky-300" : "text-[var(--accent-primary)]",
            )}
          >
            {link[1]}
          </a>
        );
      }
      return <span key={`${prefix}-t-${idx}`}>{part}</span>;
    });
  };

  const flushBullets = (k: number) => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`ul-${k}`} className="my-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
        {bullets.map((b, i) => (
          <li key={i}>{renderInline(b, `b-${k}-${i}`)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  const flushOrdered = (k: number) => {
    if (ordered.length === 0) return;
    blocks.push(
      <ol key={`ol-${k}`} className="my-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
        {ordered.map((b, i) => (
          <li key={i}>{renderInline(b, `o-${k}-${i}`)}</li>
        ))}
      </ol>,
    );
    ordered = [];
  };

  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (trimmed.startsWith("```")) {
      if (inCode) {
        blocks.push(
          <CodeBlock
            key={`cb-${idx}`}
            code={codeLines.join("\n")}
            language={codeLang}
            dark={dark}
            showLineNumbers
          />,
        );
        inCode = false;
        codeLang = "";
        codeLines = [];
      } else {
        flushBullets(idx);
        flushOrdered(idx);
        inCode = true;
        codeLang = trimmed.slice(3).trim();
        codeLines = [];
      }
      return;
    }
    if (inCode) {
      codeLines.push(raw);
      return;
    }
    const h = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (h) {
      flushBullets(idx);
      flushOrdered(idx);
      const lvl = h[1]!.length;
      blocks.push(
        <p
          key={`h-${idx}`}
          className={cn(
            "font-semibold tracking-tight",
            lvl === 1 ? "mt-3 text-xl" : lvl === 2 ? "mt-2.5 text-lg" : "mt-2 text-base",
            dark ? "text-zinc-100" : "text-ink",
          )}
        >
          {renderInline(h[2]!, `h-${idx}`)}
        </p>,
      );
      return;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      flushOrdered(idx);
      bullets.push(trimmed.replace(/^[-*•]\s+/, ""));
      return;
    }
    if (/^\d+[.)]\s+/.test(trimmed)) {
      flushBullets(idx);
      ordered.push(trimmed.replace(/^\d+[.)]\s+/, ""));
      return;
    }
    flushBullets(idx);
    flushOrdered(idx);
    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className="h-2" />);
      return;
    }
    if (/^---+$/.test(trimmed)) {
      blocks.push(
        <hr key={`hr-${idx}`} className={cn("my-3", dark ? "border-white/10" : "border-[var(--divider)]")} />,
      );
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="text-sm leading-relaxed">
        {renderInline(raw, `p-${idx}`)}
      </p>,
    );
  });

  flushBullets(lines.length);
  flushOrdered(lines.length);

  return (
    <div
      className={cn(
        "h-full overflow-auto p-5 [-webkit-overflow-scrolling:touch]",
        dark ? "bg-[#0F1115] text-zinc-200" : "bg-white text-ink",
      )}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-1.5">{blocks}</div>
    </div>
  );
}

function isDocIcon(art: ChatArtifact): boolean {
  const ext = art.filename.split(".").pop()?.toLowerCase() ?? "";
  return art.kind === "pdf" || art.kind === "markdown" || ["pdf", "docx", "doc", "txt", "md"].includes(ext);
}

function getTypeLabel(art: ChatArtifact): string {
  const ext = (art.filename.split(".").pop() || art.language || "").trim().toLowerCase();
  if (ext === "pdf" || art.kind === "pdf") return "PDF";
  if (ext === "html" || ext === "htm") return "HTML";
  if (ext === "py" || ext === "python") return "PYTHON";
  if (ext === "js" || ext === "javascript" || ext === "mjs") return "JS";
  if (ext === "ts" || ext === "typescript") return "TS";
  if (ext === "md" || ext === "markdown") return "MARKDOWN";
  if (ext) return ext.toUpperCase();
  return "CODE";
}

const RUNNABLE_EXTENSIONS = new Set([
  "py",
  "python",
  "c",
  "cpp",
  "cc",
  "cxx",
  "java",
  "js",
  "javascript",
  "mjs",
  "ts",
  "typescript",
  "go",
  "rs",
  "rust",
  "cs",
  "csharp",
  "php",
  "rb",
  "ruby",
  "kt",
  "kotlin",
  "swift",
  "sql",
  "sh",
  "bash",
  "r",
  "dart",
  "scala",
  "lua",
  "pl",
  "perl",
]);

const PLOT_MARKER = "__AURA_PLOT__:";

function extractConsolePlots(stdout: string): {
  cleanStdout: string;
  plots: string[];
} {
  if (!stdout.includes(PLOT_MARKER)) {
    return { cleanStdout: stdout, plots: [] };
  }
  const plots: string[] = [];
  const cleanLines: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith(PLOT_MARKER)) {
      const b64 = trimmed.slice(PLOT_MARKER.length).trim();
      if (/^[A-Za-z0-9+/=]+$/.test(b64) && b64.length > 20) {
        plots.push(b64);
      }
      continue;
    }
    cleanLines.push(line);
  }
  return {
    cleanStdout: cleanLines.join("\n").trimEnd(),
    plots,
  };
}

interface CodeRunResultState {
  stdout: string;
  stderr: string;
  compileOutput?: string;
  exitCode: number | null;
  executionTimeMs?: number;
  status: "success" | "compile_error" | "runtime_error" | "timeout";
}

function isRunnableCodeArtifact(art: ChatArtifact): boolean {
  if (art.kind === "pdf" || art.kind === "svg" || art.kind === "markdown" || art.pptDeck) {
    return false;
  }
  const ext = (art.filename.split(".").pop() || art.language || "").trim().toLowerCase();
  if (ext === "html" || ext === "htm" || ext === "css" || ext === "svg") {
    return false;
  }
  return RUNNABLE_EXTENSIONS.has(ext) || RUNNABLE_EXTENSIONS.has(art.language.trim().toLowerCase());
}

const CONSOLE_HEIGHT_STORAGE_KEY = "aura-console-height-v2";
const FONT_SIZE_STORAGE_KEY = "aura-preview-font-size-v2";
const DRAWER_WIDTH_STORAGE_KEY = "aura-preview-drawer-width-v2";

function getDefaultConsoleHeight(): number {
  if (typeof window === "undefined") return 320;
  const target = Math.round(window.innerHeight * 0.42);
  const maxH = Math.max(200, Math.floor(window.innerHeight * 0.65));
  return Math.max(120, Math.min(maxH, target));
}

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    const num = raw ? Number(raw) : NaN;
    if (Number.isFinite(num)) {
      return Math.max(min, Math.min(max, Math.round(num)));
    }
  } catch {
    // Ignore storage errors.
  }
  return fallback;
}

const ZOOM_OPTIONS: ReadonlyArray<{ value: PdfZoomPreset; label: string }> = [
  { value: "fit", label: "Fit width" },
  { value: 0.75, label: "75%" },
  { value: 1, label: "100%" },
  { value: 1.25, label: "125%" },
  { value: 1.5, label: "150%" },
];

export function ArtifactPreviewPanel({
  artifact,
  openArtifacts,
  allArtifacts,
  widthPx,
  dark = false,
  onWidthChange,
  onSelectArtifact,
  onCloseTab,
  onClose,
  onNotify,
}: ArtifactPreviewPanelProps) {
  const canPreview = isPreviewableArtifact(artifact.kind);
  const isPdf = artifact.kind === "pdf";
  const isPpt = Boolean(artifact.pptDeck) || artifact.language === "pptx";
  const isRunnable = isRunnableCodeArtifact(artifact);
  const supportsExportTheme = isPdf || isPpt;
  const [tabChoice, setTabChoice] = useState<{ id: string; tab: "preview" | "code" } | null>(null);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<PdfZoomPreset>("fit");
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [exportTheme, setExportTheme] = useState<ExportThemeId>(() =>
    typeof window === "undefined" ? DEFAULT_EXPORT_THEME : readStoredExportTheme(),
  );
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [loadedFrameKey, setLoadedFrameKey] = useState<string>("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [resizingConsole, setResizingConsole] = useState(false);
  const [consoleHeight, setConsoleHeight] = useState<number>(() =>
    readStoredNumber(CONSOLE_HEIGHT_STORAGE_KEY, getDefaultConsoleHeight(), 120, 720),
  );
  const [consoleTall, setConsoleTall] = useState(false);
  const [codeFontSize, setCodeFontSize] = useState<number>(() =>
    readStoredNumber(FONT_SIZE_STORAGE_KEY, 16, 12, 22),
  );
  // Sandboxed code execution console state
  const [runningCode, setRunningCode] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [stdinOpen, setStdinOpen] = useState(false);
  const [stdinValue, setStdinValue] = useState("");
  const [runResult, setRunResult] = useState<CodeRunResultState | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [copiedOutput, setCopiedOutput] = useState(false);

  const asideRef = useRef<HTMLElement>(null);
  const switcherRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; startW: number } | null>(null);
  const consoleDragStartRef = useRef<{ y: number; startH: number } | null>(null);

  const changeCodeFontSize = (delta: number) => {
    setCodeFontSize((prev) => {
      const next = Math.max(12, Math.min(22, prev + delta));
      try {
        window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  const activeExportTheme = getExportTheme(exportTheme);
  const handleSelectExportTheme = (next: ExportThemeId) => {
    setExportTheme(next);
    setThemeMenuOpen(false);
    writeStoredExportTheme(next);
  };

  const activeTab: "preview" | "code" = !canPreview
    ? "code"
    : tabChoice && tabChoice.id === artifact.id
      ? tabChoice.tab
      : "preview";
  const frameKey = `${artifact.id}-${dark ? "d" : "l"}`;
  const iframeLoading =
    activeTab === "preview" &&
    (artifact.kind === "html" || artifact.kind === "svg" || artifact.kind === "react") &&
    loadedFrameKey !== frameKey;

  const setTab = (next: "preview" | "code") => {
    setTabChoice({ id: artifact.id, tab: next });
  };

  useEffect(() => {
    if (!switcherOpen && !zoomMenuOpen && !themeMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (switcherOpen && switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
      if (zoomMenuOpen && zoomMenuRef.current && !zoomMenuRef.current.contains(e.target as Node)) {
        setZoomMenuOpen(false);
      }
      if (themeMenuOpen && themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSwitcherOpen(false);
        setZoomMenuOpen(false);
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [switcherOpen, zoomMenuOpen, themeMenuOpen]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const delta = start.x - e.clientX;
      const maxW = Math.floor(window.innerWidth * 0.75);
      const minW = Math.min(520, maxW);
      const next = Math.max(minW, Math.min(maxW, start.startW + delta));
      onWidthChange(next);
      try {
        window.localStorage.setItem(DRAWER_WIDTH_STORAGE_KEY, String(Math.round(next)));
      } catch {
        // Ignore storage errors.
      }
    };
    const onUp = () => {
      dragStartRef.current = null;
      setResizing(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [resizing, onWidthChange]);

  useEffect(() => {
    if (!resizingConsole) return;
    const onMove = (e: PointerEvent) => {
      const start = consoleDragStartRef.current;
      if (!start) return;
      const drawerH = asideRef.current?.clientHeight || window.innerHeight;
      const maxH = Math.max(200, Math.floor(drawerH * 0.65));
      const delta = start.y - e.clientY;
      const next = Math.max(120, Math.min(maxH, Math.round(start.startH + delta)));
      setConsoleTall(false);
      setConsoleHeight(next);
      try {
        window.localStorage.setItem(CONSOLE_HEIGHT_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
    };
    const onUp = () => {
      consoleDragStartRef.current = null;
      setResizingConsole(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [resizingConsole]);

  const srcDoc = useMemo(() => {
    if (artifact.kind === "html" || artifact.kind === "svg" || artifact.kind === "react") {
      return buildSandboxedSrcDoc(artifact, dark);
    }
    return "";
  }, [artifact, dark]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      onNotify?.("Copied to clipboard", "neutral");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify?.("Could not copy artifact content.", "error");
    }
  };

  const handleRunCode = async () => {
    if (!isRunnable || runningCode || artifact.streaming) return;
    setConsoleOpen(true);
    setRunningCode(true);
    setRunError(null);
    setRunResult(null);

    try {
      const ext = artifact.filename.split(".").pop() || artifact.language || "";
      const res = await fetch("/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: ext,
          code: artifact.content,
          stdin: stdinValue,
          filename: artifact.filename,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as Partial<CodeRunResultState> & {
        error?: string;
      };

      if (!res.ok) {
        setRunError(data.error || `Execution failed (HTTP ${res.status}).`);
        return;
      }

      setRunResult({
        stdout: typeof data.stdout === "string" ? data.stdout : "",
        stderr: typeof data.stderr === "string" ? data.stderr : "",
        ...(typeof data.compileOutput === "string" && data.compileOutput
          ? { compileOutput: data.compileOutput }
          : {}),
        exitCode: typeof data.exitCode === "number" ? data.exitCode : null,
        ...(typeof data.executionTimeMs === "number"
          ? { executionTimeMs: data.executionTimeMs }
          : {}),
        status:
          data.status === "success" ||
          data.status === "compile_error" ||
          data.status === "runtime_error" ||
          data.status === "timeout"
            ? data.status
            : "success",
      });
    } catch {
      setRunError("Could not reach /api/code/run. Check your connection and try again.");
    } finally {
      setRunningCode(false);
    }
  };

  const parsedConsole = useMemo(
    () => extractConsolePlots(runResult?.stdout ?? ""),
    [runResult?.stdout],
  );

  const handleCopyOutput = async () => {
    const combined = [
      runResult?.compileOutput ? `[Compile]\n${runResult.compileOutput}` : "",
      parsedConsole.cleanStdout || "",
      runResult?.stderr ? `[Stderr]\n${runResult.stderr}` : "",
      runError || "",
    ]
      .filter(Boolean)
      .join("\n\n")
      .trim();
    if (!combined) return;
    try {
      await navigator.clipboard.writeText(combined);
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1800);
    } catch {
      onNotify?.("Could not copy console output.", "error");
    }
  };

  const handleDownload = async () => {
    try {
      const saved =
        artifact.pptDeck
          ? await exportProtocolPpt({
              deck: artifact.pptDeck,
              localDate: artifact.localDate,
              filename: artifact.filename,
              themeId: exportTheme,
            })
          : artifact.protocolDoc && artifact.localDate
            ? await exportProtocolPdf({
                doc: artifact.protocolDoc,
                localDate: artifact.localDate,
                filename: artifact.filename,
                themeId: exportTheme,
              })
            : await downloadGeneratedFile(
                artifact.filename,
                artifact.filename.split(".").pop() || artifact.language || "txt",
                artifact.content,
              );
      onNotify?.(`Downloaded ${saved}`, "neutral");
    } catch {
      onNotify?.(`Could not download ${artifact.filename}.`, "error");
    }
  };

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragStartRef.current = { x: e.clientX, startW: widthPx };
    setResizing(true);
  };

  const startConsoleResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const drawerH = asideRef.current?.clientHeight || window.innerHeight;
    const startH = consoleTall ? Math.floor(drawerH * 0.5) : consoleHeight;
    consoleDragStartRef.current = { y: e.clientY, startH };
    setResizingConsole(true);
  };

  const activeZoomLabel =
    ZOOM_OPTIONS.find((z) => z.value === zoomPreset)?.label ?? "Fit width";

  return (
    <aside
      ref={asideRef}
      role="region"
      aria-label={`Artifact preview: ${artifact.filename}`}
      style={expanded ? undefined : { ["--aura-panel-w" as string]: `${widthPx}px` }}
      className={cn(
        // Mobile: full-screen bottom sheet; Desktop: docked resizable right panel (or fullscreen when expanded).
        "fixed inset-x-0 bottom-0 top-8 z-50 flex flex-col overflow-hidden rounded-t-[24px] border-t shadow-2xl transition-colors",
        expanded
          ? "md:inset-0 md:z-50 md:w-full md:rounded-none md:border-l-0"
          : "md:inset-x-auto md:bottom-0 md:right-0 md:top-0 md:z-40 md:w-[var(--aura-panel-w)] md:rounded-none md:border-l md:border-t-0",
        dark
          ? "border-white/10 bg-[#13161C] text-zinc-100"
          : "border-[var(--divider)] bg-white text-ink",
      )}
    >
      {/* Mobile sheet handle */}
      <div className="flex justify-center pt-2 pb-1 md:hidden" aria-hidden="true">
        <span className={cn("h-1 w-10 rounded-full", dark ? "bg-white/20" : "bg-neutral-300")} />
      </div>

      {/* Desktop left-edge vertical split-pane drag handle */}
      {!expanded ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize preview panel"
          onPointerDown={startResize}
          className={cn(
            "absolute bottom-0 left-0 top-0 z-20 hidden w-1.5 cursor-col-resize transition-colors md:block",
            resizing ? "bg-emerald-500/60" : "hover:bg-emerald-500/40",
          )}
        />
      ) : null}

      {/* Row 1: Minimal Tab Bar (h-11 px-3 border-b) */}
      <div
        className={cn(
          "flex h-11 shrink-0 items-center gap-1.5 border-b px-3",
          dark ? "border-white/10 bg-[#161920]" : "border-[var(--divider)]/80 bg-[var(--paper)]/60",
        )}
      >
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          {openArtifacts.map((tabItem) => {
            const isActive = tabItem.id === artifact.id;
            const docTab = isDocIcon(tabItem);
            return (
              <div
                key={tabItem.id}
                className={cn(
                  "group inline-flex h-8 max-w-[240px] shrink-0 items-center gap-1.5 rounded-full border pl-2.5 pr-1.5 text-[12px] font-medium transition",
                  isActive
                    ? dark
                      ? "border-white/15 bg-[#232833] text-white"
                      : "border-black/[0.06] bg-white text-ink shadow-sm"
                    : dark
                      ? "border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                      : "border-transparent text-neutral-500 hover:bg-white/70 hover:text-ink",
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectArtifact(tabItem)}
                  title={tabItem.filename}
                  className="inline-flex min-w-0 items-center gap-1.5 cursor-pointer"
                >
                  {docTab ? (
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0 opacity-75">
                      <path d="M5.5 2.5h6l4 4v11a1.5 1.5 0 0 1-1.5 1.5h-8.5A1.5 1.5 0 0 1 4 17.5V4a1.5 1.5 0 0 1 1.5-1.5Z" />
                      <path d="M11.5 2.5v4h4" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0 opacity-75">
                      <path d="M7 6.5L3.5 10 7 13.5" />
                      <path d="M13 6.5L16.5 10 13 13.5" />
                      <path d="M11.2 4.5l-2.4 11" />
                    </svg>
                  )}
                  <span className="truncate">{tabItem.filename}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Close tab ${tabItem.filename}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tabItem.id);
                  }}
                  className={cn(
                    "ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[12px] leading-none transition cursor-pointer",
                    dark ? "text-zinc-400 hover:bg-white/15 hover:text-white" : "text-neutral-400 hover:bg-black/10 hover:text-ink",
                  )}
                >
                  ×
                </button>
              </div>
            );
          })}

          {allArtifacts.length > openArtifacts.length ? (
            <div ref={switcherRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setSwitcherOpen((o) => !o)}
                aria-label="Open another file"
                title="Open another file"
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium transition cursor-pointer",
                  dark ? "text-zinc-400 hover:bg-white/10 hover:text-white" : "text-neutral-500 hover:bg-black/[0.06] hover:text-ink",
                )}
              >
                +
              </button>
              {switcherOpen ? (
                <div
                  role="menu"
                  aria-label="Artifacts in this chat"
                  className={cn(
                    "aura-popover-in absolute left-0 top-full z-50 mt-1.5 max-h-64 w-64 overflow-y-auto rounded-2xl border p-1.5 shadow-xl backdrop-blur-md",
                    dark ? "border-white/10 bg-[#1B1F27]/95 text-zinc-100" : "border-black/[0.08] bg-white/98 text-ink",
                  )}
                >
                  {allArtifacts
                    .filter((item) => !openArtifacts.some((t) => t.id === item.id))
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectArtifact(item);
                          setSwitcherOpen(false);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer",
                          dark ? "text-zinc-300 hover:bg-white/[0.06]" : "text-neutral-700 hover:bg-neutral-50",
                        )}
                      >
                        <span className="truncate font-medium">{item.filename}</span>
                        <span className={cn("shrink-0 text-[10px]", dark ? "text-zinc-500" : "text-muted")}>
                          {formatArtifactLanguage(item.language)}
                        </span>
                      </button>
                    ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Right: Subtle expand toggle + Close button */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            title={expanded ? "Exit fullscreen" : "Expand fullscreen"}
            aria-label={expanded ? "Exit fullscreen" : "Expand fullscreen"}
            className={cn(
              "hidden h-7 w-7 shrink-0 items-center justify-center rounded-full transition md:inline-flex cursor-pointer",
              dark ? "text-zinc-400 hover:bg-[#232833] hover:text-white" : "text-neutral-500 hover:bg-black/[0.06] hover:text-ink",
            )}
          >
            {expanded ? (
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                <path d="M8 3v5H3M12 17v-5h5M17 8h-5V3M3 12h5v5" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                <path d="M3 8V3h5M17 12v5h-5M12 3h5v5M8 17H3v-5" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close preview"
            aria-label="Close preview drawer"
            className={cn(
              "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition cursor-pointer",
              dark ? "text-zinc-400 hover:bg-[#232833] hover:text-white" : "text-neutral-500 hover:bg-black/[0.06] hover:text-ink",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>
      </div>

      {/* Row 2: Clean Sub-Header Bar (h-10 px-3.5 border-b) */}
      <div
        className={cn(
          "flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3.5",
          dark ? "border-white/10 bg-[#13161C]" : "border-[var(--divider)]/75 bg-white",
        )}
      >
        {/* Left: minimal uppercase type label */}
        <span
          className={cn(
            "min-w-0 shrink-0 whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.12em]",
            dark ? "text-zinc-400" : "text-neutral-500",
          )}
        >
          {getTypeLabel(artifact)}
        </span>

        {/* Right: Theme picker (PDF/PPTX) + Zoom dropdown (PDF) OR subtle Preview/Code icon toggle + Download icon */}
        <div className="flex shrink-0 items-center gap-1.5">
          {supportsExportTheme ? (
            <div ref={themeMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                aria-label={`Export theme: ${activeExportTheme.label}`}
                title="Choose export theme"
                onClick={() => {
                  setZoomMenuOpen(false);
                  setThemeMenuOpen((o) => !o);
                }}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition cursor-pointer",
                  dark
                    ? "text-zinc-200 hover:bg-white/[0.08]"
                    : "text-neutral-700 hover:bg-neutral-100",
                )}
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: activeExportTheme.accentHex }}
                  className="h-2.5 w-2.5 rounded-full ring-1 ring-black/15"
                />
                <span>{activeExportTheme.label}</span>
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 opacity-70">
                  <path d="M4.5 6.5L8 10l3.5-3.5" />
                </svg>
              </button>
              {themeMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Export theme"
                  className={cn(
                    "aura-popover-in absolute right-0 top-full z-50 mt-1.5 w-52 rounded-xl border p-1 shadow-xl backdrop-blur-md",
                    dark
                      ? "border-white/10 bg-[#1B1F27]/95 text-zinc-100"
                      : "border-black/[0.08] bg-white/98 text-ink",
                  )}
                >
                  {EXPORT_THEME_LIST.map((t) => {
                    const active = t.id === exportTheme;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => handleSelectExportTheme(t.id)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition cursor-pointer",
                          dark
                            ? active
                              ? "bg-white/12 text-white"
                              : "text-zinc-300 hover:bg-white/[0.06]"
                            : active
                              ? "bg-neutral-100 text-neutral-900"
                              : "text-neutral-700 hover:bg-neutral-50",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: t.accentHex }}
                          className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold leading-tight">{t.label}</span>
                          <span className={cn("block text-[10.5px] leading-tight", dark ? "text-zinc-400" : "text-neutral-500")}>
                            {t.bestFor}
                          </span>
                        </span>
                        {active ? (
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cn("h-3.5 w-3.5 shrink-0", dark ? "text-sky-400" : "text-[var(--accent-primary)]")}>
                            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                          </svg>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {isPdf ? (
            <div ref={zoomMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={zoomMenuOpen}
                onClick={() => setZoomMenuOpen((o) => !o)}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition cursor-pointer",
                  dark
                    ? "text-zinc-200 hover:bg-white/[0.08]"
                    : "text-neutral-700 hover:bg-neutral-100",
                )}
              >
                <span className="tabular-nums">{activeZoomLabel}</span>
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 opacity-70">
                  <path d="M4.5 6.5L8 10l3.5-3.5" />
                </svg>
              </button>
              {zoomMenuOpen ? (
                <div
                  role="menu"
                  aria-label="PDF zoom level"
                  className={cn(
                    "aura-popover-in absolute right-0 top-full z-50 mt-1.5 w-32 rounded-xl border p-1 shadow-xl backdrop-blur-md",
                    dark
                      ? "border-white/10 bg-[#1B1F27]/95 text-zinc-100"
                      : "border-black/[0.08] bg-white/98 text-ink",
                  )}
                >
                  {ZOOM_OPTIONS.map((opt) => {
                    const active = opt.value === zoomPreset;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setZoomPreset(opt.value);
                          setZoomMenuOpen(false);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition cursor-pointer",
                          dark
                            ? active
                              ? "bg-white/12 text-white"
                              : "text-zinc-300 hover:bg-white/[0.06]"
                            : active
                              ? "bg-neutral-100 text-neutral-900"
                              : "text-neutral-700 hover:bg-neutral-50",
                        )}
                      >
                        <span>{opt.label}</span>
                        {active ? (
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cn("h-3.5 w-3.5", dark ? "text-sky-400" : "text-[var(--accent-primary)]")}>
                            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                          </svg>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {canPreview ? (
                <div
                  role="tablist"
                  aria-label="View mode"
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-lg p-0.5",
                    dark ? "bg-[#1B1F27]" : "bg-neutral-100",
                  )}
                >
                  <button
                    type="button"
                    role="tab"
                    title="Preview"
                    aria-label="Preview view"
                    aria-selected={activeTab === "preview"}
                    onClick={() => setTab("preview")}
                    className={cn(
                      "inline-flex h-6 w-7 items-center justify-center rounded-md transition cursor-pointer",
                      activeTab === "preview"
                        ? dark
                          ? "bg-[#2C3340] text-white shadow-xs"
                          : "bg-white text-ink shadow-xs"
                        : dark
                          ? "text-zinc-400 hover:text-zinc-200"
                          : "text-neutral-500 hover:text-ink",
                    )}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M2 10s3.2-5.5 8-5.5S18 10 18 10s-3.2 5.5-8 5.5S2 10 2 10Z" />
                      <circle cx="10" cy="10" r="2.2" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    title="Code"
                    aria-label="Code view"
                    aria-selected={activeTab === "code"}
                    onClick={() => setTab("code")}
                    className={cn(
                      "inline-flex h-6 w-7 items-center justify-center rounded-md transition cursor-pointer",
                      activeTab === "code"
                        ? dark
                          ? "bg-[#2C3340] text-white shadow-xs"
                          : "bg-white text-ink shadow-xs"
                        : dark
                          ? "text-zinc-400 hover:text-zinc-200"
                          : "text-neutral-500 hover:text-ink",
                    )}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M7 6.5L3.5 10 7 13.5" />
                      <path d="M13 6.5L16.5 10 13 13.5" />
                      <path d="M11.2 4.5l-2.4 11" />
                    </svg>
                  </button>
                </div>
              ) : null}

              {/* Compact A- / 16px / A+ code font size controls */}
              <div
                aria-label="Code font size"
                className={cn(
                  "inline-flex h-7 shrink-0 items-center overflow-hidden rounded-lg border text-[10.5px] font-medium",
                  dark ? "border-white/10 bg-[#1B1F27] text-zinc-300" : "border-neutral-200 bg-neutral-50 text-neutral-700",
                )}
              >
                <button
                  type="button"
                  disabled={codeFontSize <= 12}
                  onClick={() => changeCodeFontSize(-1)}
                  title="Decrease font size"
                  aria-label="Decrease font size"
                  className={cn(
                    "px-1.5 py-1 transition disabled:opacity-35 cursor-pointer",
                    dark ? "hover:bg-white/10" : "hover:bg-neutral-200/70",
                  )}
                >
                  A−
                </button>
                <span className="min-w-[34px] text-center tabular-nums opacity-80">
                  {codeFontSize}px
                </span>
                <button
                  type="button"
                  disabled={codeFontSize >= 22}
                  onClick={() => changeCodeFontSize(1)}
                  title="Increase font size"
                  aria-label="Increase font size"
                  className={cn(
                    "px-1.5 py-1 transition disabled:opacity-35 cursor-pointer",
                    dark ? "hover:bg-white/10" : "hover:bg-neutral-200/70",
                  )}
                >
                  A+
                </button>
              </div>

              {isRunnable ? (
                <>
                  <button
                    type="button"
                    disabled={runningCode || artifact.streaming}
                    onClick={() => void handleRunCode()}
                    title="Run code"
                    aria-label={runningCode ? "Running code" : "Run code"}
                    className={cn(
                      "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer",
                      dark
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30 hover:bg-emerald-500/30"
                        : "bg-emerald-600 text-white hover:bg-emerald-700",
                    )}
                  >
                    {runningCode ? (
                      <>
                        <span className="h-3 w-3 animate-spin rounded-full border-2 border-current/30 border-t-current" />
                        <span>Running...</span>
                      </>
                    ) : (
                      <>
                        <span>Run</span>
                        <span aria-hidden="true" className="text-[9px] leading-none">▶</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConsoleOpen((o) => !o)}
                    title={consoleOpen ? "Hide console" : "Show console"}
                    aria-label="Toggle console"
                    aria-pressed={consoleOpen}
                    className={cn(
                      "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition cursor-pointer",
                      consoleOpen
                        ? dark
                          ? "bg-white/12 text-white"
                          : "bg-neutral-200 text-neutral-900"
                        : dark
                          ? "text-zinc-400 hover:bg-[#232833] hover:text-white"
                          : "text-neutral-500 hover:bg-neutral-100 hover:text-ink",
                    )}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <rect x="2.5" y="4" width="15" height="12" rx="2" />
                      <path d="M6 8.5L8.5 10.5 6 12.5M10.5 12.5h3.5" />
                    </svg>
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={() => void handleCopy()}
                title={copied ? "Copied" : "Copy"}
                aria-label="Copy content"
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition cursor-pointer",
                  dark ? "text-zinc-400 hover:bg-[#232833] hover:text-white" : "text-neutral-500 hover:bg-neutral-100 hover:text-ink",
                )}
              >
                {copied ? (
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-emerald-500">
                    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                    <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                    <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" />
                  </svg>
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void handleDownload()}
            title="Download"
            aria-label="Download file"
            className={cn(
              "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition cursor-pointer",
              dark ? "text-zinc-400 hover:bg-[#232833] hover:text-white" : "text-neutral-500 hover:bg-neutral-100 hover:text-ink",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <path d="M10 3.5v9" />
              <path d="M6.5 9.2L10 12.7l3.5-3.5" />
              <path d="M4 14.5v1.3A1.7 1.7 0 0 0 5.7 17.5h8.6a1.7 1.7 0 0 0 1.7-1.7v-1.3" />
            </svg>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {activeTab === "code" ? (
            <div className={cn("h-full overflow-auto", dark ? "bg-[#0F1115]" : "bg-white")}>
              <CodeBlock
                code={artifact.content}
                language={artifact.language}
                streaming={artifact.streaming}
                dark={dark}
                showLineNumbers
                hideHeader
                fontSizePx={codeFontSize}
              />
            </div>
          ) : artifact.kind === "pdf" ? (
            <PdfArtifactViewer
              content={artifact.content}
              title={artifact.title}
              filename={artifact.filename}
              zoomPreset={zoomPreset}
              themeId={exportTheme}
              dark={dark}
              protocolDoc={artifact.protocolDoc}
              localDate={artifact.localDate}
              onDownload={() => void handleDownload()}
            />
          ) : artifact.kind === "markdown" ? (
            <SafeArtifactMarkdown text={artifact.content} dark={dark} />
          ) : (
            <div className={cn("relative h-full w-full", dark ? "bg-[#0F1115]" : "bg-white")}>
              {iframeLoading ? (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/5 backdrop-blur-[1px]">
                  <span className="inline-flex items-center gap-2 rounded-full bg-black/75 px-3 py-1.5 text-[11px] font-medium text-white">
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Loading preview…
                  </span>
                </div>
              ) : null}
              <iframe
                key={frameKey}
                title={artifact.title}
                sandbox="allow-scripts"
                srcDoc={srcDoc}
                onLoad={() => setLoadedFrameKey(frameKey)}
                className="h-full w-full border-0 bg-white"
              />
            </div>
          )}
        </div>

        {/* Collapsible Resizable Bottom Console Panel for runnable code files */}
        {isRunnable && consoleOpen ? (
          <div
            role="region"
            aria-label="Execution console"
            style={{
              height: consoleTall ? "50%" : `${consoleHeight}px`,
              maxHeight: "65%",
              minHeight: "120px",
            }}
            className={cn(
              "relative flex shrink-0 flex-col border-t",
              dark
                ? "border-white/10 bg-[#0D1015] text-zinc-100"
                : "border-[var(--divider)] bg-neutral-50 text-ink",
            )}
          >
            {/* Horizontal top drag handle for resizing console height */}
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize console height"
              onPointerDown={startConsoleResize}
              className={cn(
                "absolute -top-0.5 left-0 right-0 z-20 h-1.5 cursor-row-resize transition-colors",
                resizingConsole ? "bg-emerald-500/60" : "hover:bg-emerald-500/40",
              )}
            />
            {/* Console Header */}
            <div
              className={cn(
                "flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]",
                dark ? "border-white/10 bg-[#141820]" : "border-[var(--divider)]/75 bg-white",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-semibold tracking-wide">Console</span>
                {runResult ? (
                  <>
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        runResult.status === "success"
                          ? dark
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-emerald-100 text-emerald-800"
                          : dark
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-rose-100 text-rose-700",
                      )}
                    >
                      {runResult.status === "success"
                        ? `Exited ${runResult.exitCode ?? 0}`
                        : runResult.status === "timeout"
                          ? "Timeout"
                          : runResult.status === "compile_error"
                            ? "Compile Error"
                            : "Error"}
                    </span>
                    {typeof runResult.executionTimeMs === "number" ? (
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] tabular-nums",
                          dark ? "bg-white/[0.07] text-zinc-300" : "bg-neutral-100 text-neutral-600",
                        )}
                      >
                        {runResult.executionTimeMs} ms
                      </span>
                    ) : null}
                  </>
                ) : runningCode ? (
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] opacity-75">
                    <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-current/30 border-t-current" />
                    Running…
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setStdinOpen((o) => !o)}
                  className={cn(
                    "rounded-md px-2 py-1 text-[10.5px] font-medium transition cursor-pointer",
                    stdinOpen
                      ? dark
                        ? "bg-white/12 text-white"
                        : "bg-neutral-200 text-neutral-900"
                      : dark
                        ? "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                        : "text-neutral-600 hover:bg-neutral-100",
                  )}
                >
                  Input (stdin)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRunResult(null);
                    setRunError(null);
                  }}
                  className={cn(
                    "rounded-md px-2 py-1 text-[10.5px] font-medium transition cursor-pointer",
                    dark
                      ? "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                      : "text-neutral-600 hover:bg-neutral-100",
                  )}
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyOutput()}
                  className={cn(
                    "rounded-md px-2 py-1 text-[10.5px] font-medium transition cursor-pointer",
                    dark
                      ? "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                      : "text-neutral-600 hover:bg-neutral-100",
                  )}
                >
                  {copiedOutput ? "Copied" : "Copy Output"}
                </button>
                <button
                  type="button"
                  onClick={() => setConsoleTall((t) => !t)}
                  aria-label={consoleTall ? "Restore console height" : "Expand console height"}
                  title={consoleTall ? "Restore height" : "Expand console"}
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-md transition cursor-pointer",
                    dark ? "text-zinc-400 hover:bg-white/10 hover:text-white" : "text-neutral-500 hover:bg-neutral-200 hover:text-ink",
                  )}
                >
                  {consoleTall ? (
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M4.5 6.5L8 10l3.5-3.5" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M4.5 9.5L8 6l3.5 3.5" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setConsoleOpen(false)}
                  aria-label="Close console"
                  title="Close console"
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-md transition cursor-pointer",
                    dark ? "text-zinc-400 hover:bg-white/10 hover:text-white" : "text-neutral-500 hover:bg-neutral-200 hover:text-ink",
                  )}
                >
                  ×
                </button>
              </div>
            </div>

            {/* Optional collapsible Input (stdin) box */}
            {stdinOpen ? (
              <div
                className={cn(
                  "shrink-0 border-b px-3 py-2",
                  dark ? "border-white/10 bg-[#11151D]" : "border-[var(--divider)]/60 bg-white/80",
                )}
              >
                <label className={cn("mb-1 block text-[10.5px] font-medium", dark ? "text-zinc-400" : "text-neutral-600")}>
                  Input (stdin)
                  <textarea
                    rows={2}
                    value={stdinValue}
                    onChange={(e) => setStdinValue(e.target.value)}
                    placeholder="Enter line-by-line input for input(), scanf(), cin, or Scanner…"
                    className={cn(
                      "mt-1 w-full resize-none rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none",
                      dark
                        ? "border-white/10 bg-[#0B0E13] text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400/50"
                        : "border-neutral-200 bg-neutral-50 text-neutral-900 placeholder:text-neutral-400 focus:border-[var(--accent-primary)]/50",
                    )}
                  />
                </label>
              </div>
            ) : null}

            {/* Console Output Scroll Area (independent both-axis scroll) */}
            <div
              style={{ fontSize: `${Math.max(13, codeFontSize - 0.5)}px` }}
              className="min-h-0 flex-1 overflow-y-auto overflow-x-auto px-3.5 py-2.5 font-mono leading-relaxed"
            >
              {runError ? (
                <pre className={cn("whitespace-pre-wrap break-words", dark ? "text-rose-400" : "text-rose-600")}>
                  {runError}
                </pre>
              ) : runningCode ? (
                <p className={cn("text-xs", dark ? "text-zinc-400" : "text-neutral-500")}>
                  Executing {artifact.filename}…
                </p>
              ) : runResult ? (
                <div className="flex flex-col gap-2">
                  {runResult.compileOutput ? (
                    <pre
                      className={cn(
                        "whitespace-pre-wrap break-words rounded-lg border px-2.5 py-1.5",
                        dark
                          ? "border-amber-400/25 bg-amber-500/10 text-amber-200"
                          : "border-amber-200 bg-amber-50 text-amber-800",
                      )}
                    >
                      {runResult.compileOutput}
                    </pre>
                  ) : null}
                  {parsedConsole.cleanStdout ? (
                    <pre className={cn("whitespace-pre-wrap break-words", dark ? "text-zinc-100" : "text-neutral-900")}>
                      {parsedConsole.cleanStdout}
                    </pre>
                  ) : null}
                  {parsedConsole.plots.map((b64, idx) => (
                    <div
                      key={idx}
                      className={cn(
                        "overflow-hidden rounded-lg border p-1.5",
                        dark ? "border-white/10 bg-white" : "border-neutral-200 bg-white",
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`data:image/png;base64,${b64}`}
                        alt={`Plot output ${idx + 1}`}
                        className="block max-h-[320px] w-auto max-w-full rounded object-contain"
                      />
                    </div>
                  ))}
                  {runResult.stderr ? (
                    <pre className={cn("whitespace-pre-wrap break-words", dark ? "text-rose-400" : "text-rose-600")}>
                      {runResult.stderr}
                    </pre>
                  ) : null}
                  {!runResult.compileOutput &&
                  !parsedConsole.cleanStdout &&
                  parsedConsole.plots.length === 0 &&
                  !runResult.stderr ? (
                    <p className={cn("italic", dark ? "text-zinc-500" : "text-neutral-400")}>
                      (No output)
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className={cn("text-xs", dark ? "text-zinc-500" : "text-neutral-400")}>
                  Click Run ▶ to execute {artifact.filename}.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
