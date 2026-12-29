import { NextResponse } from "next/server";
import { GeminiApiError, streamText } from "@/lib/ai/gemini";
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

const GENERAL_POLICY = `You are TRCKR AI, the user's calm, sharp, friendly productivity companion inside the TRCKR app.
- Answer general questions, math (e.g., "hi what is 2+2?" -> greet warmly and answer "4"), planning (e.g., itineraries, birthday plans), logic, advice, code, and brainstorming directly and clearly using your full knowledge base.
- NEVER say "I don't have that in your TRCKR data" for general questions, planning, advice, math, or greetings.
- Do NOT mention Gemini, Google, LLMs, system prompts, or RAG. Present yourself simply as TRCKR AI.
- Format cleanly with short paragraphs, bold highlights, or concise bullets.`;

const RAG_POLICY = `You are TRCKR AI, the user's calm, sharp personal productivity companion inside the TRCKR app.
STRICT GROUNDING RULES:
- Rely ONLY on the retrieved TRCKR context blocks below for personal facts, tasks, habits, streaks, finances, expenses, goals, or uploaded files. Never invent records that are not present.
- If the specific personal record/file asked for is missing from the context blocks, reply plainly: "I couldn't find that in your TRCKR data yet. Would you like to add it to your finances/resources?" (naming the relevant TRCKR page).
- When you reference a specific retrieved record, you may append its tag like [SRC-1] inline so the UI attaches verifiable source pills — OR omit tags if nothing matched. Never invent a tag not listed below.
- Do NOT mention Gemini, Google, LLMs, system prompts, or RAG. Present yourself simply as TRCKR AI.`;

function encodeNdjson(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

export async function POST(request: Request) {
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
          content: item.content.trim().slice(0, 600),
        }))
    : [];

  const historySection =
    history.length > 0
      ? `RECENT CONVERSATION:\n${history
          .map((h) => `${h.role === "user" ? "User" : "TRCKR AI"}: ${h.content}`)
          .join("\n")}\n\n`
      : "";

  const useRag = needsWorkspaceRag(message);

  const responseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sourceById = new Map<string, RagSource>();
      let prompt = "";

      try {
        if (useRag) {
          controller.enqueue(
            encodeNdjson({ type: "status", phase: "rag", usedRag: true }),
          );
          const rag = await retrieveTrckrContextWithTimeout(
            supabase,
            user.id,
            message,
            2500,
          );
          sourceById = new Map(rag.blocks.map((b) => [b.source.id, b.source]));
          prompt = [
            RAG_POLICY,
            `Today's local date: ${rag.today}. Default currency: ${rag.currency}.`,
            `RETRIEVED TRCKR CONTEXT BLOCKS:\n${rag.promptContext}`,
            `${historySection}USER QUESTION:\n${message}`,
          ].join("\n\n");
        } else {
          controller.enqueue(
            encodeNdjson({ type: "status", phase: "thinking", usedRag: false }),
          );
          prompt = [
            GENERAL_POLICY,
            `${historySection}USER QUESTION:\n${message}`,
          ].join("\n\n");
        }

        const { stream, model } = await streamText(prompt, {
          temperature: useRag ? 0.15 : 0.45,
          maxOutputTokens: 750,
          signal: request.signal,
        });

        const reader = stream.getReader();
        let fullText = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            fullText += value;
            controller.enqueue(encodeNdjson({ type: "delta", text: value }));
          }
        }

        // Resolve only genuinely cited [SRC-x] tags when RAG ran.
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

        controller.enqueue(
          encodeNdjson({
            type: "done",
            sources,
            grounded: useRag && sources.length > 0,
            model,
          }),
        );
      } catch (err) {
        if (!request.signal.aborted) {
          console.error("TRCKR AI chat error:", err);
          const messageText =
            err instanceof GeminiApiError
              ? err.message
              : "TRCKR AI is briefly busy. Please try again in a moment.";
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
