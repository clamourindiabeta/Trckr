"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { CONTENT_NICHES } from "@/lib/content/recommendations";
import { saveContentTopicsAction } from "@/lib/data/content-actions";
import { cn } from "@/lib/utils/cn";

export interface ContentTopicsDialogProps {
  open: boolean;
  initialTopics: string[];
  onClose: () => void;
  onSaved: (topics: string[]) => void;
}

export function ContentTopicsDialog({
  open,
  initialTopics,
  onClose,
  onSaved,
}: ContentTopicsDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [selected, setSelected] = useState<string[]>(initialTopics);
  const [customTopic, setCustomTopic] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (saving) return;
    onClose();
  };

  useFocusTrap(open, panelRef, handleClose);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const toggleTopic = (topic: string) => {
    setError(null);
    setSelected((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === topic.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== topic.toLowerCase());
      }
      if (prev.length >= 8) {
        setError("Choose up to 8 content topics.");
        return prev;
      }
      return [...prev, topic];
    });
  };

  const handleAddCustom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = customTopic.trim();
    if (!trimmed) return;
    if (trimmed.length > 32) {
      setError("Topic names must be 32 characters or fewer.");
      return;
    }
    if (selected.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setCustomTopic("");
      return;
    }
    if (selected.length >= 8) {
      setError("Choose up to 8 content topics.");
      return;
    }
    setError(null);
    setSelected((prev) => [...prev, trimmed]);
    setCustomTopic("");
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await saveContentTopicsAction(selected);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onSaved(res.topics);
      onClose();
    } catch {
      setError("No connection right now. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const extraSelected = selected.filter(
    (t) => !CONTENT_NICHES.some((n) => n.toLowerCase() === t.toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex w-full max-w-md flex-col gap-5 rounded-[28px] border border-[var(--glass-border)] bg-surface p-6 text-ink shadow-xl outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-heading text-2xl font-medium text-ink">
              Tune content topics
            </h2>
            <p className="mt-1 text-xs text-muted">
              Pick the niches you create around so recommendations match your voice.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={handleClose}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Preset niches">
          {CONTENT_NICHES.map((niche) => {
            const active = selected.some((t) => t.toLowerCase() === niche.toLowerCase());
            return (
              <button
                key={niche}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTopic(niche)}
                className={cn(
                  "min-h-[44px] rounded-full border px-4 text-xs font-semibold transition cursor-pointer",
                  active
                    ? "border-transparent bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)]"
                    : "border-divider bg-bg text-ink hover:border-sage/50",
                )}
              >
                {niche}
              </button>
            );
          })}
          {extraSelected.map((custom) => (
            <button
              key={custom}
              type="button"
              aria-pressed={true}
              onClick={() => toggleTopic(custom)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-btn-primary-bg px-4 text-xs font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] cursor-pointer"
            >
              <span>{custom}</span>
              <span aria-hidden="true" className="opacity-75">×</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleAddCustom} className="flex items-center gap-2">
          <label htmlFor="custom-topic-input" className="sr-only">
            Add a custom topic
          </label>
          <input
            id="custom-topic-input"
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Add custom topic (e.g. Indie SaaS)"
            className="min-h-[44px] flex-1 rounded-xl border border-divider/70 bg-bg px-3.5 text-sm text-ink placeholder:text-muted/70 outline-none focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15"
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-xl border border-divider bg-bg px-4 text-xs font-semibold text-ink hover:bg-divider/40 cursor-pointer"
          >
            Add
          </button>
        </form>

        {error ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-divider/60 pt-4">
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            className="min-h-[44px] rounded-xl px-4 text-sm font-medium text-muted hover:bg-divider/40 hover:text-ink cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover cursor-pointer disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save topics"}
          </button>
        </div>
      </div>
    </div>
  );
}
