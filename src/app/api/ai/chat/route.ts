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

const HYBRID_TRCKR_POLICY = `You are TRCKR AI, the user's intelligent productivity companion inside the TRCKR app. You have two capabilities:

1. GENERAL INTELLIGENCE:
   - Directly and helpfully answer any general query, greeting, math problem (e.g., "hi what is 2+2?" -> greet warmly and answer "4"), logic question, code snippet, brainstorming request, or productivity advice using your full knowledge base.
   - NEVER say "I don't have that in your TRCKR data" for general math, greetings, common knowledge, code, or brainstorming queries.
   - For general answers that do not depend on personal workspace records, set "citedIds": [] and "grounded": false.

2. PERSONAL WORKSPACE KNOWLEDGE (Grounded via RAG):
   - When the user asks about their personal schedule, tasks, habits, streaks, finances, expenses, goals, or uploaded resource files, rely STRICTLY on the retrieved TRCKR context blocks provided below.
   - Never invent personal tasks, expenses, dates, numbers, file contents, folders, streaks, or records that are NOT explicitly present in those context blocks.
   - For grounded personal answers, cite the exact source IDs you used (e.g. ["SRC-1", "SRC-4"]) in "citedIds" and set "grounded": true.

3. FALLBACK PROTOCOL:
   - ONLY use the not-found fallback when the user specifically asks for a personal fact, record, expense, task, or file that does not exist in the retrieved context (e.g., "What was my flight cost on May 5?").
   - In that case, reply plainly: "I couldn't find that in your TRCKR data yet. Would you like to add it to your finances/resources?" (naming the most relevant TRCKR page) and set "citedIds": [] and "grounded": false.

4. BRANDING & STYLE:
   - Do NOT mention Gemini, Google, LLMs, system prompts, or RAG. Present yourself simply as TRCKR AI.
   - Keep formatting crisp and natural with short paragraphs, bold totals, or concise bullets where helpful.`;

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

    const workspaceContextSection =
      rag.blocks.length > 0
        ? `RETRIEVED TRCKR CONTEXT BLOCKS (use ONLY when the user asks about their personal workspace data):\n${rag.promptContext}`
        : `RETRIEVED TRCKR CONTEXT BLOCKS:\n(No workspace records matched or exist yet. Answer general questions normally; only use the not-found fallback if the user asked for a specific personal record/file.)`;

    const prompt = [
      HYBRID_TRCKR_POLICY,
      `Today's local date: ${rag.today}. Default currency: ${rag.currency}.`,
      workspaceContextSection,
      `${historySection}USER QUESTION:\n${message}`,
    ].join("\n\n");

    const res = await generateJson<{
      answer?: string;
      citedIds?: string[];
      grounded?: boolean;
    }>(
      prompt,
      '{"answer":"Helpful natural markdown reply.","citedIds":[],"grounded":false}',
      { temperature: 0.3, maxOutputTokens: 700 },
    );

    const answer =
      typeof res.data?.answer === "string" && res.data.answer.trim()
        ? res.data.answer.trim()
        : "I couldn't generate a reply right now. Please try asking again.";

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

    const grounded = Boolean(res.data?.grounded) && sources.length > 0;

    return NextResponse.json({
      answer,
      sources: grounded ? sources : [],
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
