"use client";

import { useState, useSyncExternalStore } from "react";
import type { DailyBriefResult } from "@/app/api/ai/daily-brief/route";

const CACHE_KEY = "trckr-daily-brief-cache-v1";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface CachedBrief {
  timestamp: number;
  data: DailyBriefResult;
}

const subscribeNoop = () => () => {};
let cachedSnapshotRaw: string | null = null;
let cachedSnapshotData: DailyBriefResult | null = null;

function readCachedBriefSnapshot(): DailyBriefResult | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (raw === cachedSnapshotRaw) return cachedSnapshotData;
    cachedSnapshotRaw = raw;
    if (!raw) {
      cachedSnapshotData = null;
      return null;
    }
    const parsed = JSON.parse(raw) as CachedBrief;
    if (
      parsed &&
      parsed.data &&
      typeof parsed.timestamp === "number" &&
      Date.now() - parsed.timestamp < CACHE_TTL_MS &&
      parsed.data.source === "ai"
    ) {
      cachedSnapshotData = parsed.data;
      return parsed.data;
    }
    cachedSnapshotData = null;
  } catch {
    cachedSnapshotData = null;
  }
  return cachedSnapshotData;
}

function getServerSnapshot(): DailyBriefResult | null {
  return null;
}

function writeCachedBrief(data: DailyBriefResult): void {
  if (typeof window === "undefined" || data.source !== "ai") return;
  try {
    const serialized = JSON.stringify({
      timestamp: Date.now(),
      data,
    } satisfies CachedBrief);
    window.sessionStorage.setItem(CACHE_KEY, serialized);
    cachedSnapshotRaw = serialized;
    cachedSnapshotData = data;
  } catch {
    // Ignore quota/storage errors.
  }
}

export function DailyBriefCard() {
  const cachedBrief = useSyncExternalStore(
    subscribeNoop,
    readCachedBriefSnapshot,
    getServerSnapshot,
  );
  const [freshData, setFreshData] = useState<DailyBriefResult | null>(null);
  const [loading, setLoading] = useState(false);

  const data = freshData ?? cachedBrief;

  const handleFetch = async (forceRefresh = false) => {
    if (loading) return;
    if (!forceRefresh) {
      const cached = readCachedBriefSnapshot();
      if (cached) {
        setFreshData(cached);
        return;
      }
    }

    setLoading(true);
    try {
      const res = await fetch("/api/ai/daily-brief", { method: "POST" });
      if (!res.ok) {
        setFreshData({
          brief: "Focus on your highest-priority task and one habit today.",
          nextAction: "Open your task list",
          reason: "TRCKR AI is briefly busy — quick local guidance shown instead.",
          model: "local",
          source: "local",
        });
        return;
      }
      const json = (await res.json()) as DailyBriefResult;
      setFreshData(json);
      if (json.source === "ai") {
        writeCachedBrief(json);
      }
    } catch {
      setFreshData({
        brief: "Start calm with your top pending task and a glass of water.",
        nextAction: "Check today's priorities",
        reason: "Offline fallback shown while TRCKR AI reconnects.",
        model: "local",
        source: "local",
      });
    } finally {
      setLoading(false);
    }
  };

  const isFallback = data?.source === "local";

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
        onClick={() => void handleFetch(Boolean(data))}
        className="inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--divider)] bg-[var(--paper)]/85 px-3.5 text-[11px] font-semibold text-ink transition hover:border-[var(--accent-primary)] hover:bg-white disabled:opacity-60 cursor-pointer"
      >
        {loading ? (
          <>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
            Thinking...
          </>
        ) : isFallback ? (
          "Retry AI"
        ) : data ? (
          "Refresh brief"
        ) : (
          "Get Daily Brief"
        )}
      </button>
    </div>
  );
}
