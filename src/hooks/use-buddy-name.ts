"use client";

import { useCallback, useEffect, useState } from "react";

export const BUDDY_NAME_STORAGE_KEY = "aura-buddy-name-v1";
export const DEFAULT_BUDDY_NAME = "Aura Buddy";
const MAX_BUDDY_NAME_LEN = 28;
const BUDDY_NAME_EVENT = "aura:buddy-name-changed";

export function normalizeBuddyName(raw: string | null | undefined): string {
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_BUDDY_NAME_LEN);
  return cleaned || DEFAULT_BUDDY_NAME;
}

export function readBuddyName(): string {
  if (typeof window === "undefined") return DEFAULT_BUDDY_NAME;
  try {
    return normalizeBuddyName(window.localStorage.getItem(BUDDY_NAME_STORAGE_KEY));
  } catch {
    return DEFAULT_BUDDY_NAME;
  }
}

export function saveBuddyName(rawName: string): string {
  const normalized = normalizeBuddyName(rawName);
  if (typeof window === "undefined") return normalized;
  try {
    if (normalized === DEFAULT_BUDDY_NAME && !rawName.trim()) {
      window.localStorage.removeItem(BUDDY_NAME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(BUDDY_NAME_STORAGE_KEY, normalized);
    }
    window.dispatchEvent(
      new CustomEvent(BUDDY_NAME_EVENT, { detail: { name: normalized } }),
    );
  } catch {
    // Ignore storage errors in restricted WebViews.
  }
  return normalized;
}

export function useBuddyName(): {
  buddyName: string;
  setBuddyName: (next: string) => string;
} {
  const [buddyName, setBuddyNameState] = useState<string>(DEFAULT_BUDDY_NAME);

  useEffect(() => {
    const hydrateTimer = window.setTimeout(() => {
      setBuddyNameState(readBuddyName());
    }, 0);

    const onCustom = (ev: Event) => {
      const next = (ev as CustomEvent<{ name?: string }>).detail?.name;
      setBuddyNameState(normalizeBuddyName(next));
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === BUDDY_NAME_STORAGE_KEY) {
        setBuddyNameState(normalizeBuddyName(ev.newValue));
      }
    };

    window.addEventListener(BUDDY_NAME_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(hydrateTimer);
      window.removeEventListener(BUDDY_NAME_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setBuddyName = useCallback((next: string) => {
    const saved = saveBuddyName(next);
    setBuddyNameState(saved);
    return saved;
  }, []);

  return { buddyName, setBuddyName };
}
