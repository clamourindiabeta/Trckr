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

/** Safe inline markdown renderer (bold **text** and inline `code`, zero HTML injection). */
function renderInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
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
    return <span key={key}>{part}</span>;
  });
}

function SafeMarkdown({ text }: { text: string }) {
  const cleaned = stripInlineSourceTags(text);
  const lines = cleaned.split("\n");
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keySuffix}`} className="flex flex-col gap-1.5 pl-5 list-disc">
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineMarkdown(item, `li-${keySuffix}-${idx}`)}
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (/^[-*•]\s+/.test(trimmed)) {
      listItems.push(trimmed.replace(/^[-*•]\s+/, ""));
      return;
    }
    flushList(idx);
    if (!trimmed) {
      blocks.push(<div key={`sp-${idx}`} className="h-1.5" />);
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInlineMarkdown(trimmed, `p-${idx}`)}
      </p>,
    );
  });
  flushList(lines.length);

  return <div className="flex flex-col gap-1.5 text-sm text-ink">{blocks}</div>;
}

export function TrckrAiChat({ displayName }: TrckrAiChatProps) {
  const { toasts, show, dismiss } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string>("Thinking...");

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const msgSeqRef = useRef(0);
  const nextMsgId = (prefix: "u" | "a") => {
    msgSeqRef.current += 1;
    return `${prefix}-${msgSeqRef.current}`;
  };
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const firstName = displayName?.trim().split(/\s+/)[0] || null;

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

  useEffect(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller || messages.length === 0) return;
    const isStreaming = messages.some((m) => m.streaming);
    if (isStreaming) {
      scroller.scrollTop = scroller.scrollHeight;
    } else {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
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
    setMessages([]);
    setInput("");
    resetTextareaHeight();
    setStatusLabel("Thinking...");
    textareaRef.current?.focus();
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || inFlightRef.current || loading) return;

    inFlightRef.current = true;
    setLoading(true);
    setStatusLabel("Thinking...");

    const userMsg: ChatMessage = {
      id: nextMsgId("u"),
      role: "user",
      content: trimmed,
    };
    const assistantId = nextMsgId("a");

    const nextHistory = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    resetTextareaHeight();

    const controller = new AbortController();
    abortRef.current = controller;

    let assistantInserted = false;
    const chunks: string[] = [];

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history: nextHistory,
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

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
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
            continue;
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
        }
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
      className="mx-auto flex h-full min-h-[calc(100dvh-4.5rem)] w-full max-w-[900px] flex-col gap-2.5 overflow-hidden px-3 pb-[calc(9.25rem+env(safe-area-inset-bottom))] pt-2.5 tablet:min-h-0 tablet:pb-0 sm:gap-4 sm:px-6 sm:pt-3"
    >
      {/* Desktop/tablet header row (hidden on mobile to eliminate duplicate "Aura" heading & truncated subtitle) */}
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

      {/* Main chat canvas (only this inner scroller scrolls) */}
      <section
        aria-label="Aura conversation"
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px] border border-white/80 bg-white/75 shadow-[0_8px_32px_rgba(23,32,28,0.045)] backdrop-blur-xl sm:rounded-[28px]"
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

        <div
          ref={scrollContainerRef}
          className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-4 pt-1 md:p-6"
        >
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
                return (
                  <article
                    key={msg.id}
                    className={cn(
                      "flex flex-col gap-2",
                      isUser ? "items-end" : "items-start",
                    )}
                  >
                    {isUser ? (
                      <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-[var(--accent-primary)] px-4 py-3 text-sm leading-relaxed text-white shadow-xs sm:max-w-[78%]">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="flex w-full max-w-[94%] items-start gap-2.5 sm:max-w-[84%] sm:gap-3">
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

      {/* Pinned pill-shaped message composer (locked right above mobile bottom nav) */}
      <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex flex-col items-center gap-1 tablet:static tablet:inset-x-auto tablet:bottom-auto tablet:z-auto tablet:shrink-0 tablet:pb-4 sm:gap-1.5">
        <form
          onSubmit={handleSubmit}
          className="flex w-full items-end gap-2 rounded-[28px] border border-[var(--divider)] bg-white/95 p-1.5 pl-4 shadow-[0_8px_28px_rgba(23,32,28,0.08)] backdrop-blur-xl sm:p-2 sm:pl-5"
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
            maxLength={1500}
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

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
