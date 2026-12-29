"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  createVisionItemFromStoragePathAction,
  createVisionItemFromUrlAction,
  createVisionNoteAction,
  linkVisionItemGoalAction,
  updateVisionItemAction,
} from "@/lib/data/vision-actions";
import { createClient } from "@/lib/data/supabase/client";
import { cn } from "@/lib/utils/cn";
import {
  buildVisionStoragePath,
  isGenuineVisionNetworkError,
  mapVisionDbError,
  validateVisionFile,
} from "@/lib/validations/vision";
import {
  VISION_PRESET_ART_LIST,
  parseVisionMeta,
  serializeVisionMeta,
  type VisionItemKind,
  type VisionNoteAccent,
  type VisionPresetArtId,
} from "@/lib/vision/collage";
import type { VisionBoardDisplayItem, VisionGoalOption } from "@/types/vision";
import { VisionPresetArtwork } from "./vision-artwork";

const SOFT_FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-divider/70 bg-paper px-3.5 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 disabled:cursor-not-allowed disabled:opacity-55";

const NOTE_ACCENTS: ReadonlyArray<{ id: VisionNoteAccent; label: string; swatch: string }> = [
  { id: "butter", label: "Butter", swatch: "#fdf1c8" },
  { id: "blush", label: "Blush", swatch: "#fae0e4" },
  { id: "mint", label: "Mint", swatch: "#dff0e3" },
  { id: "mist", label: "Mist", swatch: "#dceaf4" },
];

export interface VisionPhotoModalProps {
  open: boolean;
  editing: VisionBoardDisplayItem | null;
  goals: VisionGoalOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete?: (entry: VisionBoardDisplayItem) => void;
}

