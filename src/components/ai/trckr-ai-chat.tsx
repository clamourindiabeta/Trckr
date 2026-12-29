"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import type { RagSource } from "@/lib/ai/rag";
import { cn } from "@/lib/utils/cn";

export interface TrckrAiChatProps {
  displayName: string | null;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RagSource[];
  grounded?: boolean;
  streaming?: boolean;
}

const STORAGE_KEY = "aura-ai-chat-history-v1";
const MAX_TEXTAREA_HEIGHT = 144; // ~6 lines (24px leading) before internal scrolling

const STARTER_PROMPTS: ReadonlyArray<{ label: string; prompt: string }> = [
  { label: "📅 Review today's schedule", prompt: "Review my schedule and pending tasks for today" },
  { label: "💡 Brainstorm weekly goals", prompt: "Help me brainstorm 3 focused goals for this week" },
  { label: "📊 Analyze my spending", prompt: "Analyze my spending and top categories recently" },
  { label: "🔍 Search my resources", prompt: "What folders and files are saved in my Resources?" },
];

/** Remove inline [SRC-1] citation tags from displayed text; pills render cleanly underneath. */
function stripInlineSourceTags(text: string): string {
  return text.replace(/\s*\[SRC-\d+(?:\s*,\s*SRC-\d+)*\]/g, "");
}

/** Strip raw Markdown syntax so speech synthesis reads naturally aloud. */
function markdownToSpeechText(raw: string): string {
  return stripInlineSourceTags(raw)
    .replace(/```[\s\S]*?```/g, " Code block omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Safe inline markdown renderer (bold **text**, italic *text*, inline `code`, zero HTML injection). */
function renderInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*(?!\s)[^*]+(?<!\s)\*)/g);
  return tokens.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={key}
          className="rounded-md bg-[var(--paper)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--accent-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={key} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function SafeMarkdown({ text }: { text: string }) {
  const cleaned = stripInlineSourceTags(text).replace(/\r\n/g, "\n");
  const lines = cleaned.split("\n");
  const blocks: ReactNode[] = [];
  let bulletItems: string[] = [];
  let orderedItems: string[] = [];
  let inCodeBlock = false;
  let codeLang = "";
  let codeLines: string[] = [];

  const flushBullets = (keySuffix: number) => {
    if (bulletItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keySuffix}`} className="my-1 flex list-disc flex-col gap-1.5 pl-5">
        {bulletItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineMarkdown(item, `li-${keySuffix}-${idx}`)}
          </li>
        ))}
      </ul>,
    );
    bulletItems = [];
  };

  const flushOrdered = (keySuffix: number) => {
    if (orderedItems.length === 0) return;
    blocks.push(
      <ol key={`ol-${keySuffix}`} className="my-1 flex list-decimal flex-col gap-1.5 pl-5">
        {orderedItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineMarkdown(item, `oli-${keySuffix}-${idx}`)}
          </li>
        ))}
      </ol>,
    );
    orderedItems = [];
  };

  const flushCode = (keySuffix: number) => {
    blocks.push(
      <div
        key={`code-${keySuffix}`}
        className="my-2 overflow-hidden rounded-xl border border-[var(--divider)]/80 bg-slate-900 text-slate-100"
      >
        {codeLang ? (
          <div className="border-b border-white/10 bg-slate-950/60 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-300">
            {codeLang}
          </div>
        ) : null}
        <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">
          <code>{codeLines.join("\n")}</code>
        </pre>
      </div>,
    );
    codeLang = "";
    codeLines = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      if (inCodeBlock) {
        flushCode(idx);
        inCodeBlock = false;
      } else {
        flushBullets(idx);
        flushOrdered(idx);
        inCodeBlock = true;
        codeLang = trimmed.slice(3).trim();
        codeLines = [];
      }
      return;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      return;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushBullets(idx);
      flushOrdered(idx);
      const level = headingMatch[1]!.length;
      const headingText = headingMatch[2]!;
      blocks.push(
        <p
          key={`h-${idx}`}
          className={cn(
            "font-semibold text-ink",
            level <= 2 ? "mt-2 text-[15px] leading-snug" : "mt-1.5 text-sm leading-snug",
          )}
        >
          {renderInlineMarkdown(headingText, `h-${idx}`)}
        </p>,
      );
      return;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      flushOrdered(idx);
      bulletItems.push(trimmed.replace(/^[-*•]\s+/, ""));
      return;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      flushBullets(idx);
      orderedItems.push(trimmed.replace(/^\d+[.)]\s+/, ""));
      return;
    }

    flushBullets(idx);
    flushOrdered(idx);

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${idx}`} className="my-2 border-[var(--divider)]/70" />);
      return;
    }

    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className="h-1.5" />);
      return;
    }

    if (trimmed.startsWith("> ")) {
      blocks.push(
        <blockquote
          key={`bq-${idx}`}
          className="my-1 border-l-2 border-[var(--accent-primary)]/50 pl-3 text-muted leading-relaxed"
        >
          {renderInlineMarkdown(trimmed.slice(2), `bq-${idx}`)}
        </blockquote>,
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInlineMarkdown(rawLine, `p-${idx}`)}
      </p>,
    );
  });

  if (inCodeBlock) flushCode(lines.length);
  flushBullets(lines.length);
  flushOrdered(lines.length);

  return <div className="flex flex-col gap-1.5 break-words text-sm text-ink">{blocks}</div>;
}

