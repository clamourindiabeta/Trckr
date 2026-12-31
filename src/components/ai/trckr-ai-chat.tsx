"use client";

import { Capacitor } from "@capacitor/core";
import dynamic from "next/dynamic";
import NextImage from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { ArtifactCard } from "@/components/ai/artifact-card";
import { useAuraLive } from "@/components/ai/aura-live-provider";
import { CodeBlock } from "@/components/ai/code-block";
import { formatConversationTranscript } from "@/components/ai/share-chat-modal";

const ArtifactPreviewPanel = dynamic(
  () =>
    import("@/components/ai/artifact-preview-panel").then(
      (m) => m.ArtifactPreviewPanel,
    ),
  { ssr: false },
);

const ShareChatModal = dynamic(
  () =>
    import("@/components/ai/share-chat-modal").then(
      (m) => m.ShareChatModal,
    ),
  { ssr: false },
);
import { ToastViewport } from "@/components/ui/toast";
import { useBuddyName } from "@/hooks/use-buddy-name";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { useToast } from "@/hooks/use-toast";
import { resolveApiUrl } from "@/lib/api-url";
import {
  executeDeviceAction,
  isNativeAndroidDeviceControlAvailable,
  matchDeviceControlCommand,
} from "@/lib/native-device-control";
import { getSharedAudioContext } from "@/lib/voice-audio-cache";
import { playVoiceTextWithFallback, readVoiceSettingsLocal } from "@/lib/voice-settings";
import type { ExecutedActionChip } from "@/lib/ai/agent-tools";
import {
  buildProtocolPdfArtifact,
  buildProtocolPptArtifact,
  extractArtifactsFromMessage,
  stripFencedCodeBlocks,
  type ChatArtifact,
} from "@/lib/ai/artifacts";
import {
  getUserLocalDateString,
  type ProtocolPdfDocOk,
} from "@/lib/ai/pdf-protocol";
import type { ProtocolPptDeckOk } from "@/lib/ai/ppt-protocol";
import {
  CHAT_LANG_STORAGE_KEY,
  CHAT_LANGUAGE_OPTIONS,
  CHAT_THEME_EVENT,
  CHAT_THEME_STORAGE_KEY,
  getChatUiStrings,
  getSpeechLocaleForLanguage,
  normalizeChatLanguage,
  normalizeChatTheme,
  type AuraChatLanguage,
  type AuraChatTheme,
} from "@/lib/ai/chat-i18n";
import {
  downloadGeneratedFile,
  parseGeneratedFiles,
} from "@/lib/file-exporter";
import type { RagSource } from "@/lib/ai/rag";
import {
  executeClientAction,
  normalizeExternalUrl,
  openExternalUrl,
  parseInstantClientAction,
} from "@/lib/aura-actions";
import { cn } from "@/lib/utils/cn";

export interface TrckrAiChatProps {
  displayName: string | null;
}

interface MessageAttachmentMeta {
  id: string;
  kind: "image" | "pdf" | "text";
  name: string;
  mimeType: string;
  sizeBytes?: number;
  previewUrl?: string;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

const FILE_EXPORT_INTENT_RE =
  /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:export|save|download|convert|turn)\s+(?:this|that|it|the\s+last\s+(?:reply|message|answer|response))\s+(?:as|into|to)\s+(?:a\s+|an\s+)?(pdf|docx|word|txt|md|markdown|csv|sql|json|html|py|js|ts|xml)\b/i;

// Routes explicit PDF export requests through the dedicated server-side PDF Generation Protocol.
const PDF_EXPORT_INTENT_RE =
  /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:(?:export|save|download|convert|turn|format|compile|prepare|generate|create|make)\b.{0,80}\b(?:as|into|to)\s+(?:a\s+|an\s+)?pdf\b|(?:generate|create|make|export|prepare|build)\s+(?:a\s+|an\s+|me\s+a\s+|my\s+)?pdf\b|pdf\s+export\b)/i;

// Routes explicit PPT/PowerPoint export requests through the dedicated server-side PPT Generation Protocol.
const PPT_EXPORT_INTENT_RE =
  /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:(?:export|save|download|convert|turn|format|compile|prepare|generate|create|make)\b.{0,80}\b(?:as|into|to)\s+(?:a\s+|an\s+)?(?:ppt|pptx|powerpoint|presentation|slide\s*deck|slides)\b|(?:generate|create|make|export|prepare|build)\s+(?:a\s+|an\s+|me\s+a\s+|my\s+)?(?:ppt|pptx|powerpoint|presentation|slide\s*deck|slides)\b|ppt\s+export\b)/i;

interface PendingAttachment extends MessageAttachmentMeta {
  dataBase64?: string;
  textContent?: string;
}

type AuraAgentId = "auto" | "aurora-1" | "ash-flash" | "omega" | "black";
const AGENT_STORAGE_KEY = "aura-chat-agent-v1";
const AURA_AGENT_OPTIONS: ReadonlyArray<{
  id: AuraAgentId;
  label: string;
  hint: string;
}> = [
  { id: "auto", label: "Auto", hint: "Adapts to your needs" },
  { id: "aurora-1", label: "Aurora 1", hint: "Default balanced assistant" },
  { id: "ash-flash", label: "Ash Flash", hint: "Quick lightweight replies" },
  { id: "omega", label: "Omega", hint: "Deep reasoning, images & PDFs" },
  { id: "black", label: "Black", hint: "Fast replies & backup chat" },
];

function AuraAgentIcon({
  agentId,
  dark = false,
  compact = false,
}: {
  agentId: AuraAgentId;
  dark?: boolean;
  compact?: boolean;
}) {
  const gradId = useId();
  const size = compact ? "h-4 w-4" : "h-5 w-5";

  if (agentId === "auto") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cn(size, "shrink-0")}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="55%" stopColor="#818CF8" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>
        <path
          d="M10 2l2.1 5.4L17.5 9.5l-5.4 2.1L10 17l-2.1-5.4L2.5 9.5l5.4-2.1L10 2Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  if (agentId === "aurora-1") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center",
          compact ? "h-4 w-4" : "h-6 w-6",
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icon.png"
          alt=""
          className={cn("object-contain", compact ? "h-4 w-4" : "h-[22px] w-[22px]")}
        />
        <svg
          viewBox="0 0 12 12"
          fill="none"
          className={cn(
            "pointer-events-none absolute",
            compact ? "-right-0.5 -top-0.5 h-2 w-2" : "-right-0.5 -top-0.5 h-2.5 w-2.5",
          )}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="55%" stopColor="#818CF8" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
          </defs>
          <path
            d="M6 0.5L7.35 4.65L11.5 6L7.35 7.35L6 11.5L4.65 7.35L0.5 6L4.65 4.65L6 0.5Z"
            fill={`url(#${gradId})`}
          />
        </svg>
      </span>
    );
  }

  if (agentId === "ash-flash") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={cn(size, "shrink-0")}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="50%" stopColor="#818CF8" />
            <stop offset="100%" stopColor="#C084FC" />
          </linearGradient>
        </defs>
        <path
          d="M13.2 2.2L4.8 13.1h6.1l-1.1 8.7 9.4-11.2h-6.1l.1-8.4z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  if (agentId === "omega") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        stroke={dark ? "#A78BFA" : "#6D28D9"}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn(size, "shrink-0")}
      >
        <path d="M4.5 15.5h3.2c-.8-1.1-1.7-2.6-1.7-4.8a4 4 0 0 1 8 0c0 2.2-.9 3.7-1.7 4.8h3.2" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill={dark ? "#E5E7EB" : "#18181B"}
      className={cn(size, "shrink-0")}
    >
      <path d="M11.3 2L4 11h5.1l-.4 7L16 9h-5.1l.4-7Z" />
    </svg>
  );
}

type AuraImageModelId = "aurora-1" | "ash-flash";

const VIDEO_INTENT_RE =
  /\b(?:(?:generat(?:e|ed|ing)|creat(?:e|ed|ing)|mak(?:e|ing)|produc(?:e|ed)|render(?:ed|ing)?)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:[\w-]+\s+){0,4}(?:video|timelapse|instagram\s+reel|youtube\s+short)|(?:video|timelapse)\s+of\s+\S+)\b/i;

function isVideoIntent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return VIDEO_INTENT_RE.test(trimmed);
}

interface CompareImageResult {
  engine: "cloudflare" | "pollinations";
  label: string;
  ok: boolean;
  imageUrl?: string;
  mimeType?: string;
  durationMs: number;
  error?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RagSource[];
  actions?: ExecutedActionChip[];
  grounded?: boolean;
  streaming?: boolean;
  attachments?: MessageAttachmentMeta[];
  imageUrl?: string;
  generatedImageUrl?: string;
  generatedImagePrompt?: string;
  imageEngine?: "cloudflare" | "pollinations";
  imageDurationMs?: number;
  compareResults?: CompareImageResult[];
  generatingImage?: boolean;
  imageError?: string;
  videoUrl?: string;
  videoPrompt?: string;
  generatingVideo?: boolean;
  videoComingSoon?: boolean;
  videoError?: string;
  protocolDoc?: ProtocolPdfDocOk;
  protocolDate?: string;
  protocolFilename?: string;
  pptDeck?: ProtocolPptDeckOk;
  pptDate?: string;
  pptFilename?: string;
  stopped?: boolean;
  feedback?: "up" | "down" | null;
}

const MAX_ATTACHMENTS = 5;
const MAX_BINARY_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_FILE_CHARS = 24_000;
const TEXT_EXT_RE = /\.(txt|csv|md|markdown|json)$/i;
const IMAGE_INTENT_RE =
  /\b(?:(?:generat(?:e|ed|ing)|creat(?:e|ed|ing)|mak(?:e|ing)|produc(?:e|ed)|render(?:ed|ing)?|design(?:ed|ing)?|paint(?:ed|ing)?|illustrat(?:e|ed|ing)|draw(?:ing)?|sketch(?:ed|ing)?|recolor(?:ed|ing)?|transform(?:ed|ing)?|edit(?:ed|ing)?)\s+(?:me\s+)?(?:an?\s+|the\s+|this\s+|some\s+)?(?:[\w-]+\s+){0,5}(?:image|picture|pic|photo|photograph|illustration|artwork|art|poster|logo|wallpaper|drawing|sketch|portrait|banner|scene|version)|(?:the\s+image\s+(?:must|should|needs?\s+to)\s+show|image\s+must\s+show|(?:image|picture|pic|photo|photograph|illustration|drawing|portrait|wallpaper|artwork|sketch)\s+of\s+\S+|show\s+me\s+(?:an?\s+|the\s+)?(?:image|picture|pic|photo|illustration|drawing)))\b/i;
const IMAGE_EDIT_CUE_RE =
  /\b(?:recolor|transform|edit|change\s+(?:the\s+)?(?:color|colour|background|style|outfit|hair|eyes|theme|lighting)|replace\s+(?:the\s+)?|swap\s+(?:the\s+)?|remove\s+(?:the\s+)?background|make\s+(?:it|this|him|her|them)\s+|turn\s+(?:it|this|him|her|them)\s+into|in\s+(?:an?\s+)?(?:orange|red|blue|green|purple|pink|gold|golden|silver|black|white|yellow|teal|cyan|neon|pastel|dark|light|anime|cartoon|pixel|realistic|3d|vintage|cyberpunk|watercolor)\b|(?:orange|red|blue|green|purple|pink|gold|golden|black|white|yellow|teal|cyan)\s+(?:color|colour|version|theme))\b/i;
const DRAW_START_RE =
  /^(?:(?:hey|hi|aura)[,!\s]+)?(?:can\s+you\s+|could\s+you\s+|would\s+you\s+|please\s+)?(?:draw|sketch|paint|recolor|transform)\s+(?!up\b|out\b)(?:me\s+)?\S+/i;
const NON_IMAGE_VERB_RE =
  /\b(?:delete|remove|find|search|where\s+is|analyze|explain|read|describe|ocr|scan|summarize|what\s+is|who\s+is)\b.*\b(?:image|picture|photo)\b/i;

function isImageIntent(text: string, hasAttachedImage = false): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (hasAttachedImage && IMAGE_EDIT_CUE_RE.test(trimmed)) {
    return true;
  }
  if (
    NON_IMAGE_VERB_RE.test(trimmed) &&
    !/\b(?:generat(?:e|ed|ing)|create|make|draw|paint|recolor|transform|edit|the\s+image\s+must\s+show)\b/i.test(
      trimmed,
    )
  ) {
    return false;
  }
  return IMAGE_INTENT_RE.test(trimmed) || DRAW_START_RE.test(trimmed);
}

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
const MAX_TEXTAREA_HEIGHT = 160; // Auto-grows up to ~160px before internal scrolling

interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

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

