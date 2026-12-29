"use client";

import { useState } from "react";
import type { FinanceInsightResult } from "@/app/api/ai/finance-insight/route";

export function FinanceInsightCard() {
  const [data, setData] = useState<FinanceInsightResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAnalyze = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/finance-insight", { method: "POST" });
      const json = (await res.json()) as FinanceInsightResult & { error?: string };
      if (!res.ok) {
        setError(json.error || "Could not analyze spending right now.");
        return;
      }
      setData(json);
    } catch {
      setError("Network error while analyzing spending.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="AI spending insight"
      className="flex flex-col gap-3 rounded-[24px] border border-white/80 bg-white/82 p-5 shadow-[0_4px_24px_rgba(23,32,28,0.045)] backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <path d="M10 2.5l1.6 4.4L16 8.5l-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6L10 2.5Z" />
            </svg>
          </span>
          <div>
            <h2 className="font-heading text-lg font-medium leading-tight text-ink">
              AI Spending Insight
            </h2>
            <p className="text-[11px] text-muted">
              Top spend category and quick saving tips for this month.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleAnalyze()}
          className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--divider)] bg-[var(--paper)]/85 px-3.5 text-[11px] font-semibold text-ink transition hover:border-[var(--accent-primary)] hover:bg-white disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <>
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Analyzing...
            </>
          ) : data ? (
            "Refresh insight"
          ) : (
            "Analyze spending"
          )}
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}

      {data ? (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--divider)]/65 bg-[var(--paper)]/70 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {data.topSpend > 0 ? (
              <span className="rounded-full bg-[var(--accent-primary)]/12 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)] tabular-nums">
                Top: {data.topCategory} · {data.currency} {Math.round(data.topSpend)}
              </span>
            ) : null}
            <p className="text-xs font-medium text-ink">{data.summary}</p>
          </div>
          {data.tips.length > 0 ? (
            <ul className="flex flex-col gap-1 pl-4 text-[11px] text-muted list-disc">
              {data.tips.map((tip, i) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
