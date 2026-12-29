"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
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

interface MessageAttachmentMeta {
  id: string;
  kind: "image" | "pdf" | "text";
  name: string;
  mimeType: string;
  previewUrl?: string;
}

interface PendingAttachment extends MessageAttachmentMeta {
  dataBase64?: string;
  textContent?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RagSource[];
  grounded?: boolean;
  streaming?: boolean;
  attachments?: MessageAttachmentMeta[];
  generatedImageUrl?: string;
  generatedImagePrompt?: string;
}

const MAX_ATTACHMENTS = 5;
const MAX_BINARY_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_FILE_CHARS = 24_000;
const TEXT_EXT_RE = /\.(txt|csv|md|markdown|json)$/i;
const IMAGE_INTENT_RE =
  /^(?:(?:hey|hi|aura)[,!\s]+)?(?:can\s+you\s+|could\s+you\s+|would\s+you\s+|please\s+)?(?:generate|create|make|draw|paint|design|sketch|render|illustrate)\s+(?:me\s+)?(?:an?\s+)?(?:[\w-]+\s+){0,2}(?:image|picture|photo|illustration|artwork|poster|logo|wallpaper|drawing|sketch|portrait)\b/i;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });
}

/**
 * Resizes large images down to max 1280px wide and encodes as JPEG (~0.82 quality)
 * so uploads stay fast and well within free-tier multimodal request limits.
 */
async function compressImageForUpload(
  file: File,
  maxWidth = 1280,
): Promise<{ dataBase64: string; mimeType: string; previewUrl: string }> {
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });

      const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        const raw = await readFileAsBase64(file);
        const mime = file.type || "image/png";
        return { dataBase64: raw, mimeType: mime, previewUrl: `data:${mime};base64,${raw}` };
      }

      // White matte so transparent PNGs compress cleanly to JPEG.
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      const commaIdx = dataUrl.indexOf(",");
      return {
        dataBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        mimeType: "image/jpeg",
        previewUrl: dataUrl,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    const raw = await readFileAsBase64(file);
    const mime = file.type || "image/png";
    return { dataBase64: raw, mimeType: mime, previewUrl: `data:${mime};base64,${raw}` };
  }
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read text file."));
    reader.readAsText(file);
  });
}

const CONVERSATIONS_STORAGE_KEY = "aura-ai-conversations-v1";
const LEGACY_STORAGE_KEY = "aura-ai-chat-history-v1";
const MAX_SAVED_CONVERSATIONS = 40;
const MAX_TEXTAREA_HEIGHT = 144; // ~6 lines (24px leading) before internal scrolling

interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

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

function sanitizeMessagesForStorage(list: ChatMessage[]): ChatMessage[] {
  return list.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    ...(m.sources ? { sources: m.sources } : {}),
    ...(typeof m.grounded === "boolean" ? { grounded: m.grounded } : {}),
    ...(m.attachments
      ? {
          attachments: m.attachments.map(({ id, kind, name, mimeType }) => ({
            id,
            kind,
            name,
            mimeType,
          })),
        }
      : {}),
  }));
}

function deriveConversationTitle(list: ChatMessage[]): string {
  const firstUser = list.find((m) => m.role === "user" && m.content.trim().length > 0);
  if (!firstUser) return "New conversation";
  const single = firstUser.content.replace(/\s+/g, " ").trim();
  return single.length > 48 ? `${single.slice(0, 48).trim()}…` : single;
}

function parseValidMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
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
      ...(Array.isArray(m.attachments) ? { attachments: m.attachments } : {}),
    }));
}

