"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  CONTENT_CATEGORIES,
  parseContentNotesMeta,
  serializeContentNotesMeta,
  type ContentCategory,
} from "@/lib/content/recommendations";
import {
  createContentPostAction,
  updateContentPostAction,
} from "@/lib/data/content-actions";
import { cn } from "@/lib/utils/cn";
import {
  CONTENT_PLATFORMS,
  CONTENT_STATUSES,
  CONTENT_STATUS_LABELS,
  validateContentInput,
  type ContentFieldErrors,
} from "@/lib/validations/content";
import type { ContentPost, ContentStatus } from "@/types/content";

export interface ContentSheetProps {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string, post: ContentPost) => void;
  onDelete?: (post: ContentPost) => void;
  editingPost?: ContentPost | null;
  defaultPublishDate?: string;
}

const SOFT_FIELD_CLASS =
  "w-full min-h-[44px] rounded-xl border border-transparent bg-bg px-3.5 text-sm text-ink placeholder:text-muted/70 outline-none transition duration-[var(--duration-quick)] focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55";

const ERROR_FIELD_CLASS = "border-danger/60 focus:border-danger focus:ring-danger/15";

export function ContentSheet({
  open,
  onClose,
  onSaved,
  onDelete,
  editingPost,
  defaultPublishDate = "",
}: ContentSheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inFlightRef = useRef(false);
  const titleId = useId();
  const descId = useId();

  const initialMeta = parseContentNotesMeta(editingPost?.notes);

  const [title, setTitle] = useState(editingPost?.title ?? "");
  const [platform, setPlatform] = useState(editingPost?.platform ?? "");
  const [category, setCategory] = useState<ContentCategory | null>(
    initialMeta.category,
  );
  const [publishDate, setPublishDate] = useState(
    editingPost?.publish_date ?? defaultPublishDate,
  );
  const [status, setStatus] = useState<ContentStatus>(editingPost?.status ?? "idea");
  const [notes, setNotes] = useState(initialMeta.notes);
  const [link, setLink] = useState(editingPost?.link ?? "");

  const [fieldErrors, setFieldErrors] = useState<ContentFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [summaryBullets, setSummaryBullets] = useState<string[] | null>(null);
  const [summarizing, setSummarizing] = useState(false);

  const handleSummarize = async () => {
    if (summarizing || (!title.trim() && !notes.trim())) return;
    setSummarizing(true);
    setFormError(null);
    try {
      const res = await fetch("/api/ai/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), text: notes.trim(), kind: "content" }),
      });
      const json = (await res.json()) as { bullets?: string[]; error?: string };
      if (!res.ok || !json.bullets) {
        setFormError(json.error || "Could not summarize right now.");
        return;
      }
      setSummaryBullets(json.bullets);
    } catch {
      setFormError("Network error while summarizing.");
    } finally {
      setSummarizing(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  useFocusTrap(open, panelRef, handleClose);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current || submitting) return;

    const payload = {
      title,
      platform,
      publish_date: publishDate,
      status,
      notes: serializeContentNotesMeta(notes, category),
      link,
    };

    const { errors, normalized } = validateContentInput(payload);
    setFieldErrors(errors);
    setFormError(null);
    if (!normalized) return;

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const result = editingPost
        ? await updateContentPostAction(editingPost.id, payload)
        : await createContentPostAction(payload);

      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        return;
      }

      onSaved(
        editingPost
          ? `Updated "${result.post.title}".`
          : `Added "${result.post.title}".`,
        result.post,
      );
      onClose();
    } catch {
      setFormError(
        "No connection right now. Your text is still here — please try again.",
      );
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 backdrop-blur-sm laptop:items-stretch laptop:justify-end"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="safe-pb flex max-h-[90svh] w-full flex-col overflow-y-auto rounded-t-[28px] border border-divider/60 bg-surface p-6 text-ink shadow-xl shadow-[var(--shadow-3)] outline-none transition-transform duration-[var(--duration-standard)] ease-[var(--ease-enter)] laptop:h-full laptop:max-h-full laptop:max-w-[460px] laptop:rounded-l-[28px] laptop:rounded-tr-none laptop:p-7"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2
              id={titleId}
              className="font-heading text-[24px] font-medium leading-tight text-ink"
            >
              {editingPost ? "Edit post" : "New post"}
            </h2>
            <p id={descId} className="text-xs text-muted">
              Schedule a hook, set its platform, or move it along your pipeline.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            disabled={submitting}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-muted outline-none transition hover:bg-divider/40 hover:text-ink focus-visible:ring-4 focus-visible:ring-sage/15 cursor-pointer disabled:opacity-55"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path
                d="M5 5L15 15M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 flex flex-1 flex-col gap-4">
          {formError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
            >
              <span>{formError}</span>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[36px] rounded-lg bg-danger/15 px-3 text-xs font-semibold text-danger hover:bg-danger/25 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="content-title" className="text-xs font-medium text-muted">
              Hook or title
            </label>
            <input
              id="content-title"
              type="text"
              placeholder="e.g. 5 things I'm leaving in 2026"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (fieldErrors.title) {
                  setFieldErrors((prev) => ({ ...prev, title: undefined }));
                }
              }}
              aria-invalid={fieldErrors.title ? true : undefined}
              disabled={submitting}
              required
              className={cn(SOFT_FIELD_CLASS, fieldErrors.title && ERROR_FIELD_CLASS)}
            />
            {fieldErrors.title ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          {/* Platform quick chips + custom input */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="content-platform" className="text-xs font-medium text-muted">
              Platform (optional)
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick platforms">
              {CONTENT_PLATFORMS.map((p) => {
                const selected = platform.toLowerCase() === p.toLowerCase();
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={selected}
                    disabled={submitting}
                    onClick={() => setPlatform(selected ? "" : p)}
                    className={cn(
                      "min-h-[44px] rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                      selected
                        ? "border-transparent bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)]"
                        : "border-transparent bg-bg text-ink hover:bg-divider/40",
                    )}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
            <input
              id="content-platform"
              type="text"
              placeholder="Or type another platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              disabled={submitting}
              className={cn(SOFT_FIELD_CLASS, fieldErrors.platform && ERROR_FIELD_CLASS)}
            />
            {fieldErrors.platform ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {fieldErrors.platform}
              </p>
            ) : null}
          </div>

          {/* Category toggle pills (stored in notes metadata) */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted">Category (optional)</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Post category">
              {CONTENT_CATEGORIES.map((cat) => {
                const selected = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={selected}
                    disabled={submitting}
                    onClick={() => setCategory(selected ? null : cat)}
                    className={cn(
                      "min-h-[44px] rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                      selected
                        ? "border-[var(--lavender-border)] bg-[var(--lavender-surface)] text-ink"
                        : "border-transparent bg-bg text-muted hover:text-ink",
                    )}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pipeline stage selector */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted">Stage</span>
            <div
              role="radiogroup"
              aria-label="Post status"
              className="flex flex-wrap gap-1.5 rounded-2xl bg-divider/40 p-1"
            >
              {CONTENT_STATUSES.map((s) => {
                const selected = status === s;
                return (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={submitting}
                    onClick={() => setStatus(s)}
                    className={cn(
                      "min-h-[44px] flex-1 rounded-xl px-2.5 text-xs font-semibold transition cursor-pointer",
                      selected
                        ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {CONTENT_STATUS_LABELS[s]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="content-date" className="text-xs font-medium text-muted">
              Scheduled date (optional)
            </label>
            <input
              id="content-date"
              type="date"
              value={publishDate}
              onChange={(e) => setPublishDate(e.target.value)}
              aria-invalid={fieldErrors.publish_date ? true : undefined}
              disabled={submitting}
              className={cn(SOFT_FIELD_CLASS, fieldErrors.publish_date && ERROR_FIELD_CLASS)}
            />
            {fieldErrors.publish_date ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {fieldErrors.publish_date}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="content-link" className="text-xs font-medium text-muted">
              Link (optional)
            </label>
            <input
              id="content-link"
              type="url"
              placeholder="https://..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
              aria-invalid={fieldErrors.link ? true : undefined}
              disabled={submitting}
              className={cn(SOFT_FIELD_CLASS, fieldErrors.link && ERROR_FIELD_CLASS)}
            />
            {fieldErrors.link ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {fieldErrors.link}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="content-notes" className="text-xs font-medium text-muted">
                Notes (optional)
              </label>
              <button
                type="button"
                disabled={summarizing || submitting || (!title.trim() && !notes.trim())}
                onClick={() => void handleSummarize()}
                className="inline-flex items-center gap-1 rounded-full border border-divider/70 bg-bg px-2.5 py-1 text-[10px] font-semibold text-ink transition hover:border-[var(--accent-primary)] disabled:opacity-45 cursor-pointer"
              >
                {summarizing ? "Summarizing..." : "Summarize"}
              </button>
            </div>
            <textarea
              id="content-notes"
              rows={4}
              placeholder="Outline, script cues, or filming notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              className={cn(
                SOFT_FIELD_CLASS,
                "resize-y py-3",
                fieldErrors.notes && ERROR_FIELD_CLASS,
              )}
            />
            {summaryBullets && summaryBullets.length > 0 ? (
              <div className="rounded-xl border border-divider/70 bg-bg/70 px-3.5 py-2.5">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  3-bullet takeaway
                </p>
                <ul className="flex flex-col gap-1 pl-4 text-xs text-ink list-disc">
                  {summaryBullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {fieldErrors.notes ? (
              <p role="alert" className="text-xs font-medium text-danger">
                {fieldErrors.notes}
              </p>
            ) : null}
          </div>

          {/* Footer */}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-divider/60 pt-4">
            {editingPost && onDelete ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => onDelete(editingPost)}
                className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-danger hover:bg-danger-bg cursor-pointer disabled:opacity-55"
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
                disabled={submitting}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-sm font-medium text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer disabled:opacity-55"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover active:scale-[0.98] cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? "Saving…"
                  : editingPost
                    ? "Save changes"
                    : "Create post"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
