import { NextResponse } from "next/server";
import { FAST_CHAT_MODELS, GeminiApiError, streamText } from "@/lib/ai/gemini";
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

const GENERAL_POLICY = `You are Aura, a calm, crisp personal AI assistant and productivity companion. Answer general questions, math, planning, advice, and brainstorming directly using your knowledge. Never claim data is missing for general queries. Do not mention Gemini, Google, or LLMs. Keep answers clean and concise.`;

const RAG_POLICY = `You are Aura, the user's personal AI assistant. Use ONLY the retrieved context blocks below for personal tasks, habits, streaks, finances, goals, or resources. Never invent missing records. If a requested personal record is absent, reply: "I couldn't find that in your Aura data yet." and name the relevant page. Append inline tags like [SRC-1] for records you cite. Do not mention Gemini, Google, or RAG.`;

function encodeNdjson(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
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

  let body: { message?: unknown; history?: unknown };
  try {
    body = (await request.json()) as { message?: unknown; history?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return NextResponse.json({ error: "Enter a message first." }, { status: 400 });
  }
  if (message.length > 1500) {
    return NextResponse.json(
      { error: "Keep messages under 1,500 characters." },
      { status: 400 },
    );
  }

  const history: ChatTurnInput[] = Array.isArray(body.history)
    ? body.history
        .filter(
          (item): item is ChatTurnInput =>
            Boolean(item) &&
            typeof item === "object" &&
            ((item as ChatTurnInput).role === "user" ||
              (item as ChatTurnInput).role === "assistant") &&
            typeof (item as ChatTurnInput).content === "string",
        )
        .slice(-6)
        .map((item) => ({
          role: item.role,
          content: item.content.trim().slice(0, 500),
        }))
    : [];

  const historySection =
    history.length > 0
      ? `HISTORY:\n${history
          .map((h) => `${h.role === "user" ? "User" : "AI"}: ${h.content}`)
          .join("\n")}\n\n`
      : "";

  const useRag = needsWorkspaceRag(message);

  const responseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sourceById = new Map<string, RagSource>();
      let prompt = "";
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
          prompt = [
            RAG_POLICY,
            `Date: ${rag.today} | Currency: ${rag.currency}`,
            `CONTEXT:\n${rag.promptContext}`,
            `${historySection}USER: ${message}`,
          ].join("\n\n");
        } else {
          controller.enqueue(
            encodeNdjson({ type: "status", phase: "thinking", usedRag: false }),
          );
          prompt = [
            GENERAL_POLICY,
            `${historySection}USER: ${message}`,
          ].join("\n\n");
        }

        const { stream, model } = await streamText(prompt, {
          models: FAST_CHAT_MODELS,
          thinkingLevel: useRag ? "low" : "minimal",
          temperature: useRag ? 0.15 : 0.4,
          maxOutputTokens: 1024,
          timeoutMs: 8000,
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
        console.info("[ai/chat] timing", {
          useRag,
          model: modelUsed,
          ragMs,
          firstTokenMs,
          totalMs,
        });

        controller.enqueue(
          encodeNdjson({
            type: "done",
            sources,
            grounded: useRag && sources.length > 0,
            model: modelUsed,
          }),
        );
      } catch (err) {
        const totalMs = Date.now() - turnStartMs;
        if (!request.signal.aborted) {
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