export function VisionPhotoModal({
  open,
  editing,
  goals,
  onClose,
  onSaved,
  onDelete,
}: VisionPhotoModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const editMeta = editing
    ? parseVisionMeta(editing.item.alt_text, editing.item.image_path)
    : null;

  const [sourceMode, setSourceMode] = useState<"preset" | "upload" | "url">("preset");
  const [selectedPreset, setSelectedPreset] = useState<VisionPresetArtId>("bali");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [title, setTitle] = useState(editMeta?.title ?? "");
  const [caption, setCaption] = useState(editing?.item.caption ?? "Bali in May");
  const [goalId, setGoalId] = useState(editing?.item.goal_id ?? "");
  const [rotation, setRotation] = useState(editMeta?.rotation ?? -2);
  const [sticker, setSticker] = useState<"tape" | "pin" | "heart" | "none">(
    editMeta?.sticker ?? "tape",
  );
  const [pinned, setPinned] = useState(editMeta?.pinned ?? false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  useFocusTrap(open, modalRef, handleClose);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!previewUrl || !previewUrl.startsWith("blob:")) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const encodedAlt = serializeVisionMeta({
        kind: editMeta?.kind ?? "photo",
        title: title.trim() || caption.trim(),
        rotation,
        pinned,
        accent: editMeta?.accent ?? "butter",
        alt: caption.trim(),
        goalHint: editMeta?.goalHint ?? null,
        sticker,
      });

      if (editing) {
        const res = await updateVisionItemAction(editing.item.id, {
          caption,
          alt_text: encodedAlt,
          goal_id: goalId,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        onSaved("Updated vision board item.");
        onClose();
        return;
      }

      if (sourceMode === "upload") {
        if (!selectedFile) {
          setError("Choose a JPG, PNG, or WebP image to upload.");
          return;
        }
        const fileCheck = validateVisionFile(selectedFile);
        if (fileCheck.error || !fileCheck.extension) {
          setError(fileCheck.error ?? "Invalid image file.");
          return;
        }

        // Upload directly from the browser to Supabase Storage (`planner` bucket)
        // so files > 1 MB bypass Next.js Server Action body limits.
        const supabase = createClient();
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          if (authError) {
            console.error("[vision-board] auth check before upload failed", {
              status: authError.status ?? null,
              code: authError.code ?? null,
              message: authError.message,
            });
          }
          setError("Your session expired. Please sign in again.");
          return;
        }

        const objectPath = buildVisionStoragePath(
          user.id,
          crypto.randomUUID(),
          fileCheck.extension,
        );

        const { error: uploadError } = await supabase.storage
          .from("planner")
          .upload(objectPath, selectedFile, {
            contentType: fileCheck.contentType ?? selectedFile.type,
            upsert: false,
          });

        if (uploadError) {
          const rawErr = uploadError as unknown as {
            statusCode?: string | number;
            status?: string | number;
            code?: string;
            message?: string;
          };
          console.error("[vision-board] direct storage upload failed", {
            bucket: "planner",
            path: objectPath,
            statusCode: rawErr.statusCode ?? rawErr.status ?? null,
            code: rawErr.code ?? null,
            message: rawErr.message ?? String(uploadError),
          });
          setError(mapVisionDbError(rawErr));
          return;
        }

        const res = await createVisionItemFromStoragePathAction({
          storage_path: objectPath,
          caption,
          alt_text: encodedAlt,
          goal_id: goalId,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
      } else if (sourceMode === "url") {
        const res = await createVisionItemFromUrlAction({
          image_url: imageUrlInput,
          caption,
          alt_text: encodedAlt,
          goal_id: goalId,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
      } else {
        const preset = VISION_PRESET_ART_LIST.find((p) => p.id === selectedPreset)!;
        const res = await createVisionItemFromUrlAction({
          image_url: preset.path,
          caption: caption.trim() || preset.defaultCaption,
          alt_text: encodedAlt,
          goal_id: goalId,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
      }

      onSaved("Pinned to your vision board.");
      onClose();
    } catch (err) {
      console.error("[vision-board] add/edit photo submit failed", err);
      if (isGenuineVisionNetworkError(err)) {
        setError("No connection right now. Please try again.");
      } else {
        setError(
          mapVisionDbError(
            err instanceof Error ? { message: err.message } : { message: String(err) },
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="max-h-[90svh] w-full max-w-lg overflow-y-auto rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
              {editing ? "Edit board item" : "Add photo"}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Pin a scenic illustration, upload a photo, or paste an image link.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted hover:bg-divider/40 hover:text-ink cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          {!editing ? (
            <>
              <div className="inline-flex rounded-full bg-divider/40 p-1">
                {([
                  { id: "preset", label: "Illustrations" },
                  { id: "upload", label: "Upload file" },
                  { id: "url", label: "Image URL" },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setSourceMode(tab.id);
                      setError(null);
                    }}
                    className={cn(
                      "min-h-[38px] flex-1 rounded-full px-3 text-xs font-semibold transition cursor-pointer",
                      sourceMode === tab.id
                        ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {sourceMode === "preset" ? (
                <div className="grid grid-cols-3 gap-2">
                  {VISION_PRESET_ART_LIST.map((preset) => {
                    const active = selectedPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setSelectedPreset(preset.id);
                          setCaption(preset.defaultCaption);
                        }}
                        className={cn(
                          "group overflow-hidden rounded-xl border-2 text-left transition cursor-pointer",
                          active ? "border-sage-deep ring-2 ring-sage/25" : "border-divider/60 hover:border-sage/50",
                        )}
                      >
                        <div className="h-16 w-full overflow-hidden">
                          <VisionPresetArtwork id={preset.id} />
                        </div>
                        <span className="block truncate px-2 py-1 text-[10px] font-semibold text-ink bg-bg">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {sourceMode === "upload" ? (
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="vision-file-upload"
                    className="flex min-h-[112px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-divider bg-bg/60 p-4 text-center text-xs text-muted hover:border-sage/60 cursor-pointer"
                  >
                    {previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewUrl} alt="Upload preview" className="max-h-28 rounded-lg object-cover" />
                    ) : (
                      <span>Choose JPG, PNG, or WebP (max 5 MB)</span>
                    )}
                  </label>
                  <input
                    id="vision-file-upload"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const check = validateVisionFile(file);
                      if (check.error) {
                        setError(check.error);
                        return;
                      }
                      setError(null);
                      setSelectedFile(file);
                      setPreviewUrl(URL.createObjectURL(file));
                    }}
                  />
                </div>
              ) : null}

              {sourceMode === "url" ? (
                <input
                  type="url"
                  placeholder="https://images.example.com/photo.jpg"
                  value={imageUrlInput}
                  onChange={(e) => setImageUrlInput(e.target.value)}
                  className={SOFT_FIELD_CLASS}
                />
              ) : null}
            </>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="vb-caption" className="text-xs font-medium text-muted">
              Caption
            </label>
            <input
              id="vb-caption"
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="e.g. Bali in May"
              className={SOFT_FIELD_CLASS}
            />
          </div>

          {editing && editMeta?.kind === "note" ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="vb-note-title" className="text-xs font-medium text-muted">
                Note heading
              </label>
              <input
                id="vb-note-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Daily Mantra"
                className={SOFT_FIELD_CLASS}
              />
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="vb-goal" className="text-xs font-medium text-muted">
                Linked goal
              </label>
              <select
                id="vb-goal"
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className={SOFT_FIELD_CLASS}
              >
                <option value="">No linked goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="vb-sticker" className="text-xs font-medium text-muted">
                Accent
              </label>
              <select
                id="vb-sticker"
                value={sticker}
                onChange={(e) => setSticker(e.target.value as "tape" | "pin" | "heart" | "none")}
                className={SOFT_FIELD_CLASS}
              >
                <option value="tape">Paper tape</option>
                <option value="pin">Pushpin</option>
                <option value="heart">Heart sticker</option>
                <option value="none">Clean edge</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor="vb-rot" className="text-xs font-medium text-muted tabular-nums">
                Tilt: {rotation}°
              </label>
              <input
                id="vb-rot"
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={rotation}
                onChange={(e) => setRotation(Number(e.target.value))}
                className="w-full accent-sage-deep"
              />
            </div>

            <button
              type="button"
              aria-pressed={pinned}
              onClick={() => setPinned((p) => !p)}
              className={cn(
                "min-h-[40px] rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                pinned
                  ? "border-sage-deep bg-sage-soft text-sage-deep"
                  : "border-divider bg-bg text-muted",
              )}
            >
              {pinned ? "Pinned" : "Pin item"}
            </button>
          </div>

          {error ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2 border-t border-divider/60 pt-4">
            {editing && onDelete ? (
              <button
                type="button"
                onClick={() => onDelete(editing)}
                className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-danger hover:bg-danger-bg cursor-pointer"
              >
                Delete
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-muted hover:bg-divider/40 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
              >
                {submitting ? "Saving…" : editing ? "Save changes" : "Add to board"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface VisionNoteModalProps {
  open: boolean;
  goals: VisionGoalOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function VisionNoteModal({ open, goals, onClose, onSaved }: VisionNoteModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [kind, setKind] = useState<Extract<VisionItemKind, "note" | "quote">>("note");
  const [title, setTitle] = useState("Daily Mantra");
  const [caption, setCaption] = useState("");
  const [accent, setAccent] = useState<VisionNoteAccent>("butter");
  const [goalId, setGoalId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  useFocusTrap(open, modalRef, handleClose);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createVisionNoteAction({
        title,
        caption,
        kind,
        accent,
        goal_id: goalId,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onSaved(kind === "quote" ? "Quote pinned." : "Sticky note pinned.");
      onClose();
    } catch (err) {
      console.error("[vision-board] add note submit failed", err);
      if (isGenuineVisionNetworkError(err)) {
        setError("No connection right now. Please try again.");
      } else {
        setError(
          mapVisionDbError(
            err instanceof Error ? { message: err.message } : { message: String(err) },
          ),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-md rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
            Add sticky note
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

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3.5">
          <div className="inline-flex rounded-full bg-divider/40 p-1">
            {(["note", "quote"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  "min-h-[38px] flex-1 rounded-full text-xs font-semibold transition cursor-pointer",
                  kind === k
                    ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                    : "text-muted hover:text-ink",
                )}
              >
                {k === "note" ? "Sticky note" : "Quote card"}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === "quote" ? "Author or theme" : "Heading (e.g. Daily Mantra)"}
            className={SOFT_FIELD_CLASS}
          />

          <textarea
            rows={3}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Stay curious, build with peace, and celebrate milestones."
            className={cn(SOFT_FIELD_CLASS, "py-3 resize-y")}
          />

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted mr-1">Paper</span>
            {NOTE_ACCENTS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-pressed={accent === item.id}
                onClick={() => setAccent(item.id)}
                className={cn(
                  "h-8 w-8 rounded-full border-2 transition cursor-pointer",
                  accent === item.id ? "border-sage-deep scale-110" : "border-divider",
                )}
                style={{ backgroundColor: item.swatch }}
              />
            ))}
          </div>

          <select
            value={goalId}
            onChange={(e) => setGoalId(e.target.value)}
            className={SOFT_FIELD_CLASS}
          >
            <option value="">Optional: link to a goal</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>

          {error ? <p role="alert" className="text-xs font-medium text-danger">{error}</p> : null}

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
              disabled={submitting}
              className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
            >
              {submitting ? "Pinning…" : "Pin note"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface VisionGoalLinkModalProps {
  open: boolean;
  items: VisionBoardDisplayItem[];
  goals: VisionGoalOption[];
  onClose: () => void;
  onUpdated: (message: string) => void;
}

export function VisionGoalLinkModal({
  open,
  items,
  goals,
  onClose,
  onUpdated,
}: VisionGoalLinkModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [busyId, setBusyId] = useState<string | null>(null);

  useFocusTrap(open, modalRef, onClose);

  if (!open) return null;

  const handleChange = async (itemId: string, nextGoalId: string) => {
    setBusyId(itemId);
    try {
      const res = await linkVisionItemGoalAction(itemId, nextGoalId || null);
      if (res.ok) {
        onUpdated("Updated goal link.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="max-h-[85svh] w-full max-w-lg overflow-y-auto rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
              Link items to goals
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Connect any Polaroid or note to an active trckr goal.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-muted hover:bg-divider/40 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-2.5">
          {items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">
              Add a photo or note first to link it to a goal.
            </p>
          ) : (
            items.map((entry) => {
              const meta = parseVisionMeta(entry.item.alt_text, entry.item.image_path);
              return (
                <div
                  key={entry.item.id}
                  className="flex flex-col gap-2 rounded-2xl border border-divider/60 bg-bg/70 p-3 tablet:flex-row tablet:items-center tablet:justify-between"
                >
                  <span className="truncate text-sm font-medium text-ink">
                    {entry.item.caption || meta.title || "Untitled item"}
                  </span>
                  <select
                    aria-label={`Link goal for ${entry.item.caption || "item"}`}
                    disabled={busyId === entry.item.id}
                    value={entry.item.goal_id ?? ""}
                    onChange={(e) => void handleChange(entry.item.id, e.target.value)}
                    className="min-h-[40px] rounded-xl border border-divider/70 bg-surface px-3 text-xs font-medium text-ink outline-none focus:border-sage tablet:w-48"
                  >
                    <option value="">No goal linked</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
