import { NextResponse } from "next/server";
import { GeminiApiError, generateJson } from "@/lib/ai/gemini";
import { retrieveTrckrContext, type RagSource } from "@/lib/ai/rag";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

export interface ChatTurnInput {
  role: "user" | "assistant";
  content: string;
}

export interface TrckrChatResponse {
  answer: string;
  sources: RagSource[];
  grounded: boolean;
  model: string;
}

const ANTI_HALLUCINATION_POLICY = `You are TRCKR AI, the user's calm, concise personal planning assistant inside the TRCKR app.
STRICT GROUNDING & ANTI-HALLUCINATION RULES:
1. Answer ONLY using the retrieved TRCKR context blocks below. Never invent tasks, expenses, dates, numbers, file contents, folders, streaks, or policies that are NOT explicitly present in those context blocks.
2. When the user asks about something that is NOT in the retrieved context blocks (for example, a file whose contents were not indexed, a non-existent folder/task, external trivia, or missing records), reply plainly:
   "I don't have that in your TRCKR data yet."
   and add one short sentence naming which TRCKR page (Tasks, Habits, Finances, Goals, or Resources) they can add it to. Set "grounded": false and "citedIds": [].
3. For grounded answers, cite the exact source IDs you used (e.g. ["SRC-1", "SRC-4"]) in "citedIds". Never invent an ID that is not listed below.
4. Do NOT mention Gemini, Google, LLMs, prompts, or RAG. Present yourself simply as TRCKR AI.
5. Keep formatting crisp and readable using concise bullet points or bold totals where helpful. Do not use emojis.`;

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

  try {
    const rag = await retrieveTrckrContext(supabase, user.id, message);
    const sourceById = new Map(rag.blocks.map((b) => [b.source.id, b.source]));

    const historySection =
      history.length > 0
        ? `RECENT CONVERSATION:\n${history
            .map((h) => `${h.role === "user" ? "User" : "TRCKR AI"}: ${h.content}`)
            .join("\n")}\n\n`
        : "";

    const prompt = [
      ANTI_HALLUCINATION_POLICY,
      `Today's local date: ${rag.today}. Default currency: ${rag.currency}.`,
      `RETRIEVED TRCKR CONTEXT BLOCKS:\n${rag.promptContext}`,
      `${historySection}USER QUESTION:\n${message}`,
    ].join("\n\n");

    const res = await generateJson<{
      answer?: string;
      citedIds?: string[];
      grounded?: boolean;
    }>(
      prompt,
      '{"answer":"Concise grounded markdown reply.","citedIds":["SRC-1","SRC-2"],"grounded":true}',
      { temperature: 0.15, maxOutputTokens: 650 },
    );

    const answer =
      typeof res.data?.answer === "string" && res.data.answer.trim()
        ? res.data.answer.trim()
        : "I don't have that in your TRCKR data yet.";

    const rawCited = Array.isArray(res.data?.citedIds) ? res.data.citedIds : [];
    const seen = new Set<string>();
    const sources: RagSource[] = [];
    for (const id of rawCited) {
      if (typeof id !== "string" || seen.has(id)) continue;
      const src = sourceById.get(id.trim());
      if (src) {
        seen.add(id);
        sources.push(src);
      }
    }

    const grounded =
      typeof res.data?.grounded === "boolean"
        ? res.data.grounded && sources.length > 0
        : sources.length > 0;

    return NextResponse.json({
      answer,
      sources,
      grounded,
      model: res.model,
    } satisfies TrckrChatResponse);
  } catch (err) {
    console.error("[ai/chat]", err);
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Could not answer right now. Please try again." },
      { status: 502 },
    );
  }
}
