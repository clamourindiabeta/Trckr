"use client";

import { useState } from "react";
import type { DailyBriefResult } from "@/app/api/ai/daily-brief/route";

export function DailyBriefCard() {
  const [data, setData] = useState<DailyBriefResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFetch = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/daily-brief", { method: "POST" });
      const json = (await res.json()) as DailyBriefResult & { error?: string };
      if (!res.ok) {
        setError(json.error || "Could not load Daily Brief.");
        return;
      }
      setData(json);
    } catch {
      setError("Network error while loading Daily Brief.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[20px] border border-white/80 bg-white/82 px-4 py-3 shadow-[0_4px_20px_rgba(23,32,28,0.04)] backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]"
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
            <path d="M10 2.5l1.6 4.4L16 8.5l-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6L10 2.5Z" />
            <path d="M15.5 14l.6 1.5 1.4.6-1.4.6-.6 1.5-.6-1.5-1.4-.6 1.4-.6.6-1.5Z" />
          </svg>
        </span>

        <div className="min-w-0 flex-1">
          {loading ? (
            <div className="flex flex-col gap-1.5 py-0.5">
              <div className="h-3 w-52 animate-pulse rounded-full bg-divider/60" />
              <div className="h-2.5 w-36 animate-pulse rounded-full bg-divider/45" />
            </div>
          ) : error ? (
            <p className="text-xs font-medium text-danger">{error}</p>
          ) : data ? (
            <div className="flex flex-col gap-0.5">
              <p className="text-xs text-ink">
                <span className="font-semibold text-[var(--accent-primary)]">
                  Next best step:
                </span>{" "}
                <strong className="font-semibold">{data.nextAction}</strong>
                <span className="hidden text-muted sm:inline"> — {data.reason}</span>
              </p>
              <p className="truncate text-[11px] text-muted">{data.brief}</p>
            </div>
          ) : (
            <p className="text-xs text-muted">
              <strong className="font-semibold text-ink">Daily Brief</strong> — analyze today&apos;s tasks, habits, and vitals for your single best next step.
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={() => void handleFetch()}
        className="inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--divider)] bg-[var(--paper)]/85 px-3.5 text-[11px] font-semibold text-ink transition hover:border-[var(--accent-primary)] hover:bg-white disabled:opacity-60 cursor-pointer"
      >
        {loading ? (
          <>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
            Thinking...
          </>
        ) : data ? (
          "Refresh brief"
        ) : (
          "Get Daily Brief"
        )}
      </button>
    </div>
  );
}
