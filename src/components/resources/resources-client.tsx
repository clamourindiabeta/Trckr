"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  createStarterFoldersAction,
  getResourceSignedUrlAction,
  restoreFolderAction,
  restoreResourceFileAction,
  toggleResourceFavoriteAction,
  trashFolderAction,
  trashResourceFileAction,
} from "@/lib/data/resource-actions";
import {
  FOLDER_LOCK_AUTO_RELOCK_MS,
  type PublicFolderLockState,
} from "@/lib/resources/folder-lock";
import { cn } from "@/lib/utils/cn";
import {
  extractBookmarkUrl,
  formatBytes,
  formatRelativeUpdatedLabel,
  formatStorageSummary,
} from "@/lib/validations/resources";
import type {
  ResourceFileWithKind,
  ResourceFolder,
  ResourceScopeView,
  ResourcesPageData,
} from "@/types/resources";
import {
  LockGlyph,
  SetFolderLockModal,
  UnlockFolderModal,
} from "./folder-lock-modals";
import {
  NewFolderModal,
  RenameMoveResourceModal,
  UploadResourceModal,
} from "./resource-modals";

export interface ResourcesClientProps {
  data: ResourcesPageData;
}

const FILTER_PILLS: ReadonlyArray<{ id: ResourceScopeView; label: string }> = [
  { id: "all", label: "All files" },
  { id: "folders", label: "Folders" },
  { id: "favorites", label: "Starred" },
  { id: "recent", label: "Recent" },
];

function FolderGlyph({ color }: { color: string | null }) {
  const fill = color || "#E9A178";
  return (
    <span
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border)]"
      style={{ backgroundColor: `${fill}22`, color: fill }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6">
        <path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.9a2.5 2.5 0 0 1 1.77.73L12.94 6.5H18.5A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z" />
      </svg>
    </span>
  );
}

function ResourceFileGlyph({
  file,
  isBookmark,
}: {
  file: ResourceFileWithKind;
  isBookmark: boolean;
}) {
  if (isBookmark) {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-mist/40 bg-mist-soft text-ink" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5l-1 1" />
          <path d="M11.5 8.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5l1-1" />
        </svg>
      </span>
    );
  }
  if (file.extension.toLowerCase() === "pdf") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-apricot/45 bg-apricot-soft text-ink" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <path d="M5 2.5h6.5L15 6v11.5H5v-15Z" />
          <path d="M11.5 2.5V6H15" />
          <path d="M7.5 11h5M7.5 14h3.5" />
        </svg>
      </span>
    );
  }
  if (file.kind === "image") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--lavender-border)] bg-[var(--lavender-surface)] text-ink" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
          <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
          <circle cx="7.2" cy="8" r="1.4" />
          <path d="M3 14.2l4.2-4 3 3 2.5-2.3 4.3 4.1" />
        </svg>
      </span>
    );
  }
  if (file.kind === "spreadsheet") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sage/45 bg-sage-soft text-sage-deep" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">
          <rect x="3" y="3.5" width="14" height="13" rx="2" />
          <path d="M3 8h14M8.5 8v8.5" />
        </svg>
      </span>
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-divider bg-paper text-ink" aria-hidden="true">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
        <path d="M5 2.5h6.5L15 6v11.5H5v-15Z" />
        <path d="M11.5 2.5V6H15" />
      </svg>
    </span>
  );
}