/** Safe inline markdown renderer (links, bare URLs, bold **text**, italic *text*, inline `code`, zero HTML injection). */
function renderInlineMarkdown(
  line: string,
  keyPrefix: string,
  dark = false,
): ReactNode[] {
  const tokenRe =
    /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*(?!\s)[^*]+(?<!\s)\*|https?:\/\/[^\s<>)"]+)/g;
  const tokens = line.split(tokenRe);
  const linkClass = dark
    ? "font-medium text-sky-400 no-underline underline-offset-2 transition hover:text-sky-300 hover:underline cursor-pointer"
    : "font-medium text-[var(--accent-primary)] no-underline underline-offset-2 transition hover:underline cursor-pointer";

  const renderExternalLink = (href: string, label: string, key: string) => (
    <a
      key={key}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (Capacitor.isNativePlatform()) {
          e.preventDefault();
          void openExternalUrl(href);
        }
      }}
      className={linkClass}
    >
      {label}
    </a>
  );

  return tokens.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (!part) return null;

    // Markdown link: [label](https://...)
    const mdLinkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (mdLinkMatch) {
      const safeHref = normalizeExternalUrl(mdLinkMatch[2]!);
      if (safeHref) {
        return renderExternalLink(safeHref, mdLinkMatch[1]!, key);
      }
    }

    // Bare URL: https://...
    if (/^https?:\/\/[^\s<>)"]+$/i.test(part)) {
      let rawUrl = part;
      let trailing = "";
      while (/[.,;:!?'"\]]$/.test(rawUrl)) {
        trailing = rawUrl.slice(-1) + trailing;
        rawUrl = rawUrl.slice(0, -1);
      }
      const safeHref = normalizeExternalUrl(rawUrl);
      if (safeHref) {
        return (
          <span key={key}>
            {renderExternalLink(safeHref, rawUrl, `${key}-a`)}
            {trailing}
          </span>
        );
      }
    }

    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong
          key={key}
          className={cn("font-semibold", dark ? "text-white" : "text-ink")}
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={key}
          className={cn(
            "rounded px-1.5 py-0.5 font-mono text-[0.88em]",
            dark ? "bg-white/10 text-neutral-100" : "bg-black/[0.06] text-ink",
          )}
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

function SafeMarkdown({
  text,
  streaming = false,
  dark = false,
}: {
  text: string;
  streaming?: boolean;
  dark?: boolean;
}) {
  const cleaned = stripInlineSourceTags(text).replace(/\r\n/g, "\n");
  const lines = cleaned.split("\n");
  const blocks: ReactNode[] = [];
  let bulletItems: string[] = [];
  let orderedItems: string[] = [];
  let tableRows: string[][] = [];
  let inCodeBlock = false;
  let codeLang = "";
  let codeLines: string[] = [];

  const flushBullets = (keySuffix: number) => {
    if (bulletItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keySuffix}`} className="my-1 flex list-disc flex-col gap-1.5 pl-5">
        {bulletItems.map((item, idx) => (
          <li key={idx} className="leading-[1.65]">
            {renderInlineMarkdown(item, `li-${keySuffix}-${idx}`, dark)}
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
          <li key={idx} className="leading-[1.65]">
            {renderInlineMarkdown(item, `oli-${keySuffix}-${idx}`, dark)}
          </li>
        ))}
      </ol>,
    );
    orderedItems = [];
  };

  const flushTable = (keySuffix: number) => {
    if (tableRows.length === 0) return;
    const [headerRow, ...bodyRows] = tableRows;
    const filteredBody = bodyRows.filter(
      (row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell.trim())),
    );
    blocks.push(
      <div
        key={`tbl-${keySuffix}`}
        className={cn(
          "my-2.5 w-full overflow-x-auto rounded-xl border",
          dark ? "border-neutral-700/80" : "border-[var(--divider)]",
        )}
      >
        <table className="w-full border-collapse text-left text-xs sm:text-[13px]">
          {headerRow ? (
            <thead
              className={cn(
                "border-b font-semibold",
                dark
                  ? "border-neutral-700 bg-neutral-800/80 text-neutral-100"
                  : "border-[var(--divider)] bg-[var(--paper)]/75 text-ink",
              )}
            >
              <tr>
                {headerRow.map((cell, ci) => (
                  <th key={ci} className="px-3.5 py-2 whitespace-nowrap">
                    {renderInlineMarkdown(cell.trim(), `th-${keySuffix}-${ci}`, dark)}
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {filteredBody.map((row, ri) => (
              <tr
                key={ri}
                className={cn(
                  "border-b last:border-b-0",
                  dark ? "border-neutral-800" : "border-[var(--divider)]/60",
                )}
              >
                {row.map((cell, ci) => (
                  <td key={ci} className="px-3.5 py-2 align-top">
                    {renderInlineMarkdown(cell.trim(), `td-${keySuffix}-${ri}-${ci}`, dark)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
    tableRows = [];
  };

  const flushCode = (keySuffix: number, unclosed = false) => {
    blocks.push(
      <CodeBlock
        key={`code-${keySuffix}`}
        code={codeLines.join("\n")}
        language={codeLang}
        streaming={unclosed && streaming}
        dark={dark}
      />,
    );
    codeLang = "";
    codeLines = [];
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      if (inCodeBlock) {
        flushCode(idx, false);
        inCodeBlock = false;
      } else {
        flushBullets(idx);
        flushOrdered(idx);
        flushTable(idx);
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

    // GFM Markdown table row detection
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 2) {
      flushBullets(idx);
      flushOrdered(idx);
      const cells = trimmed.slice(1, -1).split("|");
      tableRows.push(cells);
      return;
    }
    flushTable(idx);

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
            "font-semibold tracking-tight text-ink",
            level === 1
              ? "mt-3 text-base leading-snug"
              : level === 2
                ? "mt-2.5 text-[15px] leading-snug"
                : "mt-2 text-sm leading-snug",
          )}
        >
          {renderInlineMarkdown(headingText, `h-${idx}`, dark)}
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
      blocks.push(<hr key={`hr-${idx}`} className="my-2.5 border-[var(--divider)]/70" />);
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
          className="my-1.5 border-l-2 border-[var(--accent-primary)]/50 pl-3.5 text-muted leading-relaxed italic"
        >
          {renderInlineMarkdown(trimmed.slice(2), `bq-${idx}`, dark)}
        </blockquote>,
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="leading-[1.65]">
        {renderInlineMarkdown(rawLine, `p-${idx}`, dark)}
      </p>,
    );
  });

  if (inCodeBlock) flushCode(lines.length, true);
  flushBullets(lines.length);
  flushOrdered(lines.length);
  flushTable(lines.length);

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 break-words text-[14.5px]",
        dark ? "text-neutral-100" : "text-ink",
      )}
    >
      {blocks}
    </div>
  );
}

const MAX_SAVED_GENERATED_IMAGES = 6;

function sanitizeMessagesForStorage(
  list: ChatMessage[],
  includeImages = true,
  imageBudget?: { remaining: number },
): ChatMessage[] {
  // Walk backwards so the newest generated images keep their data URLs first.
  const out = new Array<ChatMessage>(list.length);
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const m = list[i]!;
    const rawImg = m.imageUrl || m.generatedImageUrl;
    const canKeepImg =
      includeImages &&
      Boolean(rawImg) &&
      (!imageBudget || imageBudget.remaining > 0);
    if (canKeepImg && imageBudget) {
      imageBudget.remaining -= 1;
    }
    out[i] = {
      id: m.id,
      role: m.role,
      content: m.content,
      ...(m.sources ? { sources: m.sources } : {}),
      ...(typeof m.grounded === "boolean" ? { grounded: m.grounded } : {}),
      ...(canKeepImg && rawImg
        ? { imageUrl: rawImg, generatedImageUrl: rawImg }
        : {}),
      ...(m.generatedImagePrompt ? { generatedImagePrompt: m.generatedImagePrompt } : {}),
      ...(m.imageError ? { imageError: m.imageError } : {}),
      ...(m.videoComingSoon ? { videoComingSoon: true } : {}),
      ...(m.protocolDoc ? { protocolDoc: m.protocolDoc } : {}),
      ...(m.protocolDate ? { protocolDate: m.protocolDate } : {}),
      ...(m.protocolFilename ? { protocolFilename: m.protocolFilename } : {}),
      ...(m.pptDeck ? { pptDeck: m.pptDeck } : {}),
      ...(m.pptDate ? { pptDate: m.pptDate } : {}),
      ...(m.pptFilename ? { pptFilename: m.pptFilename } : {}),
      ...(m.stopped ? { stopped: true } : {}),
      ...(m.feedback === "up" || m.feedback === "down" ? { feedback: m.feedback } : {}),
      ...(m.attachments
        ? {
          attachments: m.attachments.map(({ id, kind, name, mimeType, sizeBytes }) => ({
            id,
            kind,
            name,
            mimeType,
            ...(typeof sizeBytes === "number" ? { sizeBytes } : {}),
          })),
        }
        : {}),
    };
  }
  return out;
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
    .map((m) => {
      const imgUrl =
        typeof m.imageUrl === "string" && m.imageUrl
          ? m.imageUrl
          : typeof m.generatedImageUrl === "string" && m.generatedImageUrl
            ? m.generatedImageUrl
            : undefined;
      return {
        id: m.id,
        role: m.role,
        content: m.content,
        ...(Array.isArray(m.sources) ? { sources: m.sources } : {}),
        ...(typeof m.grounded === "boolean" ? { grounded: m.grounded } : {}),
        ...(Array.isArray(m.attachments) ? { attachments: m.attachments } : {}),
        ...(imgUrl ? { imageUrl: imgUrl, generatedImageUrl: imgUrl } : {}),
        ...(typeof m.generatedImagePrompt === "string"
          ? { generatedImagePrompt: m.generatedImagePrompt }
          : {}),
        ...(typeof m.imageError === "string" ? { imageError: m.imageError } : {}),
        ...(m.videoComingSoon === true ? { videoComingSoon: true } : {}),
        ...(m.protocolDoc &&
        typeof m.protocolDoc === "object" &&
        m.protocolDoc.status === "ok" &&
        typeof m.protocolDoc.title === "string" &&
        Array.isArray(m.protocolDoc.blocks)
          ? {
              protocolDoc: m.protocolDoc,
              ...(typeof m.protocolDate === "string"
                ? { protocolDate: m.protocolDate }
                : {}),
              ...(typeof m.protocolFilename === "string"
                ? { protocolFilename: m.protocolFilename }
                : {}),
            }
          : {}),
        ...(m.pptDeck &&
        typeof m.pptDeck === "object" &&
        m.pptDeck.status === "ok" &&
        typeof m.pptDeck.deck_title === "string" &&
        Array.isArray(m.pptDeck.slides)
          ? {
              pptDeck: m.pptDeck,
              ...(typeof m.pptDate === "string" ? { pptDate: m.pptDate } : {}),
              ...(typeof m.pptFilename === "string"
                ? { pptFilename: m.pptFilename }
                : {}),
            }
          : {}),
        ...(m.stopped === true ? { stopped: true } : {}),
        ...(m.feedback === "up" || m.feedback === "down" ? { feedback: m.feedback } : {}),
      };
    });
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
  const sorted = conversations
    .filter((c) => c.messages.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SAVED_CONVERSATIONS);

  const serialize = (includeImages: boolean) => {
    const budget = { remaining: MAX_SAVED_GENERATED_IMAGES };
    return sorted.map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      messages: sanitizeMessagesForStorage(c.messages, includeImages, budget),
    }));
  };

  try {
    if (sorted.length === 0) {
      window.localStorage.removeItem(CONVERSATIONS_STORAGE_KEY);
    } else {
      try {
        window.localStorage.setItem(
          CONVERSATIONS_STORAGE_KEY,
          JSON.stringify(serialize(true)),
        );
      } catch {
        // Quota exceeded with base64 images — retry without image blobs so text history always saves.
        window.localStorage.setItem(
          CONVERSATIONS_STORAGE_KEY,
          JSON.stringify(serialize(false)),
        );
      }
    }
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore privacy mode / storage errors.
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

const IMAGE_GEN_STATUS_STEPS = [
  "Creating your image...",
  "Adding details...",
  "Almost ready...",
] as const;

function FourPointSparkleIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
    >
      <path d="M12 2.25c.4 4.85 4.9 9.35 9.75 9.75-4.85.4-9.35 4.9-9.75 9.75-.4-4.85-4.9-9.35-9.75-9.75 4.85-.4 9.35-4.9 9.75-9.75Z" />
      <path
        d="M19.2 3.2c.18 1.55 1.35 2.72 2.9 2.9-1.55.18-2.72 1.35-2.9 2.9-.18-1.55-1.35-2.72-2.9-2.9 1.55-.18 2.72-1.35 2.9-2.9Z"
        opacity="0.72"
      />
    </svg>
  );
}

function ImageGenerationCard() {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStepIndex((prev) => (prev + 1) % IMAGE_GEN_STATUS_STEPS.length);
    }, 2200);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative aspect-square w-full max-w-sm overflow-hidden rounded-2xl border border-black/5 shadow-sm"
    >
      {/* Flowing aurora / Gemini-style mesh gradient */}
      <div className="aura-image-loader-mesh absolute -inset-4" aria-hidden="true" />
      {/* Sweeping shimmer highlight wave */}
      <div
        className="aura-image-loader-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/2"
        aria-hidden="true"
      />
      {/* Centered pulsing 4-point sparkle + cycling status text */}
      <div className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/70 bg-white/55 shadow-[0_6px_24px_rgba(99,102,241,0.18)] backdrop-blur-md">
          <FourPointSparkleIcon className="aura-sparkle-pulse h-6 w-6 text-indigo-600" />
        </div>
        <p className="rounded-full border border-white/60 bg-white/50 px-3.5 py-1 text-xs font-medium tracking-tight text-slate-800 shadow-xs backdrop-blur-md transition-opacity duration-300">
          {IMAGE_GEN_STATUS_STEPS[stepIndex]}
        </p>
      </div>
    </div>
  );
}

function RevealedGeneratedImage({
  src,
  alt,
  onClick,
  onError,
}: {
  src: string;
  alt: string;
  onClick: () => void;
  onError: () => void;
}) {
  const [revealed, setRevealed] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative block w-full max-w-sm overflow-hidden rounded-2xl border border-black/5 bg-[var(--paper)] shadow-sm cursor-zoom-in sm:max-w-[460px]"
    >
      {/* Soft aurora backdrop underneath during the blur-to-sharp crossfade */}
      <div
        aria-hidden="true"
        className={cn(
          "aura-image-loader-mesh pointer-events-none absolute inset-0 transition-opacity duration-700 ease-out",
          revealed ? "opacity-0" : "opacity-100",
        )}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        onLoad={() => {
          window.requestAnimationFrame(() => setRevealed(true));
        }}
        onError={onError}
        className={cn(
          "relative z-10 block max-h-[420px] w-full object-contain transition-[opacity,filter,transform] duration-[600ms] ease-out",
          revealed
            ? "scale-100 opacity-100 blur-0 group-hover:scale-[1.015]"
            : "scale-105 opacity-0 blur-xl",
        )}
      />
    </button>
  );
}

const subscribeMobileMq = (cb: () => void) => {
  const mq = window.matchMedia("(max-width: 767px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const getMobileMqSnapshot = () => window.matchMedia("(max-width: 767px)").matches;
const getMobileMqServerSnapshot = () => false;

export function TrckrAiChat(props: TrckrAiChatProps) {
  void props.displayName;
  const router = useRouter();
  const { buddyName } = useBuddyName();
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
  const [writeMode, setWriteMode] = useState(false);
  const [pdfMode, setPdfMode] = useState(false);
  const [codeMode, setCodeMode] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [isIncognito, setIsIncognito] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<AuraAgentId>("auto");
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [openArtifactIds, setOpenArtifactIds] = useState<string[]>([]);
  const [panelWidthPx, setPanelWidthPx] = useState<number>(() => {
    if (typeof window === "undefined") return 620;
    const maxW = Math.floor(window.innerWidth * 0.75);
    const minW = Math.min(520, maxW);
    try {
      const saved = Number(window.localStorage.getItem("aura-preview-drawer-width-v2"));
      if (Number.isFinite(saved) && saved >= minW) {
        return Math.min(saved, maxW);
      }
    } catch {
      // Ignore storage errors.
    }
    return Math.min(maxW, Math.max(minW, Math.round(window.innerWidth * 0.44)));
  });
  const [shareOpen, setShareOpen] = useState(false);
  const [isTopBarExpanded, setIsTopBarExpanded] = useState(false);
  const topBarRef = useRef<HTMLElement>(null);
  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const titleMenuRef = useRef<HTMLDivElement>(null);
  const imageModelRef = useRef<AuraImageModelId>("aurora-1");
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const [failedImageIds, setFailedImageIds] = useState<Record<string, boolean>>({});
  const [previewImage, setPreviewImage] = useState<{ url: string; prompt?: string } | null>(null);

  const hydratedRef = useRef(false);
  const isIncognitoRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runEpochRef = useRef(0);
  const inFlightRef = useRef(false);
  const sendMessageRef = useRef<
    ((rawText: string, options?: { forceImage?: boolean }) => Promise<void>) | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const msgSeqRef = useRef(0);
  const nextMsgId = (prefix: "u" | "a") => {
    msgSeqRef.current += 1;
    return createMessageId(prefix, msgSeqRef.current);
  };
  const bottomRef = useRef<HTMLDivElement>(null);
  const incognitoScrollRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [chatLang, setChatLang] = useState<AuraChatLanguage>("auto");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [chatTheme, setChatTheme] = useState<AuraChatTheme>("light");
  const langMenuRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const speechBaseTextRef = useRef("");
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastInputFromVoiceRef = useRef(false);
  const liveVoice = useAuraLive();
  const isDark = chatTheme === "dark";
  const isMobileViewport = useSyncExternalStore(
    subscribeMobileMq,
    getMobileMqSnapshot,
    getMobileMqServerSnapshot,
  );
  const ui = getChatUiStrings(chatLang);
  const activeLangOption =
    CHAT_LANGUAGE_OPTIONS.find((opt) => opt.id === chatLang) ?? CHAT_LANGUAGE_OPTIONS[0]!;

  const speech = useSpeechRecognition({
    lang: getSpeechLocaleForLanguage(chatLang),
    onTranscript: (spoken) => {
      const base = speechBaseTextRef.current;
      const next = base ? `${base}${base.endsWith(" ") ? "" : " "}${spoken}` : spoken;
      setInput(next);
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.style.height = "auto";
          el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
        }
      });
    },
    onError: (msg) => {
      show({ message: msg, tone: "error" });
    },
  });

  const handleSelectLanguage = (nextLang: AuraChatLanguage) => {
    setChatLang(nextLang);
    setLangMenuOpen(false);
    try {
      window.localStorage.setItem(CHAT_LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors.
    }
  };

  const applyRootTheme = (nextTheme: AuraChatTheme) => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    // Temporarily disable all transitions for 1 frame so theme switching is instantaneous on mobile/WebView.
    root.classList.add("theme-switching");
    root.setAttribute("data-theme", nextTheme);
    root.classList.toggle("dark", nextTheme === "dark");
    root.style.backgroundColor = nextTheme === "dark" ? "#0F1115" : "";
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove("theme-switching");
      });
    });
  };

  const handleToggleChatTheme = () => {
    const nextTheme: AuraChatTheme = chatTheme === "dark" ? "light" : "dark";
    setChatTheme(nextTheme);
    applyRootTheme(nextTheme);
    try {
      window.localStorage.setItem(CHAT_THEME_STORAGE_KEY, nextTheme);
    } catch {
      // Ignore storage errors.
    }
    window.dispatchEvent(new CustomEvent<AuraChatTheme>(CHAT_THEME_EVENT, { detail: nextTheme }));
  };

  const handleToggleMic = () => {
    if (loading && !speech.listening) return;
    if (speech.listening) {
      speech.stop();
      return;
    }
    stopSpeech();
    speechBaseTextRef.current = input.trimEnd();
    lastInputFromVoiceRef.current = true;
    speech.start();
  };

  const stopSpeech = () => {
    try {
      ttsAudioRef.current?.pause();
    } catch {
      // Ignore audio pause errors.
    }
    if (typeof window !== "undefined" && Capacitor.isNativePlatform()) {
      void import("@capacitor-community/text-to-speech")
        .then(({ TextToSpeech }) => TextToSpeech.stop().catch(() => undefined))
        .catch(() => undefined);
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser synthesis cancel errors.
      }
    }
    setSpeakingId(null);
  };

  // Restore saved conversations and chat preferences on mount.
  useEffect(() => {
    const hydrateTimer = window.setTimeout(() => {
      const stored = loadStoredConversations();
      if (stored.length > 0) {
        setConversations(stored);
        setActiveConversationId(stored[0]!.id);
        setMessages(stored[0]!.messages);
      }

      try {
        const savedAgent = window.localStorage.getItem(AGENT_STORAGE_KEY);
        if (
          savedAgent === "auto" ||
          savedAgent === "aurora-1" ||
          savedAgent === "ash-flash" ||
          savedAgent === "omega" ||
          savedAgent === "black"
        ) {
          setSelectedAgent(savedAgent);
          if (savedAgent === "aurora-1" || savedAgent === "ash-flash") {
            imageModelRef.current = savedAgent;
          }
        }
        const savedLang = window.localStorage.getItem(CHAT_LANG_STORAGE_KEY);
        if (savedLang) {
          setChatLang(normalizeChatLanguage(savedLang));
        }
        const savedTheme = window.localStorage.getItem(CHAT_THEME_STORAGE_KEY);
        if (savedTheme) {
          const resolved = normalizeChatTheme(savedTheme);
          setChatTheme(resolved);
          applyRootTheme(resolved);
        }
      } catch {
        // Ignore storage errors.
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
  // Strictly skipped whenever Incognito mode is active (memory-only, zero storage writes).
  useEffect(() => {
    if (!hydratedRef.current || typeof window === "undefined") return;
    if (isIncognito || isIncognitoRef.current) return;
    if (
      messages.length === 0 ||
      messages.some((m) => m.streaming || m.generatingImage || m.generatingVideo)
    ) {
      return;
    }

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
  }, [messages, isIncognito]);

  // Notify floating 3D Aura Buddy when Aura is actively thinking/generating.
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("aura:ai-thinking", { detail: { thinking: loading } }),
    );
    return () => {
      if (loading) {
        window.dispatchEvent(
          new CustomEvent("aura:ai-thinking", { detail: { thinking: false } }),
        );
      }
    };
  }, [loading]);

  // Notify floating 3D Aura Buddy when a composer popover opens/closes so it steps clear.
  useEffect(() => {
    const isMenuOpen = modelMenuOpen || attachMenuOpen;
    window.dispatchEvent(
      new CustomEvent("aura:composer-menu", { detail: { open: isMenuOpen } }),
    );
    return () => {
      if (isMenuOpen) {
        window.dispatchEvent(
          new CustomEvent("aura:composer-menu", { detail: { open: false } }),
        );
      }
    };
  }, [modelMenuOpen, attachMenuOpen]);

  // Notify Buddy to re-measure the top edge whenever attachments expand/collapse the bar.
  useEffect(() => {
    const t = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("aura:composer-resize"));
    }, 30);
    return () => window.clearTimeout(t);
  }, [pendingAttachments.length, input.length, imageMode, writeMode]);

  // Close attachment menu, model selector, language menu, title menu, history drawer, or preview lightbox on Escape / outside click.
  useEffect(() => {
    if (!attachMenuOpen && !modelMenuOpen && !langMenuOpen && !titleMenuOpen && !previewImage && !historyOpen && !isTopBarExpanded) return;
    const onDocDown = (e: PointerEvent) => {
      if (
        isTopBarExpanded &&
        topBarRef.current &&
        !topBarRef.current.contains(e.target as Node)
      ) {
        setIsTopBarExpanded(false);
        setLangMenuOpen(false);
      }
      if (
        attachMenuOpen &&
        attachMenuRef.current &&
        !attachMenuRef.current.contains(e.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
      if (
        modelMenuOpen &&
        modelMenuRef.current &&
        !modelMenuRef.current.contains(e.target as Node)
      ) {
        setModelMenuOpen(false);
      }
      if (
        titleMenuOpen &&
        titleMenuRef.current &&
        !titleMenuRef.current.contains(e.target as Node)
      ) {
        setTitleMenuOpen(false);
      }
      if (
        langMenuOpen &&
        langMenuRef.current &&
        !langMenuRef.current.contains(e.target as Node)
      ) {
        setLangMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAttachMenuOpen(false);
        setModelMenuOpen(false);
        setLangMenuOpen(false);
        setTitleMenuOpen(false);
        setHistoryOpen(false);
        setIsTopBarExpanded(false);
        setPreviewImage(null);
      }
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [attachMenuOpen, modelMenuOpen, langMenuOpen, titleMenuOpen, previewImage, historyOpen, isTopBarExpanded]);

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
            sizeBytes: file.size,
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
            sizeBytes: file.size,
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
            sizeBytes: file.size,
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

  const handleShellDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleShellDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleShellDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleShellDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) {
      dragDepthRef.current = 0;
      setIsDraggingFiles(false);
      return;
    }
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    void ingestFiles(Array.from(e.dataTransfer.files));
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

  // Listen for global incognito / new-chat commands dispatched from Aura Buddy popover.
  useEffect(() => {
    const cancelActive = () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      inFlightRef.current = false;
      setLoading(false);
    };
    const onOpenIncognito = () => {
      if (!isIncognitoRef.current) {
        cancelActive();
        isIncognitoRef.current = true;
        setIsIncognito(true);
        setActiveConversationId(null);
        setMessages([]);
      }
    };
    const onNewChat = () => {
      cancelActive();
      setActiveConversationId(null);
      setMessages([]);
      setInput("");
      setPendingAttachments([]);
    };
    const onSendToMainChat = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          prompt?: string;
          autoSubmit?: boolean;
          mode?: "image" | "chat";
        }>
      ).detail;
      const prompt = typeof detail?.prompt === "string" ? detail.prompt.trim() : "";
      if (!prompt) return;

      // Ensure we exit incognito? Keep current mode so it runs right where the user is looking.
      if (detail?.autoSubmit === false) {
        if (detail.mode === "image") {
          setImageMode(true);
          setWriteMode(false);
        }
        setInput(prompt);
        textareaRef.current?.focus();
        return;
      }

      window.setTimeout(() => {
        void sendMessageRef.current?.(prompt, {
          forceImage: detail?.mode === "image",
        });
      }, 0);
    };
    window.addEventListener("aura:open-incognito", onOpenIncognito);
    window.addEventListener("aura:new-chat", onNewChat);
    window.addEventListener("aura-send-to-main-chat", onSendToMainChat);

    // Pick up any pending handoff queued while navigating from another page (e.g. /dashboard).
    let pendingTimer: number | null = null;
    try {
      const rawPending = window.sessionStorage.getItem("aura-pending-main-chat-v1");
      if (rawPending) {
        window.sessionStorage.removeItem("aura-pending-main-chat-v1");
        const parsed = JSON.parse(rawPending) as {
          prompt?: string;
          autoSubmit?: boolean;
          mode?: "image" | "chat";
        };
        if (typeof parsed?.prompt === "string" && parsed.prompt.trim()) {
          const pendingPrompt = parsed.prompt.trim();
          pendingTimer = window.setTimeout(() => {
            if (parsed.autoSubmit === false) {
              setInput(pendingPrompt);
              if (parsed.mode === "image") setImageMode(true);
              textareaRef.current?.focus();
            } else {
              void sendMessageRef.current?.(pendingPrompt, {
                forceImage: parsed.mode === "image",
              });
            }
          }, 180);
        }
      }
    } catch {
      // Ignore storage errors.
    }

    return () => {
      if (pendingTimer !== null) window.clearTimeout(pendingTimer);
      window.removeEventListener("aura:open-incognito", onOpenIncognito);
      window.removeEventListener("aura:new-chat", onNewChat);
      window.removeEventListener("aura-send-to-main-chat", onSendToMainChat);
    };
  }, []);

  // Auto-scroll the dedicated chat scroll container (or dark incognito scroll pane) on new message/chunk.
  useEffect(() => {
    if (messages.length === 0) return;
    if (isIncognito && incognitoScrollRef.current) {
      incognitoScrollRef.current.scrollTop = incognitoScrollRef.current.scrollHeight;
      return;
    }
    const container = chatScrollRef.current;
    if (!container) return;
    const isStreaming = messages.some((m) => m.streaming);
    if (isStreaming) {
      container.scrollTop = container.scrollHeight;
    } else {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages, loading, isIncognito]);

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    inFlightRef.current = false;
    setLoading(false);
    setMessages((prev) =>
      prev.map((m) =>
        m.streaming || m.generatingImage || m.generatingVideo
          ? {
              ...m,
              streaming: false,
              generatingImage: false,
              generatingVideo: false,
              stopped: true,
            }
          : m,
      ),
    );
  };

  const handleToggleIncognito = () => {
    runEpochRef.current += 1;
    handleStop();
    stopSpeech();
    setInput("");
    setPendingAttachments([]);
    setImageMode(false);
    setWriteMode(false);
    setPdfMode(false);
    setCodeMode(false);
    setCopiedId(null);
    setHistoryOpen(false);
    resetTextareaHeight();

    if (!isIncognito) {
      isIncognitoRef.current = true;
      setIsIncognito(true);
      setActiveConversationId(null);
      setMessages([]);
      show({ message: "Incognito on — this chat won't be saved.", tone: "neutral" });
    } else {
      // Wipe temporary incognito messages cleanly from memory and return to normal history.
      isIncognitoRef.current = false;
      setIsIncognito(false);
      if (conversations.length > 0) {
        setActiveConversationId(conversations[0]!.id);
        setMessages(conversations[0]!.messages);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
      show({ message: "Incognito ended — temporary chat cleared.", tone: "neutral" });
    }

    textareaRef.current?.focus();
  };

  const handleNewChat = () => {
    runEpochRef.current += 1;
    speech.stop();
    handleStop();
    stopSpeech();
    setActiveConversationId(null);
    setActiveArtifactId(null);
    setOpenArtifactIds([]);
    setMessages([]);
    setInput("");
    setPendingAttachments([]);
    setImageMode(false);
    setWriteMode(false);
    setPdfMode(false);
    setCodeMode(false);
    setCopiedId(null);
    setHistoryOpen(false);
    resetTextareaHeight();
    setStatusLabel("Thinking...");
    textareaRef.current?.focus();
  };

  const handleSelectConversation = (conv: ChatConversation) => {
    runEpochRef.current += 1;
    if (loading) handleStop();
    stopSpeech();
    if (isIncognitoRef.current) {
      isIncognitoRef.current = false;
      setIsIncognito(false);
    }
    setActiveConversationId(conv.id);
    setActiveArtifactId(null);
    setOpenArtifactIds([]);
    setMessages(conv.messages);
    setInput("");
    setPendingAttachments([]);
    setImageMode(false);
    setWriteMode(false);
    setPdfMode(false);
    setCodeMode(false);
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

  const handleFeedback = (msgId: string, vote: "up" | "down") => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? { ...m, feedback: m.feedback === vote ? null : vote }
          : m,
      ),
    );
  };

  const allArtifacts = useMemo<ChatArtifact[]>(() => {
    const list: ChatArtifact[] = [];
    for (const m of messages) {
      if (m.role !== "assistant") continue;
      if (m.protocolDoc && m.protocolDate) {
        list.push(
          buildProtocolPdfArtifact(
            m.id,
            m.protocolDoc,
            m.protocolDate,
            m.protocolFilename,
          ),
        );
      }
      if (m.pptDeck) {
        list.push(
          buildProtocolPptArtifact(m.id, m.pptDeck, m.pptDate, m.pptFilename),
        );
      }
      if (m.content) {
        list.push(...extractArtifactsFromMessage(m.id, m.content, Boolean(m.streaming)));
      }
    }
    return list;
  }, [messages]);

  const activeArtifact = useMemo<ChatArtifact | null>(() => {
    if (!activeArtifactId) return null;
    return allArtifacts.find((a) => a.id === activeArtifactId) ?? null;
  }, [activeArtifactId, allArtifacts]);

  const hasMessages = messages.length > 0;
  const hasActiveArtifact = Boolean(activeArtifact);

  // Notify Aura 3D Buddy immediately whenever the composer bar moves (empty <-> active chat,
  // Preview Drawer open/close/resize, or attachment rows expanding/collapsing).
  useEffect(() => {
    const notify = () => {
      window.dispatchEvent(new Event("aura:composer-resize"));
    };
    const raf = window.requestAnimationFrame(notify);
    const timer = window.setTimeout(notify, 180);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [hasMessages, hasActiveArtifact, panelWidthPx, pendingAttachments.length]);

  const openArtifacts = useMemo<ChatArtifact[]>(() => {
    const map = new Map(allArtifacts.map((a) => [a.id, a]));
    return openArtifactIds
      .map((id) => map.get(id))
      .filter((a): a is ChatArtifact => Boolean(a));
  }, [allArtifacts, openArtifactIds]);

  const handleOpenArtifact = (artifact: ChatArtifact) => {
    setOpenArtifactIds((prev) =>
      prev.includes(artifact.id) ? prev : [...prev, artifact.id],
    );
    setActiveArtifactId(artifact.id);
  };

  const handleCloseArtifactTab = (artifactId: string) => {
    setOpenArtifactIds((prev) => {
      const idx = prev.indexOf(artifactId);
      const next = prev.filter((id) => id !== artifactId);
      if (activeArtifactId === artifactId) {
        const replacement = next[Math.min(idx, next.length - 1)] ?? null;
        setActiveArtifactId(replacement);
      }
      return next;
    });
  };

  const handleCloseArtifactDrawer = () => {
    setActiveArtifactId(null);
    setOpenArtifactIds([]);
  };

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const activeChatTitle = useMemo(() => {
    if (activeConversation?.title) return activeConversation.title;
    if (messages.length > 0) return deriveConversationTitle(messages);
    return "";
  }, [activeConversation, messages]);

  const handleRenameConversation = (nextTitle: string) => {
    const cleaned = nextTitle.trim().slice(0, 80);
    setRenamingTitle(false);
    setTitleMenuOpen(false);
    if (!cleaned || !activeConversationId) return;
    setConversations((prev) => {
      const updated = prev.map((c) =>
        c.id === activeConversationId ? { ...c, title: cleaned } : c,
      );
      saveStoredConversations(updated);
      return updated;
    });
  };

  const handleExportActiveMarkdown = async () => {
    setTitleMenuOpen(false);
    const md = formatConversationTranscript(activeChatTitle || "Aura Chat", messages, "md");
    const slug =
      (activeChatTitle || "aura-chat")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "aura-chat";
    try {
      const saved = await downloadGeneratedFile(`${slug}.md`, "md", md);
      show({ message: `Downloaded ${saved}`, tone: "neutral" });
    } catch {
      show({ message: "Could not export conversation.", tone: "error" });
    }
  };

  const focusComposerSoon = () => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      const inOtherInput =
        active &&
        active !== textareaRef.current &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT");
      if (!inOtherInput) {
        textareaRef.current?.focus({ preventScroll: true });
      }
    });
  };

  const renderAssistantBody = (msg: ChatMessage, dark: boolean) => {
    if (!msg.content) return null;
    const { cleanText, hasPendingFile, hasTruncatedFile } = parseGeneratedFiles(
      msg.content,
      Boolean(msg.streaming),
    );
    // Never dump raw multi-line fenced code blocks inline inside the chat thread;
    // render compact clickable cards opening directly in the tabbed Preview Drawer.
    const proseOnly = stripFencedCodeBlocks(cleanText);
    const msgArtifacts = [
      ...(msg.protocolDoc && msg.protocolDate
        ? [
            buildProtocolPdfArtifact(
              msg.id,
              msg.protocolDoc,
              msg.protocolDate,
              msg.protocolFilename,
            ),
          ]
        : []),
      ...(msg.pptDeck
        ? [
            buildProtocolPptArtifact(
              msg.id,
              msg.pptDeck,
              msg.pptDate,
              msg.pptFilename,
            ),
          ]
        : []),
      ...extractArtifactsFromMessage(
        msg.id,
        msg.content,
        Boolean(msg.streaming),
      ),
    ];
    return (
      <>
        {proseOnly ? (
          <SafeMarkdown
            text={proseOnly}
            streaming={Boolean(msg.streaming)}
            dark={dark}
          />
        ) : null}
        {msgArtifacts.length > 0 ? (
          <div className="mt-1 flex flex-col gap-1">
            {msgArtifacts.map((art) => (
              <ArtifactCard
                key={art.id}
                artifact={art}
                active={activeArtifactId === art.id}
                dark={dark}
                onOpen={handleOpenArtifact}
                onDownloaded={(saved) =>
                  show({ message: `Downloaded ${saved}`, tone: "neutral" })
                }
                onError={(errMsg) => show({ message: errMsg, tone: "error" })}
              />
            ))}
          </div>
        ) : null}
        {hasTruncatedFile && !msg.streaming ? (
          <div
            className={cn(
              "mt-2 inline-flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[11.5px]",
              dark
                ? "border-amber-400/25 bg-amber-500/10 text-amber-200"
                : "border-amber-200 bg-amber-50 text-amber-800",
            )}
          >
            <span>File output stopped early before closing.</span>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void sendMessage(
                  "Continue generating the rest of that file from where you stopped and close the :::file block cleanly.",
                )
              }
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-45 cursor-pointer",
                dark
                  ? "bg-amber-400/20 text-amber-100 hover:bg-amber-400/30"
                  : "bg-amber-600 text-white hover:bg-amber-700",
              )}
            >
              Continue generating
            </button>
          </div>
        ) : null}
        {hasPendingFile ? (
          <div
            className={cn(
              "mt-2 inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[11.5px] font-medium",
              dark
                ? "border-white/10 bg-[#13161C] text-slate-300"
                : "border-[var(--divider)] bg-[var(--paper)]/65 text-muted",
            )}
          >
            <span
              className={cn(
                "h-3 w-3 animate-spin rounded-full border-2",
                dark
                  ? "border-slate-600 border-t-sky-400"
                  : "border-[var(--accent-primary)]/30 border-t-[var(--accent-primary)]",
              )}
              aria-hidden="true"
            />
            <span>Preparing downloadable file…</span>
          </div>
        ) : null}
      </>
    );
  };

  const handleListen = (msg: ChatMessage) => {
    if (typeof window === "undefined") return;

    if (speakingId === msg.id) {
      stopSpeech();
      return;
    }

    const spokenText = markdownToSpeechText(msg.content);
    if (!spokenText) return;

    stopSpeech();
    const activeVoice = readVoiceSettingsLocal().voiceName;
    setSpeakingId(msg.id);

    void playVoiceTextWithFallback(spokenText, activeVoice, {
      audioCtx: getSharedAudioContext(),
      audioRef: ttsAudioRef,
      onStart: () => {
        setSpeakingId(msg.id);
      },
      onEnd: () => {
        setSpeakingId((cur) => (cur === msg.id ? null : cur));
      },
      onError: () => {
        setSpeakingId((cur) => (cur === msg.id ? null : cur));
        show({ message: "Read aloud is temporarily unavailable.", tone: "error" });
      },
      timeoutMs: 1200,
    });
  };

  const streamAssistantTurn = async (
    promptText: string,
    priorMessages: ChatMessage[],
    assistantId: string,
    attachmentsToSend: PendingAttachment[] = [],
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;

    const runEpoch = runEpochRef.current;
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
      const res = await fetch(resolveApiUrl("/api/ai/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: promptText,
          history: payloadHistory,
          buddyName,
          language: chatLang,
          agent: selectedAgent,
          ...(webSearchEnabled ? { webSearch: true } : {}),
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          ...(isIncognitoRef.current ? { incognito: true } : {}),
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
          actions?: ExecutedActionChip[];
          actionsPerformed?: Array<{
            name?: string;
            ok?: boolean;
            action?: string;
            item?: Record<string, unknown>;
          }>;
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
            evt.phase === "rag"
              ? ui.checkingData
              : evt.phase === "web_search"
                ? ui.searchingWeb
                : ui.thinking,
          );
        } else if (evt.type === "actions" && Array.isArray(evt.actions)) {
          const actionChips = evt.actions;
          if (!assistantInserted) {
            assistantInserted = true;
            setMessages((prev) => [
              ...prev,
              {
                id: assistantId,
                role: "assistant",
                content: "",
                actions: actionChips,
                streaming: true,
              },
            ]);
          } else {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, actions: actionChips } : m,
              ),
            );
          }
          router.refresh();
          window.dispatchEvent(
            new CustomEvent("aura:workspace-updated", { detail: { actions: actionChips } }),
          );
          if (actionChips.some((a) => a.celebrate)) {
            window.dispatchEvent(new CustomEvent("aura:celebrate"));
          }
          const navAction = evt.actionsPerformed?.find(
            (a) => a.ok && (a.action === "navigate_to_page" || a.name === "navigate_to_page"),
          );
          const navRoute =
            typeof navAction?.item?.route === "string" ? navAction.item.route : null;
          if (navRoute && navRoute.startsWith("/")) {
            router.push(navRoute);
          }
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
          // Notify user via Web Push if they switched tabs, minimized Chrome, or locked their phone.
          if (
            !isIncognitoRef.current &&
            finalText &&
            typeof document !== "undefined" &&
            (document.visibilityState === "hidden" || !document.hasFocus())
          ) {
            void fetch(resolveApiUrl("/api/notifications/ai-complete"), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                preview: finalText.slice(0, 160),
                threadId: activeConversationId ?? "",
              }),
            }).catch(() => undefined);
          }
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
          // Auto-speak reply with the selected Assistant Voice (Ash / ElevenLabs cached or fallback)
          // when the prompt was triggered via voice input.
          const shouldAutoSpeak = lastInputFromVoiceRef.current;
          lastInputFromVoiceRef.current = false;
          if (
            shouldAutoSpeak &&
            finalText &&
            typeof document !== "undefined" &&
            document.visibilityState === "visible"
          ) {
            const spokenReply = markdownToSpeechText(finalText);
            if (spokenReply) {
              const activeVoice = readVoiceSettingsLocal().voiceName;
              setSpeakingId(assistantId);
              void playVoiceTextWithFallback(spokenReply, activeVoice, {
                audioCtx: getSharedAudioContext(),
                audioRef: ttsAudioRef,
                onEnd: () => setSpeakingId((cur) => (cur === assistantId ? null : cur)),
                onError: () => setSpeakingId((cur) => (cur === assistantId ? null : cur)),
                timeoutMs: 1200,
              });
            }
          }
          // Automatically open the preview panel for the newest code block or generated PDF.
          if (finalText) {
            const finishedArtifacts = extractArtifactsFromMessage(
              assistantId,
              finalText,
              false,
            );
            const newest = finishedArtifacts[finishedArtifacts.length - 1];
            if (newest) {
              setOpenArtifactIds((prev) =>
                prev.includes(newest.id) ? prev : [...prev, newest.id],
              );
              setActiveArtifactId(newest.id);
            }
          }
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
        if (runEpoch !== runEpochRef.current) return;
        setMessages((prev) => {
          if (!assistantInserted) {
            return [
              ...prev,
              {
                id: assistantId,
                role: "assistant",
                content: "",
                streaming: false,
                stopped: true,
              },
            ];
          }
          return prev.map((m) =>
            m.id === assistantId
              ? { ...m, streaming: false, stopped: true }
              : m,
          );
        });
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

  const handleSelectAgent = (agentId: AuraAgentId) => {
    setSelectedAgent(agentId);
    if (agentId === "aurora-1" || agentId === "ash-flash") {
      imageModelRef.current = agentId;
    }
    setModelMenuOpen(false);
    try {
      window.localStorage.setItem(AGENT_STORAGE_KEY, agentId);
    } catch {
      // Ignore storage errors.
    }
  };

  const handleDownloadVideo = (dataUrl: string, prompt?: string) => {
    const slug = (prompt || "aura-video")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${slug || "aura-video"}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const generateVideoTurn = async (promptText: string, assistantId: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setStatusLabel("Checking video...");

    setMessages((prev) => [
      ...prev,
      {
        id: assistantId,
        role: "assistant",
        content: "",
        generatingVideo: true,
        videoPrompt: promptText,
      },
    ]);

    try {
      const res = await fetch(resolveApiUrl("/api/generate-video"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ prompt: promptText }),
      });

      const contentType = (res.headers.get("content-type") || "").toLowerCase();

      if (res.ok && (contentType.includes("video") || contentType.includes("mp4"))) {
        const buffer = await res.arrayBuffer();
        if (buffer.byteLength === 0) {
          throw new Error("Received an empty video file.");
        }
        const blob = new Blob([buffer], { type: "video/mp4" });
        const videoUrl = URL.createObjectURL(blob);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: "Here is your video:",
                  videoUrl,
                  videoPrompt: promptText,
                  generatingVideo: false,
                  videoComingSoon: false,
                  videoError: undefined,
                }
              : m,
          ),
        );
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        videoUrl?: string;
        prompt?: string;
        error?: string;
        needsSubject?: boolean;
      };

      if (res.ok && json.status === "coming_soon") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: "",
                  generatingVideo: false,
                  videoComingSoon: true,
                  videoError: undefined,
                }
              : m,
          ),
        );
        return;
      }

      if (!res.ok || !json.videoUrl) {
        const errMsg =
          json.error || "Could not create that video right now. Please try again.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: errMsg,
                  generatingVideo: false,
                  videoComingSoon: false,
                  videoError: undefined,
                }
              : m,
          ),
        );
        return;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: "Here is your video:",
                videoUrl: json.videoUrl,
                videoPrompt: json.prompt || promptText,
                generatingVideo: false,
                videoComingSoon: false,
                videoError: undefined,
              }
            : m,
        ),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  generatingVideo: false,
                  videoError: undefined,
                  stopped: true,
                }
              : m,
          ),
        );
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: "",
                generatingVideo: false,
                videoComingSoon: true,
                videoError: undefined,
              }
            : m,
        ),
      );
    } finally {
      abortRef.current = null;
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const generateImageTurn = async (
    promptText: string,
    assistantId: string,
    referenceImage?: { mimeType: string; dataBase64: string },
    mode: "auto" | "compare" = "auto",
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setStatusLabel(
      referenceImage ? "Analyzing reference image..." : "Generating image...",
    );

    // Show a dedicated shimmer placeholder bubble immediately.
    setMessages((prev) => [
      ...prev,
      {
        id: assistantId,
        role: "assistant",
        content: "",
        generatingImage: true,
        generatedImagePrompt: promptText,
      },
    ]);

    try {
      const res = await fetch(resolveApiUrl("/api/aura/generate-image"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: promptText,
          mode,
          model: imageModelRef.current,
          ...(referenceImage ? { referenceImage } : {}),
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        mode?: "auto" | "compare";
        engine?: "cloudflare" | "pollinations";
        durationMs?: number;
        imageUrl?: string;
        prompt?: string;
        results?: CompareImageResult[];
        error?: string;
      };

      if (mode === "compare" && Array.isArray(json.results) && json.results.some((r) => r.ok)) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: `Side-by-side comparison for **${promptText}**:`,
                  compareResults: json.results,
                  generatedImagePrompt: json.prompt || promptText,
                  generatingImage: false,
                  imageError: undefined,
                }
              : m,
          ),
        );
        return;
      }

      if (!res.ok || !json.imageUrl) {
        const errMsg =
          json.error || "Could not generate that image right now. Please try again.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                ...m,
                content: "",
                generatingImage: false,
                imageError: errMsg,
              }
              : m,
          ),
        );
        show({ message: errMsg, tone: "error" });
        return;
      }

      const resolvedUrl = json.imageUrl;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
              ...m,
              content: "Here is your image:",
              imageUrl: resolvedUrl,
              generatedImageUrl: resolvedUrl,
              generatedImagePrompt: json.prompt || promptText,
              generatingImage: false,
              imageError: undefined,
            }
            : m,
        ),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  generatingImage: false,
                  imageError: undefined,
                  stopped: true,
                }
              : m,
          ),
        );
        return;
      }
      const errMsg = "Connection issue while generating the image. Please try again.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
              ...m,
              content: "",
              generatingImage: false,
              imageError: errMsg,
            }
            : m,
        ),
      );
      show({ message: errMsg, tone: "error" });
    } finally {
      abortRef.current = null;
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const sendMessage = async (
    rawText: string,
    options?: { forceImage?: boolean },
  ) => {
    const trimmed = rawText.trim();
    const attachmentsToSend = options?.forceImage ? [] : pendingAttachments;
    if ((!trimmed && attachmentsToSend.length === 0) || inFlightRef.current || loading) return;

    stopSpeech();
    speech.stop();

    // Direct Android native device-control interceptor (flashlight, volume, apps, alarms, settings).
    if (trimmed && attachmentsToSend.length === 0 && isNativeAndroidDeviceControlAvailable()) {
      const deviceHit = matchDeviceControlCommand(trimmed);
      if (deviceHit) {
        setInput("");
        if (textareaRef.current) textareaRef.current.style.height = "auto";
        const userId = nextMsgId("u");
        const assistantId = nextMsgId("a");
        const result = await executeDeviceAction(deviceHit.action);
        const reply = result.ok
          ? deviceHit.reply
          : result.error || "Could not run that device command.";
        setMessages((prev) => [
          ...prev,
          { id: userId, role: "user", content: trimmed },
          { id: assistantId, role: "assistant", content: reply },
        ]);
        if (lastInputFromVoiceRef.current) {
          lastInputFromVoiceRef.current = false;
          void playVoiceTextWithFallback(reply, readVoiceSettingsLocal().voiceName, {
            audioCtx: getSharedAudioContext(),
            audioRef: ttsAudioRef,
            timeoutMs: 1200,
          });
        }
        return;
      }
    }
    setAttachMenuOpen(false);

    // Dedicated PDF Generation Protocol flow: calls /api/ai/pdf-export for validated JSON,
    // shows needs_input question directly, and renders strictly from the fixed PDF template.
    const exportMatch =
      !options?.forceImage && attachmentsToSend.length === 0 && !imageMode
        ? FILE_EXPORT_INTENT_RE.exec(trimmed)
        : null;
    const isPdfProtocolRequest =
      !options?.forceImage &&
      attachmentsToSend.length === 0 &&
      !imageMode &&
      (pdfMode ||
        (exportMatch?.[1]?.toLowerCase() ?? "") === "pdf" ||
        PDF_EXPORT_INTENT_RE.test(trimmed));

    if (isPdfProtocolRequest) {
      setPdfMode(false);
      const clientTimeZone = (() => {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
        } catch {
          return undefined;
        }
      })();
      const localDate = getUserLocalDateString(clientTimeZone);
      const sourceText = messages
        .filter((m) => !m.streaming && m.content.trim().length > 0)
        .map((m) => {
          const clean = stripInlineSourceTags(
            parseGeneratedFiles(m.content).cleanText || m.content,
          ).trim();
          return clean ? `${m.role === "user" ? "User" : "Assistant"}: ${clean}` : "";
        })
        .filter(Boolean)
        .join("\n\n")
        .slice(-40_000);

      const userMsgId = nextMsgId("u");
      const assistantId = nextMsgId("a");
      setInput("");
      resetTextareaHeight();
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", content: trimmed },
        {
          id: assistantId,
          role: "assistant",
          content: "Composing PDF…",
          streaming: true,
        },
      ]);
      inFlightRef.current = true;
      setLoading(true);
      focusComposerSoon();

      try {
        const res = await fetch(resolveApiUrl("/api/ai/pdf-export"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request: trimmed,
            source: sourceText,
            today: localDate,
            clientTimeZone,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          status?: "ok" | "needs_input";
          question?: string;
          doc?: ProtocolPdfDocOk;
          filename?: string;
          today?: string;
          error?: string;
        };

        if (!res.ok) {
          const errMsg =
            data.error || "Could not produce a valid PDF document. Please try again.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: errMsg, streaming: false }
                : m,
            ),
          );
          show({ message: errMsg, tone: "error" });
          return;
        }

        if (data.status === "needs_input" && data.question) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: data.question!, streaming: false }
                : m,
            ),
          );
          return;
        }

        if (data.status === "ok" && data.doc && data.filename) {
          const resolvedDate = data.today || localDate;
          const protocolArt = buildProtocolPdfArtifact(
            assistantId,
            data.doc,
            resolvedDate,
            data.filename,
          );
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: "",
                    protocolDoc: data.doc,
                    protocolDate: resolvedDate,
                    protocolFilename: data.filename,
                    streaming: false,
                  }
                : m,
            ),
          );
          setOpenArtifactIds((prev) =>
            prev.includes(protocolArt.id) ? prev : [...prev, protocolArt.id],
          );
          setActiveArtifactId(protocolArt.id);
          return;
        }

        const fallbackErr = "Could not produce a valid PDF document. Please try again.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: fallbackErr, streaming: false }
              : m,
          ),
        );
        show({ message: fallbackErr, tone: "error" });
      } catch {
        const netErr = "Could not reach the PDF export service. Please try again.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: netErr, streaming: false }
              : m,
          ),
        );
        show({ message: netErr, tone: "error" });
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
      return;
    }

    // Dedicated PPT Generation Protocol flow: calls /api/ai/ppt-export for validated JSON,
    // shows needs_input question directly, and builds an unbranded editable .pptx from the fixed template.
    const isPptProtocolRequest =
      !options?.forceImage &&
      attachmentsToSend.length === 0 &&
      !imageMode &&
      PPT_EXPORT_INTENT_RE.test(trimmed);

    if (isPptProtocolRequest) {
      const clientTimeZone = (() => {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
        } catch {
          return undefined;
        }
      })();
      const localDate = getUserLocalDateString(clientTimeZone);
      const sourceText = messages
        .filter((m) => !m.streaming && m.content.trim().length > 0)
        .map((m) => {
          const clean = stripInlineSourceTags(
            parseGeneratedFiles(m.content).cleanText || m.content,
          ).trim();
          return clean ? `${m.role === "user" ? "User" : "Assistant"}: ${clean}` : "";
        })
        .filter(Boolean)
        .join("\n\n")
        .slice(-40_000);

      const userMsgId = nextMsgId("u");
      const assistantId = nextMsgId("a");
      setInput("");
      resetTextareaHeight();
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", content: trimmed },
        {
          id: assistantId,
          role: "assistant",
          content: "Composing presentation…",
          streaming: true,
        },
      ]);
      inFlightRef.current = true;
      setLoading(true);
      focusComposerSoon();

      try {
        const res = await fetch(resolveApiUrl("/api/ai/ppt-export"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request: trimmed,
            source: sourceText,
            today: localDate,
            clientTimeZone,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          status?: "ok" | "needs_input";
          question?: string;
          deck?: ProtocolPptDeckOk;
          filename?: string;
          today?: string;
          error?: string;
        };

        if (!res.ok) {
          const errMsg =
            data.error || "Could not produce a valid presentation. Please try again.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: errMsg, streaming: false } : m,
            ),
          );
          show({ message: errMsg, tone: "error" });
          return;
        }

        if (data.status === "needs_input" && data.question) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: data.question!, streaming: false }
                : m,
            ),
          );
          return;
        }

        if (data.status === "ok" && data.deck && data.filename) {
          const resolvedDate = data.today || localDate;
          const pptArt = buildProtocolPptArtifact(
            assistantId,
            data.deck,
            resolvedDate,
            data.filename,
          );
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: "",
                    pptDeck: data.deck,
                    pptDate: resolvedDate,
                    pptFilename: data.filename,
                    streaming: false,
                  }
                : m,
            ),
          );
          setOpenArtifactIds((prev) =>
            prev.includes(pptArt.id) ? prev : [...prev, pptArt.id],
          );
          setActiveArtifactId(pptArt.id);
          return;
        }

        const fallbackErr = "Could not produce a valid presentation. Please try again.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: fallbackErr, streaming: false }
              : m,
          ),
        );
        show({ message: fallbackErr, tone: "error" });
      } catch {
        const netErr = "Could not reach the presentation export service. Please try again.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: netErr, streaming: false } : m,
          ),
        );
        show({ message: netErr, tone: "error" });
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
      return;
    }

    // Local export shortcut for non-PDF formats ("export this as DOCX/SQL/TXT/CSV...").
    if (exportMatch) {
      const lastAssistant = [...messages]
        .reverse()
        .find((m) => m.role === "assistant" && m.content.trim().length > 0 && !m.streaming);
      if (lastAssistant) {
        const rawFmt = exportMatch[1]!.toLowerCase();
        const ext = rawFmt === "word" ? "docx" : rawFmt === "markdown" ? "md" : rawFmt;
        const dateStamp = new Date().toISOString().slice(0, 10);
        const filename = `document-${dateStamp}.${ext}`;
        const bodyText = stripInlineSourceTags(
          parseGeneratedFiles(lastAssistant.content).cleanText || lastAssistant.content,
        ).trim();
        if (bodyText) {
          setInput("");
          resetTextareaHeight();
          const fileBlock = `Here is your downloadable file.\n\n:::file{name="${filename}" format="${ext}"}\n${bodyText}\n:::`;
          setMessages((prev) => [
            ...prev,
            { id: nextMsgId("u"), role: "user", content: trimmed },
            { id: nextMsgId("a"), role: "assistant", content: fileBlock },
          ]);
          void downloadGeneratedFile(filename, ext, bodyText)
            .then((saved) => show({ message: `Downloaded ${saved}`, tone: "neutral" }))
            .catch(() => show({ message: `Could not export ${filename}.`, tone: "error" }));
          return;
        }
      }
    }

    // Execute instant client-side app commands (navigation, buddy animations, incognito, theme, rename).
    if (!options?.forceImage && attachmentsToSend.length === 0 && !imageMode) {
      const instant = parseInstantClientAction(trimmed);
      if (instant) {
        setInput("");
        resetTextareaHeight();

        if (instant.action.type === "open_incognito") {
          if (!isIncognitoRef.current) {
            handleToggleIncognito();
          }
          return;
        }
        if (instant.action.type === "start_new_chat") {
          handleNewChat();
          return;
        }

        const userMsg: ChatMessage = {
          id: nextMsgId("u"),
          role: "user",
          content: trimmed,
        };
        const replyMsg: ChatMessage = {
          id: nextMsgId("a"),
          role: "assistant",
          content: instant.reply,
          actions: [instant.chip],
        };
        setMessages((prev) => [...prev, userMsg, replyMsg]);
        executeClientAction(instant.action, {
          pushRoute: (route) => router.push(route),
          openIncognito: () => {
            if (!isIncognitoRef.current) handleToggleIncognito();
          },
          startNewChat: () => handleNewChat(),
        });
        return;
      }
    }

    inFlightRef.current = true;
    setLoading(true);

    const firstAttachedImage = attachmentsToSend.find(
      (a) => a.kind === "image" && Boolean(a.dataBase64),
    );
    const compareMatch = /^compare\s*:\s*(.+)$/i.exec(trimmed);
    const imageModeKind: "auto" | "compare" = compareMatch ? "compare" : "auto";
    const imagePromptText = compareMatch ? compareMatch[1]!.trim() : trimmed;
    const hasAttachedImage = Boolean(firstAttachedImage);
    const wantsVideo =
      !options?.forceImage &&
      !imageMode &&
      !writeMode &&
      !compareMatch &&
      isVideoIntent(trimmed);
    const wantsImage =
      Boolean(options?.forceImage) ||
      (!wantsVideo &&
        (Boolean(compareMatch) ||
          imageMode ||
          (!writeMode && isImageIntent(trimmed, hasAttachedImage))));

    const displayPrompt =
      trimmed || `Analyze ${attachmentsToSend.length === 1 ? attachmentsToSend[0]!.name : "attached files"}`;

    const priorMessages = messages;
    const userMsg: ChatMessage = {
      id: nextMsgId("u"),
      role: "user",
      content: displayPrompt,
      ...(attachmentsToSend.length > 0
        ? {
          attachments: attachmentsToSend.map(({ id, kind, name, mimeType, sizeBytes, previewUrl }) => ({
            id,
            kind,
            name,
            mimeType,
            ...(typeof sizeBytes === "number" ? { sizeBytes } : {}),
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
    setWriteMode(false);
    setPdfMode(false);
    setCodeMode(false);
    resetTextareaHeight();
    focusComposerSoon();

    if (wantsVideo) {
      await generateVideoTurn(displayPrompt, assistantId);
      return;
    }

    if (wantsImage) {
      await generateImageTurn(
        imagePromptText || displayPrompt,
        assistantId,
        firstAttachedImage?.dataBase64
          ? {
              mimeType: firstAttachedImage.mimeType,
              dataBase64: firstAttachedImage.dataBase64,
            }
          : undefined,
        imageModeKind,
      );
      return;
    }

    setStatusLabel(
      attachmentsToSend.some((a) => a.kind === "image" || a.kind === "pdf")
        ? "Reading your attachment..."
        : "Thinking...",
    );
    await streamAssistantTurn(displayPrompt, priorMessages, assistantId, attachmentsToSend);
  };

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  });

  const handleRetry = async (assistantMsgId: string) => {
    if (inFlightRef.current || loading) return;
    const idx = messages.findIndex((m) => m.id === assistantMsgId);
    if (idx === -1) return;

    const failedMsg = messages[idx]!;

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
    const retryAsImage = Boolean(
      failedMsg.imageError ||
      failedMsg.imageUrl ||
      failedMsg.generatedImageUrl ||
      failedMsg.generatedImagePrompt ||
      isImageIntent(precedingUser.content),
    );

    stopSpeech();
    inFlightRef.current = true;
    setLoading(true);
    setMessages(keptThread);

    const newAssistantId = nextMsgId("a");
    if (retryAsImage) {
      await generateImageTurn(precedingUser.content, newAssistantId);
      return;
    }

    setStatusLabel("Thinking...");
    await streamAssistantTurn(precedingUser.content, priorHistory, newAssistantId);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(input);
  };

  const lastMessage = messages[messages.length - 1];
  const showWaitingPill =
    loading &&
    !(
      lastMessage?.role === "assistant" &&
      (lastMessage.streaming ||
        lastMessage.generatingImage ||
        lastMessage.generatingVideo)
    );

  if (isIncognito) {
    const incognitoComposer = (
      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-2xl items-end gap-2 rounded-[26px] border border-neutral-700/80 bg-[#1f1f1f] p-2 pl-4 shadow-[0_12px_40px_rgba(0,0,0,0.45)] focus-within:border-neutral-500"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={handleTextareaChange}
          onPaste={handleTextareaPaste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendMessage(input);
            }
          }}
          placeholder={isMobileViewport ? "Ask Aura..." : "How can I help you today?"}
          aria-label="Message Aura privately"
          maxLength={4000}
          className="max-h-[112px] min-h-[36px] min-w-0 flex-1 resize-none overflow-y-hidden bg-transparent px-1 py-1.5 text-base leading-6 text-neutral-100 placeholder:truncate placeholder:text-neutral-400 outline-none disabled:opacity-60 md:min-h-[40px] md:px-0 md:py-2 md:text-[15px]"
        />

        {/* Dark minimalist model selector (Aurora 1 / Ash Flash) */}
        <div ref={modelMenuRef} className="relative mb-0.5 hidden shrink-0 self-end md:block">
          <button
            type="button"
            onClick={() => setModelMenuOpen((o) => !o)}
            aria-label="Select model"
            aria-expanded={modelMenuOpen}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium text-neutral-300 transition hover:bg-neutral-800/80 hover:text-white cursor-pointer"
          >
            <AuraAgentIcon agentId={selectedAgent} dark compact />
            <span>
              {AURA_AGENT_OPTIONS.find((m) => m.id === selectedAgent)?.label ??
                "Auto"}
            </span>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-neutral-400">
              <path d="M5.5 7.5L10 12l4.5-4.5" />
            </svg>
          </button>

          {modelMenuOpen ? (
            <>
              <div
                aria-hidden="true"
                onClick={() => setModelMenuOpen(false)}
                className="fixed inset-0 z-40 bg-black/30 md:hidden"
              />
              <div
                role="menu"
                aria-label="Choose model"
                className="aura-popover-in fixed inset-x-3 bottom-24 z-50 max-h-[60vh] overflow-y-auto rounded-2xl border border-neutral-700/80 bg-[#1c1c1c] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.45)] md:absolute md:inset-x-auto md:bottom-full md:right-0 md:mb-3 md:max-h-none md:w-64 md:origin-bottom-right md:overflow-visible md:bg-[#1c1c1c]/95 md:backdrop-blur-md"
              >
              {AURA_AGENT_OPTIONS.map((opt) => {
                const active = opt.id === selectedAgent;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => handleSelectAgent(opt.id)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer",
                      active
                        ? "border-white/15 bg-white/10 text-white"
                        : "border-transparent text-neutral-200 hover:bg-white/[0.06]",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-neutral-800/90 shadow-[0_2px_8px_rgba(0,0,0,0.28)]"
                    >
                      <AuraAgentIcon agentId={opt.id} dark />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[13.5px] font-semibold leading-snug text-neutral-100">
                        {opt.label}
                      </span>
                      <span className="text-[11.5px] leading-snug text-neutral-400">
                        {opt.hint}
                      </span>
                    </span>
                    {active ? (
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-white">
                        <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                      </svg>
                    ) : null}
                  </button>
                );
              })}
              </div>
            </>
          ) : null}
        </div>

        {loading && !speech.listening ? (
          <button
            type="button"
            onClick={handleStop}
            className="mb-0.5 inline-flex h-9 shrink-0 self-end items-center gap-1.5 rounded-full bg-neutral-800 px-3.5 text-xs font-semibold text-neutral-100 transition hover:bg-neutral-700 cursor-pointer"
          >
            <span className="h-2 w-2 rounded-[2px] bg-neutral-200" aria-hidden="true" />
            Stop
          </button>
        ) : input.trim() ? (
          <button
            type="submit"
            disabled={loading}
            aria-label="Send private message"
            className="mb-0.5 flex h-9 w-9 shrink-0 self-end items-center justify-center rounded-full bg-neutral-100 text-neutral-900 transition hover:bg-white disabled:opacity-35 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <path d="M10 15.5V4.5" />
              <path d="M5.5 9L10 4.5L14.5 9" />
            </svg>
          </button>
        ) : null}
      </form>
    );

    return (
      <div className="fixed inset-0 z-50 flex h-[100dvh] flex-col bg-[#141414] text-neutral-100">
        {/* Single floating Exit (X) icon pinned top-right with Android safe-area inset */}
        <button
          type="button"
          onClick={handleToggleIncognito}
          aria-label="Exit incognito mode"
          title="Exit incognito mode"
          className="fixed right-5 top-[max(1.25rem,env(safe-area-inset-top))] z-50 flex items-center justify-center rounded-full bg-neutral-800/80 p-2.5 text-neutral-200 transition-all hover:bg-neutral-700 cursor-pointer"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5 pt-[env(safe-area-inset-top)] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
            <div className="flex flex-col items-center gap-3.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.png"
                alt="Aura"
                width={48}
                height={48}
                className="h-12 w-12 object-contain drop-shadow-[0_6px_18px_rgba(139,92,246,0.3)]"
              />
              <h1 className="font-heading text-3xl font-medium tracking-tight text-neutral-100 sm:text-4xl">
                You’re incognito
              </h1>
            </div>

            {incognitoComposer}

            <p className="text-xs text-neutral-400">
              Incognito chats aren&apos;t saved to history or device storage.
            </p>
          </div>
        ) : (
          <>
            <div
              ref={incognitoScrollRef}
              className="flex-1 min-h-0 overflow-y-auto px-4 pt-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))] pb-6 sm:px-6"
            >
              <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 sm:gap-5">
                {messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const imgSrc = msg.imageUrl || msg.generatedImageUrl;
                  return (
                    <article
                      key={msg.id}
                      className={cn("flex flex-col", isUser ? "items-end" : "items-start")}
                    >
                      {isUser ? (
                        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md bg-neutral-800 px-4 py-3 text-sm leading-relaxed text-neutral-100">
                          {msg.content}
                        </div>
                      ) : (
                        <div className="flex w-full items-start gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src="/icon.png"
                            alt="Aura"
                            width={26}
                            height={26}
                            className="mt-0.5 h-[26px] w-[26px] shrink-0 object-contain"
                          />
                          <div className="min-w-0 flex-1 text-sm leading-relaxed text-neutral-100 [&_*]:!text-neutral-100 [&_blockquote]:!border-neutral-600 [&_code]:!bg-neutral-800 [&_pre]:!bg-neutral-900">
                            {msg.generatingImage ? (
                              <ImageGenerationCard />
                            ) : msg.generatingVideo ? (
                              <div className="flex flex-col gap-2">
                                <span className="inline-flex items-center gap-2 text-xs text-neutral-300">
                                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-neutral-600 border-t-neutral-200" />
                                  Creating video...
                                </span>
                                <div className="aura-image-loader-mesh aspect-video w-full max-w-md rounded-2xl opacity-70" />
                              </div>
                            ) : msg.videoComingSoon ? (
                              <div className="flex max-w-md items-start gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/80 p-3.5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-neutral-700 bg-neutral-800 text-neutral-300">
                                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                                    <rect x="3" y="5" width="18" height="14" rx="2" />
                                    <path d="M7 5v14M17 5v14M3 9.5h4M17 9.5h4M3 14.5h4M17 14.5h4" />
                                  </svg>
                                </span>
                                <div className="min-w-0">
                                  <p className="text-[13.5px] font-semibold leading-snug text-neutral-100">
                                    Video generation is coming soon
                                  </p>
                                  <p className="mt-0.5 text-[12px] leading-relaxed text-neutral-400">
                                    We&apos;re tuning Aura&apos;s video engine. In the meantime, you can create crisp images with Aurora 1 or Ash Flash.
                                  </p>
                                </div>
                              </div>
                            ) : msg.videoError ? (
                              <p className="rounded-2xl border border-red-900/60 bg-red-950/60 px-3.5 py-2.5 text-xs text-red-200">
                                {msg.videoError}
                              </p>
                            ) : msg.imageError ? (
                              <p className="rounded-2xl border border-red-900/60 bg-red-950/60 px-3.5 py-2.5 text-xs text-red-200">
                                {msg.imageError}
                              </p>
                            ) : (
                              <>
                                {renderAssistantBody(msg, true)}
                                {msg.videoUrl ? (
                                  <div className="flex flex-col items-start gap-2 pt-2">
                                    <video
                                      src={msg.videoUrl}
                                      controls
                                      playsInline
                                      preload="metadata"
                                      onError={() => {
                                        setMessages((prev) =>
                                          prev.map((m) =>
                                            m.id === msg.id
                                              ? {
                                                  ...m,
                                                  videoError:
                                                    "This video couldn't be played in your browser. Try downloading it or generating a new clip.",
                                                }
                                              : m,
                                          ),
                                        );
                                      }}
                                      className="max-h-[420px] w-full max-w-lg rounded-2xl border border-neutral-700 bg-black"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDownloadVideo(msg.videoUrl!, msg.videoPrompt)
                                      }
                                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-800 px-3 text-xs font-semibold text-neutral-100 hover:bg-neutral-700 cursor-pointer"
                                    >
                                      Download
                                    </button>
                                  </div>
                                ) : null}
                                {imgSrc ? (
                                  <div className="pt-2">
                                    <RevealedGeneratedImage
                                      src={imgSrc}
                                      alt={msg.generatedImagePrompt || "Generated image"}
                                      onClick={() =>
                                        setPreviewImage({
                                          url: imgSrc,
                                          prompt: msg.generatedImagePrompt,
                                        })
                                      }
                                      onError={() =>
                                        setFailedImageIds((prev) => ({
                                          ...prev,
                                          [msg.id]: true,
                                        }))
                                      }
                                    />
                                  </div>
                                ) : null}
                              </>
                            )}
                            {msg.streaming ? (
                              <span
                                aria-hidden="true"
                                className="mt-1 inline-block h-2 w-2 animate-pulse rounded-full bg-neutral-300"
                              />
                            ) : msg.stopped ? (
                              <p
                                className={cn(
                                  "flex items-center gap-1.5 text-[12.5px] italic text-neutral-400",
                                  msg.content ? "mt-1.5" : "",
                                )}
                              >
                                <svg
                                  viewBox="0 0 10 10"
                                  fill="currentColor"
                                  aria-hidden="true"
                                  className="h-2 w-2 shrink-0 opacity-80"
                                >
                                  <rect x="1.5" y="1.5" width="7" height="7" rx="1.2" />
                                </svg>
                                <span>Generation stopped</span>
                              </p>
                            ) : null}

                            {msg.sources && msg.sources.length > 0 ? (
                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-neutral-800/90 pt-2">
                                <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                                  Sources
                                </span>
                                {msg.sources.map((src) => {
                                  const isWeb =
                                    src.type === "Web" ||
                                    /^https?:\/\//i.test(src.href);
                                  if (isWeb) {
                                    const safe = normalizeExternalUrl(src.href);
                                    if (!safe) return null;
                                    const label = src.domain || src.title;
                                    return (
                                      <a
                                        key={src.id}
                                        href={safe}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={src.title}
                                        onClick={(e) => {
                                          if (Capacitor.isNativePlatform()) {
                                            e.preventDefault();
                                            void openExternalUrl(safe);
                                          }
                                        }}
                                        className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-neutral-700/80 bg-neutral-800/75 px-2.5 py-0.5 text-[11px] font-medium text-neutral-200 transition hover:border-neutral-500 hover:text-white"
                                      >
                                        <svg
                                          aria-hidden="true"
                                          viewBox="0 0 16 16"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="1.4"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          className="h-3 w-3 shrink-0 text-neutral-400"
                                        >
                                          <circle cx="8" cy="8" r="6" />
                                          <path d="M2 8h12M8 2a8.5 8.5 0 0 1 0 12M8 2a8.5 8.5 0 0 0 0 12" />
                                        </svg>
                                        <span className="truncate">{label}</span>
                                      </a>
                                    );
                                  }
                                  return (
                                    <Link
                                      key={src.id}
                                      href={src.href}
                                      className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-neutral-700/80 bg-neutral-800/75 px-2.5 py-0.5 text-[11px] font-medium text-neutral-200 transition hover:border-neutral-500 hover:text-white"
                                    >
                                      <span className="font-semibold text-neutral-400">
                                        {src.type}:
                                      </span>
                                      <span className="truncate">{src.title}</span>
                                    </Link>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}

                {showWaitingPill ? (
                  <div className="flex items-center gap-2.5 text-xs text-neutral-400">
                    <NextImage src="/icon.png" alt="" width={26} height={26} className="h-[26px] w-[26px] opacity-80" />
                    {statusLabel === "Searching the web..." ? (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-3.5 w-3.5 shrink-0 animate-pulse text-neutral-300"
                      >
                        <circle cx="8" cy="8" r="6" />
                        <path d="M2 8h12M8 2a8.5 8.5 0 0 1 0 12M8 2a8.5 8.5 0 0 0 0 12" />
                      </svg>
                    ) : (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-neutral-600 border-t-neutral-200" />
                    )}
                    <span
                      className={
                        statusLabel === "Searching the web..."
                          ? "aura-web-search-shimmer-dark font-medium"
                          : undefined
                      }
                    >
                      {statusLabel}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="shrink-0 flex justify-center px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
              {incognitoComposer}
            </div>
          </>
        )}

        <ToastViewport toasts={toasts} onDismiss={dismiss} />
        {activeArtifact ? (
          <ArtifactPreviewPanel
            artifact={activeArtifact}
            openArtifacts={openArtifacts.length > 0 ? openArtifacts : [activeArtifact]}
            allArtifacts={allArtifacts}
            widthPx={panelWidthPx}
            dark
            onWidthChange={setPanelWidthPx}
            onSelectArtifact={handleOpenArtifact}
            onCloseTab={handleCloseArtifactTab}
            onClose={handleCloseArtifactDrawer}
            onNotify={(message, tone) => show({ message, tone: tone ?? "neutral" })}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-ai-chat-shell=""
      data-chat-theme={chatTheme}
      onDragEnter={handleShellDragEnter}
      onDragOver={handleShellDragOver}
      onDragLeave={handleShellDragLeave}
      onDrop={handleShellDrop}
      style={activeArtifact ? { paddingRight: `min(${panelWidthPx}px, 75vw)` } : undefined}
      className={cn(
        "relative flex h-[100dvh] w-full flex-col overflow-hidden md:transition-[padding-right] md:duration-200 max-md:!pr-0",
        isDark ? "bg-[#0F1115] text-zinc-100" : "",
      )}
    >
      {/* Collapsible compact pill on mobile (three-dots toggle); floating rounded bar on desktop */}
      <header
        ref={topBarRef}
        className={cn(
          "relative z-30 ml-auto mr-3 mt-[max(0.75rem,env(safe-area-inset-top))] flex w-fit max-w-[calc(100vw-24px)] shrink-0 items-center rounded-full border p-1 transition-all duration-200 ease-out md:mx-4 md:mt-4 md:h-12 md:w-auto md:max-w-none md:justify-between md:gap-2 md:rounded-2xl md:px-4 md:py-0 md:backdrop-blur-md",
          isTopBarExpanded ? "gap-1 px-1.5" : "gap-0",
          isDark
            ? "border-white/10 bg-[#1B1F27]/95 text-zinc-100 shadow-[0_4px_20px_rgba(0,0,0,0.35)] md:bg-[#1B1F27]/85"
            : "border-black/[0.06] bg-white/95 text-ink shadow-[0_2px_12px_rgba(0,0,0,0.06)] md:bg-white/80 md:shadow-[0_2px_12px_rgba(0,0,0,0.04)]",
        )}
      >
        {/* Left: conversation title + menu on desktop only (mobile pill hugs its 4 controls tightly) */}
        <div className="hidden min-w-0 flex-1 items-center gap-1.5 md:flex">
          {messages.length > 0 ? (
            renamingTitle ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleRenameConversation(renameDraft);
                }}
                className="flex min-w-0 max-w-xs flex-1 items-center gap-1.5"
              >
                <input
                  type="text"
                  autoFocus
                  value={renameDraft}
                  maxLength={80}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => handleRenameConversation(renameDraft)}
                  aria-label="Rename conversation"
                  className={cn(
                    "h-8 min-w-0 flex-1 rounded-lg border px-2.5 text-sm font-medium outline-none",
                    isDark
                      ? "border-white/15 bg-[#212121] text-zinc-100 focus:border-sky-400/60"
                      : "border-[var(--divider)] bg-white text-ink focus:border-[var(--accent-primary)]",
                  )}
                />
              </form>
            ) : (
              <div ref={titleMenuRef} className="relative flex min-w-0 max-w-full items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTitleMenuOpen((o) => !o)}
                  aria-label="Conversation options"
                  aria-expanded={titleMenuOpen}
                  className={cn(
                    "inline-flex min-w-0 max-w-[min(100%,24rem)] items-center gap-1.5 rounded-xl px-2 py-1 text-left text-sm font-semibold transition cursor-pointer",
                    isDark
                      ? "text-[#F9FAFB] hover:bg-white/[0.06]"
                      : "text-ink hover:bg-black/[0.04]",
                  )}
                >
                  <span className="truncate">{activeChatTitle || "New chat"}</span>
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className={cn("h-3.5 w-3.5 shrink-0 opacity-60", isDark ? "text-zinc-400" : "text-muted")}>
                    <circle cx="5" cy="10" r="1.4" />
                    <circle cx="10" cy="10" r="1.4" />
                    <circle cx="15" cy="10" r="1.4" />
                  </svg>
                </button>

                {titleMenuOpen ? (
                  <div
                    role="menu"
                    aria-label="Conversation actions"
                    className={cn(
                      "aura-popover-in absolute left-0 top-full z-50 mt-1.5 w-44 rounded-2xl border p-1.5 shadow-xl backdrop-blur-md",
                      isDark
                        ? "border-white/10 bg-[#212121]/95 text-zinc-100"
                        : "border-black/[0.08] bg-white/98 text-ink",
                    )}
                  >
                    {activeConversationId ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setTitleMenuOpen(false);
                          setRenameDraft(activeChatTitle);
                          setRenamingTitle(true);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition cursor-pointer",
                          isDark ? "hover:bg-white/[0.07]" : "hover:bg-neutral-100",
                        )}
                      >
                        <span>Rename</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setTitleMenuOpen(false);
                        void sendMessage("Export this as a PowerPoint presentation");
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition cursor-pointer",
                        isDark ? "hover:bg-white/[0.07]" : "hover:bg-neutral-100",
                      )}
                    >
                      <span>Export PPT</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleExportActiveMarkdown()}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition cursor-pointer",
                        isDark ? "hover:bg-white/[0.07]" : "hover:bg-neutral-100",
                      )}
                    >
                      <span>Export .md</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setTitleMenuOpen(false);
                        if (activeConversationId) {
                          handleDeleteConversation(activeConversationId);
                        } else {
                          handleNewChat();
                        }
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition cursor-pointer",
                        isDark ? "text-rose-400 hover:bg-rose-500/10" : "text-rose-600 hover:bg-rose-50",
                      )}
                    >
                      <span>Delete</span>
                    </button>
                  </div>
                ) : null}
              </div>
            )
          ) : null}
        </div>

        {/* Right: Collapsible controls on mobile (revealed by ⋮ button); always visible on desktop */}
        <div
          className={cn(
            "flex min-w-0 shrink-0 items-center md:gap-1",
            isTopBarExpanded ? "gap-1" : "gap-0",
          )}
        >
          <div
            className={cn(
              "flex items-center gap-1 transition-all duration-200 ease-out md:w-auto md:max-w-none md:scale-100 md:overflow-visible md:opacity-100",
              isTopBarExpanded
                ? cn(
                    "w-auto max-w-[calc(100vw-72px)] scale-100 opacity-100",
                    langMenuOpen ? "overflow-visible" : "overflow-x-auto no-scrollbar",
                  )
                : "pointer-events-none max-md:w-0 max-w-0 scale-95 overflow-hidden opacity-0 md:pointer-events-auto",
            )}
          >
          {/* Language selector pill */}
          <div ref={langMenuRef} className="relative">
            <button
              type="button"
              aria-label="Select chat language"
              title="Language"
              aria-expanded={langMenuOpen}
              onClick={() => setLangMenuOpen((o) => !o)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center justify-center rounded-full px-3 text-xs font-medium transition-colors cursor-pointer",
                isDark
                  ? "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.11]"
                  : "bg-black/[0.04] text-ink hover:bg-black/[0.08]",
              )}
            >
              <span>{activeLangOption.shortLabel}</span>
            </button>

            {langMenuOpen ? (
              <div
                role="menu"
                aria-label="Choose chat language"
                className={cn(
                  "aura-popover-in absolute right-0 top-full z-50 mt-2 w-44 rounded-2xl border p-1.5 shadow-xl backdrop-blur-md",
                  isDark
                    ? "border-white/10 bg-[#212121]/95 text-zinc-100"
                    : "border-black/[0.08] bg-white/95 text-ink",
                )}
              >
                {CHAT_LANGUAGE_OPTIONS.map((opt) => {
                  const active = opt.id === chatLang;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => handleSelectLanguage(opt.id)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium transition cursor-pointer",
                        isDark
                          ? active
                            ? "bg-white/10 text-white"
                            : "text-zinc-300 hover:bg-white/[0.06]"
                          : active
                            ? "bg-neutral-100 text-neutral-900"
                            : "text-neutral-700 hover:bg-neutral-50",
                      )}
                    >
                      <span>{opt.label}</span>
                      {active ? (
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cn("h-3.5 w-3.5", isDark ? "text-sky-400" : "text-[var(--accent-primary)]")}>
                          <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                        </svg>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            title={ui.history}
            aria-label={ui.history}
            className={cn(
              "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer",
              isDark ? "text-zinc-300 hover:bg-white/[0.08] hover:text-white" : "text-neutral-600 hover:bg-black/[0.05] hover:text-ink",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
              <circle cx="10" cy="10" r="7" />
              <path d="M10 6.5V10l2.5 1.5" />
            </svg>
            {conversations.length > 0 ? (
              <span aria-hidden="true" className={cn("absolute right-1 top-1 h-1.5 w-1.5 rounded-full", isDark ? "bg-sky-400" : "bg-[var(--accent-primary)]")} />
            ) : null}
          </button>

          {messages.length > 0 ? (
            <button
              type="button"
              onClick={handleNewChat}
              title={ui.newChat}
              aria-label={ui.newChat}
              className={cn(
                "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition cursor-pointer",
                isDark ? "text-zinc-300 hover:bg-white/[0.08] hover:text-white" : "text-neutral-600 hover:bg-black/[0.05] hover:text-ink",
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[17px] w-[17px]">
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleToggleChatTheme}
            aria-label={isDark ? "Switch AI Chat to light mode" : "Switch AI Chat to dark mode"}
            title={isDark ? "Light mode" : "Dark mode"}
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer",
              isDark
                ? "text-amber-300 hover:bg-white/[0.08]"
                : "text-neutral-600 hover:bg-black/[0.05] hover:text-ink",
            )}
          >
            {isDark ? (
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
                <circle cx="10" cy="10" r="3.5" />
                <path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7l1.3 1.3M14 14l1.3 1.3M15.3 4.7L14 6M6 14l-1.3 1.3" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
                <path d="M16.5 12.1A7 7 0 0 1 7.9 3.5 7 7 0 1 0 16.5 12.1Z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            aria-pressed={isIncognito}
            onClick={handleToggleIncognito}
            title="Incognito chat"
            aria-label="Incognito chat"
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer",
              isDark
                ? "text-zinc-300 hover:bg-white/[0.08] hover:text-white"
                : "text-neutral-600 hover:bg-black/[0.05] hover:text-ink",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
              <path d="M10.58 10.58A2 2 0 0 0 13.42 13.42" />
              <path d="M9.88 4.24A10.94 10.94 0 0 1 12 4c5.05 0 9.27 3.11 11 7.5a11.77 11.77 0 0 1-2.16 3.19" />
              <path d="M6.61 6.61A13.53 13.53 0 0 0 1 11.5C2.73 15.89 6.95 19 12 19a9.74 9.74 0 0 0 5.39-1.61" />
              <path d="M2 2l20 20" />
            </svg>
          </button>

          {messages.length > 0 ? (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              title="Share conversation"
              aria-label="Share conversation"
              className={cn(
                "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition cursor-pointer",
                isDark ? "text-zinc-300 hover:bg-white/[0.08] hover:text-white" : "text-neutral-600 hover:bg-black/[0.05] hover:text-ink",
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
                <path d="M10 12.5V3.5" />
                <path d="M6.5 7L10 3.5 13.5 7" />
                <path d="M4.5 11.5v3.3A1.7 1.7 0 0 0 6.2 16.5h7.6a1.7 1.7 0 0 0 1.7-1.7v-3.3" />
              </svg>
            </button>
          ) : null}

          {allArtifacts.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (activeArtifact) {
                  handleCloseArtifactDrawer();
                } else {
                  const latest = allArtifacts[allArtifacts.length - 1];
                  if (latest) handleOpenArtifact(latest);
                }
              }}
              title={activeArtifact ? "Hide preview drawer" : "Open preview drawer"}
              aria-label={activeArtifact ? "Hide preview drawer" : "Open preview drawer"}
              className={cn(
                "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition cursor-pointer",
                activeArtifact
                  ? isDark
                    ? "bg-white/12 text-white"
                    : "bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]"
                  : isDark
                    ? "text-zinc-300 hover:bg-white/[0.08] hover:text-white"
                    : "text-neutral-600 hover:bg-black/[0.05] hover:text-ink",
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[17px] w-[17px]">
                <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
                <path d="M12 3.5v13" />
              </svg>
            </button>
          ) : null}
          </div>

          {/* Mobile-only three-dots toggle button collapsing/expanding the top pill bar */}
          <button
            type="button"
            onClick={() => {
              setIsTopBarExpanded((open) => {
                if (open) setLangMenuOpen(false);
                return !open;
              });
            }}
            aria-expanded={isTopBarExpanded}
            aria-label={isTopBarExpanded ? "Collapse chat controls" : "Expand chat controls"}
            title={isTopBarExpanded ? "Close controls" : "More controls"}
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition md:hidden cursor-pointer",
              isTopBarExpanded
                ? isDark
                  ? "bg-white/12 text-white"
                  : "bg-black/[0.07] text-ink"
                : isDark
                  ? "text-zinc-200 hover:bg-white/[0.08]"
                  : "text-neutral-700 hover:bg-black/[0.05]",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-[17px] w-[17px]">
              <circle cx="10" cy="4.5" r="1.5" />
              <circle cx="10" cy="10" r="1.5" />
              <circle cx="10" cy="15.5" r="1.5" />
            </svg>
          </button>
        </div>
      </header>

      {/* Dedicated scrollable message canvas — passes smoothly beneath floating rounded header */}
      <section
        ref={chatScrollRef}
        aria-label="Aura conversation"
        className={cn(
          "relative z-10 min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-3 sm:px-6 [-webkit-overflow-scrolling:touch]",
          messages.length === 0
            ? "flex flex-col items-center justify-center pb-56 md:pb-[calc(26vh+140px)]"
            : "pb-[calc(9.5rem+env(safe-area-inset-bottom))] tablet:pb-36",
        )}
      >
        <div
          className={cn(
            "flex w-full flex-col",
            messages.length === 0
              ? "mx-auto max-w-2xl items-center justify-center gap-6"
              : "mx-auto max-w-3xl gap-6 px-1 py-6 sm:px-4",
          )}
        >
          {messages.length === 0 ? (
            <div className="mb-4 flex flex-col items-center justify-center gap-3 text-center md:mb-6 md:flex-row">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.png"
                alt="Aura"
                width={42}
                height={42}
                className="h-11 w-11 shrink-0 object-contain drop-shadow-[0_4px_12px_rgba(124,58,237,0.22)] md:h-8 md:w-8"
              />
              <h1
                className={cn(
                  "font-heading text-[1.75rem] font-normal leading-tight tracking-tight sm:text-[2.15rem] md:text-[2.35rem]",
                  isDark ? "text-[#F3F4F6]" : "text-ink",
                )}
              >
                {ui.emptyHeading}
              </h1>
            </div>
          ) : (
            <div className="flex flex-col gap-6 pb-2">
              {messages.map((msg) => {
                const isUser = msg.role === "user";
                const isCopied = copiedId === msg.id;
                const isSpeaking = speakingId === msg.id;
                const imgSrc = msg.imageUrl || msg.generatedImageUrl;
                const imgFailed = Boolean(failedImageIds[msg.id]);
                const looksLikeOrphanedImageCaption =
                  !isUser &&
                  !imgSrc &&
                  !msg.generatingImage &&
                  !msg.imageError &&
                  /^Here['’]s the image for\b/i.test(msg.content.trim());
                const showActions =
                  !isUser &&
                  !msg.streaming &&
                  !msg.generatingImage &&
                  (msg.content.trim().length > 0 || Boolean(msg.imageError));

                return (
                  <article
                    key={msg.id}
                    className={cn(
                      "flex flex-col gap-1.5",
                      isUser ? "items-end" : "items-start",
                    )}
                  >
                    {isUser ? (
                      <div className="group flex max-w-[88%] flex-col items-end gap-1 sm:max-w-[78%]">
                        {msg.attachments && msg.attachments.length > 0 ? (
                          <div className="mb-1 flex flex-wrap justify-end gap-2">
                            {msg.attachments.map((att) =>
                              att.kind === "image" && att.previewUrl ? (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({ url: att.previewUrl!, prompt: att.name })
                                  }
                                  className={cn(
                                    "overflow-hidden rounded-2xl border shadow-xs cursor-zoom-in",
                                    isDark
                                      ? "border-white/10 bg-[#212121]"
                                      : "border-[var(--divider)] bg-white",
                                  )}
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
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium shadow-xs",
                                    isDark
                                      ? "border-white/10 bg-[#212121] text-zinc-200"
                                      : "border-[var(--divider)] bg-white text-ink",
                                  )}
                                >
                                  <span aria-hidden="true">{att.kind === "pdf" ? "📄" : "📎"}</span>
                                  <span className="max-w-[160px] truncate">{att.name}</span>
                                  {att.sizeBytes ? (
                                    <span className={cn("text-[10px]", isDark ? "text-zinc-400" : "text-muted")}>
                                      {formatFileSize(att.sizeBytes)}
                                    </span>
                                  ) : null}
                                </span>
                              ),
                            )}
                          </div>
                        ) : null}
                        <div
                          className={cn(
                            "whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-xs",
                            isDark
                              ? "border border-white/10 bg-[#2B2B2B] text-white"
                              : "bg-[var(--accent-primary)] text-white",
                          )}
                        >
                          {msg.content}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg)}
                          aria-label={isCopied ? "Prompt copied" : "Copy prompt"}
                          title={isCopied ? "Copied!" : "Copy prompt"}
                          className={cn(
                            "inline-flex h-6 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium transition focus:opacity-100 cursor-pointer",
                            "opacity-70 md:opacity-0 md:group-hover:opacity-100",
                            isCopied ? "opacity-100" : "",
                            isDark
                              ? "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                              : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                          )}
                        >
                          {isCopied ? (
                            <>
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 text-emerald-500">
                                <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                              </svg>
                              <span className="text-emerald-500">Copied</span>
                            </>
                          ) : (
                            <>
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                                <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                                <path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
                              </svg>
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex w-full items-start gap-3">
                          <div
                            className={cn(
                              "flex min-w-0 flex-1 flex-col gap-2.5 bg-transparent py-1",
                              isDark ? "text-zinc-100" : "text-ink",
                            )}
                          >
                            {msg.generatingImage ? (
                              <ImageGenerationCard />
                            ) : msg.generatingVideo ? (
                              <div className="flex flex-col gap-2.5">
                                <div className="flex items-center gap-2 text-xs font-medium text-muted">
                                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent-primary)]/30 border-t-[var(--accent-primary)]" />
                                  <span>Creating video...</span>
                                </div>
                                <div className="aura-image-loader-mesh aspect-video w-full max-w-md rounded-2xl border border-black/5 opacity-80" />
                              </div>
                            ) : msg.videoComingSoon ? (
                              <div className="flex max-w-md items-start gap-3 rounded-2xl border border-black/[0.06] bg-neutral-50/90 p-3.5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-black/[0.06] bg-white text-neutral-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                                    <rect x="3" y="5" width="18" height="14" rx="2" />
                                    <path d="M7 5v14M17 5v14M3 9.5h4M17 9.5h4M3 14.5h4M17 14.5h4" />
                                  </svg>
                                </span>
                                <div className="min-w-0">
                                  <p className="text-[13.5px] font-semibold leading-snug text-neutral-900">
                                    Video generation is coming soon
                                  </p>
                                  <p className="mt-0.5 text-[12px] leading-relaxed text-neutral-500">
                                    We&apos;re tuning Aura&apos;s video engine. In the meantime, you can create crisp images with Aurora 1 or Ash Flash.
                                  </p>
                                </div>
                              </div>
                            ) : msg.videoError ? (
                              <div className="rounded-2xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs leading-relaxed text-red-700">
                                {msg.videoError}
                              </div>
                            ) : msg.imageError ? (
                              <div className="rounded-2xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs leading-relaxed text-red-700">
                                {msg.imageError}
                              </div>
                            ) : (
                              <>
                                {renderAssistantBody(msg, isDark)}
                                {msg.videoUrl ? (
                                  <div className="flex flex-col items-start gap-2 pt-1">
                                    <video
                                      src={msg.videoUrl}
                                      controls
                                      playsInline
                                      preload="metadata"
                                      onError={() => {
                                        setMessages((prev) =>
                                          prev.map((m) =>
                                            m.id === msg.id
                                              ? {
                                                  ...m,
                                                  videoError:
                                                    "This video couldn't be played in your browser. Try downloading it or generating a new clip.",
                                                }
                                              : m,
                                          ),
                                        );
                                      }}
                                      className="max-h-[420px] w-full max-w-lg rounded-2xl border border-black/5 bg-black shadow-sm"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDownloadVideo(msg.videoUrl!, msg.videoPrompt)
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
                                ) : msg.compareResults && msg.compareResults.length > 0 ? (
                                  <div className="grid w-full grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                                    {msg.compareResults.map((res, idx) => (
                                      <div
                                        key={res.engine}
                                        className="flex flex-col gap-2 rounded-2xl border border-[var(--divider)]/75 bg-[var(--paper)]/45 p-2.5"
                                      >
                                        <span className="inline-flex w-fit items-center rounded-full border border-[var(--divider)] bg-white px-2.5 py-0.5 text-[10px] font-semibold text-ink">
                                          Option {idx + 1}
                                        </span>
                                        {res.ok && res.imageUrl ? (
                                          <>
                                            <RevealedGeneratedImage
                                              src={res.imageUrl}
                                              alt={`Generated option ${idx + 1}`}
                                              onClick={() =>
                                                setPreviewImage({
                                                  url: res.imageUrl!,
                                                  prompt: msg.generatedImagePrompt || `Option ${idx + 1}`,
                                                })
                                              }
                                              onError={() => undefined}
                                            />
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleDownloadGeneratedImage(
                                                  res.imageUrl!,
                                                  `aura-option-${idx + 1}-${msg.generatedImagePrompt || "image"}`,
                                                )
                                              }
                                              className="inline-flex min-h-[32px] w-fit items-center gap-1.5 rounded-full border border-[var(--divider)] bg-white px-3 text-[11px] font-semibold text-ink transition hover:border-[var(--accent-primary)] cursor-pointer"
                                            >
                                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                                <path d="M10 3.5v9.5" />
                                                <path d="M6 9.5l4 4 4-4" />
                                                <path d="M4 16.5h12" />
                                              </svg>
                                              Download
                                            </button>
                                          </>
                                        ) : (
                                          <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-4 text-center text-xs text-red-700">
                                            Unavailable right now.
                                          </p>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ) : imgSrc && !imgFailed ? (
                                  <div className="flex flex-col items-start gap-2 pt-1">
                                    <RevealedGeneratedImage
                                      src={imgSrc}
                                      alt={msg.generatedImagePrompt || "Generated image"}
                                      onClick={() =>
                                        setPreviewImage({
                                          url: imgSrc,
                                          prompt: msg.generatedImagePrompt,
                                        })
                                      }
                                      onError={() =>
                                        setFailedImageIds((prev) => ({
                                          ...prev,
                                          [msg.id]: true,
                                        }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDownloadGeneratedImage(
                                          imgSrc,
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
                                ) : imgFailed || looksLikeOrphanedImageCaption ? (
                                  <div className="rounded-2xl border border-dashed border-[var(--divider)] bg-[var(--paper)]/70 px-3.5 py-2.5 text-xs text-muted">
                                    Image preview unavailable — click <span className="font-semibold text-ink">Retry</span> to regenerate it.
                                  </div>
                                ) : null}
                              </>
                            )}
                            {msg.streaming ? (
                              <span
                                aria-hidden="true"
                                className="inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--accent-primary)]"
                              />
                            ) : msg.stopped ? (
                              <p
                                className={cn(
                                  "flex items-center gap-1.5 text-[12.5px] italic text-neutral-400",
                                  msg.content ? "mt-1.5" : "",
                                )}
                              >
                                <svg
                                  viewBox="0 0 10 10"
                                  fill="currentColor"
                                  aria-hidden="true"
                                  className="h-2 w-2 shrink-0 opacity-80"
                                >
                                  <rect x="1.5" y="1.5" width="7" height="7" rx="1.2" />
                                </svg>
                                <span>Generation stopped</span>
                              </p>
                            ) : null}

                            {msg.actions && msg.actions.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {msg.actions.map((act) => {
                                  const isExternal = /^https?:\/\//i.test(act.href);
                                  const chipClass =
                                    "inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100 cursor-pointer";
                                  return isExternal ? (
                                    <a
                                      key={act.id}
                                      href={act.href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => {
                                        if (Capacitor.isNativePlatform()) {
                                          e.preventDefault();
                                          void openExternalUrl(act.href);
                                        }
                                      }}
                                      className={chipClass}
                                    >
                                      <span aria-hidden="true">↗</span>
                                      <span>{act.label}</span>
                                    </a>
                                  ) : (
                                    <Link
                                      key={act.id}
                                      href={act.href}
                                      className={chipClass}
                                    >
                                      <span aria-hidden="true">✓</span>
                                      <span>{act.label}</span>
                                    </Link>
                                  );
                                })}
                              </div>
                            ) : null}

                            {msg.sources && msg.sources.length > 0 ? (
                              <div
                                className={cn(
                                  "flex flex-wrap items-center gap-1.5 border-t pt-2.5",
                                  isDark ? "border-white/10" : "border-[var(--divider)]/55",
                                )}
                              >
                                <span
                                  className={cn(
                                    "mr-1 text-[10px] font-semibold uppercase tracking-wider",
                                    isDark ? "text-slate-400" : "text-muted",
                                  )}
                                >
                                  {ui.sources}
                                </span>
                                {msg.sources.map((src) => {
                                  const isWeb =
                                    src.type === "Web" ||
                                    /^https?:\/\//i.test(src.href);
                                  if (isWeb) {
                                    const safe = normalizeExternalUrl(src.href);
                                    if (!safe) return null;
                                    const label = src.domain || src.title;
                                    return (
                                      <a
                                        key={src.id}
                                        href={safe}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={src.title}
                                        onClick={(e) => {
                                          if (Capacitor.isNativePlatform()) {
                                            e.preventDefault();
                                            void openExternalUrl(safe);
                                          }
                                        }}
                                        className={cn(
                                          "inline-flex max-w-[220px] items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                                          isDark
                                            ? "border-white/10 bg-[#232834] text-slate-200 hover:border-sky-400/50 hover:text-white"
                                            : "border-[var(--divider)]/80 bg-[var(--paper)]/85 text-ink hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]",
                                        )}
                                      >
                                        <svg
                                          aria-hidden="true"
                                          viewBox="0 0 16 16"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="1.4"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          className={cn("h-3 w-3 shrink-0", isDark ? "text-sky-400" : "text-[var(--accent-primary)]")}
                                        >
                                          <circle cx="8" cy="8" r="6" />
                                          <path d="M2 8h12M8 2a8.5 8.5 0 0 1 0 12M8 2a8.5 8.5 0 0 0 0 12" />
                                        </svg>
                                        <span className="truncate">{label}</span>
                                      </a>
                                    );
                                  }
                                  return (
                                    <Link
                                      key={src.id}
                                      href={src.href}
                                      className={cn(
                                        "inline-flex max-w-[220px] items-center gap-1 truncate rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                                        isDark
                                          ? "border-white/10 bg-[#232834] text-slate-200 hover:border-sky-400/50 hover:text-white"
                                          : "border-[var(--divider)]/80 bg-[var(--paper)]/85 text-ink hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]",
                                      )}
                                    >
                                      <span className={cn("font-semibold", isDark ? "text-sky-400" : "text-[var(--accent-primary)]")}>
                                        {src.type}:
                                      </span>
                                      <span className="truncate">{src.title}</span>
                                    </Link>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {showActions ? (
                          <div
                            className="flex items-center gap-1"
                            role="toolbar"
                            aria-label="Response actions"
                          >
                            <button
                              type="button"
                              onClick={() => void handleCopy(msg)}
                              aria-label={isCopied ? ui.copied : ui.copy}
                              title={isCopied ? ui.copied : ui.copy}
                              className={cn(
                                "inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition cursor-pointer",
                                isDark
                                  ? "text-slate-400 hover:bg-[#232834] hover:text-slate-100"
                                  : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                              )}
                            >
                              {isCopied ? (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-emerald-500">
                                    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                                  </svg>
                                  <span className="text-emerald-500">{ui.copied}</span>
                                </>
                              ) : (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                    <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                                    <path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
                                  </svg>
                                  <span>{ui.copy}</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => void handleRetry(msg.id)}
                              aria-label={ui.regenerate}
                              title={ui.regenerate}
                              className={cn(
                                "inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition disabled:opacity-45 cursor-pointer",
                                isDark
                                  ? "text-slate-400 hover:bg-[#232834] hover:text-slate-100"
                                  : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                              )}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                <path d="M3.5 10a6.5 6.5 0 1 1 1.9 4.6" />
                                <path d="M3.5 14.8V10h4.8" />
                              </svg>
                              <span>{ui.regenerate}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFeedback(msg.id, "up")}
                              aria-label="Helpful response"
                              aria-pressed={msg.feedback === "up"}
                              title="Good response"
                              className={cn(
                                "inline-flex h-7 w-7 items-center justify-center rounded-full transition cursor-pointer",
                                msg.feedback === "up"
                                  ? isDark
                                    ? "bg-sky-400/15 text-sky-400"
                                    : "bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]"
                                  : isDark
                                    ? "text-slate-400 hover:bg-[#232834] hover:text-slate-100"
                                    : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                              )}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill={msg.feedback === "up" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                <path d="M6.5 9.5l3-5.8a1.4 1.4 0 0 1 2.6.8L11.6 8h3.9a1.8 1.8 0 0 1 1.7 2.2l-1.1 5a1.8 1.8 0 0 1-1.8 1.4H6.5V9.5Z" />
                                <path d="M6.5 9.5H4a1 1 0 0 0-1 1v5.1a1 1 0 0 0 1 1h2.5" />
                              </svg>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFeedback(msg.id, "down")}
                              aria-label="Not helpful response"
                              aria-pressed={msg.feedback === "down"}
                              title="Needs improvement"
                              className={cn(
                                "inline-flex h-7 w-7 items-center justify-center rounded-full transition cursor-pointer",
                                msg.feedback === "down"
                                  ? "bg-rose-500/15 text-rose-400"
                                  : isDark
                                    ? "text-slate-400 hover:bg-[#232834] hover:text-slate-100"
                                    : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                              )}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill={msg.feedback === "down" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                <path d="M13.5 10.5l-3 5.8a1.4 1.4 0 0 1-2.6-.8L8.4 12H4.5a1.8 1.8 0 0 1-1.7-2.2l1.1-5A1.8 1.8 0 0 1 5.7 3.4h7.8v7.1Z" />
                                <path d="M13.5 10.5H16a1 1 0 0 0 1-1V4.4a1 1 0 0 0-1-1h-2.5" />
                              </svg>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleListen(msg)}
                              aria-label={isSpeaking ? ui.stopListen : ui.listen}
                              title={isSpeaking ? ui.stopListen : ui.listen}
                              className={cn(
                                "inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition cursor-pointer",
                                isSpeaking
                                  ? isDark
                                    ? "text-sky-400 hover:bg-[#232834]"
                                    : "text-[var(--accent-primary)] hover:bg-[var(--paper)]"
                                  : isDark
                                    ? "text-slate-400 hover:bg-[#232834] hover:text-slate-100"
                                    : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                              )}
                            >
                              {isSpeaking ? (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                                    <rect x="5" y="5" width="10" height="10" rx="2" />
                                  </svg>
                                  <span>{ui.stopListen}</span>
                                </>
                              ) : (
                                <>
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                                    <path d="M3.5 8v4h3l4.5 3.5V4.5L6.5 8h-3Z" />
                                    <path d="M14 7.5a3.5 3.5 0 0 1 0 5" />
                                    <path d="M16.2 5.3a6.5 6.5 0 0 1 0 9.4" />
                                  </svg>
                                  <span>{ui.listen}</span>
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
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-[22px] rounded-tl-md border px-4 py-3 text-xs shadow-xs",
                      isDark
                        ? "border-white/10 bg-[#212121] text-slate-300"
                        : "border-[var(--divider)]/70 bg-white text-muted",
                    )}
                  >
                    {statusLabel === ui.searchingWeb ? (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 animate-pulse",
                          isDark ? "text-sky-400" : "text-[var(--accent-primary)]",
                        )}
                      >
                        <circle cx="8" cy="8" r="6" />
                        <path d="M2 8h12M8 2a8.5 8.5 0 0 1 0 12M8 2a8.5 8.5 0 0 0 0 12" />
                      </svg>
                    ) : (
                      <span
                        className={cn(
                          "h-3.5 w-3.5 animate-spin rounded-full border-2",
                          isDark
                            ? "border-slate-600 border-t-sky-400"
                            : "border-[var(--accent-primary)]/30 border-t-[var(--accent-primary)]",
                        )}
                      />
                    )}
                    <span
                      className={
                        statusLabel === ui.searchingWeb
                          ? cn(
                              isDark ? "aura-web-search-shimmer-dark" : "aura-web-search-shimmer",
                              "font-medium",
                            )
                          : undefined
                      }
                    >
                      {statusLabel}
                    </span>
                  </div>
                </div>
              ) : null}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </section>

      {/* Elevated floating pill composer (expands cleanly into a 3-row card when attachments exist) */}
      <footer
        style={activeArtifact ? { right: `min(${panelWidthPx}px, 75vw)` } : undefined}
        className={cn(
          "pointer-events-none fixed bottom-0 left-0 right-0 bg-gradient-to-t px-3 pt-6 pb-[calc(82px+env(safe-area-inset-bottom))] transition-[right] duration-150 max-md:!right-0 sm:px-6 tablet:left-[92px] tablet:pb-[max(0.85rem,env(safe-area-inset-bottom))] laptop:left-[268px]",
          messages.length === 0 ? "md:bottom-[26vh]" : "",
          isDark
            ? messages.length === 0
              ? "from-transparent via-transparent to-transparent"
              : "from-[#0F1115] via-[#0F1115]/92 to-transparent"
            : messages.length === 0
              ? "from-transparent via-transparent to-transparent"
              : "from-[var(--bg)] via-[var(--bg)]/88 to-transparent",
          modelMenuOpen || attachMenuOpen ? "z-50" : "z-20 tablet:z-30",
        )}
      >
        <div
          className={cn(
            "mx-auto flex w-full flex-col items-center gap-2",
            messages.length === 0 ? "max-w-2xl" : "max-w-3xl",
          )}
        >
          {/* Active mode pills (web search/pdf/code/image/write) sit softly above the bar */}
          {webSearchEnabled || pdfMode || codeMode || imageMode || writeMode ? (
            <div className="pointer-events-auto flex w-full flex-wrap items-center gap-2 px-1">
              {pdfMode ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700">
                  <span>Create PDF</span>
                  <button
                    type="button"
                    aria-label="Turn off PDF mode"
                    onClick={() => setPdfMode(false)}
                    className="ml-0.5 rounded-full px-1 hover:bg-rose-100 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ) : null}

              {codeMode ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-[11px] font-semibold text-violet-700">
                  <span>Code</span>
                  <button
                    type="button"
                    aria-label="Turn off code mode"
                    onClick={() => setCodeMode(false)}
                    className="ml-0.5 rounded-full px-1 hover:bg-violet-100 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ) : null}
              {webSearchEnabled ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold",
                    isDark
                      ? "border-sky-400/30 bg-sky-500/15 text-sky-300"
                      : "border-sky-200 bg-sky-50 text-sky-700",
                  )}
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3 shrink-0">
                    <circle cx="8" cy="8" r="6" />
                    <path d="M2 8h12M8 2a8.5 8.5 0 0 1 0 12M8 2a8.5 8.5 0 0 0 0 12" />
                  </svg>
                  <span>Web search</span>
                  <button
                    type="button"
                    aria-label="Turn off web search"
                    onClick={() => setWebSearchEnabled(false)}
                    className={cn(
                      "ml-0.5 rounded-full px-1 cursor-pointer",
                      isDark ? "hover:bg-sky-400/20" : "hover:bg-sky-100",
                    )}
                  >
                    ×
                  </button>
                </span>
              ) : null}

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

              {writeMode ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                  <span>Write or edit mode</span>
                  <button
                    type="button"
                    aria-label="Turn off write or edit mode"
                    onClick={() => setWriteMode(false)}
                    className="ml-0.5 rounded-full px-1 hover:bg-emerald-100 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ) : null}
            </div>
          ) : null}

          <form
            data-aura-composer=""
            onSubmit={handleSubmit}
            className={cn(
              "pointer-events-auto relative mx-auto flex w-full border transition-all duration-200 ease-out max-md:order-2 md:order-1",
              isDark
                ? "bg-[#212121] text-zinc-100 shadow-[0_6px_28px_rgba(0,0,0,0.42)] focus-within:border-white/25"
                : "bg-white shadow-[0_2px_6px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.06)] focus-within:border-[var(--accent-primary)]/45 focus-within:shadow-[0_4px_10px_rgba(0,0,0,0.05),0_16px_38px_rgba(0,0,0,0.09)]",
              isDraggingFiles
                ? "border-dashed border-[var(--accent-primary)] ring-4 ring-[var(--accent-primary)]/15"
                : isDark
                  ? "border-white/10"
                  : "border-black/[0.08]",
              pendingAttachments.length > 0
                ? "flex-col items-stretch rounded-2xl p-0"
                : messages.length === 0
                  ? "max-md:flex-row max-md:items-center max-md:gap-1 max-md:rounded-full max-md:px-2 max-md:py-1.5 md:flex-col md:items-stretch md:rounded-2xl md:p-0"
                  : "flex-row items-center gap-1 rounded-full px-2 py-1.5 md:items-end md:gap-1.5 md:px-3.5 md:py-2",
            )}
          >
            {isDraggingFiles ? (
              <div
                className={cn(
                  "pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-[inherit] backdrop-blur-xs",
                  isDark ? "bg-[#212121]/92" : "bg-white/92",
                )}
              >
                <span className={cn("text-xs font-semibold", isDark ? "text-sky-400" : "text-[var(--accent-primary)]")}>
                  {ui.dropHint}
                </span>
              </div>
            ) : null}
            {/* Hidden file input (no capture attribute so Android opens library + file picker) */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.csv,.md,.json"
              multiple
              className="sr-only"
              onChange={handleFileInputChange}
            />

            {/* Row 1 (expanded state only): Attachment Previews Strip */}
            {pendingAttachments.length > 0 ? (
              <div className="scrollbar-none flex w-full items-center gap-2.5 overflow-x-auto px-4 pt-3.5 pb-1">
                {pendingAttachments.map((att) => (
                  <div key={att.id} className="relative shrink-0 pt-1 pr-1">
                    {att.kind === "image" && att.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-16 w-16 rounded-2xl border border-black/5 object-cover shadow-sm"
                      />
                    ) : (
                      <div
                        className={cn(
                          "flex h-16 max-w-[220px] items-center gap-2.5 rounded-2xl border px-3 shadow-sm",
                          isDark
                            ? "border-white/10 bg-[#2B2B2B]"
                            : "border-black/[0.06] bg-neutral-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold tracking-wide ring-1",
                            isDark
                              ? "bg-[#212121] ring-white/10"
                              : "bg-white ring-black/[0.06]",
                            att.kind === "pdf"
                              ? isDark
                                ? "text-rose-400"
                                : "text-rose-600"
                              : isDark
                                ? "text-slate-200"
                                : "text-neutral-700",
                          )}
                        >
                          {att.kind === "pdf" ? "PDF" : "TXT"}
                        </span>
                        <div className="min-w-0">
                          <p className={cn("truncate text-xs font-medium", isDark ? "text-slate-100" : "text-neutral-800")}>
                            {att.name}
                          </p>
                          {att.sizeBytes ? (
                            <p className={cn("text-[10px]", isDark ? "text-slate-400" : "text-neutral-500")}>
                              {formatFileSize(att.sizeBytes)}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${att.name}`}
                      onClick={() => removePendingAttachment(att.id)}
                      className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-full border border-white bg-neutral-900/90 text-[11px] font-bold leading-none text-white shadow-sm transition hover:scale-105 hover:bg-neutral-900 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Single-row default layout OR Row 2+3 expanded layout using shared controls */}
            {(() => {
              const attachTrigger = (
                <div ref={attachMenuRef} className="relative shrink-0 self-center md:self-end">
                  <button
                    type="button"
                    disabled={loading}
                    aria-label="Add attachment or generate image"
                    aria-expanded={attachMenuOpen}
                    onClick={() => {
                      setModelMenuOpen(false);
                      setAttachMenuOpen((o) => !o);
                    }}
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition cursor-pointer disabled:opacity-40 md:h-10 md:w-10",
                      attachMenuOpen || imageMode || webSearchEnabled
                        ? isDark
                          ? "bg-sky-400/15 text-sky-400"
                          : "bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]"
                        : isDark
                          ? "text-slate-400 hover:bg-[#2B2B2B] hover:text-white"
                          : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900",
                    )}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-[18px] w-[18px]">
                      <path d="M10 4.25v11.5M4.25 10h11.5" />
                    </svg>
                  </button>

                  {attachMenuOpen ? (
                    <div
                      className={cn(
                        "aura-popover-in absolute bottom-full left-0 z-50 mb-3 flex w-56 origin-bottom-left flex-col gap-0.5 rounded-2xl border p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.22)] backdrop-blur-md",
                        isDark
                          ? "border-white/10 bg-[#212121]/95 text-[#E5E7EB]"
                          : "border-black/[0.06] bg-white/95",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className={cn(
                          "flex min-h-[40px] items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition cursor-pointer",
                          isDark
                            ? "text-slate-200 hover:bg-white/[0.07]"
                            : "text-neutral-800 hover:bg-neutral-100/80",
                        )}
                      >
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("h-4 w-4", isDark ? "text-slate-400" : "text-neutral-500")}>
                          <path d="M13.5 5.5l-6.2 6.2a2.2 2.2 0 1 0 3.1 3.1l6.4-6.4a3.6 3.6 0 1 0-5.1-5.1L5.2 9.8a5 5 0 0 0 7.1 7.1l4.6-4.6" />
                        </svg>
                        <span>Upload image / file</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          setWebSearchEnabled((v) => !v);
                          textareaRef.current?.focus();
                        }}
                        className={cn(
                          "flex min-h-[40px] items-center justify-between gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition cursor-pointer",
                          isDark
                            ? webSearchEnabled
                              ? "bg-sky-500/15 text-sky-300"
                              : "text-slate-200 hover:bg-white/[0.07]"
                            : webSearchEnabled
                              ? "bg-sky-50 text-sky-700 hover:bg-sky-100/70"
                              : "text-neutral-800 hover:bg-neutral-100/80",
                        )}
                      >
                        <span className="flex items-center gap-2.5">
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("h-4 w-4", webSearchEnabled ? (isDark ? "text-sky-300" : "text-sky-600") : isDark ? "text-slate-400" : "text-neutral-500")}>
                            <circle cx="10" cy="10" r="7" />
                            <path d="M3 10h14M10 3a10 10 0 0 1 0 14M10 3a10 10 0 0 0 0 14" />
                          </svg>
                          <span>Web search</span>
                        </span>
                        {webSearchEnabled ? (
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
                            <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                          </svg>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          setImageMode((v) => {
                            const next = !v;
                            if (next) setWriteMode(false);
                            return next;
                          });
                          textareaRef.current?.focus();
                        }}
                        className={cn(
                          "flex min-h-[40px] items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition cursor-pointer",
                          isDark
                            ? imageMode
                              ? "bg-white/10 text-sky-400"
                              : "text-slate-200 hover:bg-white/[0.07]"
                            : imageMode
                              ? "bg-neutral-100/80 text-[var(--accent-primary)] hover:bg-neutral-100/80"
                              : "text-neutral-800 hover:bg-neutral-100/80",
                        )}
                      >
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("h-4 w-4", isDark ? "text-slate-400" : "text-neutral-500")}>
                          <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
                          <circle cx="7" cy="8" r="1.4" />
                          <path d="M17.5 13l-3.8-3.8L6.5 16.5" />
                        </svg>
                        <span>{imageMode ? "Generating image" : "Generate image"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMenuOpen(false);
                          handleToggleIncognito();
                        }}
                        className={cn(
                          "flex min-h-[40px] items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition cursor-pointer",
                          isDark
                            ? isIncognito
                              ? "bg-white/10 text-white"
                              : "text-slate-200 hover:bg-white/[0.07]"
                            : isIncognito
                              ? "bg-neutral-100/80 text-neutral-900"
                              : "text-neutral-800 hover:bg-neutral-100/80",
                        )}
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={cn("h-4 w-4", isDark ? "text-slate-400" : "text-neutral-500")}>
                          <path d="M10.58 10.58A2 2 0 0 0 13.42 13.42" />
                          <path d="M9.88 4.24A10.94 10.94 0 0 1 12 4c5.05 0 9.27 3.11 11 7.5a11.77 11.77 0 0 1-2.16 3.19" />
                          <path d="M6.61 6.61A13.53 13.53 0 0 0 1 11.5C2.73 15.89 6.95 19 12 19a9.74 9.74 0 0 0 5.39-1.61" />
                          <path d="M2 2l20 20" />
                        </svg>
                        <span>{isIncognito ? "Incognito mode" : "Incognito chat"}</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              );

              const inputArea = (
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={handleTextareaChange}
                  onPaste={handleTextareaPaste}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage(input);
                    }
                  }}
                  placeholder={
                    speech.listening
                      ? ui.listeningPlaceholder
                      : isIncognito
                        ? "Ask Aura privately (not saved)..."
                        : pdfMode
                          ? "Describe the PDF document you want to create..."
                          : codeMode
                            ? "Describe the code you want to write or debug..."
                            : imageMode
                              ? "Describe the image you want to generate..."
                              : writeMode
                                ? "Paste text to edit or tell me what to write..."
                                : isMobileViewport
                                  ? "Ask Aura..."
                                  : messages.length === 0
                                    ? ui.emptyPlaceholder
                                    : ui.activePlaceholder
                  }
                  aria-label="Message Aura"
                  maxLength={4000}
                  className={cn(
                    "max-h-[160px] min-w-0 resize-none overflow-y-hidden bg-transparent text-base leading-relaxed placeholder:truncate placeholder:whitespace-nowrap outline-none disabled:opacity-60 md:text-[15px]",
                    isDark
                      ? "text-zinc-100 placeholder:text-zinc-400"
                      : "text-neutral-900 placeholder:text-neutral-400",
                    pendingAttachments.length > 0
                      ? "min-h-[40px] w-full px-4 pt-3.5 pb-1.5"
                      : messages.length === 0
                        ? "max-md:order-2 max-md:min-h-[36px] max-md:flex-1 max-md:px-2 max-md:py-1.5 md:min-h-[40px] md:w-full md:flex-none md:px-4 md:pt-3.5 md:pb-1.5"
                        : "min-h-[36px] flex-1 px-2 py-1.5 md:min-h-[40px] md:px-1 md:py-2",
                  )}
                />
              );

              const hasText = input.trim().length > 0;
              const hideComposerExtras = hasText && !speech.listening;

              const rightControls = (
                <div className="flex shrink-0 items-center gap-1 self-center md:self-end">
                  <div
                    className={cn(
                      "flex items-center transition-all duration-150",
                      hideComposerExtras
                        ? "pointer-events-none max-w-0 scale-95 gap-0 overflow-hidden opacity-0"
                        : "max-w-[300px] scale-100 gap-1 opacity-100",
                    )}
                  >
                      <div ref={modelMenuRef} className="relative hidden md:block">
                        <button
                          type="button"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            setModelMenuOpen((o) => !o);
                          }}
                          aria-label="Select model"
                          aria-expanded={modelMenuOpen}
                          className={cn(
                            "inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[12.5px] font-medium transition sm:px-2.5 sm:text-[13px] cursor-pointer",
                            isDark
                              ? modelMenuOpen
                                ? "bg-[#2B2B2B] text-white"
                                : "text-slate-300 hover:bg-[#2B2B2B] hover:text-white"
                              : modelMenuOpen
                                ? "bg-neutral-100 text-neutral-900"
                                : "text-neutral-600 hover:bg-neutral-100/80 hover:text-neutral-900",
                          )}
                        >
                          <AuraAgentIcon agentId={selectedAgent} dark={isDark} compact />
                          <span>
                            {AURA_AGENT_OPTIONS.find((m) => m.id === selectedAgent)?.label ??
                              "Auto"}
                          </span>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 20 20"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className={cn(
                              "h-3.5 w-3.5 transition-transform duration-150",
                              isDark ? "text-slate-400" : "text-neutral-400",
                              modelMenuOpen ? "rotate-180" : "",
                            )}
                          >
                            <path d="M5.5 7.5L10 12l4.5-4.5" />
                          </svg>
                        </button>

                        {modelMenuOpen ? (
                          <>
                            <div
                              aria-hidden="true"
                              onClick={() => setModelMenuOpen(false)}
                              className="fixed inset-0 z-40 bg-black/30 md:hidden"
                            />
                            <div
                              role="menu"
                              aria-label="Choose model"
                              className={cn(
                                "aura-popover-in fixed inset-x-3 bottom-24 z-50 max-h-[60vh] overflow-y-auto rounded-2xl border p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.28)] md:absolute md:inset-x-auto md:bottom-full md:right-0 md:mb-3 md:max-h-none md:w-64 md:origin-bottom-right md:overflow-visible md:backdrop-blur-md",
                                isDark
                                  ? "border-white/10 bg-[#1B1F27] md:bg-[#212121]/95"
                                  : "border-black/[0.08] bg-white md:bg-white/95",
                              )}
                            >
                            {AURA_AGENT_OPTIONS.map((opt) => {
                              const active = opt.id === selectedAgent;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="menuitemradio"
                                  aria-checked={active}
                                  onClick={() => handleSelectAgent(opt.id)}
                                  className={cn(
                                    "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer",
                                    isDark
                                      ? active
                                        ? "border-white/15 bg-white/10 text-white"
                                        : "border-transparent text-slate-200 hover:bg-white/[0.06]"
                                      : active
                                        ? "border-black/[0.08] bg-neutral-100/90 text-neutral-900"
                                        : "border-transparent text-neutral-800 hover:bg-neutral-100/60",
                                  )}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={cn(
                                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                                      isDark
                                        ? "bg-[#2B2B2B] shadow-[0_2px_8px_rgba(0,0,0,0.28)]"
                                        : "bg-white shadow-[0_2px_8px_rgba(0,0,0,0.06)]",
                                    )}
                                  >
                                    <AuraAgentIcon agentId={opt.id} dark={isDark} />
                                  </span>
                                  <span className="flex min-w-0 flex-1 flex-col">
                                    <span
                                      className={cn(
                                        "text-[13.5px] font-semibold leading-snug",
                                        isDark ? "text-slate-100" : "text-neutral-900",
                                      )}
                                    >
                                      {opt.label}
                                    </span>
                                    <span
                                      className={cn(
                                        "text-[11.5px] leading-snug",
                                        isDark ? "text-slate-400" : "text-neutral-500",
                                      )}
                                    >
                                      {opt.hint}
                                    </span>
                                  </span>
                                  {active ? (
                                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cn("h-4 w-4 shrink-0", isDark ? "text-sky-400" : "text-[var(--accent-primary)]")}>
                                      <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                                    </svg>
                                  ) : null}
                                </button>
                              );
                            })}
                            </div>
                          </>
                        ) : null}
                      </div>

                      <span
                        aria-hidden="true"
                        className={cn(
                          "mx-0.5 hidden h-4 w-px shrink-0 md:mx-1 md:block",
                          isDark ? "bg-white/10" : "bg-neutral-200",
                        )}
                      />

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void liveVoice.startCall()}
                        aria-label="Start Live Voice call"
                        title="Live Voice call"
                        className={cn(
                          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 cursor-pointer max-md:order-2 md:order-none md:h-10 md:w-10",
                          isDark
                            ? "text-slate-400 hover:bg-[#2B2B2B] hover:text-white"
                            : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900",
                        )}
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                          <path d="M4 13a8 8 0 0 1 16 0" />
                          <rect x="3" y="13" width="3.5" height="6" rx="1.5" />
                          <rect x="17.5" y="13" width="3.5" height="6" rx="1.5" />
                        </svg>
                      </button>

                  <button
                    type="button"
                    disabled={loading && !speech.listening}
                    onClick={handleToggleMic}
                    aria-label={speech.listening ? "Stop voice typing" : "Voice typing"}
                    title={speech.listening ? "Listening… tap to stop" : "Voice typing"}
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 cursor-pointer max-md:order-1 md:order-none md:h-10 md:w-10",
                      speech.listening
                        ? "animate-pulse bg-[var(--accent-primary)] text-white ring-4 ring-[var(--accent-primary)]/25"
                        : isDark
                          ? "text-slate-400 hover:bg-[#2B2B2B] hover:text-white"
                          : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900",
                    )}
                  >
                    {speech.listening ? (
                      <span className="h-3 w-3 rounded-[3px] bg-white" aria-hidden="true" />
                    ) : (
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                        <rect x="9" y="2.5" width="6" height="11" rx="3" />
                        <path d="M5 10.5a7 7 0 0 0 14 0" />
                        <path d="M12 17.5V21" />
                      </svg>
                    )}
                  </button>
                  </div>

                  {loading && !speech.listening ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      className={cn(
                        "ml-0.5 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition cursor-pointer",
                        isDark
                          ? "bg-[#2B2B2B] text-slate-100 hover:bg-[#323846]"
                          : "bg-neutral-100 text-neutral-900 hover:bg-neutral-200",
                      )}
                    >
                      <span
                        className={cn("h-2.5 w-2.5 rounded-[2px]", isDark ? "bg-slate-100" : "bg-neutral-900")}
                        aria-hidden="true"
                      />
                      {ui.stop}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={(!input.trim() && pendingAttachments.length === 0) || loading}
                      aria-label={ui.send}
                      aria-hidden={!input.trim() && pendingAttachments.length === 0}
                      tabIndex={input.trim() || pendingAttachments.length > 0 ? 0 : -1}
                      className={cn(
                        "flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.22)] transition-all duration-200 ease-out cursor-pointer md:h-10",
                        isDark
                          ? "bg-white text-[#191919] hover:bg-slate-200"
                          : "bg-[#241B29] text-white hover:bg-[#19121C]",
                        input.trim() || pendingAttachments.length > 0
                          ? "ml-0.5 w-9 scale-100 opacity-100 md:w-10"
                          : "pointer-events-none ml-0 w-0 scale-75 opacity-0",
                      )}
                    >
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
                        <path d="M10 15.5V4.5" />
                        <path d="M5.5 9L10 4.5L14.5 9" />
                      </svg>
                    </button>
                  )}
                </div>
              );

              if (pendingAttachments.length > 0) {
                return (
                  <>
                    {/* Row 2: Full-width auto-growing textarea */}
                    {inputArea}
                    {/* Row 3: Controls bar */}
                    <div className="flex w-full items-center justify-between gap-2 px-3 pb-2.5 pt-1">
                      {attachTrigger}
                      {rightControls}
                    </div>
                  </>
                );
              }

              if (messages.length === 0) {
                return (
                  <>
                    {inputArea}
                    {/* Mobile (< md): single-row pill; Desktop (md+): 2-row card */}
                    <div className="contents md:flex md:w-full md:items-center md:justify-between md:gap-2 md:px-3 md:pb-2.5 md:pt-1">
                      <div className="max-md:order-1 md:order-none">{attachTrigger}</div>
                      <div className="max-md:order-3 md:order-none">{rightControls}</div>
                    </div>
                  </>
                );
              }

              return (
                <>
                  {attachTrigger}
                  {inputArea}
                  {rightControls}
                </>
              );
            })()}
          </form>
          {messages.length === 0 ? (
            <div className="pointer-events-auto max-md:order-1 max-md:mb-1.5 max-md:grid max-md:w-full max-md:max-w-[330px] max-md:grid-cols-2 max-md:gap-2 md:order-2 md:mt-2 md:flex md:flex-wrap md:justify-center md:gap-2">
              <button
                type="button"
                aria-pressed={pdfMode}
                onClick={() => {
                  const next = !pdfMode;
                  setPdfMode(next);
                  if (next) {
                    setCodeMode(false);
                    setWriteMode(false);
                    setImageMode(false);
                  }
                  textareaRef.current?.focus({ preventScroll: true });
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  pdfMode
                    ? isDark
                      ? "border-rose-400/50 bg-rose-500/15 text-rose-200 ring-1 ring-rose-400/30"
                      : "border-rose-300 bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                    : isDark
                      ? "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                      : "border-zinc-200/80 bg-white/80 text-zinc-700 hover:bg-white",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M5.5 2.5h6l4 4v11a1.5 1.5 0 0 1-1.5 1.5h-8.5A1.5 1.5 0 0 1 4 17.5V4a1.5 1.5 0 0 1 1.5-1.5Z" />
                  <path d="M11.5 2.5v4h4M7.5 11.5h5M7.5 14.5h3.5" />
                </svg>
                <span>Create PDF</span>
              </button>

              <button
                type="button"
                aria-pressed={codeMode}
                onClick={() => {
                  const next = !codeMode;
                  setCodeMode(next);
                  if (next) {
                    setPdfMode(false);
                    setWriteMode(false);
                    setImageMode(false);
                  }
                  textareaRef.current?.focus({ preventScroll: true });
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  codeMode
                    ? isDark
                      ? "border-violet-400/50 bg-violet-500/15 text-violet-200 ring-1 ring-violet-400/30"
                      : "border-violet-300 bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                    : isDark
                      ? "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                      : "border-zinc-200/80 bg-white/80 text-zinc-700 hover:bg-white",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M7 6.5L3.5 10 7 13.5M13 6.5L16.5 10 13 13.5M11.2 4.5l-2.4 11" />
                </svg>
                <span>Code</span>
              </button>

              <button
                type="button"
                aria-pressed={writeMode}
                onClick={() => {
                  const next = !writeMode;
                  setWriteMode(next);
                  if (next) {
                    setPdfMode(false);
                    setCodeMode(false);
                    setImageMode(false);
                  }
                  textareaRef.current?.focus({ preventScroll: true });
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  writeMode
                    ? isDark
                      ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-400/30"
                      : "border-emerald-300 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : isDark
                      ? "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                      : "border-zinc-200/80 bg-white/80 text-zinc-700 hover:bg-white",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5Z" />
                </svg>
                <span>Write or Edit</span>
              </button>

              <button
                type="button"
                aria-pressed={imageMode}
                onClick={() => {
                  const next = !imageMode;
                  setImageMode(next);
                  if (next) {
                    setPdfMode(false);
                    setCodeMode(false);
                    setWriteMode(false);
                  }
                  textareaRef.current?.focus({ preventScroll: true });
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  imageMode
                    ? isDark
                      ? "border-indigo-400/50 bg-indigo-500/15 text-indigo-200 ring-1 ring-indigo-400/30"
                      : "border-indigo-300 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                    : isDark
                      ? "border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                      : "border-zinc-200/80 bg-white/80 text-zinc-700 hover:bg-white",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <rect x="3" y="3.5" width="14" height="13" rx="2" />
                  <circle cx="7.5" cy="8" r="1.3" />
                  <path d="M4.5 14.5l4-4 3 3 2.5-2.5 2 3.5" />
                </svg>
                <span>Generate Image</span>
              </button>
            </div>
          ) : null}

          <p
            className={cn(
              "pointer-events-auto order-3 hidden w-full px-2 text-center text-[11px] font-medium md:block",
              isDark ? "text-zinc-500" : "text-neutral-400",
            )}
          >
            {ui.disclaimer}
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
            className={cn(
              "flex h-full w-full max-w-[340px] flex-col border-l shadow-2xl md:backdrop-blur-xl",
              isDark
                ? "border-white/10 bg-[#13161C]/98 text-[#E5E7EB]"
                : "border-[var(--divider)] bg-white/98",
            )}
          >
            <div
              className={cn(
                "flex items-center justify-between gap-2 border-b px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3.5",
                isDark ? "border-white/10" : "border-[var(--divider)]/70",
              )}
            >
              <div>
                <h2 className={cn("font-heading text-lg font-medium", isDark ? "text-[#E5E7EB]" : "text-ink")}>
                  Chat History
                </h2>
                <p className={cn("text-[11px]", isDark ? "text-slate-400" : "text-muted")}>
                  Saved on this device · {conversations.length}{" "}
                  {conversations.length === 1 ? "thread" : "threads"}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close chat history"
                onClick={() => setHistoryOpen(false)}
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-full transition cursor-pointer",
                  isDark
                    ? "text-slate-400 hover:bg-[#232834] hover:text-white"
                    : "text-muted hover:bg-[var(--paper)] hover:text-ink",
                )}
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
                          isDark
                            ? isActive
                              ? "border-sky-400/40 bg-sky-400/10"
                              : "border-transparent hover:border-white/10 hover:bg-white/[0.05]"
                            : isActive
                              ? "border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/8"
                              : "border-transparent hover:border-[var(--divider)] hover:bg-[var(--paper)]/70",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectConversation(conv)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <p className={cn("truncate text-xs font-semibold", isDark ? "text-slate-100" : "text-ink")}>
                            {conv.title}
                          </p>
                          <p className={cn("mt-0.5 text-[10px]", isDark ? "text-slate-400" : "text-muted")}>
                            {conv.messages.length} msgs · {formatConversationDate(conv.updatedAt)}
                          </p>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete conversation ${conv.title}`}
                          onClick={() => handleDeleteConversation(conv.id)}
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition hover:bg-danger-bg hover:text-danger cursor-pointer",
                            isDark ? "text-slate-400" : "text-muted",
                          )}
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

      <ShareChatModal
        open={shareOpen}
        title={activeChatTitle}
        messages={messages.map((m) => ({
          role: m.role,
          content: m.content,
          ...(m.protocolFilename ? { protocolFilename: m.protocolFilename } : {}),
        }))}
        dark={isDark}
        onClose={() => setShareOpen(false)}
        onNotify={(message, tone) => show({ message, tone: tone ?? "neutral" })}
      />

      <ToastViewport toasts={toasts} onDismiss={dismiss} />

      {activeArtifact ? (
        <ArtifactPreviewPanel
          artifact={activeArtifact}
          openArtifacts={openArtifacts.length > 0 ? openArtifacts : [activeArtifact]}
          allArtifacts={allArtifacts}
          widthPx={panelWidthPx}
          dark={isDark}
          onWidthChange={setPanelWidthPx}
          onSelectArtifact={handleOpenArtifact}
          onCloseTab={handleCloseArtifactTab}
          onClose={handleCloseArtifactDrawer}
          onNotify={(message, tone) => show({ message, tone: tone ?? "neutral" })}
        />
      ) : null}
    </div>
  );
}
