"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { ToastViewport } from "@/components/ui/toast";
import { LogBigWinDialog } from "@/components/shared/log-big-win-dialog";
import { useToast } from "@/hooks/use-toast";
import type { PriorityLevel } from "@/lib/priority";
import type { CalendarDate } from "@/types/date";
import {
  shouldIgnoreQuickAddShortcut,
  type QuickAddMode,
} from "./quick-add-helpers";
import { QuickAddOverlay } from "./quick-add-overlay";

export interface QuickAddPrefill {
  dueDate?: CalendarDate;
  startTime?: string;
  durationMinutes?: number;
}

interface QuickAddContextValue {
  openQuickAdd: (mode?: QuickAddMode, prefill?: QuickAddPrefill) => void;
  closeQuickAdd: () => void;
}

const QuickAddContext = createContext<QuickAddContextValue>({
  openQuickAdd: () => {},
  closeQuickAdd: () => {},
});

export function useQuickAdd() {
  return useContext(QuickAddContext);
}

export interface QuickAddProviderProps {
  defaultDate: CalendarDate;
  defaultPriority: PriorityLevel;
  children: ReactNode;
}

export function QuickAddProvider({
  defaultDate,
  defaultPriority,
  children,
}: QuickAddProviderProps) {
  const [open, setOpen] = useState(false);
  const [bigWinOpen, setBigWinOpen] = useState(false);
  const [mode, setMode] = useState<QuickAddMode>("task");
  const [prefill, setPrefill] = useState<QuickAddPrefill | undefined>(undefined);
  const { toasts, show, dismiss } = useToast();

  const openQuickAdd = useCallback(
    (nextMode: QuickAddMode = "task", nextPrefill?: QuickAddPrefill) => {
      setMode(nextMode);
      setPrefill(nextPrefill);
      setOpen(true);
    },
    [],
  );

  const closeQuickAdd = useCallback(() => {
    setOpen(false);
    setPrefill(undefined);
  }, []);

  // Laptop shortcut "N" from docs/spec.txt v1.0 §7.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        shouldIgnoreQuickAddShortcut({
          tagName: target?.tagName,
          isContentEditable: target?.isContentEditable,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
        })
      ) {
        return;
      }
      event.preventDefault();
      openQuickAdd("task");
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [openQuickAdd]);

  return (
    <QuickAddContext.Provider value={{ openQuickAdd, closeQuickAdd }}>
      {children}
      <QuickAddOverlay
        open={open}
        mode={mode}
        onModeChange={setMode}
        onClose={closeQuickAdd}
        onOpenBigWin={() => {
          closeQuickAdd();
          setBigWinOpen(true);
        }}
        onSuccess={(message) => show({ message, tone: "success" })}
        defaultDate={defaultDate}
        defaultPriority={defaultPriority}
        prefill={prefill}
      />
      <LogBigWinDialog
        open={bigWinOpen}
        onClose={() => setBigWinOpen(false)}
        onFeedback={(message) => show({ message, tone: "success" })}
      />
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </QuickAddContext.Provider>
  );
}
