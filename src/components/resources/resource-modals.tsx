"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  cancelResourceUploadAction,
  createFolderAction,
  createResourceBookmarkAction,
  finalizeResourceMetadataAction,
  moveResourceFileAction,
  prepareResourceUploadAction,
  renameResourceFileAction,
} from "@/lib/data/resource-actions";
import { createClient } from "@/lib/data/supabase/client";
import {
  formatBytes,
  mapResourceDbError,
} from "@/lib/validations/resources";
import { cn } from "@/lib/utils/cn";
import type {
  ResourceFileKind,
  ResourceFileWithKind,
  ResourceFolder,
} from "@/types/resources";

function inferKindFromExtension(ext: string): ResourceFileKind {
  const e = ext.toLowerCase();
  if (["pdf", "doc", "docx", "txt", "md", "rtf", "odt"].includes(e)) return "document";
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "heic"].includes(e)) return "image";
  if (["mp4", "mov", "webm", "mkv"].includes(e)) return "video";
  if (["mp3", "wav", "m4a", "ogg", "flac"].includes(e)) return "audio";
  if (["xls", "xlsx", "csv", "ods"].includes(e)) return "spreadsheet";
  if (["ppt", "pptx", "odp"].includes(e)) return "presentation";
  if (["zip", "rar", "7z", "tar", "gz"].includes(e)) return "archive";
  return "other";
}

const FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-divider/70 bg-paper px-3.5 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 disabled:opacity-55";

const FOLDER_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#E9A178", label: "Warm apricot" },
  { hex: "#5F8D6E", label: "Sage" },
  { hex: "#8FB3C9", label: "Mist blue" },
  { hex: "#B8A5DA", label: "Lavender" },
];