export function ResourcesClient({ data }: ResourcesClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [searchText, setSearchText] = useState(data.searchQuery);
  const [hiddenFileIds, setHiddenFileIds] = useState<Set<string>>(new Set());
  const [hiddenFolderIds, setHiddenFolderIds] = useState<Set<string>>(new Set());
  const [favOverrides, setFavOverrides] = useState<Record<string, boolean>>({});
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [openFolderMenuId, setOpenFolderMenuId] = useState<string | null>(null);

  // In-memory Folder Lock state (re-locks automatically on refresh or timeout).
  const [lockMap, setLockMap] = useState<Record<string, PublicFolderLockState>>(
    data.folderLocks,
  );
  const [unlockedFilesByFolder, setUnlockedFilesByFolder] = useState<
    Record<string, ResourceFileWithKind[]>
  >({});
  const [activeUnlockedFolderId, setActiveUnlockedFolderId] = useState<string | null>(null);
  const relockTimerRef = useRef<number | null>(null);

  // Modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderKey, setNewFolderKey] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadKey, setUploadKey] = useState(0);
  const [renamingFile, setRenamingFile] = useState<ResourceFileWithKind | null>(null);
  const [renameKey, setRenameKey] = useState(0);
  const [lockConfigFolder, setLockConfigFolder] = useState<ResourceFolder | null>(null);
  const [lockConfigKey, setLockConfigKey] = useState(0);
  const [unlockTargetFolder, setUnlockTargetFolder] = useState<ResourceFolder | null>(null);
  const [unlockKey, setUnlockKey] = useState(0);
  const [seedingFolders, setSeedingFolders] = useState(false);

  const unlockedCount = Object.keys(unlockedFilesByFolder).length;

  useEffect(() => {
    if (unlockedCount === 0) return;
    if (relockTimerRef.current) window.clearTimeout(relockTimerRef.current);
    relockTimerRef.current = window.setTimeout(() => {
      setUnlockedFilesByFolder({});
      setActiveUnlockedFolderId(null);
      show({ message: "Locked folders re-locked automatically.", tone: "neutral" });
    }, FOLDER_LOCK_AUTO_RELOCK_MS);
    return () => {
      if (relockTimerRef.current) window.clearTimeout(relockTimerRef.current);
    };
  }, [unlockedCount, show]);

  const lockAllFolders = () => {
    setUnlockedFilesByFolder({});
    setActiveUnlockedFolderId(null);
    show({ message: "All locked folders are now locked.", tone: "neutral" });
  };

  const serverUsedBytes = data.usage?.used_bytes ?? 0;
  const [usedBytes, setUsedBytes] = useState<number>(serverUsedBytes);
  const [summaryModal, setSummaryModal] = useState<{
    title: string;
    loading: boolean;
    bullets: string[];
    error: string | null;
  } | null>(null);

  const handleSummarizeFile = async (file: ResourceFileWithKind) => {
    setOpenMenuId(null);
    const label = file.name.replace(/\.txt$/i, "");
    setSummaryModal({
      title: label,
      loading: true,
      bullets: [],
      error: null,
    });
    try {
      const res = await fetch("/api/ai/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: label,
          text: file.description ?? "",
          kind: "resource",
        }),
      });
      const json = (await res.json()) as { bullets?: string[]; error?: string };
      if (!res.ok || !json.bullets) {
        setSummaryModal({
          title: label,
          loading: false,
          bullets: [],
          error: json.error || "Could not summarize this resource.",
        });
        return;
      }
      setSummaryModal({
        title: label,
        loading: false,
        bullets: json.bullets,
        error: null,
      });
    } catch {
      setSummaryModal({
        title: label,
        loading: false,
        bullets: [],
        error: "Network error while summarizing.",
      });
    }
  };
  const [prevServerUsedBytes, setPrevServerUsedBytes] = useState<number>(serverUsedBytes);
  if (serverUsedBytes !== prevServerUsedBytes) {
    setPrevServerUsedBytes(serverUsedBytes);
    setUsedBytes(serverUsedBytes);
  }

  const storage = formatStorageSummary(
    usedBytes,
    data.usage?.quota_bytes ?? 0,
  );

  const visibleFolders = data.folders.filter((f) => !hiddenFolderIds.has(f.id));

  // If viewing an unlocked folder in-memory, render its verified files safely.
  const activeUnlockedFolder = activeUnlockedFolderId
    ? data.allFolders.find((f) => f.id === activeUnlockedFolderId) ?? null
    : null;
  const [recentAddedFiles, setRecentAddedFiles] = useState<ResourceFileWithKind[]>([]);

  const rawDisplayedFiles = activeUnlockedFolderId
    ? unlockedFilesByFolder[activeUnlockedFolderId] ?? []
    : data.files;

  const displayedFiles = [
    ...recentAddedFiles.filter(
      (added) =>
        !rawDisplayedFiles.some((f) => f.id === added.id) &&
        (activeUnlockedFolderId
          ? added.folder_id === activeUnlockedFolderId
          : data.folderId
            ? added.folder_id === data.folderId
            : data.view === "all"),
    ),
    ...rawDisplayedFiles,
  ].filter((f) => !hiddenFileIds.has(f.id));

  const buildUrl = (opts: {
    view?: ResourceScopeView;
    folder?: string | null;
    q?: string;
    kind?: string;
  }) => {
    const params = new URLSearchParams();
    const nextView = opts.view ?? data.view;
    if (nextView !== "all") params.set("view", nextView);
    const nextFolder = opts.folder === undefined ? data.folderId : opts.folder;
    if (nextFolder && nextView === "all") params.set("folder", nextFolder);
    const nextQ = opts.q === undefined ? searchText.trim() : opts.q.trim();
    if (nextQ) params.set("q", nextQ);
    const nextKind = opts.kind ?? data.kindFilter;
    if (nextKind && nextKind !== "all") params.set("kind", nextKind);
    const qs = params.toString();
    return qs ? `/resources?${qs}` : "/resources";
  };

  const handleSearchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setActiveUnlockedFolderId(null);
    router.push(buildUrl({ q: searchText, view: "all" }));
  };

  const handleToggleFavorite = async (file: ResourceFileWithKind) => {
    const current = favOverrides[file.id] ?? file.is_favorite;
    const next = !current;
    setFavOverrides((prev) => ({ ...prev, [file.id]: next }));
    const res = await toggleResourceFavoriteAction(file.id, next);
    if (!res.ok) {
      setFavOverrides((prev) => ({ ...prev, [file.id]: current }));
      show({ message: res.error, tone: "error" });
      return;
    }
    router.refresh();
  };

  const handleOpenFile = async (file: ResourceFileWithKind) => {
    const bookmark = extractBookmarkUrl(file.description);
    if (bookmark) {
      window.open(bookmark, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      const res = await getResourceSignedUrlAction(file.id);
      if (!res.ok) {
        console.error("Resource open error:", { fileId: file.id, error: res.error });
        show({ message: res.error, tone: "error" });
        return;
      }
      window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      console.error("Resource open exception:", err);
      show({
        message:
          err instanceof Error
            ? err.message
            : "Could not open this file right now.",
        tone: "error",
      });
    }
  };

  const handleDeleteFile = async (file: ResourceFileWithKind) => {
    setOpenMenuId(null);
    const sizeDelta = Math.max(0, Number(file.size_bytes) || 0);
    setHiddenFileIds((prev) => new Set(prev).add(file.id));
    setUsedBytes((prev) => Math.max(0, prev - sizeDelta));
    const res = await trashResourceFileAction(file.id);
    if (!res.ok) {
      setHiddenFileIds((prev) => {
        const next = new Set(prev);
        next.delete(file.id);
        return next;
      });
      setUsedBytes((prev) => prev + sizeDelta);
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Removed "${file.name}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        setUsedBytes((prev) => prev + sizeDelta);
        void restoreResourceFileAction(file.id).then((r) => {
          if (r.ok) {
            setHiddenFileIds((prev) => {
              const next = new Set(prev);
              next.delete(file.id);
              return next;
            });
            router.refresh();
          } else {
            setUsedBytes((prev) => Math.max(0, prev - sizeDelta));
          }
        });
      },
    });
    router.refresh();
  };

  const handleDeleteFolder = async (folder: ResourceFolder) => {
    setOpenFolderMenuId(null);
    setHiddenFolderIds((prev) => new Set(prev).add(folder.id));
    const res = await trashFolderAction(folder.id);
    if (!res.ok) {
      setHiddenFolderIds((prev) => {
        const next = new Set(prev);
        next.delete(folder.id);
        return next;
      });
      show({ message: res.error, tone: "error" });
      return;
    }
    show({
      message: `Removed "${folder.name}".`,
      tone: "neutral",
      actionLabel: "Undo",
      durationMs: 6000,
      onAction: () => {
        void restoreFolderAction(folder.id).then((r) => {
          if (r.ok) {
            setHiddenFolderIds((prev) => {
              const next = new Set(prev);
              next.delete(folder.id);
              return next;
            });
            router.refresh();
          }
        });
      },
    });
    router.refresh();
  };

  const handleSeedFolders = async () => {
    if (seedingFolders) return;
    setSeedingFolders(true);
    try {
      const res = await createStarterFoldersAction();
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      show({
        message:
          res.count > 0
            ? `Added ${res.count} starter folders.`
            : "Starter folders are already ready.",
        tone: "success",
      });
      router.refresh();
    } finally {
      setSeedingFolders(false);
    }
  };

  const showFoldersSection =
    !data.searchQuery &&
    !activeUnlockedFolderId &&
    (data.view === "all" || data.view === "folders" || data.view === "trash") &&
    !data.folderId;

  const isBrandNewLibrary =
    data.counts.totalFolders === 0 &&
    data.counts.totalFiles === 0 &&
    data.view === "all" &&
    !data.searchQuery;

  const currentFolderName = activeUnlockedFolder
    ? activeUnlockedFolder.name
    : data.breadcrumbs[data.breadcrumbs.length - 1]?.name ?? null;

  return (
    <div className="flex flex-col gap-10 pb-12">
      {/* SPACIOUS MINIMAL HEADER */}
      <header className="flex flex-col gap-6 pt-2 laptop:flex-row laptop:items-end laptop:justify-between">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-4xl font-medium tracking-tight text-ink tablet:text-[42px]">
            Resources
          </h1>
          <p className="text-sm text-muted">
            Your personal library of research, documents, and bookmarks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex min-h-[44px] min-w-[184px] flex-col justify-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-1.5 backdrop-blur-xl">
            <span className="tabular-nums text-[11px] font-semibold text-ink">
              {storage.label}
            </span>
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-divider/70">
              <span
                className="block h-full rounded-full bg-sage transition-all duration-300"
                style={{
                  width: `${storage.percent <= 0 ? 0 : Math.max(2, storage.percent)}%`,
                }}
              />
            </span>
          </div>

          <button
            type="button"
            aria-label="Focus search"
            onClick={() => searchInputRef.current?.focus()}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] text-ink backdrop-blur-xl transition hover:border-sage/50 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="h-4 w-4">
              <circle cx="9" cy="9" r="5.5" />
              <path d="M13.2 13.2L17 17" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => {
              setNewFolderKey((k) => k + 1);
              setNewFolderOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 text-xs font-semibold text-ink backdrop-blur-xl transition hover:border-sage/50 cursor-pointer"
          >
            + New folder
          </button>

          <button
            type="button"
            onClick={() => {
              setUploadKey((k) => k + 1);
              setUploadOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover cursor-pointer"
          >
            + Upload file
          </button>
        </div>
      </header>

      {/* CLEAN SINGLE-LINE SEARCH & FILTER BAR */}
      <div className="flex flex-col gap-4 laptop:flex-row laptop:items-center laptop:justify-between">
        <form onSubmit={handleSearchSubmit} className="relative flex-1 laptop:max-w-xl">
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
          >
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13.2 13.2L17 17" />
          </svg>
          <input
            ref={searchInputRef}
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search files, bookmarks, or tags..."
            className="min-h-[48px] w-full rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] pl-11 pr-4 text-sm text-ink placeholder:text-muted/75 shadow-[var(--shadow-1)] backdrop-blur-xl outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15"
          />
        </form>

        <nav aria-label="Library filters" className="flex flex-wrap items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] p-1 backdrop-blur-xl">
          {FILTER_PILLS.map((pill) => {
            const active =
              !activeUnlockedFolderId &&
              data.view === pill.id &&
              !data.folderId &&
              !data.searchQuery;
            return (
              <Link
                key={pill.id}
                href={buildUrl({ view: pill.id, folder: null, q: "" })}
                onClick={() => setActiveUnlockedFolderId(null)}
                className={cn(
                  "inline-flex min-h-[38px] items-center rounded-full px-4 text-xs font-semibold transition",
                  active
                    ? "bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {pill.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Breadcrumb bar when inside a regular or unlocked locked folder */}
      {data.folderId || activeUnlockedFolder ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
          <div className="flex items-center gap-2">
            <Link
              href="/resources"
              onClick={() => setActiveUnlockedFolderId(null)}
              className="font-medium hover:text-ink hover:underline"
            >
              Resources
            </Link>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-ink">{currentFolderName}</span>
          </div>

          {activeUnlockedFolder ? (
            <button
              type="button"
              onClick={() => {
                const id = activeUnlockedFolder.id;
                setUnlockedFilesByFolder((prev) => {
                  const next = { ...prev };
                  delete next[id];
                  return next;
                });
                setActiveUnlockedFolderId(null);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3.5 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
            >
              <LockGlyph className="h-3.5 w-3.5" />
              <span>Lock folder</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Starter prompt for empty library */}
      {isBrandNewLibrary ? (
        <section className="flex flex-col items-center gap-4 rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-6 py-12 text-center shadow-[var(--shadow-1)] backdrop-blur-xl">
          <FolderGlyph color="#E9A178" />
          <div className="max-w-md">
            <h2 className="font-heading text-2xl font-medium text-ink">
              Build your calm library
            </h2>
            <p className="mt-1.5 text-sm text-muted">
              Start with four curated folders (Startup &amp; Venture, Health &amp; Training, Reading &amp; Bookmarks, Design &amp; Inspiration) or create your own.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              disabled={seedingFolders}
              onClick={() => void handleSeedFolders()}
              className="min-h-[44px] rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
            >
              {seedingFolders ? "Setting up…" : "Set up starter folders"}
            </button>
            <button
              type="button"
              onClick={() => {
                setUploadKey((k) => k + 1);
                setUploadOpen(true);
              }}
              className="min-h-[44px] rounded-full border border-divider bg-surface px-5 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
            >
              Save first bookmark or file
            </button>
          </div>
        </section>
      ) : null}

      {/* FOLDERS SECTION */}
      {showFoldersSection && visibleFolders.length > 0 ? (
        <section aria-label="Folders" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-heading text-xl font-medium text-ink">Folders</h2>
            {unlockedCount > 0 ? (
              <button
                type="button"
                onClick={lockAllFolders}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-3.5 text-xs font-semibold text-ink hover:border-sage/50 cursor-pointer"
              >
                <LockGlyph className="h-3.5 w-3.5" />
                <span>Lock all</span>
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-5 tablet:grid-cols-2 laptop:grid-cols-4">
            {visibleFolders.map((folder) => {
              const lockState = lockMap[folder.id];
              const isLocked = Boolean(lockState?.isLocked);
              const isUnlockedInSession = Boolean(unlockedFilesByFolder[folder.id]);
              const showLockedOverlay = isLocked && !isUnlockedInSession;
              const count = data.itemCountsByFolder[folder.id] ?? 0;
              const tagLabel = folder.icon?.startsWith("#") ? folder.icon : null;

              return (
                <div
                  key={folder.id}
                  className={cn(
                    "group relative flex flex-col justify-between gap-6 rounded-[24px] border bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl transition hover:border-sage/45 hover:shadow-[var(--shadow-2)]",
                    showLockedOverlay
                      ? "border-sage/35"
                      : "border-[var(--glass-border)]",
                  )}
                >
                  {showLockedOverlay ? (
                    <button
                      type="button"
                      onClick={() => {
                        setUnlockKey((k) => k + 1);
                        setUnlockTargetFolder(folder);
                      }}
                      className="flex flex-col gap-5 text-left outline-none cursor-pointer"
                    >
                      <div className="flex items-center justify-between">
                        <FolderGlyph color={folder.color} />
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--glass-border)] bg-paper/80 text-sage-deep">
                          <LockGlyph className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="flex flex-col gap-2">
                        <h3 className="font-heading text-lg font-medium leading-snug text-ink">
                          {folder.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span className="inline-flex items-center gap-1 font-medium text-sage-deep">
                            Locked
                          </span>
                          {tagLabel ? (
                            <span className="rounded-full bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink/80">
                              {tagLabel}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  ) : isLocked && isUnlockedInSession ? (
                    <button
                      type="button"
                      onClick={() => setActiveUnlockedFolderId(folder.id)}
                      className="flex flex-col gap-5 text-left outline-none cursor-pointer"
                    >
                      <FolderGlyph color={folder.color} />
                      <div className="flex flex-col gap-2">
                        <h3 className="font-heading text-lg font-medium leading-snug text-ink">
                          {folder.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span className="tabular-nums">
                            {count} {count === 1 ? "item" : "items"}
                          </span>
                          <span className="rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-semibold text-sage-deep">
                            Unlocked
                          </span>
                        </div>
                      </div>
                    </button>
                  ) : (
                    <Link
                      href={`/resources?folder=${folder.id}`}
                      className="flex flex-col gap-5 outline-none"
                    >
                      <FolderGlyph color={folder.color} />
                      <div className="flex flex-col gap-2">
                        <h3 className="font-heading text-lg font-medium leading-snug text-ink">
                          {folder.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span className="tabular-nums">
                            {count} {count === 1 ? "item" : "items"}
                          </span>
                          {tagLabel ? (
                            <span className="rounded-full bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink/80">
                              {tagLabel}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </Link>
                  )}

                  {/* Folder action menu (...) */}
                  <div className="absolute right-3 top-3">
                    <button
                      type="button"
                      aria-label={`Actions for folder ${folder.name}`}
                      onClick={() =>
                        setOpenFolderMenuId((prev) =>
                          prev === folder.id ? null : folder.id,
                        )
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
                    >
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                        <circle cx="4.5" cy="10" r="1.4" />
                        <circle cx="10" cy="10" r="1.4" />
                        <circle cx="15.5" cy="10" r="1.4" />
                      </svg>
                    </button>

                    {openFolderMenuId === folder.id ? (
                      <div className="absolute right-0 z-30 mt-1 w-44 rounded-2xl border border-[var(--glass-border)] bg-surface p-1.5 shadow-xl">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenFolderMenuId(null);
                            setLockConfigKey((k) => k + 1);
                            setLockConfigFolder(folder);
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-bg cursor-pointer"
                        >
                          <LockGlyph className="h-3.5 w-3.5 text-sage-deep" />
                          <span>{isLocked ? "Manage lock" : "Lock folder"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteFolder(folder)}
                          className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-danger hover:bg-danger-bg cursor-pointer"
                        >
                          Remove folder
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* RECENT ITEMS / FILES SECTION */}
      {data.view !== "folders" && !isBrandNewLibrary ? (
        <section aria-label="Resource files" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-xl font-medium text-ink">
              {currentFolderName
                ? currentFolderName
                : data.searchQuery
                  ? `Results for "${data.searchQuery}"`
                  : data.view === "favorites"
                    ? "Starred items"
                    : "Recent items"}
            </h2>
            <span className="tabular-nums text-xs text-muted">
              {displayedFiles.length} {displayedFiles.length === 1 ? "item" : "items"}
            </span>
          </div>

          {data.folderId && lockMap[data.folderId]?.isLocked && !unlockedFilesByFolder[data.folderId] ? (
            <div className="flex flex-col items-center gap-3 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-6 py-12 text-center backdrop-blur-xl">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sage-soft text-sage-deep">
                <LockGlyph className="h-6 w-6" />
              </span>
              <p className="font-heading text-lg font-medium text-ink">
                This folder is locked
              </p>
              <button
                type="button"
                onClick={() => {
                  const target = data.allFolders.find((f) => f.id === data.folderId);
                  if (target) {
                    setUnlockKey((k) => k + 1);
                    setUnlockTargetFolder(target);
                  }
                }}
                className="min-h-[44px] rounded-full bg-btn-primary-bg px-5 text-xs font-semibold text-btn-primary-fg cursor-pointer"
              >
                Unlock folder
              </button>
            </div>
          ) : displayedFiles.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-divider bg-[var(--glass-bg)]/50 px-6 py-12 text-center text-sm text-muted">
              No items here yet. Upload a document or save a bookmark to get started.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 laptop:grid-cols-2">
              {displayedFiles.map((file) => {
                const bookmarkUrl = extractBookmarkUrl(file.description);
                const isStarred = favOverrides[file.id] ?? file.is_favorite;
                const displayTag = file.tags.find((t) => t.toLowerCase() !== "bookmark");
                const metaLine = bookmarkUrl
                  ? "Article bookmark"
                  : `${formatBytes(file.size_bytes)} · ${formatRelativeUpdatedLabel(file.updated_at)}`;

                return (
                  <article
                    key={file.id}
                    className="relative flex items-start gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl transition hover:border-sage/45 hover:shadow-[var(--shadow-2)]"
                  >
                    <ResourceFileGlyph file={file} isBookmark={Boolean(bookmarkUrl)} />

                    <button
                      type="button"
                      onClick={() => void handleOpenFile(file)}
                      className="flex min-w-0 flex-1 flex-col gap-1.5 text-left outline-none cursor-pointer"
                    >
                      <h3 className="truncate font-heading text-lg font-medium text-ink">
                        {bookmarkUrl ? file.name.replace(/\.txt$/i, "") : file.name}
                      </h3>
                      <p className="text-xs text-muted">{metaLine}</p>
                      {displayTag ? (
                        <span className="mt-1 inline-flex w-fit rounded-full bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink/80">
                          #{displayTag.replace(/^#/, "")}
                        </span>
                      ) : null}
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={isStarred ? "Unstar item" : "Star item"}
                        aria-pressed={isStarred}
                        onClick={() => void handleToggleFavorite(file)}
                        className={cn(
                          "flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-divider/40 cursor-pointer",
                          isStarred ? "text-[var(--gold-accent)]" : "text-muted",
                        )}
                      >
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill={isStarred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="h-4 w-4">
                          <path d="M10 2.6l2.25 4.56 5.03.73-3.64 3.55.86 5.01L10 14.08l-4.5 2.37.86-5.01-3.64-3.55 5.03-.73L10 2.6Z" />
                        </svg>
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          aria-label={`Actions for ${file.name}`}
                          onClick={() =>
                            setOpenMenuId((prev) => (prev === file.id ? null : file.id))
                          }
                          className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
                        >
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                            <circle cx="4.5" cy="10" r="1.4" />
                            <circle cx="10" cy="10" r="1.4" />
                            <circle cx="15.5" cy="10" r="1.4" />
                          </svg>
                        </button>

                        {openMenuId === file.id ? (
                          <div className="absolute right-0 z-30 mt-1 w-44 rounded-2xl border border-[var(--glass-border)] bg-surface p-1.5 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                void handleOpenFile(file);
                              }}
                              className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-bg cursor-pointer"
                            >
                              {bookmarkUrl ? "Open link" : "Download / Open"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSummarizeFile(file)}
                              className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-bg cursor-pointer"
                            >
                              Summarize
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setRenameKey((k) => k + 1);
                                setRenamingFile(file);
                              }}
                              className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-bg cursor-pointer"
                            >
                              Rename / Move
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                void handleToggleFavorite(file);
                              }}
                              className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-bg cursor-pointer"
                            >
                              {isStarred ? "Unstar" : "Star"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteFile(file)}
                              className="flex w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-danger hover:bg-danger-bg cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      <NewFolderModal
        key={newFolderKey}
        open={newFolderOpen}
        parentId={data.folderId}
        onClose={() => setNewFolderOpen(false)}
        onCreated={(folder) => {
          show({ message: `Created "${folder.name}".`, tone: "success" });
          router.refresh();
        }}
      />

      <UploadResourceModal
        key={uploadKey}
        open={uploadOpen}
        activeFolderId={activeUnlockedFolderId ?? data.folderId}
        folders={data.allFolders}
        onClose={() => setUploadOpen(false)}
        onSaved={(message, savedFile) => {
          if (savedFile) {
            setUsedBytes((prev) => prev + Math.max(0, Number(savedFile.size_bytes) || 0));
            setRecentAddedFiles((prev) => [
              savedFile,
              ...prev.filter((f) => f.id !== savedFile.id),
            ]);
            if (savedFile.folder_id) {
              const targetFolderId = savedFile.folder_id;
              setUnlockedFilesByFolder((prev) => {
                if (!prev[targetFolderId]) return prev;
                return {
                  ...prev,
                  [targetFolderId]: [
                    savedFile,
                    ...prev[targetFolderId]!.filter((f) => f.id !== savedFile.id),
                  ],
                };
              });
            }
          }
          show({ message, tone: "success" });
          router.refresh();
        }}
      />

      <RenameMoveResourceModal
        key={renameKey}
        file={renamingFile}
        folders={data.allFolders}
        onClose={() => setRenamingFile(null)}
        onSaved={(message) => {
          show({ message, tone: "success" });
          router.refresh();
        }}
      />

      <SetFolderLockModal
        key={lockConfigKey}
        open={Boolean(lockConfigFolder)}
        folder={lockConfigFolder}
        existingLock={lockConfigFolder ? lockMap[lockConfigFolder.id] ?? null : null}
        userId={data.userId}
        onClose={() => setLockConfigFolder(null)}
        onSaved={(folderId, nextLock, message) => {
          setLockMap((prev) => {
            const copy = { ...prev };
            if (nextLock) copy[folderId] = nextLock;
            else delete copy[folderId];
            return copy;
          });
          if (nextLock) {
            setUnlockedFilesByFolder((prev) => {
              const copy = { ...prev };
              delete copy[folderId];
              return copy;
            });
            if (activeUnlockedFolderId === folderId) setActiveUnlockedFolderId(null);
          }
          show({ message, tone: "success" });
          router.refresh();
        }}
      />

      <UnlockFolderModal
        key={unlockKey}
        open={Boolean(unlockTargetFolder)}
        folder={unlockTargetFolder}
        lockState={unlockTargetFolder ? lockMap[unlockTargetFolder.id] ?? null : null}
        onClose={() => setUnlockTargetFolder(null)}
        onUnlocked={(folderId, files) => {
          setUnlockedFilesByFolder((prev) => ({
            ...prev,
            [folderId]: files,
          }));
          setActiveUnlockedFolderId(folderId);
          show({ message: "Folder unlocked.", tone: "success" });
        }}
      />

      {summaryModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Summary for ${summaryModal.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm"
          onClick={() => setSummaryModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md flex-col gap-3 rounded-[24px] border border-white/80 bg-white/95 p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                  AI 3-bullet takeaway
                </p>
                <h3 className="truncate font-heading text-lg font-medium text-ink">
                  {summaryModal.title}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close summary"
                onClick={() => setSummaryModal(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-bg hover:text-ink cursor-pointer"
              >
                ×
              </button>
            </div>
            {summaryModal.loading ? (
              <div className="flex flex-col gap-2 py-2">
                <div className="h-3 w-full animate-pulse rounded-full bg-divider/60" />
                <div className="h-3 w-5/6 animate-pulse rounded-full bg-divider/50" />
                <div className="h-3 w-4/6 animate-pulse rounded-full bg-divider/40" />
              </div>
            ) : summaryModal.error ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {summaryModal.error}
              </p>
            ) : (
              <ul className="flex flex-col gap-2 pl-4 text-sm text-ink list-disc">
                {summaryModal.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