function loadStoredMessages(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m === "object" &&
          typeof (m as ChatMessage).id === "string" &&
          ((m as ChatMessage).role === "user" || (m as ChatMessage).role === "assistant") &&
          typeof (m as ChatMessage).content === "string",
      )
      .map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        ...(Array.isArray(m.sources) ? { sources: m.sources } : {}),
        ...(typeof m.grounded === "boolean" ? { grounded: m.grounded } : {}),
      }));
  } catch {
    return [];
  }
}

function createMessageId(prefix: "u" | "a", seq: number): string {
  const unique =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : String(seq);
  return `${prefix}-${unique}-${seq}`;
}

export function TrckrAiChat({ displayName }: TrckrAiChatProps) {
  const { toasts, show, dismiss } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string>("Thinking...");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const hydratedRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const msgSeqRef = useRef(0);
  const nextMsgId = (prefix: "u" | "a") => {
    msgSeqRef.current += 1;
    return createMessageId(prefix, msgSeqRef.current);
  };
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const firstName = displayName?.trim().split(/\s+/)[0] || null;

  const stopSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser synthesis cancel errors.
      }
    }
    setSpeakingId(null);
  };

  // Restore saved chat thread on client mount (avoids SSR hydration mismatch).
  useEffect(() => {
    const hydrateTimer = window.setTimeout(() => {
      const stored = loadStoredMessages();
      if (stored.length > 0) {
        setMessages(stored);
      }
      hydratedRef.current = true;
    }, 0);

    return () => {
      window.clearTimeout(hydrateTimer);
      stopSpeech();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  // Persist completed messages in localStorage so history survives reloads.
  useEffect(() => {
    if (!hydratedRef.current || typeof window === "undefined") return;
    if (messages.some((m) => m.streaming)) return;
    try {
      if (messages.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
      }
    } catch {
      // Ignore quota / privacy mode errors.
    }
  }, [messages]);

  const resetTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.overflowY = "hidden";
  };

  const handleTextareaChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? "auto" : "hidden";
  };

  // Auto-scroll the document window cleanly when a new message or streamed chunk arrives.
  useEffect(() => {
    if (messages.length === 0) return;
    const isStreaming = messages.some((m) => m.streaming);
    if (isStreaming) {
      window.scrollTo({ top: document.documentElement.scrollHeight });
    } else {
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages, loading]);

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    inFlightRef.current = false;
    setLoading(false);
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
    );
  };

  const handleNewChat = () => {
    handleStop();
    stopSpeech();
    setMessages([]);
    setInput("");
    setCopiedId(null);
    resetTextareaHeight();
    setStatusLabel("Thinking...");
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    textareaRef.current?.focus();
  };

  const handleCopy = async (msg: ChatMessage) => {
    const text = stripInlineSourceTags(msg.content).trim();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.focus();
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }
      setCopiedId(msg.id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur));
      }, 1800);
    } catch {
      show({ message: "Could not copy message.", tone: "error" });
    }
  };

  const handleListen = (msg: ChatMessage) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      show({ message: "Read aloud is not supported in this browser.", tone: "error" });
      return;
    }

    if (speakingId === msg.id) {
      stopSpeech();
      return;
    }

    const spokenText = markdownToSpeechText(msg.content);
    if (!spokenText) return;

    stopSpeech();

    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onend = () => {
      setSpeakingId((cur) => (cur === msg.id ? null : cur));
    };
    utterance.onerror = () => {
      setSpeakingId((cur) => (cur === msg.id ? null : cur));
    };

    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const streamAssistantTurn = async (
    promptText: string,
    priorMessages: ChatMessage[],
    assistantId: string,
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;

    let assistantInserted = false;
    const chunks: string[] = [];

    const payloadHistory = priorMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: promptText,
          history: payloadHistory,
        }),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        show({
          message: errJson.error || "Aura is briefly busy. Please try again.",
          tone: "error",
        });
        return;
      }

      if (!res.body) {
        show({
          message: "Aura returned an empty response.",
          tone: "error",
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;
        let evt: {
          type?: string;
          phase?: string;
          text?: string;
          sources?: RagSource[];
          grounded?: boolean;
          error?: string;
        };
        try {
          evt = JSON.parse(line);
        } catch {
          return;
        }

        if (evt.type === "status") {
          setStatusLabel(
            evt.phase === "rag" ? "Checking your Aura data..." : "Thinking...",
          );
        } else if (evt.type === "delta" && typeof evt.text === "string") {
          chunks.push(evt.text);
          const snapshot = chunks.join("");
          if (!assistantInserted) {
            assistantInserted = true;
            setMessages((prev) => [
              ...prev,
              { id: assistantId, role: "assistant", content: snapshot, streaming: true },
            ]);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: snapshot, streaming: true } : m,
              ),
            );
          }
        } else if (evt.type === "done") {
          const finalSources = Array.isArray(evt.sources) ? evt.sources : [];
          const finalText = stripInlineSourceTags(chunks.join("")).trim();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: finalText || m.content,
                    sources: finalSources,
                    grounded: Boolean(evt.grounded),
                    streaming: false,
                  }
                : m,
            ),
          );
        } else if (evt.type === "error") {
          show({
            message:
              evt.error || "Aura is briefly busy. Please try again in a moment.",
            tone: "error",
          });
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const rawLine of lines) {
          processLine(rawLine);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        show({ message: "Generation stopped.", tone: "neutral" });
        return;
      }
      show({
        message: "Connection issue while reaching Aura.",
        tone: "error",
      });
    } finally {
      abortRef.current = null;
      inFlightRef.current = false;
      setLoading(false);
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
      );
    }
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || inFlightRef.current || loading) return;

    stopSpeech();
    inFlightRef.current = true;
    setLoading(true);
    setStatusLabel("Thinking...");

    const priorMessages = messages;
    const userMsg: ChatMessage = {
      id: nextMsgId("u"),
      role: "user",
      content: trimmed,
    };
    const assistantId = nextMsgId("a");

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    resetTextareaHeight();

    await streamAssistantTurn(trimmed, priorMessages, assistantId);
  };

  const handleRetry = async (assistantMsgId: string) => {
    if (inFlightRef.current || loading) return;
    const idx = messages.findIndex((m) => m.id === assistantMsgId);
    if (idx === -1) return;

    // Locate the preceding user message.
    let userIdx = -1;
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (messages[i]!.role === "user") {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;

    const precedingUser = messages[userIdx]!;
    const priorHistory = messages.slice(0, userIdx);
    const keptThread = messages.slice(0, userIdx + 1);

    stopSpeech();
    inFlightRef.current = true;
    setLoading(true);
    setStatusLabel("Thinking...");
    setMessages(keptThread);

    const newAssistantId = nextMsgId("a");
    await streamAssistantTurn(precedingUser.content, priorHistory, newAssistantId);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(input);
  };

  const lastMessage = messages[messages.length - 1];
  const showWaitingPill =
    loading && !(lastMessage?.role === "assistant" && lastMessage.streaming);

  return (
    <div
      data-ai-chat-shell=""
      className="flex w-full flex-col gap-2.5 px-4 pt-2.5 pb-[calc(12rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 tablet:gap-4 tablet:pt-3 tablet:pb-36"
    >
      {/* Desktop/tablet header row (hidden on mobile to eliminate duplicate "Aura" heading) */}
      <header className="hidden shrink-0 items-center justify-between gap-3 md:flex">
        <div className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.png"
            alt="Aura logo"
            width={36}
            height={36}
            className="h-9 w-9 shrink-0 object-contain drop-shadow-[0_4px_12px_rgba(124,58,237,0.18)]"
          />
          <div className="min-w-0">
            <h1 className="font-heading text-2xl font-medium leading-tight tracking-tight text-ink">
              Aura
            </h1>
            <p className="line-clamp-1 text-xs text-muted">
              Grounded strictly in your tasks, habits, finances, goals, and resources.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleNewChat}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--divider)] bg-white/85 px-4 text-xs font-semibold text-ink shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-3.5 w-3.5">
            <path d="M10 4.5v11M4.5 10h11" />
          </svg>
          New chat
        </button>
      </header>

      {/* Main chat canvas (normal document flow — expands downward naturally with zero scroll trap) */}
      <section
        aria-label="Aura conversation"
        className="relative flex flex-col rounded-[24px] border border-white/80 bg-white/75 shadow-[0_8px_32px_rgba(23,32,28,0.045)] backdrop-blur-xl sm:rounded-[28px]"
      >
        {/* Compact mobile-only "+ New chat" pill inside top-right corner of the chat area */}
        <div className="flex shrink-0 items-center justify-end px-3 pt-3 md:hidden">
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--divider)] bg-white/90 px-3 text-[11px] font-semibold text-ink shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-3 w-3">
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            New chat
          </button>
        </div>

        <div className="flex flex-col px-4 pt-1 pb-6 tablet:p-6">
          {messages.length === 0 ? (
            <div className="my-auto flex flex-col items-center gap-3.5 py-2 text-center sm:gap-5 sm:py-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.png"
                alt="Aura"
                width={52}
                height={52}
                className="h-11 w-11 object-contain drop-shadow-[0_6px_16px_rgba(124,58,237,0.2)] sm:h-[52px] sm:w-[52px]"
              />
              <div className="flex max-w-md flex-col gap-1">
                <h2 className="font-heading text-[1.45rem] font-medium leading-tight tracking-tight text-ink sm:text-3xl">
                  {firstName ? `How can I help, ${firstName}?` : "How can I help today?"}
                </h2>
                <p className="text-xs leading-snug text-muted sm:text-sm sm:leading-relaxed">
                  Ask general questions, brainstorm ideas, or query your workspace. Personal lookups always cite real Aura records.
                </p>
              </div>

              <div className="grid w-full max-w-2xl grid-cols-1 gap-2 tablet:grid-cols-2 sm:gap-2.5">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={loading}
                    onClick={() => void sendMessage(item.prompt)}
                    className="flex min-h-[42px] items-center justify-between gap-2.5 rounded-2xl border border-[var(--divider)]/75 bg-[var(--paper)]/75 px-3.5 py-2 text-left text-xs font-medium text-ink transition hover:-translate-y-0.5 hover:border-[var(--accent-primary)]/50 hover:bg-white hover:shadow-sm disabled:opacity-55 sm:min-h-[52px] sm:gap-3 sm:px-4 sm:py-3 cursor-pointer"
                  >
                    <span>{item.label}</span>
                    <span aria-hidden="true" className="text-[var(--accent-primary)]">
                      →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 pb-2 sm:gap-5">
              {messages.map((msg) => {
                const isUser = msg.role === "user";
                const isCopied = copiedId === msg.id;
                const isSpeaking = speakingId === msg.id;
                const showActions = !isUser && !msg.streaming && msg.content.trim().length > 0;

                return (
                  <article
                    key={msg.id}
                    className={cn(
                      "flex flex-col gap-1.5",
                      isUser ? "items-end" : "items-start",
                    )}
                  >
                    {isUser ? (
                      <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-[var(--accent-primary)] px-4 py-3 text-sm leading-relaxed text-white shadow-xs sm:max-w-[78%]">
                        {msg.content}
                      </div>
                    ) : (
                      <>
                        <div className="flex w-full max-w-[96%] items-start gap-2.5 tablet:max-w-[92%] sm:gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src="/icon.png"
                            alt="Aura"
                            width={28}
                            height={28}
                            className="mt-0.5 h-7 w-7 shrink-0 object-contain drop-shadow-[0_2px_6px_rgba(124,58,237,0.16)]"
                          />
                          <div className="flex min-w-0 flex-1 flex-col gap-2.5 rounded-[22px] rounded-tl-md border border-[var(--divider)]/70 bg-white px-4 py-3.5 shadow-[0_2px_12px_rgba(23,32,28,0.03)]">
                            <SafeMarkdown text={msg.content} />
                            {msg.streaming ? (
                              <span
                                aria-hidden="true"
                                className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--accent-primary)]"
                              />
                            ) : null}

                            {msg.sources && msg.sources.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--divider)]/55 pt-2.5">
                                <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                                  Sources
                                </span>
                                {msg.sources.map((src) => (
                                  <Link
                                    key={src.id}
                                    href={src.href}
                                    className="inline-flex max-w-[220px] items-center gap-1 truncate rounded-full border border-[var(--divider)]/80 bg-[var(--paper)]/85 px-2.5 py-0.5 text-[11px] font-medium text-ink transition hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                                  >
                                    <span className="font-semibold text-[var(--accent-primary)]">
                                      {src.type}:
                                    </span>
                                    <span className="truncate">{src.title}</span>
                                  </Link>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {showActions ? (
                          <div
                            className="flex items-center gap-1 pl-[38px] sm:pl-[40px]"
                            role="toolbar"
                            aria-label="Response actions"
                          >
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg)}
                              aria-label={isCopied ? "Copied response" : "Copy response"}
                              title={isCopied ? "Copied!" : "Copy"}
                              className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-muted transition hover:bg-[var(--paper)] hover:text-ink cursor-pointer"
                            >
                              {isCopied ? (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-emerald-600">
                                    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                                  </svg>
                                  <span className="text-emerald-600">Copied!</span>
                                </>
                              ) : (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                    <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                                    <path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
                                  </svg>
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => void handleRetry(msg.id)}
                              aria-label="Retry response"
                              title="Retry"
                              className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-muted transition hover:bg-[var(--paper)] hover:text-ink disabled:opacity-45 cursor-pointer"
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                <path d="M3.5 10a6.5 6.5 0 1 1 1.9 4.6" />
                                <path d="M3.5 14.8V10h4.8" />
                              </svg>
                              <span>Retry</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleListen(msg)}
                              aria-label={isSpeaking ? "Stop reading aloud" : "Listen to response"}
                              title={isSpeaking ? "Stop" : "Listen"}
                              className={cn(
                                "inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition hover:bg-[var(--paper)] cursor-pointer",
                                isSpeaking
                                  ? "text-[var(--accent-primary)]"
                                  : "text-muted hover:text-ink",
                              )}
                            >
                              {isSpeaking ? (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                                    <rect x="5" y="5" width="10" height="10" rx="2" />
                                  </svg>
                                  <span>Stop</span>
                                </>
                              ) : (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                    <path d="M3.5 8v4h3l4.5 3.5V4.5L6.5 8h-3Z" />
                                    <path d="M14 7.5a3.5 3.5 0 0 1 0 5" />
                                    <path d="M16.2 5.3a6.5 6.5 0 0 1 0 9.4" />
                                  </svg>
                                  <span>Listen</span>
                                </>
                              )}
                            </button>
                          </div>
                        ) : null}
                      </>
                    )}
                  </article>
                );
              })}

              {showWaitingPill ? (
                <div className="flex items-start gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/icon.png"
                    alt=""
                    width={28}
                    height={28}
                    className="mt-0.5 h-7 w-7 shrink-0 object-contain opacity-85"
                  />
                  <div className="flex items-center gap-2 rounded-[22px] rounded-tl-md border border-[var(--divider)]/70 bg-white px-4 py-3 text-xs text-muted shadow-xs">
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent-primary)]/30 border-t-[var(--accent-primary)]" />
                    {statusLabel}
                  </div>
                </div>
              ) : null}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </section>

      {/* Fixed pill-shaped message composer (full width matching header & chat container; clears mobile bottom nav & desktop bottom edge) */}
      <footer className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 border-t border-black/5 bg-white/95 px-4 pt-2.5 pb-[calc(82px+env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgba(23,32,28,0.05)] backdrop-blur-md sm:px-6 lg:px-8 tablet:left-[92px] tablet:z-30 tablet:py-3 tablet:pb-4 laptop:left-[268px]">
        <div className="flex w-full flex-col items-center gap-1 sm:gap-1.5">
          <form
            onSubmit={handleSubmit}
            className="pointer-events-auto flex w-full items-end gap-2 rounded-[28px] border border-[var(--divider)] bg-white/95 p-1.5 pl-4 shadow-[0_8px_28px_rgba(23,32,28,0.08)] backdrop-blur-xl sm:p-2 sm:pl-5"
          >
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            disabled={loading}
            onChange={handleTextareaChange}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Ask Aura anything..."
            aria-label="Message Aura"
            maxLength={4000}
            className="max-h-[144px] min-h-[44px] flex-1 resize-none overflow-y-hidden bg-transparent py-2.5 text-sm leading-6 text-ink placeholder:truncate placeholder:whitespace-nowrap placeholder:text-muted/75 outline-none disabled:opacity-60"
          />

          {loading ? (
            <button
              type="button"
              onClick={handleStop}
              className="mb-0.5 inline-flex min-h-[40px] shrink-0 self-end items-center gap-1.5 rounded-full border border-[var(--divider)] bg-[var(--paper)] px-4 text-xs font-semibold text-ink transition hover:bg-divider/40 cursor-pointer"
            >
              <span className="h-2.5 w-2.5 rounded-xs bg-ink" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send message"
              className="mb-0.5 flex h-10 w-10 shrink-0 self-end items-center justify-center rounded-full bg-[var(--accent-primary)] text-white shadow-xs transition hover:opacity-92 disabled:opacity-40 cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M10 15.5V4.5" />
                <path d="M5.5 9L10 4.5L14.5 9" />
              </svg>
            </button>
          )}
          </form>
          <p className="hidden text-[11px] font-medium text-muted/85 sm:block">
            Connected to Tasks · Habits · Finances · Resources
          </p>
        </div>
      </footer>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