function loadStoredConversations(): ChatConversation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CONVERSATIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const list = parsed
          .filter(
            (c): c is ChatConversation =>
              Boolean(c) &&
              typeof c === "object" &&
              typeof (c as ChatConversation).id === "string" &&
              Array.isArray((c as ChatConversation).messages),
          )
          .map((c) => {
            const validMsgs = parseValidMessages(c.messages);
            return {
              id: c.id,
              title:
                typeof c.title === "string" && c.title.trim()
                  ? c.title
                  : deriveConversationTitle(validMsgs),
              messages: validMsgs,
              updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : Date.now(),
            };
          })
          .filter((c) => c.messages.length > 0)
          .sort((a, b) => b.updatedAt - a.updatedAt);
        return list.slice(0, MAX_SAVED_CONVERSATIONS);
      }
    }

    // Migrate legacy single-thread history cleanly if present.
    const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacyMsgs = parseValidMessages(JSON.parse(legacyRaw));
      if (legacyMsgs.length > 0) {
        return [
          {
            id: `chat-${Date.now()}`,
            title: deriveConversationTitle(legacyMsgs),
            messages: legacyMsgs,
            updatedAt: Date.now(),
          },
        ];
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return [];
}

function saveStoredConversations(conversations: ChatConversation[]): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = conversations
      .filter((c) => c.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SAVED_CONVERSATIONS)
      .map((c) => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt,
        messages: sanitizeMessagesForStorage(c.messages),
      }));
    if (trimmed.length === 0) {
      window.localStorage.removeItem(CONVERSATIONS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(trimmed));
    }
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore quota / privacy mode errors.
  }
}

