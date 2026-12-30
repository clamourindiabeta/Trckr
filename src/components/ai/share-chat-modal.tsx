"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils/cn";

export interface ShareTranscriptMessage {
  role: "user" | "assistant";
  content: string;
  protocolFilename?: string;
}

export interface ShareChatModalProps {
  open: boolean;
  title: string;
  messages: ShareTranscriptMessage[];
  dark?: boolean;
  onClose: () => void;
  onNotify?: (message: string, tone?: "neutral" | "error") => void;
}

function cleanMessageForTranscript(msg: ShareTranscriptMessage): string {
  const parts: string[] = [];
  if (msg.content.trim()) {
    const cleaned = msg.content
      .replace(/\r\n/g, "\n")
      .replace(/\[SRC-\d+\]/g, "")
      .replace(/:::file\{([^}\n]+)\}\r?\n[\s\S]*?\r?\n:::(?=\s|$)/g, (_m, attrs: string) => {
        const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/i);
        return `[File: ${nameMatch?.[1] ?? "attachment"}]`;
      })
      .trim();
    if (cleaned) parts.push(cleaned);
  }
  if (msg.protocolFilename) {
    parts.push(`[File: ${msg.protocolFilename}]`);
  }
  return parts.join("\n").trim();
}

export function formatConversationTranscript(
  title: string,
  messages: ShareTranscriptMessage[],
  format: "md" | "txt",
): string {
  const cleanTitle = title.trim() || "Aura Conversation";
  const header =
    format === "md"
      ? `# ${cleanTitle}\n\n_Shared from Aura_\n\n---\n\n`
      : `${cleanTitle}\nShared from Aura\n${"=".repeat(Math.min(48, cleanTitle.length))}\n\n`;

  const body = messages
    .map((m) => {
      const text = cleanMessageForTranscript(m);
      if (!text) return "";
      const speaker = m.role === "user" ? "You" : "Aura";
      return format === "md" ? `### ${speaker}\n\n${text}` : `${speaker}:\n${text}`;
    })
    .filter(Boolean)
    .join("\n\n");

  return `${header}${body}\n`;
}

async function copyTextReliably(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to hidden textarea + execCommand fallback.
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ShareChatModal({
  open,
  title,
  messages,
  dark = false,
  onClose,
  onNotify,
}: ShareChatModalProps) {
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    tone: "ok" | "error";
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyTranscript = async (customStatus?: string) => {
    const transcript = formatConversationTranscript(title, messages, "txt");
    const ok = await copyTextReliably(transcript);
    if (ok) {
      setCopied(true);
      const msg = customStatus ?? "Copied to clipboard";
      setStatusMessage({ text: msg, tone: "ok" });
      onNotify?.(msg, "neutral");
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      const msg = "Could not copy transcript on this browser.";
      setStatusMessage({ text: msg, tone: "error" });
      onNotify?.(msg, "error");
    }
  };

  const handleNativeShare = async () => {
    const transcript = formatConversationTranscript(title, messages, "txt");
    const hasNativeShare =
      typeof navigator !== "undefined" && typeof navigator.share === "function";

    if (!hasNativeShare) {
      await copyTranscript(
        "Sharing isn't supported on this browser — transcript copied instead.",
      );
      return;
    }

    try {
      await navigator.share({
        title: title || "Aura Conversation",
        text: transcript,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      await copyTranscript(
        "Sharing isn't available here — transcript copied instead.",
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share conversation"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "aura-popover-in flex w-full max-w-sm flex-col gap-3 rounded-2xl border p-5 shadow-2xl",
          dark
            ? "border-white/10 bg-[#212121] text-zinc-100"
            : "border-[var(--divider)] bg-white text-ink",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-snug">Share conversation</h2>
            <p className={cn("mt-0.5 truncate text-xs", dark ? "text-zinc-400" : "text-muted")}>
              {title || "Current chat"} · {messages.length} messages
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition cursor-pointer",
              dark ? "text-zinc-400 hover:bg-white/10 hover:text-white" : "text-muted hover:bg-neutral-100 hover:text-ink",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            onClick={() => void copyTranscript()}
            className={cn(
              "flex min-h-[42px] w-full items-center justify-between rounded-xl border px-3.5 text-xs font-semibold transition cursor-pointer",
              dark
                ? "border-white/10 bg-[#2B2B2B] text-zinc-100 hover:bg-[#333333]"
                : "border-[var(--divider)] bg-[var(--paper)]/70 text-ink hover:bg-[var(--paper)]",
            )}
          >
            <span>{copied ? "Copied!" : "Copy transcript"}</span>
            {copied ? (
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-emerald-500">
                <path d="M4.5 10.5l3.5 3.5 7.5-8" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={cn("h-4 w-4", dark ? "text-zinc-400" : "text-muted")}>
                <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleNativeShare()}
            className={cn(
              "flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition cursor-pointer",
              dark
                ? "bg-white text-[#191919] hover:bg-zinc-200"
                : "bg-[var(--accent-primary)] text-white hover:opacity-92",
            )}
          >
            Share via device...
          </button>

          {statusMessage ? (
            <p
              role="status"
              className={cn(
                "px-1 pt-0.5 text-center text-[11.5px]",
                statusMessage.tone === "error"
                  ? dark
                    ? "text-rose-400"
                    : "text-rose-600"
                  : dark
                    ? "text-emerald-400"
                    : "text-emerald-700",
              )}
            >
              {statusMessage.text}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
