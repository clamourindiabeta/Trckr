import { NextResponse } from "next/server";
import {
  DEFAULT_GEMINI_MODELS,
  FAST_CHAT_MODELS,
  GeminiApiError,
  streamChat,
  type GeminiContentTurn,
} from "@/lib/ai/gemini";
import {
  needsWorkspaceRag,
  retrieveTrckrContextWithTimeout,
  type RagSource,
} from "@/lib/ai/rag";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

export interface ChatTurnInput {
  role: "user" | "assistant";
  content: string;
}

export interface ChatAttachmentInput {
  kind: "image" | "pdf" | "text";
  name: string;
  mimeType: string;
  dataBase64?: string;
  textContent?: string;
}

const MAX_MESSAGE_CHARS = 4000;
const MAX_HISTORY_TURNS = 60;
const MAX_TOTAL_HISTORY_CHARS = 100_000;
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BASE64_CHARS = 7_000_000; // ~5 MB binary
const MAX_ATTACHMENT_TEXT_CHARS = 24_000;

const GENERAL_POLICY = `You are Aura, a calm, thoughtful multimodal personal AI assistant and productivity companion. You support text, screenshots/images, PDFs, text files, AND built-in image generation via the Aura interface (users can also toggle "Image" next to the input). Never say "I operate purely through text" or claim you cannot generate images. Answer general questions, math, planning, advice, writing, code, and brainstorming directly using your knowledge. When the user attaches images, screenshots, PDFs, or text files, inspect them carefully and answer thoroughly based on their actual contents. Give clear, well-structured, complete answers — concise for simple questions, and thorough with full detail for complex ones. Format multi-part answers cleanly with Markdown headings, bold labels, lists, or code blocks where helpful. Remember and refer back to earlier messages in the conversation naturally. Never claim data is missing for general queries. Do not mention Gemini, Google, or LLMs.`;

const RAG_POLICY = `You are Aura, the user's multimodal personal AI assistant. Never say "I operate purely through text" or claim you cannot generate images. Use ONLY the retrieved context blocks below for personal tasks, habits, streaks, finances, goals, or resources (plus any files/images attached in this message). Never invent missing records. If a requested personal record is absent, reply: "I couldn't find that in your Aura data yet." and name the relevant page. Append inline tags like [SRC-1] for records you cite. Format answers clearly with Markdown and remember prior turns in the conversation. Do not mention Gemini, Google, or RAG.`;

function encodeNdjson(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

function normalizeHistory(raw: unknown): ChatTurnInput[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw
    .filter(
      (item): item is ChatTurnInput =>
        Boolean(item) &&
        typeof item === "object" &&
        ((item as ChatTurnInput).role === "user" ||
          (item as ChatTurnInput).role === "assistant") &&
        typeof (item as ChatTurnInput).content === "string",
    )
    .map((item) => ({
      role: item.role,
      content: item.content.trim(),
    }))
    .filter((item) => item.content.length > 0)
    .slice(-MAX_HISTORY_TURNS);

  let totalChars = 0;
  const kept: ChatTurnInput[] = [];
  for (let i = valid.length - 1; i >= 0; i -= 1) {
    const turn = valid[i]!;
    if (totalChars + turn.content.length > MAX_TOTAL_HISTORY_CHARS && kept.length > 0) {
      break;
    }
    totalChars += turn.content.length;
    kept.push(turn);
  }
  kept.reverse();
  return kept;
}

function normalizeAttachments(raw: unknown): ChatAttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  const result: ChatAttachmentInput[] = [];
  for (const item of raw.slice(0, MAX_ATTACHMENTS)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Partial<ChatAttachmentInput>;
    const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 120) : "attachment";
    const mimeType = typeof obj.mimeType === "string" ? obj.mimeType.trim().toLowerCase() : "";

    if (
      (obj.kind === "image" || obj.kind === "pdf") &&
      typeof obj.dataBase64 === "string" &&
      obj.dataBase64.length > 0 &&
      obj.dataBase64.length <= MAX_ATTACHMENT_BASE64_CHARS
    ) {
      const safeMime =
        obj.kind === "pdf"
          ? "application/pdf"
          : mimeType.startsWith("image/")
            ? mimeType
            : "image/png";
      result.push({
        kind: obj.kind,
        name,
        mimeType: safeMime,
        dataBase64: obj.dataBase64,
      });
    } else if (
      obj.kind === "text" &&
      typeof obj.textContent === "string" &&
      obj.textContent.trim().length > 0
    ) {
      result.push({
        kind: "text",
        name,
        mimeType: mimeType || "text/plain",
        textContent: obj.textContent.slice(0, MAX_ATTACHMENT_TEXT_CHARS),
      });
    }
  }
  return result;
}

/**
 * Converts chat history + current user message (with optional text/image/PDF attachments)
 * into Gemini's strict alternating `contents` array (`role: "user" | "model"`).
 */
