"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { ALL_NAV_ITEMS } from "@/config/navigation";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  quickSearchPlannerAction,
  type PlannerSearchHit,
} from "@/lib/data/search-actions";
import { cn } from "@/lib/utils/cn";

export interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
  onToggleTheme: () => void;
}

interface CommandEntry {
  id: string;
  label: string;
  group: string;
  run: () => void;
}

export function CommandSearchModal({
  open,
  onClose,
  onToggleTheme,
}: CommandSearchModalProps) {
  const router = useRouter();
  const { openQuickAdd } = useQuickAdd();
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [hits, setHits] = useState<PlannerSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  useFocusTrap(open, panelRef, onClose);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Debounced live search against Postgres `search_planner`.
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void quickSearchPlannerAction(trimmed)
        .then((rows) => {
          if (active) setHits(rows);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const commands = useMemo<CommandEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const go = (href: string) => {
      onClose();
      router.push(href);
    };

    const actions: CommandEntry[] = [
      {
        id: "act-task",
        label: "New task",
        group: "Action",
        run: () => {
          onClose();
          openQuickAdd("task");
        },
      },
      {
        id: "act-habit",
        label: "New habit",
        group: "Action",
        run: () => {
          onClose();
          openQuickAdd("habit");
        },
      },
      {
        id: "act-theme",
        label: "Toggle Light / Dark theme",
        group: "Action",
        run: () => {
          onClose();
          onToggleTheme();
        },
      },
      {
        id: "act-palettes",
        label: "Change colour palette",
        group: "Action",
        run: () => go("/settings#settings-appearance"),
      },
    ];

    const pages: CommandEntry[] = ALL_NAV_ITEMS.map((item) => ({
      id: `nav-${item.href}`,
      label: item.label,
      group: item.group.toUpperCase(),
      run: () => go(item.href),
    }));

    const liveItems: CommandEntry[] =
      q.length >= 2
        ? hits.map((h) => ({
            id: `hit-${h.item_type}-${h.id}`,
            label: h.title,
            group: h.item_type.toUpperCase(),
            run: () => go(h.href),
          }))
        : [];

    const filteredActions = q
      ? actions.filter((a) => a.label.toLowerCase().includes(q))
      : actions;
    const filteredPages = q
      ? pages.filter(
          (p) =>
            p.label.toLowerCase().includes(q) || p.group.toLowerCase().includes(q),
        )
      : pages;

    return [...liveItems, ...filteredActions, ...filteredPages].slice(0, 14);
  }, [query, hits, onClose, router, openQuickAdd, onToggleTheme]);

  if (!open) return null;

  const safeIdx = Math.min(selectedIdx, Math.max(0, commands.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-lg overflow-hidden rounded-[24px] border border-[var(--divider)] bg-[var(--card)] text-[var(--ink)] shadow-2xl outline-none"
      >
        <div className="flex items-center gap-3 border-b border-[var(--divider)] px-4">
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="h-4 w-4 shrink-0 text-[var(--muted)]"
          >
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13.2 13.2L17 17" />
          </svg>
          <span id={titleId} className="sr-only">
            Command search
          </span>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              setSelectedIdx(0);
              if (next.trim().length < 2) setHits([]);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(commands.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && commands[safeIdx]) {
                e.preventDefault();
                commands[safeIdx]!.run();
              }
            }}
            placeholder="Search tasks, habits, pages, or actions..."
            className="h-14 flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/75 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--divider)] bg-[var(--paper)] px-2 py-1 text-[10px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            ESC
          </button>
        </div>

        <ul className="max-h-[340px] overflow-y-auto p-2" role="listbox">
          {commands.length === 0 ? (
            <li className="px-3 py-8 text-center text-xs text-[var(--muted)]">
              {searching ? "Searching…" : "No matching pages or items."}
            </li>
          ) : (
            commands.map((entry, idx) => (
              <li key={entry.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === safeIdx}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={entry.run}
                  className={cn(
                    "flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3.5 text-left text-sm transition cursor-pointer",
                    idx === safeIdx
                      ? "bg-[var(--paper)] font-medium text-[var(--ink)]"
                      : "text-[var(--ink)]/85 hover:bg-[var(--paper)]/70",
                  )}
                >
                  <span className="truncate">{entry.label}</span>
                  <span className="shrink-0 rounded-full bg-[var(--divider)]/45 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[var(--muted)]">
                    {entry.group}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