export function NewFolderModal({
  open,
  parentId,
  onClose,
  onCreated,
}: {
  open: boolean;
  parentId: string | null;
  onClose: () => void;
  onCreated: (folder: ResourceFolder) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [color, setColor] = useState("#E9A178");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleClose = () => {
    if (!busy) onClose();
  };

  useFocusTrap(open, ref, handleClose);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createFolderAction({ name, parentId, color, tag });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onCreated(res.folder);
      onClose();
    } catch (err) {
      console.error("[resources] create folder submit failed", err);
      setError(
        err instanceof Error
          ? err.message
          : "Could not create folder right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-md rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
              New folder
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Organize research, notes, and saved links calmly.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted hover:bg-divider/40 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="res-folder-name" className="text-xs font-medium text-muted">
              Folder name
            </label>
            <input
              id="res-folder-name"
              type="text"
              placeholder="e.g. Startup & Venture"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={FIELD_CLASS}
              autoFocus
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="res-folder-tag" className="text-xs font-medium text-muted">
              Tag label (optional)
            </label>
            <input
              id="res-folder-tag"
              type="text"
              placeholder="#startup"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-medium text-muted">Tint</span>
            {FOLDER_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={c.label}
                aria-pressed={color === c.hex}
                onClick={() => setColor(c.hex)}
                className={cn(
                  "h-8 w-8 rounded-full border-2 transition cursor-pointer",
                  color === c.hex ? "border-ink scale-110" : "border-transparent",
                )}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-xs font-medium leading-relaxed text-danger backdrop-blur-md"
            >
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-muted hover:bg-divider/40 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
            >
              {busy ? "Creating…" : "Create folder"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function UploadResourceModal({
  open,
  activeFolderId,
  folders,
  onClose,
  onSaved,
}: {
  open: boolean;
  activeFolderId: string | null;
  folders: ResourceFolder[];
  onClose: () => void;
  onSaved: (message: string, savedFile?: ResourceFileWithKind) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [mode, setMode] = useState<"file" | "link">("file");
  const [file, setFile] = useState<File | null>(null);
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [tags, setTags] = useState("");
  const [folderId, setFolderId] = useState<string>(activeFolderId ?? "");
  const [prevSyncKey, setPrevSyncKey] = useState<string>(
    `${open ? "1" : "0"}:${activeFolderId ?? ""}`,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>("Upload");

  // Always keep target folder synced when opening or switching folders (no setState-in-effect).
  const currentSyncKey = `${open ? "1" : "0"}:${activeFolderId ?? ""}`;
  if (currentSyncKey !== prevSyncKey) {
    setPrevSyncKey(currentSyncKey);
    if (open) {
      setFolderId(activeFolderId ?? "");
      setError(null);
    }
  }

  const handleClose = () => {
    if (!busy) onClose();
  };

  useFocusTrap(open, ref, handleClose);

  if (!open) return null;

  const isDev = process.env.NODE_ENV !== "production";

  const computeSha256Hex = async (target: File): Promise<string> => {
    const buffer = await target.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  };

  const withTimeout = async <T,>(
    promise: Promise<T>,
    timeoutMs: number,
    label: string,
  ): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      if (mode === "file") {
        if (!file) {
          setError("Choose a file to upload first.");
          return;
        }
        if (file.size <= 0) {
          setError("Selected file is empty.");
          return;
        }
        if (file.size > 50 * 1024 * 1024) {
          setError("File must be 50 MB or smaller.");
          return;
        }

        if (isDev) console.time("[resources:upload] total");

        // Step 1: Hash & reserve pending row via lightweight JSON RPC (no binary proxied through Next.js!)
        setPhaseLabel("Preparing…");
        if (isDev) console.time("[resources:upload] 1-prepare-row");
        const sha256 = await computeSha256Hex(file);
        const prepared = await withTimeout(
          prepareResourceUploadAction({
            name: file.name,
            size: file.size,
            sha256,
            folderId: folderId || null,
          }),
          15000,
          "Preparing upload",
        );
        if (isDev) console.timeEnd("[resources:upload] 1-prepare-row");

        if (!prepared.ok) {
          console.error("Resource upload error:", prepared.error);
          setError(prepared.error);
          return;
        }

        const record = prepared.file;

        // Step 2: Direct browser-to-Supabase Storage upload using the EXACT path
        // reserved by start_resource_upload (required by resources_upload RLS policy)
        // and canonical record.mime_type (avoids empty/mismatched Windows MIME types).
        setPhaseLabel("Uploading…");
        if (isDev) console.time("[resources:upload] 2-storage-upload");
        const supabase = createClient();
        const uploadRes = await withTimeout(
          supabase.storage
            .from("resources")
            .upload(record.storage_path, file, {
              contentType: record.mime_type || file.type || "application/octet-stream",
              upsert: false,
            }),
          60000,
          "Storage upload",
        ).catch(async (err: unknown) => {
          console.error("Resource upload error:", err);
          void cancelResourceUploadAction(record.id);
          throw err;
        });
        if (isDev) console.timeEnd("[resources:upload] 2-storage-upload");

        if (uploadRes.error) {
          console.error("Resource upload error:", uploadRes.error);
          void cancelResourceUploadAction(record.id);
          setError(
            uploadRes.error.message || mapResourceDbError(uploadRes.error),
          );
          return;
        }

        // Step 3: Save optional metadata (tags/description) and revalidate.
        setPhaseLabel("Saving…");
        if (isDev) console.time("[resources:upload] 3-finalize-meta");
        const metaRes = await withTimeout(
          finalizeResourceMetadataAction({
            fileId: record.id,
            tags,
          }),
          15000,
          "Saving file details",
        );
        if (isDev) console.timeEnd("[resources:upload] 3-finalize-meta");

        if (!metaRes.ok) {
          console.error("Resource upload error:", metaRes.error);
          setError(metaRes.error);
          return;
        }

        const savedWithKind: ResourceFileWithKind = {
          ...record,
          status: "ready",
          size_bytes: Number(record.size_bytes),
          tags: tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          kind: inferKindFromExtension(record.extension ?? ""),
        };

        setPhaseLabel("Done");
        if (isDev) console.timeEnd("[resources:upload] total");
        onSaved(`Uploaded "${record.name}".`, savedWithKind);
      } else {
        setPhaseLabel("Saving…");
        const res = await withTimeout(
          createResourceBookmarkAction({
            title: linkTitle,
            url: linkUrl,
            folderId: folderId || null,
            tags,
          }),
          15000,
          "Saving bookmark",
        );
        if (!res.ok) {
          console.error("Resource upload error:", res.error);
          setError(res.error);
          return;
        }
        setPhaseLabel("Done");
        const savedBookmark: ResourceFileWithKind = {
          ...res.file,
          size_bytes: Number(res.file.size_bytes),
          tags: Array.isArray(res.file.tags) ? res.file.tags : [],
          kind: inferKindFromExtension(res.file.extension ?? ""),
        };
        onSaved(`Saved bookmark "${linkTitle.trim()}".`, savedBookmark);
      }
      onClose();
    } catch (err) {
      console.error("Resource upload error:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Upload failed. Please try again.",
      );
    } finally {
      setBusy(false);
      setPhaseLabel("Upload");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-md rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
            Add to library
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted hover:bg-divider/40 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <div className="inline-flex rounded-full bg-divider/40 p-1">
            {([
              { id: "file", label: "Upload file" },
              { id: "link", label: "Save bookmark" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError(null);
                }}
                className={cn(
                  "min-h-[38px] flex-1 rounded-full text-xs font-semibold transition cursor-pointer",
                  mode === tab.id
                    ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mode === "file" ? (
            <label
              htmlFor="res-upload-input"
              className="flex min-h-[112px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-divider bg-paper/70 px-4 py-5 text-center text-xs text-muted hover:border-sage/60 cursor-pointer"
            >
              <span className="font-medium text-ink">
                {file ? `${file.name} · ${formatBytes(file.size)}` : "Choose a PDF, doc, image, sheet, or zip"}
              </span>
              <span>Up to 50 MB</span>
              <input
                id="res-upload-input"
                type="file"
                disabled={busy}
                className="sr-only"
                onChange={(e) => {
                  const picked = e.target.files?.[0] ?? null;
                  setFile(picked);
                  setError(null);
                }}
              />
            </label>
          ) : (
            <div className="flex flex-col gap-3">
              <input
                type="text"
                placeholder="Bookmark title"
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                className={FIELD_CLASS}
              />
              <input
                type="url"
                placeholder="https://example.com/article"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                className={FIELD_CLASS}
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 tablet:grid-cols-2">
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className={FIELD_CLASS}
            >
              <option value="">No folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Tags (startup, reading)"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-xs font-medium leading-relaxed text-danger backdrop-blur-md"
            >
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-muted hover:bg-divider/40 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
            >
              {busy ? phaseLabel : mode === "file" ? "Upload" : "Save link"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function RenameMoveResourceModal({
  file,
  folders,
  onClose,
  onSaved,
}: {
  file: ResourceFileWithKind | null;
  folders: ResourceFolder[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [name, setName] = useState(file?.name ?? "");
  const [folderId, setFolderId] = useState<string>(file?.folder_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusTrap(Boolean(file), ref, onClose);

  if (!file) return null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    if (name.trim() !== file.name) {
      const r = await renameResourceFileAction(file.id, name);
      if (!r.ok) {
        setBusy(false);
        setError(r.error);
        return;
      }
    }
    const nextFolder = folderId || null;
    if (nextFolder !== file.folder_id) {
      const m = await moveResourceFileAction(file.id, nextFolder);
      if (!m.ok) {
        setBusy(false);
        setError(m.error);
        return;
      }
    }

    setBusy(false);
    onSaved("Updated file details.");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-md rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
          Rename or move
        </h2>
        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={FIELD_CLASS}
          />
          <select
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
            className={FIELD_CLASS}
          >
            <option value="">No folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-xs font-medium leading-relaxed text-danger backdrop-blur-md"
            >
              {error}
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-muted hover:bg-divider/40 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg cursor-pointer disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