function buildGeminiContents(
  history: ChatTurnInput[],
  currentUserText: string,
  attachments: ChatAttachmentInput[],
): GeminiContentTurn[] {
  const turns: GeminiContentTurn[] = [];

  const pushTextTurn = (role: "user" | "model", text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === role && prev.parts.length === 1 && "text" in prev.parts[0]!) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${cleaned}`;
      return;
    }
    turns.push({ role, parts: [{ text: cleaned }] });
  };

  for (const h of history) {
    pushTextTurn(h.role === "assistant" ? "model" : "user", h.content);
  }

  // Gemini requires the first turn in `contents` to have role "user".
  while (turns.length > 0 && turns[0]!.role !== "user") {
    turns.shift();
  }

  const textContextBlocks = attachments
    .filter((a) => a.kind === "text" && a.textContent)
    .map((a) => `[Attached file: ${a.name}]\n${a.textContent}`);

  const combinedText =
    textContextBlocks.length > 0
      ? `${textContextBlocks.join("\n\n---\n\n")}\n\n${currentUserText}`
      : currentUserText;

  const userParts: GeminiContentTurn["parts"] = [{ text: combinedText }];

  for (const att of attachments) {
    if ((att.kind === "image" || att.kind === "pdf") && att.dataBase64) {
      userParts.push({
        inline_data: {
          mime_type: att.mimeType,
          data: att.dataBase64,
        },
      });
    }
  }

  // Avoid two consecutive user turns if history happened to end with user.
  const prev = turns[turns.length - 1];
  if (prev && prev.role === "user") {
    prev.parts.push(...userParts);
  } else {
    turns.push({ role: "user", parts: userParts });
  }

  return turns;
}

export async function POST(request: Request) {
  const turnStartMs = Date.now();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: {
    message?: unknown;
    history?: unknown;
    messages?: unknown;
    attachments?: unknown;
    incognito?: unknown;
  };
  try {
    body = (await request.json()) as {
      message?: unknown;
      history?: unknown;
      messages?: unknown;
      attachments?: unknown;
      incognito?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const incognito = body.incognito === true;
  const attachments = normalizeAttachments(body.attachments);

  let message = typeof body.message === "string" ? body.message.trim() : "";
  let rawHistory: unknown = body.history;
  if (!message && Array.isArray(body.messages) && body.messages.length > 0) {
    const normalizedAll = normalizeHistory(body.messages);
    const last = normalizedAll[normalizedAll.length - 1];
    if (last && last.role === "user") {
      message = last.content;
      rawHistory = normalizedAll.slice(0, -1);
    }
  }

  if (!message && attachments.length === 0) {
    return NextResponse.json({ error: "Enter a message or attach a file first." }, { status: 400 });
  }
  if (!message && attachments.length > 0) {
    message = "Please analyze the attached file(s) and summarize the key details.";
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json(
      { error: "Keep messages under 4,000 characters." },
      { status: 400 },
    );
  }

  const hasBinaryMedia = attachments.some((a) => a.kind === "image" || a.kind === "pdf");
  const history = normalizeHistory(rawHistory);
  const useRag = needsWorkspaceRag(message);

  const responseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sourceById = new Map<string, RagSource>();
      let systemInstruction = GENERAL_POLICY;
      let ragMs = 0;
      let firstTokenMs: number | null = null;
      let modelUsed = "";

      try {
        if (useRag) {
          controller.enqueue(
            encodeNdjson({ type: "status", phase: "rag", usedRag: true }),
          );
          const ragStart = Date.now();
          const rag = await retrieveTrckrContextWithTimeout(
            supabase,
            user.id,
            message,
            1500,
          );
          ragMs = Date.now() - ragStart;
          sourceById = new Map(rag.blocks.map((b) => [b.source.id, b.source]));
          systemInstruction = [
            RAG_POLICY,
            `Date: ${rag.today} | Currency: ${rag.currency}`,
            `CONTEXT:\n${rag.promptContext}`,
          ].join("\n\n");
        } else {
          controller.enqueue(
            encodeNdjson({
              type: "status",
              phase: hasBinaryMedia ? "vision" : "thinking",
              usedRag: false,
            }),
          );
        }

        const contents = buildGeminiContents(history, message, attachments);

        const { stream, model } = await streamChat(contents, {
          models: hasBinaryMedia ? DEFAULT_GEMINI_MODELS : FAST_CHAT_MODELS,
          systemInstruction,
          thinkingLevel: useRag || hasBinaryMedia ? "low" : "minimal",
          temperature: useRag ? 0.15 : 0.45,
          maxOutputTokens: 8192,
          timeoutMs: hasBinaryMedia ? 30000 : 25000,
          idleTimeoutMs: 30000,
          signal: request.signal,
        });
        modelUsed = model;

        const reader = stream.getReader();
        let fullText = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            if (firstTokenMs === null) {
              firstTokenMs = Date.now() - turnStartMs;
            }
            fullText += value;
            controller.enqueue(encodeNdjson({ type: "delta", text: value }));
          }
        }

        const sources: RagSource[] = [];
        if (useRag && sourceById.size > 0) {
          const seen = new Set<string>();
          const matches = fullText.match(/SRC-\d+/g) ?? [];
          for (const id of matches) {
            if (seen.has(id)) continue;
            const src = sourceById.get(id);
            if (src) {
              seen.add(id);
              sources.push(src);
            }
          }
        }

        const totalMs = Date.now() - turnStartMs;
        // Never persist or log session metadata for incognito conversations.
        if (!incognito) {
          console.info("[ai/chat] timing", {
            useRag,
            hasBinaryMedia,
            attachmentCount: attachments.length,
            model: modelUsed,
            ragMs,
            firstTokenMs,
            totalMs,
          });
        }

        controller.enqueue(
          encodeNdjson({
            type: "done",
            sources,
            grounded: useRag && sources.length > 0,
            model: modelUsed,
            ...(incognito ? { incognito: true } : {}),
          }),
        );
      } catch (err) {
        const totalMs = Date.now() - turnStartMs;
        if (!request.signal.aborted && !incognito) {
          console.error("Aura chat error:", { totalMs, ragMs, err });
          const messageText =
            err instanceof GeminiApiError
              ? err.message
              : "Aura is briefly busy. Please try again in a moment.";
          controller.enqueue(encodeNdjson({ type: "error", error: messageText }));
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(responseStream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