function formatConversationDate(ts: number): string {
  try {
    const d = new Date(ts);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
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
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string>("Thinking...");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; prompt?: string } | null>(null);

  const hydratedRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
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

  // Restore saved conversations & open the most recent thread on mount.
  useEffect(() => {
    const hydrateTimer = window.setTimeout(() => {
      const stored = loadStoredConversations();
      if (stored.length > 0) {
        setConversations(stored);
        setActiveConversationId(stored[0]!.id);
        setMessages(stored[0]!.messages);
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

  // Upsert completed messages into the active conversation and persist to localStorage.
  useEffect(() => {
    if (!hydratedRef.current || typeof window === "undefined") return;
    if (messages.length === 0 || messages.some((m) => m.streaming)) return;

    const persistTimer = window.setTimeout(() => {
      const convId = activeConversationId ?? `chat-${Date.now()}`;
      if (!activeConversationId) {
        setActiveConversationId(convId);
      }
      const title = deriveConversationTitle(messages);
      const updatedAt = Date.now();

      setConversations((prev) => {
        const idx = prev.findIndex((c) => c.id === convId);
        const updated: ChatConversation = {
          id: convId,
          title,
          messages,
          updatedAt,
        };
        const nextList =
          idx >= 0
            ? [updated, ...prev.filter((c) => c.id !== convId)]
            : [updated, ...prev];
        saveStoredConversations(nextList);
        return nextList;
      });
    }, 0);

    return () => window.clearTimeout(persistTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  // Close attachment menu, history drawer, or preview lightbox on Escape / outside click.
  useEffect(() => {
    if (!attachMenuOpen && !previewImage && !historyOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (
        attachMenuOpen &&
        attachMenuRef.current &&
        !attachMenuRef.current.contains(e.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAttachMenuOpen(false);
        setHistoryOpen(false);
        setPreviewImage(null);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [attachMenuOpen, previewImage, historyOpen]);

  const ingestFiles = async (fileList: File[]) => {
    if (fileList.length === 0) return;
    const remaining = Math.max(0, MAX_ATTACHMENTS - pendingAttachments.length);
    if (remaining === 0) {
      show({ message: `You can attach up to ${MAX_ATTACHMENTS} files per message.`, tone: "neutral" });
      return;
    }

    const toProcess = fileList.slice(0, remaining);
    const nextItems: PendingAttachment[] = [];

    for (const file of toProcess) {
      const mime = (file.type || "").toLowerCase();
      const name = file.name || `attachment-${nextItems.length + 1}`;
      const isImage = mime.startsWith("image/");
      const isPdf = mime === "application/pdf" || /\.pdf$/i.test(name);
      const isText =
        mime.startsWith("text/") || mime === "application/json" || TEXT_EXT_RE.test(name);

      if (!isImage && !isPdf && !isText) {
        show({
          message: `"${name}" isn't supported. Attach images, PDF, TXT, CSV, MD, or JSON.`,
          tone: "error",
        });
        continue;
      }

      if (isImage && file.size > 15 * 1024 * 1024) {
        show({ message: `"${name}" exceeds the 15 MB limit.`, tone: "error" });
        continue;
      }
      if (isPdf && file.size > MAX_BINARY_BYTES) {
        show({ message: `"${name}" exceeds the 5 MB limit.`, tone: "error" });
        continue;
      }

      try {
        if (isImage) {
          const compressed = await compressImageForUpload(file, 1280);
          nextItems.push({
            id: nextMsgId("u"),
            kind: "image",
            name,
            mimeType: compressed.mimeType,
            dataBase64: compressed.dataBase64,
            previewUrl: compressed.previewUrl,
          });
        } else if (isPdf) {
          const dataBase64 = await readFileAsBase64(file);
          nextItems.push({
            id: nextMsgId("u"),
            kind: "pdf",
            name,
            mimeType: "application/pdf",
            dataBase64,
          });
        } else {
          const rawText = await readFileAsText(file);
          if (!rawText.trim()) {
            show({ message: `"${name}" is empty.`, tone: "neutral" });
            continue;
          }
          nextItems.push({
            id: nextMsgId("u"),
            kind: "text",
            name,
            mimeType: mime || "text/plain",
            textContent: rawText.slice(0, MAX_TEXT_FILE_CHARS),
          });
        }
      } catch {
        show({ message: `Could not read "${name}".`, tone: "error" });
      }
    }

    if (nextItems.length > 0) {
      setImageMode(false);
      setPendingAttachments((prev) => [...prev, ...nextItems].slice(0, MAX_ATTACHMENTS));
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    setAttachMenuOpen(false);
    if (files.length > 0) {
      void ingestFiles(files);
    }
  };

  const handleTextareaPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const pastedFiles: File[] = [];
    for (const item of items) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void ingestFiles(pastedFiles);
    }
  };

  const removePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleDownloadGeneratedImage = (imageUrl: string, prompt?: string) => {
    try {
      const slug = (prompt || "aura-image")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40);
      const link = document.createElement("a");
      link.href = imageUrl;
      const ext = imageUrl.startsWith("data:image/jpeg") ? "jpg" : "png";
      link.download = `${slug || "aura-image"}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      show({ message: "Could not download image.", tone: "error" });
    }
  };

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
    setActiveConversationId(null);
    setMessages([]);
    setInput("");
    setPendingAttachments([]);
    setImageMode(false);
    setCopiedId(null);
    setHistoryOpen(false);
    resetTextareaHeight();
    setStatusLabel("Thinking...");
    textareaRef.current?.focus();
  };

  const handleSelectConversation = (conv: ChatConversation) => {
    if (loading) handleStop();
    stopSpeech();
    setActiveConversationId(conv.id);
    setMessages(conv.messages);
    setInput("");
    setPendingAttachments([]);
    setImageMode(false);
    setHistoryOpen(false);
  };

  const handleDeleteConversation = (convId: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== convId);
      saveStoredConversations(next);
      return next;
    });
    if (activeConversationId === convId) {
      setActiveConversationId(null);
      setMessages([]);
    }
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
    attachmentsToSend: PendingAttachment[] = [],
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;

    let assistantInserted = false;
    const chunks: string[] = [];

    const payloadHistory = priorMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const payloadAttachments = attachmentsToSend.map((a) => ({
      kind: a.kind,
      name: a.name,
      mimeType: a.mimeType,
      ...(a.dataBase64 ? { dataBase64: a.dataBase64 } : {}),
      ...(a.textContent ? { textContent: a.textContent } : {}),
    }));

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: promptText,
          history: payloadHistory,
          ...(payloadAttachments.length > 0 ? { attachments: payloadAttachments } : {}),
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

  const generateImageTurn = async (promptText: string, assistantId: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setStatusLabel("Creating your image...");

    try {
      const res = await fetch("/api/aura/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ prompt: promptText }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        imageUrl?: string;
        prompt?: string;
        error?: string;
      };

      if (!res.ok || !json.imageUrl) {
        show({
          message: json.error || "Could not generate that image right now.",
          tone: "error",
        });
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant",
          content: `Here's the image for **${promptText}**:`,
          generatedImageUrl: json.imageUrl,
          generatedImagePrompt: json.prompt || promptText,
        },
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        show({ message: "Image generation cancelled.", tone: "neutral" });
        return;
      }
      show({ message: "Connection issue while generating image.", tone: "error" });
    } finally {
      abortRef.current = null;
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    const attachmentsToSend = pendingAttachments;
    if ((!trimmed && attachmentsToSend.length === 0) || inFlightRef.current || loading) return;

    stopSpeech();
    setAttachMenuOpen(false);
    inFlightRef.current = true;
    setLoading(true);

    const wantsImage =
      attachmentsToSend.length === 0 &&
      (imageMode || IMAGE_INTENT_RE.test(trimmed));

    const displayPrompt =
      trimmed || `Analyze ${attachmentsToSend.length === 1 ? attachmentsToSend[0]!.name : "attached files"}`;

    const priorMessages = messages;
    const userMsg: ChatMessage = {
      id: nextMsgId("u"),
      role: "user",
      content: displayPrompt,
      ...(attachmentsToSend.length > 0
        ? {
            attachments: attachmentsToSend.map(({ id, kind, name, mimeType, previewUrl }) => ({
              id,
              kind,
              name,
              mimeType,
              ...(previewUrl ? { previewUrl } : {}),
            })),
          }
        : {}),
    };
    const assistantId = nextMsgId("a");

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setPendingAttachments([]);
    setImageMode(false);
    resetTextareaHeight();

    if (wantsImage) {
      await generateImageTurn(displayPrompt, assistantId);
      return;
    }

    setStatusLabel(
      attachmentsToSend.some((a) => a.kind === "image" || a.kind === "pdf")
        ? "Reading your attachment..."
        : "Thinking...",
    );
    await streamAssistantTurn(displayPrompt, priorMessages, assistantId, attachmentsToSend);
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
      className="flex w-full flex-col gap-2.5 px-4 pt-3 pb-[calc(12rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-4 lg:px-8 tablet:gap-4 tablet:pb-36"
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

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--divider)] bg-white/85 px-4 text-xs font-semibold text-ink shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <circle cx="10" cy="10" r="7" />
              <path d="M10 6.5V10l2.5 1.5" />
            </svg>
            History
            {conversations.length > 0 ? (
              <span className="rounded-full bg-[var(--paper)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted">
                {conversations.length}
              </span>
            ) : null}
          </button>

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
        </div>
      </header>

      {/* Main chat canvas (normal document flow — expands downward naturally with zero scroll trap) */}
      <section
        aria-label="Aura conversation"
        className="relative flex flex-col rounded-[24px] border border-white/80 bg-white/75 shadow-[0_8px_32px_rgba(23,32,28,0.045)] backdrop-blur-xl sm:rounded-[28px]"
      >
        {/* Compact mobile-only History + "+ New chat" pills inside top-right corner of the chat area */}
        <div className="flex shrink-0 items-center justify-end gap-2 px-3 pt-3 md:hidden">
          <button
            type="button"
            aria-label="Open chat history"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--divider)] bg-white/90 px-3 text-[11px] font-semibold text-ink shadow-xs transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
              <circle cx="10" cy="10" r="7" />
              <path d="M10 6.5V10l2.5 1.5" />
            </svg>
            History
          </button>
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
                      <div className="flex max-w-[88%] flex-col items-end gap-2 sm:max-w-[78%]">
                        {msg.attachments && msg.attachments.length > 0 ? (
                          <div className="flex flex-wrap justify-end gap-2">
                            {msg.attachments.map((att) =>
                              att.kind === "image" && att.previewUrl ? (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({ url: att.previewUrl!, prompt: att.name })
                                  }
                                  className="overflow-hidden rounded-2xl border border-[var(--divider)] bg-white shadow-xs cursor-zoom-in"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={att.previewUrl}
                                    alt={att.name}
                                    className="max-h-40 max-w-[200px] object-cover"
                                  />
                                </button>
                              ) : (
                                <span
                                  key={att.id}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--divider)] bg-white px-3 py-1 text-[11px] font-medium text-ink shadow-xs"
                                >
                                  <span aria-hidden="true">{att.kind === "pdf" ? "📄" : "📎"}</span>
                                  <span className="max-w-[180px] truncate">{att.name}</span>
                                </span>
                              ),
                            )}
                          </div>
                        ) : null}
                        <div className="whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-[var(--accent-primary)] px-4 py-3 text-sm leading-relaxed text-white shadow-xs">
                          {msg.content}
                        </div>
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
                            {msg.generatedImageUrl ? (
                              <div className="flex flex-col items-start gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({
                                      url: msg.generatedImageUrl!,
                                      prompt: msg.generatedImagePrompt,
                                    })
                                  }
                                  className="group relative overflow-hidden rounded-2xl border border-[var(--divider)]/80 bg-[var(--paper)] shadow-sm cursor-zoom-in"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={msg.generatedImageUrl}
                                    alt={msg.generatedImagePrompt || "Generated image"}
                                    className="max-h-[420px] w-full max-w-[460px] object-contain transition group-hover:scale-[1.01]"
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDownloadGeneratedImage(
                                      msg.generatedImageUrl!,
                                      msg.generatedImagePrompt,
                                    )
                                  }
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--divider)] bg-[var(--paper)] px-3.5 text-xs font-semibold text-ink transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
                                >
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                    <path d="M10 3.5v9.5" />
                                    <path d="M6 9.5l4 4 4-4" />
                                    <path d="M4 16.5h12" />
                                  </svg>
                                  Download
                                </button>
                              </div>
                            ) : null}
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
      <footer className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/80 to-transparent px-4 pt-6 pb-[calc(82px+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 tablet:left-[92px] tablet:z-30 tablet:pt-6 tablet:pb-4 laptop:left-[268px]">
        <div className="flex w-full flex-col items-center gap-1.5">
          {/* Removable pending attachment thumbnails & file pills */}
          {pendingAttachments.length > 0 || imageMode ? (
            <div className="pointer-events-auto flex w-full flex-wrap items-center gap-2 px-1">
              {imageMode ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-700">
                  <span>Generate image mode</span>
                  <button
                    type="button"
                    aria-label="Turn off image generation mode"
                    onClick={() => setImageMode(false)}
                    className="ml-0.5 rounded-full px-1 hover:bg-indigo-100 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ) : null}

              {pendingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="relative flex items-center gap-2 rounded-2xl border border-[var(--divider)] bg-white p-1.5 pr-2.5 shadow-xs"
                >
                  {att.kind === "image" && att.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="h-9 w-9 rounded-xl object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--paper)] text-xs">
                      {att.kind === "pdf" ? "PDF" : "TXT"}
                    </span>
                  )}
                  <span className="max-w-[140px] truncate text-[11px] font-medium text-ink">
                    {att.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() => removePendingAttachment(att.id)}
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-divider/60 text-[11px] font-bold text-ink hover:bg-danger-bg hover:text-danger cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <form
            onSubmit={handleSubmit}
            className="pointer-events-auto relative flex w-full items-end gap-2 rounded-[28px] border border-[var(--divider)] bg-white/95 p-1.5 pl-2 shadow-[0_8px_28px_rgba(23,32,28,0.08)] backdrop-blur-xl sm:p-2 sm:pl-2.5"
          >
            {/* Hidden file input (no capture attribute so Android opens library + file picker) */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.csv,.md,.json"
              multiple
              className="sr-only"
              onChange={handleFileInputChange}
            />

            {/* "+" Attach / Generate Image popover trigger */}
            <div ref={attachMenuRef} className="relative mb-0.5 shrink-0 self-end">
              <button
                type="button"
                disabled={loading}
                aria-label="Add attachment or generate image"
                aria-expanded={attachMenuOpen}
                onClick={() => setAttachMenuOpen((o) => !o)}
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-full border transition cursor-pointer disabled:opacity-45",
                  attachMenuOpen || imageMode
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]"
                    : "border-[var(--divider)]/80 bg-[var(--paper)]/75 text-ink/80 hover:bg-[var(--paper)] hover:text-ink",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                  <path d="M10 4.5v11M4.5 10h11" />
                </svg>
              </button>

              {attachMenuOpen ? (
                <div className="absolute bottom-12 left-0 z-40 flex min-w-[200px] flex-col gap-1 rounded-2xl border border-[var(--divider)] bg-white/98 p-1.5 shadow-xl backdrop-blur-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAttachMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-ink transition hover:bg-[var(--paper)] cursor-pointer"
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-muted">
                      <path d="M13.5 5.5l-6.2 6.2a2.2 2.2 0 1 0 3.1 3.1l6.4-6.4a3.6 3.6 0 1 0-5.1-5.1L5.2 9.8a5 5 0 0 0 7.1 7.1l4.6-4.6" />
                    </svg>
                    <span>Attach file or photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachMenuOpen(false);
                      setImageMode((v) => !v);
                      textareaRef.current?.focus();
                    }}
                    className={cn(
                      "flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium transition hover:bg-[var(--paper)] cursor-pointer",
                      imageMode ? "text-[var(--accent-primary)] font-semibold" : "text-ink",
                    )}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-muted">
                      <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
                      <circle cx="7" cy="8" r="1.4" />
                      <path d="M17.5 13l-3.8-3.8L6.5 16.5" />
                    </svg>
                    <span>{imageMode ? "Generating image ✓" : "Generate image"}</span>
                  </button>
                </div>
              ) : null}
            </div>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              disabled={loading}
              onChange={handleTextareaChange}
              onPaste={handleTextareaPaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder={
                imageMode
                  ? "Describe the image you want Aura to create..."
                  : "Ask Aura anything..."
              }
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
                disabled={(!input.trim() && pendingAttachments.length === 0) || loading}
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

      {/* Full-screen image preview lightbox */}
      {previewImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90dvh] max-w-[92vw] flex-col items-center gap-3"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewImage.url}
              alt={previewImage.prompt || "Image preview"}
              className="max-h-[78dvh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleDownloadGeneratedImage(previewImage.url, previewImage.prompt)
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-slate-900 shadow-md hover:bg-white/90 cursor-pointer"
              >
                Download
              </button>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="inline-flex min-h-[38px] items-center rounded-full border border-white/30 bg-white/15 px-4 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/25 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Slide-over Chat History Drawer */}
      {historyOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chat history"
          onClick={() => setHistoryOpen(false)}
          className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-xs"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[340px] flex-col border-l border-[var(--divider)] bg-white/98 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--divider)]/70 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3.5">
              <div>
                <h2 className="font-heading text-lg font-medium text-ink">
                  Chat History
                </h2>
                <p className="text-[11px] text-muted">
                  Saved on this device · {conversations.length}{" "}
                  {conversations.length === 1 ? "thread" : "threads"}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close chat history"
                onClick={() => setHistoryOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-[var(--paper)] hover:text-ink cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </div>

            <div className="p-3">
              <button
                type="button"
                onClick={handleNewChat}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-3.5 w-3.5">
                  <path d="M10 4.5v11M4.5 10h11" />
                </svg>
                New Chat
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
              {conversations.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[var(--divider)] bg-[var(--paper)]/55 px-4 py-8 text-center text-xs text-muted">
                  Your past chats will appear here automatically after you send a message.
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {conversations.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    return (
                      <li
                        key={conv.id}
                        className={cn(
                          "group flex items-center gap-2 rounded-2xl border px-3 py-2.5 transition",
                          isActive
                            ? "border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/8"
                            : "border-transparent hover:border-[var(--divider)] hover:bg-[var(--paper)]/70",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectConversation(conv)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className="truncate text-xs font-semibold text-ink">
                            {conv.title}
                          </p>
                          <p className="mt-0.5 text-[10px] text-muted">
                            {conv.messages.length} msgs · {formatConversationDate(conv.updatedAt)}
                          </p>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete conversation ${conv.title}`}
                          onClick={() => handleDeleteConversation(conv.id)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-danger-bg hover:text-danger cursor-pointer"
                        >
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                            <path d="M3 6h18" />
                            <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          </svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        </div>
      ) : null}

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
