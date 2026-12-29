"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ToastTone = "neutral" | "success" | "error";

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
}

export interface AddToastInput {
  message: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export function createToastId(counter: number): string {
  return `toast-${counter}`;
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counterRef = useRef(0);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (input: AddToastInput) => {
      counterRef.current += 1;
      const id = createToastId(counterRef.current);
      const durationMs = input.durationMs ?? (input.actionLabel ? 6000 : 3200);
      const item: ToastItem = {
        id,
        message: input.message,
        tone: input.tone ?? "neutral",
        actionLabel: input.actionLabel,
        onAction: input.onAction,
        durationMs,
      };
      setToasts((prev) => [...prev, item]);
      const timer = setTimeout(() => {
        dismiss(id);
      }, durationMs);
      timersRef.current.set(id, timer);
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  return { toasts, show, dismiss };
}
