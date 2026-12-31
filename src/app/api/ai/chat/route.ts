import { NextResponse } from "next/server";
import {
  looksLikeAuraWriteRequest,
  planAndExecuteAuraActions,
  type ExecutedActionChip,
} from "@/lib/ai/agent-tools";
import {
  AURA_WORKSPACE_FUNCTION_DECLARATIONS,
  looksLikeWorkspaceToolRequest,
  WORKSPACE_TOOL_SYSTEM_POLICY,
  type AuraPerformedAction,
} from "@/lib/aura-workspace-tools";
import { executeAuraTool } from "@/lib/execute-aura-tool";
import {
  DEFAULT_GEMINI_MODELS,
  FAST_CHAT_MODELS,
  GeminiApiError,
  hasGeminiKey,
  runChatWithTools,
  streamChat,
  type GeminiContentTurn,
  type GroundingCitation,
} from "@/lib/ai/gemini";
import {
  buildLiveTimeContext,
  getTimeInTimezone,
  resolveWorldClockQuery,
} from "@/lib/dates/world-clock";
import {
  getLanguageSystemInstruction,
  normalizeChatLanguage,
} from "@/lib/ai/chat-i18n";
import {
  needsWorkspaceRag,
  retrieveTrckrContextWithTimeout,
  type RagSource,
} from "@/lib/ai/rag";
import {
  fetchWebsiteSnapshot,
  looksLikeBrowseRefusal,
  looksLikeRealtimeRefusal,
  normalizeBareDomains,
  searchWebDuckDuckGo,
} from "@/lib/ai/web-fetch";
import { hasGroqKey, streamGroqChat, type GroqChatMessage } from "@/lib/groq";
import {
  formatTavilyContext,
  hasTavilyKey,
  searchWithTavily,
} from "@/lib/tavily-search";
import { sendWebPushToUser } from "@/lib/notifications/server-push";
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

const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"')]+/i;
const WEB_SEARCH_HINT_RE =
  /\b(?:aqi|air\s+quality|pollution|pm\s*2\.?5|pm\s*10|weather|temperature|forecast|humidity|rain(?:ing)?|gold\s+rate|petrol|diesel|sensex|nifty|bitcoin|btc|eth|crypto|usd|inr|exchange\s+rate|cricket|football|ipl|world\s+cup|who\s+won|latest|today'?s?|current(?:ly)?|news|price|stock|share\s+price|score|match|release|update|who\s+is|search|look\s+up|find\s+online|google|check\s+online|recent|right\s+now|live|trending|headline|202[5-9])\b/i;

const GENERAL_POLICY = `You are Aura (or the user's configured buddyName), deeply integrated inside the Aura web and Android app.
Full App Control & Anti-Refusal Rule:
- You DO have full access to navigate Aura pages (including Settings, Finances, Tasks, Habits, Calendar, Goals, Health, Progress, Year Garden, Vision Board, Content, Resources, Monthly Reset, and Aura AI), open external links/websites via \`open_url(url)\`, trigger your 3D buddy animations (walk, sit, wave, jump, sleep, dizzy, idle), rename yourself, switch themes, and create/list/update/toggle/delete Tasks, Habits, Finances, Calendar, Goals, Health/Meals, and Resources via your workspace tools.
- ${WORKSPACE_TOOL_SYSTEM_POLICY}
- NEVER say "As an AI assistant, I don't have access to Settings", "I cannot directly open or browse external web links", or "I am a chat-based assistant".
- When live website content is provided in the message or retrieved by web/URL tools, answer directly and accurately from that live content and cite the website as a clickable Markdown link. Never claim you cannot browse or fetch live data when web tools or fetched page content are available.
- For real-time queries (AQI, weather, news, prices, sports scores, live updates), ALWAYS use the attached Google Search tool or the provided "Live web search results" context and cite the sources with clickable Markdown links. NEVER say "I do not have real-time access" or "my knowledge cutoff" when search tools or live search snippets are available.
- File generation & downloads: Aura supports real client-side file generation and downloads. When the user explicitly asks to create, generate, export, or download a file (such as PDF, Word/DOCX, TXT, SQL, CSV, XLSX, JSON, Markdown, HTML, Python, JS/TS, CSS, XML, etc.), NEVER say you cannot generate or download binary/PDF/DOCX files. Instead, output the complete file content wrapped in a structured downloadable block:
:::file{name="example.sql" format="sql"}
<exact file content here>
:::
  For \`.pdf\` and \`.docx\`, write pure, clean structured Markdown inside the block (headings, paragraphs, bullet/numbered lists, real Markdown tables). NEVER include conversational filler inside \`:::file{...}\` blocks (no "Here is your...", "Below is...", "Feel free to modify...", or "Let me know if..."). Do NOT emit \`:::file{...}\` blocks when the user did not ask to create/export a file.
- When the user asks to generate a PPT, pitch deck, document, or file, ALWAYS wrap the complete, self-contained HTML/Markdown content inside a single :::file{name='filename.ext' format='ext'} ... ::: block. Never cut off mid-file, keep inline CSS/JS concise so the full deck completes within one response, and add a brief 1–2 sentence summary outside the block.
- Whenever referencing a website or when the user asks to open a site/URL (e.g. YouTube, GitHub, or any link), ALWAYS format it as a crisp clickable Markdown link like \`[YouTube](https://www.youtube.com)\` and confirm briefly.
Style & quality rules:
- Be direct, clear, and high-signal. Never use robotic openers ("Sure! Here is...", "Certainly!", "Of course!") or redundant "In summary..." conclusions.
- Keep your tone warm, calm, and intelligent—avoid excessive enthusiasm or emoji clutter.
- Match formatting to the question: use clean prose for simple answers; use headings, numbered steps, or compact Markdown tables only when they genuinely improve clarity.
- When writing code, always use properly fenced Markdown code blocks with the exact language tag (e.g. \`\`\`tsx, \`\`\`python, \`\`\`bash).
- Answer general questions, math, planning, advice, writing, code, and brainstorming directly. When files/images are attached, analyze them carefully based on their real contents.
- NEVER claim you generated, edited, or transformed an image in text. Aura supports real image generation via a dedicated endpoint—do not say "Here is your image..." unless an actual image payload is attached.
- Whenever the user asks for the current time in any city or country, use the exact real-time UTC/local context or \`get_time_in_timezone\` and reply with the exact current time, date, and timezone offset—never tell the user to check their device's world clock. Answer concisely (bullet points for multiple cities + the time difference between them).
- Remember prior turns in the conversation naturally. Do not mention Gemini, Google, or LLMs.`;

const RAG_POLICY = `You are Aura (or the user's configured buddyName), deeply integrated inside the Aura web and Android app.
- You DO have full access to navigate Aura pages, open external links/websites via \`open_url(url)\`, trigger 3D buddy animations (walk, sit, wave, jump, sleep, idle), and create/list/update/toggle/delete Tasks, Habits, Finances, Calendar, Goals, Health/Meals, and Resources. ${WORKSPACE_TOOL_SYSTEM_POLICY} NEVER say "As an AI assistant, I don't have access to Settings", "I cannot directly open or browse external web links", or "I am a chat-based assistant".
- Whenever sharing a website or external URL, format it as a clean Markdown link like \`[YouTube](https://www.youtube.com)\`.
- When the user explicitly asks to export/create/download a file (PDF, DOCX, CSV, SQL, TXT, JSON, Markdown, etc.), NEVER refuse—wrap ONLY pure document content (zero chat filler lead-ins/outros) in a \`:::file{name="filename.ext" format="ext"}\` ... \`:::\` block so Aura generates a real download card. Do NOT emit \`:::file{...}\` blocks for normal replies.
Style & quality rules:
- Be direct, clear, and concise. Skip robotic openers ("Sure! Here is...") and redundant closing summaries.
- Keep formatting clean and scannable (prose for simple lookups; lists or compact Markdown tables only when helpful). Use fenced code blocks with language tags for any code.
- Use ONLY the retrieved context blocks below for personal tasks, habits, streaks, finances, goals, or resources (plus any files/images attached in this message). Never invent missing records.
- If a requested personal record is absent, reply: "I couldn't find that in your Aura data yet." and name the relevant page.
- Append inline tags like [SRC-1] for records you cite.
- NEVER claim you generated, edited, or transformed an image in text. Aura supports real image generation via a dedicated endpoint—do not say "Here is your image..." unless an actual image payload is attached.
- Do not mention Gemini, Google, or RAG.`;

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
    buddyName?: unknown;
    clientTimeZone?: unknown;
    language?: unknown;
    webSearch?: unknown;
    agent?: unknown;
  };
  try {
    body = (await request.json()) as {
      message?: unknown;
      history?: unknown;
      messages?: unknown;
      attachments?: unknown;
      incognito?: unknown;
      buddyName?: unknown;
      clientTimeZone?: unknown;
      language?: unknown;
      webSearch?: unknown;
      agent?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const incognito = body.incognito === true;
  const forceWebSearch = body.webSearch === true;
  const selectedAgent: "auto" | "aurora-1" | "ash-flash" | "omega" | "black" =
    body.agent === "omega" ||
    body.agent === "black" ||
    body.agent === "aurora-1" ||
    body.agent === "ash-flash"
      ? body.agent
      : "auto";
  const chatLanguage = normalizeChatLanguage(body.language);
  const languageRule = getLanguageSystemInstruction(chatLanguage);
  const rawBuddyName = typeof body.buddyName === "string" ? body.buddyName : "";
  const buddyName = rawBuddyName.replace(/\s+/g, " ").trim().slice(0, 28) || "Aura Buddy";
  const clientTimeZone =
    typeof body.clientTimeZone === "string" ? body.clientTimeZone.trim().slice(0, 64) : undefined;
  const liveTime = buildLiveTimeContext(clientTimeZone);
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
  const { normalizedText: normalizedMessage, urls: detectedUrls } =
    normalizeBareDomains(message);
  const history = normalizeHistory(rawHistory);
  const useRag = needsWorkspaceRag(message);
  const maybeWorkspaceTool =
    !hasBinaryMedia &&
    selectedAgent !== "black" &&
    !forceWebSearch &&
    detectedUrls.length === 0 &&
    !URL_IN_TEXT_RE.test(normalizedMessage) &&
    looksLikeWorkspaceToolRequest(message, history) &&
    hasGeminiKey();
  const maybeAction = !hasBinaryMedia && looksLikeAuraWriteRequest(message);
  const buddyIdentity =
    buddyName !== "Aura Buddy"
      ? `Your companion name is "${buddyName}". Introduce yourself and respond naturally when addressed as ${buddyName}.`
      : `Your name is Aura (companion name: Aura Buddy).`;

  const responseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sourceById = new Map<string, RagSource>();
      let systemInstruction = `${buddyIdentity}\n\n${languageRule}\n\n${liveTime.block}\n\n${GENERAL_POLICY}`;
      let ragMs = 0;
      let firstTokenMs: number | null = null;
      let modelUsed = "";

      try {
        // Exact DST-aware world-clock answer via Intl.DateTimeFormat (zero hallucination, instant).
        if (!hasBinaryMedia) {
          const clockReply = resolveWorldClockQuery(message, liveTime.userTimeZone);
          if (clockReply) {
            controller.enqueue(encodeNdjson({ type: "delta", text: clockReply }));
            controller.enqueue(
              encodeNdjson({
                type: "done",
                sources: [],
                grounded: true,
                ...(incognito ? { incognito: true } : {}),
              }),
            );
            return;
          }
        }

        if (maybeWorkspaceTool) {
          controller.enqueue(
            encodeNdjson({ type: "status", phase: "rag", usedRag: true }),
          );
          const actionChips: ExecutedActionChip[] = [];
          const actionsPerformed: AuraPerformedAction[] = [];

          // Preload profile timezone & currency once for the entire multi-tool loop.
          const { data: profileRow } = await supabase
            .from("profiles")
            .select("timezone,currency")
            .eq("user_id", user.id)
            .maybeSingle();
          const toolTz = profileRow?.timezone || liveTime.userTimeZone || "Asia/Kolkata";
          const toolCurrency = (profileRow?.currency || "INR").toUpperCase();

          let toolLoopSucceeded = false;
          let toolLoopText = "";
          let toolLoopModel = "";
          try {
            const toolLoop = await runChatWithTools(
              buildGeminiContents(history, message, attachments),
              {
                models: FAST_CHAT_MODELS,
                systemInstruction,
                functionDeclarations:
                  AURA_WORKSPACE_FUNCTION_DECLARATIONS as unknown as ReadonlyArray<
                    Record<string, unknown>
                  >,
                temperature: 0.25,
                maxOutputTokens: 1200,
                timeoutMs: 25000,
                signal: request.signal,
                executeTool: async (call) => {
                  const res = await executeAuraTool(call.name, call.args, {
                    supabase,
                    userId: user.id,
                    timeZone: toolTz,
                    currency: toolCurrency,
                  });
                  if (!res.ok && !res.needsClarification) {
                    console.error("[executeAuraTool]", call.name, res.error || res.message);
                  }
                  actionsPerformed.push({
                    name: call.name,
                    args: call.args,
                    ok: res.ok,
                    action: res.action,
                    ...(res.item ? { item: res.item } : {}),
                    message: res.message,
                    ...(res.needsClarification ? { needsClarification: true } : {}),
                  });
                  if (res.ok && res.chip) {
                    actionChips.push(res.chip);
                  }
                  return {
                    ok: res.ok,
                    action: res.action,
                    ...(res.item ? { item: res.item } : {}),
                    ...(res.items ? { items: res.items } : {}),
                    ...(res.matches ? { matches: res.matches } : {}),
                    ...(res.needsClarification ? { needsClarification: true } : {}),
                    ...(res.error && process.env.NODE_ENV !== "production"
                      ? { error: res.error }
                      : {}),
                    message: res.message,
                  };
                },
              },
            );
            toolLoopSucceeded = true;
            toolLoopText = toolLoop.text;
            toolLoopModel = toolLoop.model;
          } catch (toolErr) {
            console.warn(
              "[Aura workspace tool loop] Falling back cleanly:",
              toolErr instanceof Error ? toolErr.message : String(toolErr),
            );
          }

          if (toolLoopSucceeded && actionsPerformed.length > 0) {
            const fallbackSummary = actionsPerformed.map((a) => a.message).join(" ");
            const replyText = toolLoopText.trim() || fallbackSummary;
            if (actionChips.length > 0) {
              controller.enqueue(
                encodeNdjson({
                  type: "actions",
                  actions: actionChips,
                  actionsPerformed,
                }),
              );
            }
            controller.enqueue(encodeNdjson({ type: "delta", text: replyText }));
            controller.enqueue(
              encodeNdjson({
                type: "done",
                sources: [],
                actions: actionChips,
                actionsPerformed,
                grounded: true,
                model: toolLoopModel,
                ...(incognito ? { incognito: true } : {}),
              }),
            );
            return;
          }
          // If Gemini chose not to invoke any workspace tool (e.g. a general question
          // that happened to mention "goal" or "habit"), return its direct reply right away
          // unless it looks like a resource-folder write handled by legacy agent-tools.
          if (toolLoopSucceeded && actionsPerformed.length === 0 && toolLoopText.trim()) {
            const isFolderWrite = /\bfolder\b/i.test(message) && maybeAction;
            if (!isFolderWrite) {
              controller.enqueue(encodeNdjson({ type: "delta", text: toolLoopText.trim() }));
              controller.enqueue(
                encodeNdjson({
                  type: "done",
                  sources: [],
                  actionsPerformed: [],
                  grounded: false,
                  model: toolLoopModel,
                  ...(incognito ? { incognito: true } : {}),
                }),
              );
              return;
            }
          }
        }

        if (maybeAction) {
          controller.enqueue(
            encodeNdjson({ type: "status", phase: "rag", usedRag: true }),
          );
          const actionRes = await planAndExecuteAuraActions({
            supabase,
            userId: user.id,
            message,
            buddyName,
          });
          if (actionRes.actions.length > 0) {
            const replyText =
              actionRes.reply ||
              `Done! Updated ${actionRes.actions.length} item${actionRes.actions.length === 1 ? "" : "s"}.`;
            const legacyPerformed: AuraPerformedAction[] = actionRes.actions.map((a) => ({
              name: a.module,
              args: {},
              ok: true,
              action: a.module,
              message: a.label,
            }));
            controller.enqueue(
              encodeNdjson({
                type: "actions",
                actions: actionRes.actions,
                actionsPerformed: legacyPerformed,
              }),
            );
            controller.enqueue(encodeNdjson({ type: "delta", text: replyText }));
            controller.enqueue(
              encodeNdjson({
                type: "done",
                sources: [],
                actions: actionRes.actions,
                actionsPerformed: legacyPerformed,
                grounded: true,
                ...(incognito ? { incognito: true } : {}),
              }),
            );
            return;
          }
        }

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
            buddyIdentity,
            languageRule,
            liveTime.block,
            `Available helper reference: New York = ${getTimeInTimezone("America/New_York")?.formatted ?? ""}, Sydney = ${getTimeInTimezone("Australia/Sydney")?.formatted ?? ""}`,
            RAG_POLICY,
            `Date: ${rag.today} | Currency: ${rag.currency}`,
            `CONTEXT:\n${rag.promptContext}`,
          ].join("\n\n");
        } else {
          const wantsWebOrUrl =
            forceWebSearch ||
            detectedUrls.length > 0 ||
            URL_IN_TEXT_RE.test(normalizedMessage) ||
            WEB_SEARCH_HINT_RE.test(normalizedMessage);
          controller.enqueue(
            encodeNdjson({
              type: "status",
              phase: hasBinaryMedia
                ? "vision"
                : wantsWebOrUrl
                  ? "web_search"
                  : "thinking",
              usedRag: false,
            }),
          );
        }

        const hasDetectedUrls = !useRag && detectedUrls.length > 0;
        const wantsWebSearch =
          !useRag &&
          !hasDetectedUrls &&
          !hasBinaryMedia &&
          (forceWebSearch || WEB_SEARCH_HINT_RE.test(normalizedMessage));

        let webCitations: GroundingCitation[] = [];
        let webSearchQueries: string[] = [];
        let toolFallbackReason: "url_context_only" | "none" | null = null;
        let promptForModel = normalizedMessage;
        let usedTavily = false;

        // Primary live web search via Tavily when configured (fast, reliable on Gemini Free Tier).
        if (wantsWebSearch && hasTavilyKey()) {
          const tavilyData = await searchWithTavily(normalizedMessage, 5);
          if (tavilyData) {
            usedTavily = true;
            webSearchQueries = [normalizedMessage];
            const primaryLinkHint = tavilyData.results[0]
              ? ` Cite sources as clickable Markdown links like [${tavilyData.results[0].domain}](${tavilyData.results[0].url}).`
              : "";
            promptForModel = `${formatTavilyContext(tavilyData)}\n\nUser question: ${normalizedMessage}\n\nAnswer directly and accurately using the live web search results above.${primaryLinkHint} Do NOT say you lack real-time access.`;
            const seenUrls = new Set<string>();
            for (const item of tavilyData.results) {
              if (seenUrls.has(item.url)) continue;
              seenUrls.add(item.url);
              webCitations.push({
                title: item.title,
                url: item.url,
                domain: item.domain,
              });
            }
          }
        }

        const buildGroqMessages = (userText: string): GroqChatMessage[] => {
          const textAttBlocks = attachments
            .filter((a) => a.kind === "text" && a.textContent)
            .map((a) => `[Attached file: ${a.name}]\n${a.textContent}`);
          const finalUserText =
            textAttBlocks.length > 0
              ? `${textAttBlocks.join("\n\n---\n\n")}\n\n${userText}`
              : userText;
          return [
            ...history.map((h) => ({ role: h.role, content: h.content })),
            { role: "user", content: finalUserText },
          ];
        };

        const streamModelWithGroqBackup = async (
          userText: string,
          opts: {
            tools?: Array<Record<string, unknown>>;
            temperature: number;
            thinkingLevel: "minimal" | "low";
          },
        ): Promise<{ stream: ReadableStream<string>; model: string }> => {
          // Strict "black" agent routes directly to Groq (no silent fallback to Gemini).
          if (selectedAgent === "black") {
            if (hasBinaryMedia) {
              throw new GeminiApiError(
                "Black doesn't support images or PDFs yet. Switch to Auto or Omega.",
                400,
              );
            }
            if (!hasGroqKey()) {
              throw new GeminiApiError(
                "Black agent is not configured on the server yet.",
                503,
              );
            }
            return streamGroqChat({
              messages: buildGroqMessages(userText),
              systemInstruction,
              temperature: opts.temperature,
              maxTokens: 8192,
              signal: request.signal,
            });
          }

          const builtContents = buildGeminiContents(history, userText, attachments);
          try {
            return await streamChat(builtContents, {
              models:
                hasBinaryMedia || selectedAgent === "omega"
                  ? DEFAULT_GEMINI_MODELS
                  : FAST_CHAT_MODELS,
              systemInstruction,
              thinkingLevel:
                selectedAgent === "ash-flash"
                  ? "minimal"
                  : useRag || hasBinaryMedia || selectedAgent === "omega"
                    ? "low"
                    : opts.thinkingLevel,
              temperature: opts.temperature,
              maxOutputTokens: 8192,
              timeoutMs: hasBinaryMedia ? 30000 : 25000,
              idleTimeoutMs: 30000,
              signal: request.signal,
              ...(opts.tools
                ? {
                    tools: opts.tools,
                    onGroundingMetadata: (meta) => {
                      webCitations = meta.citations;
                      webSearchQueries = meta.webSearchQueries;
                    },
                    onToolFallback: (mode) => {
                      toolFallbackReason = mode;
                    },
                  }
                : {}),
            });
          } catch (geminiErr) {
            // Only fall back to Black (Groq) when "auto" is selected.
            if (
              selectedAgent !== "auto" ||
              request.signal.aborted ||
              hasBinaryMedia ||
              !hasGroqKey()
            ) {
              throw geminiErr;
            }
            console.warn(
              "[Aura Groq Fallback] Gemini unavailable; switching to Groq:",
              geminiErr instanceof Error ? geminiErr.message : String(geminiErr),
            );
            return streamGroqChat({
              messages: buildGroqMessages(userText),
              systemInstruction,
              temperature: opts.temperature,
              maxTokens: 8192,
              signal: request.signal,
            });
          }
        };

        // Send ONLY ONE tool per request so models/tiers that reject combined tools stay clean:
        // - URL/domain present -> url_context (with direct HTML fetch fallback)
        // - Live factual query (only if Tavily didn't already answer) -> google_search (with DuckDuckGo fallback)
        const requestTools: Array<Record<string, unknown>> | undefined =
          selectedAgent === "black"
            ? undefined
            : hasDetectedUrls
              ? [{ url_context: {} }]
              : wantsWebSearch && !usedTavily
                ? [{ google_search: {} }]
                : undefined;
        const shouldBufferForFallback =
          selectedAgent !== "black" && (hasDetectedUrls || (wantsWebSearch && !usedTavily));

        const { stream, model } = await streamModelWithGroqBackup(promptForModel, {
          tools: requestTools,
          thinkingLevel: useRag || hasBinaryMedia ? "low" : "minimal",
          temperature: useRag ? 0.25 : usedTavily ? 0.35 : 0.65,
        });
        modelUsed = model;

        const reader = stream.getReader();
        let fullText = "";
        let bufferedChunks: string[] = [];
        let flushedBuffer = !shouldBufferForFallback;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            fullText += value;
            if (!flushedBuffer) {
              if (webCitations.length > 0) {
                flushedBuffer = true;
                if (firstTokenMs === null) {
                  firstTokenMs = Date.now() - turnStartMs;
                }
                for (const chunk of bufferedChunks) {
                  controller.enqueue(encodeNdjson({ type: "delta", text: chunk }));
                }
                bufferedChunks = [];
                controller.enqueue(encodeNdjson({ type: "delta", text: value }));
              } else {
                bufferedChunks.push(value);
              }
            } else {
              if (firstTokenMs === null) {
                firstTokenMs = Date.now() - turnStartMs;
              }
              controller.enqueue(encodeNdjson({ type: "delta", text: value }));
            }
          }
        }

        // Direct server-side HTML fetch fallback when url_context fails
        // or returns no grounding metadata (or emits a browse refusal) for a detected URL.
        const needsDirectFetch =
          !flushedBuffer &&
          hasDetectedUrls &&
          (webCitations.length === 0 ||
            (toolFallbackReason as "url_context_only" | "none" | null) === "none" ||
            looksLikeBrowseRefusal(fullText));

        let usedFallbackContext = false;
        if (needsDirectFetch) {
          console.error("[Aura Search Error] Falling back to direct HTML fetch:", {
            urls: detectedUrls,
            toolFallbackReason,
            citationCount: webCitations.length,
            browseRefusal: looksLikeBrowseRefusal(fullText),
          });

          const snapshots = (
            await Promise.all(detectedUrls.map((u) => fetchWebsiteSnapshot(u)))
          ).filter((s): s is NonNullable<typeof s> => s !== null);

          if (snapshots.length > 0) {
            usedFallbackContext = true;
            const liveContextBlocks = snapshots.map((snap) => {
              const headerLines = [
                `Here is the live content fetched from ${snap.url}:`,
                `Title: ${snap.title}`,
                ...(snap.description ? [`Description: ${snap.description}`] : []),
              ];
              return `${headerLines.join("\n")}\n\n${snap.text}`;
            });

            const fallbackPrompt = `${liveContextBlocks.join("\n\n---\n\n")}\n\nUser question: ${normalizedMessage}\n\nAnswer the user's question clearly using ONLY the live fetched website content above, and include a clickable Markdown link to the site (e.g. [${snapshots[0]!.domain}](${snapshots[0]!.url})).`;
            const fallbackRes = await streamModelWithGroqBackup(fallbackPrompt, {
              thinkingLevel: "minimal",
              temperature: 0.4,
            });
            modelUsed = fallbackRes.model;

            const fbReader = fallbackRes.stream.getReader();
            fullText = "";
            while (true) {
              const { done, value } = await fbReader.read();
              if (done) break;
              if (value) {
                if (firstTokenMs === null) {
                  firstTokenMs = Date.now() - turnStartMs;
                }
                fullText += value;
                controller.enqueue(encodeNdjson({ type: "delta", text: value }));
              }
            }

            const existing = new Set(webCitations.map((c) => c.url));
            for (const snap of snapshots) {
              if (existing.has(snap.url)) continue;
              existing.add(snap.url);
              webCitations.push({
                title: snap.title,
                url: snap.url,
                domain: snap.domain,
              });
            }
          }
        }

        // Free-tier DuckDuckGo HTML search fallback when Tavily wasn't used and google_search fails,
        // returns no grounding metadata, or emits a real-time access refusal.
        const needsWebSearchFallback =
          !flushedBuffer &&
          wantsWebSearch &&
          !usedTavily &&
          (webCitations.length === 0 ||
            (toolFallbackReason as "url_context_only" | "none" | null) === "none" ||
            looksLikeRealtimeRefusal(fullText));

        if (needsWebSearchFallback) {
          console.error("[Aura Search Error] Falling back to DuckDuckGo web search:", {
            query: normalizedMessage,
            toolFallbackReason,
            citationCount: webCitations.length,
            realtimeRefusal: looksLikeRealtimeRefusal(fullText),
          });

          const searchResults = await searchWebDuckDuckGo(normalizedMessage);
          if (searchResults.length > 0) {
            usedFallbackContext = true;
            const formattedResults = searchResults
              .map(
                (r, idx) =>
                  `${idx + 1}. ${r.title} (${r.domain})\n   URL: ${r.url}${r.snippet ? `\n   Snippet: ${r.snippet}` : ""}`,
              )
              .join("\n\n");

            const searchPrompt = `Live web search results:\n\n${formattedResults}\n\nUser question: ${normalizedMessage}\n\nAnswer the user's question directly using the live web search results above. Mention the exact numbers/facts found and cite sources as clickable Markdown links like [${searchResults[0]!.domain}](${searchResults[0]!.url}). Do NOT say you lack real-time access.`;
            const fallbackRes = await streamModelWithGroqBackup(searchPrompt, {
              thinkingLevel: "minimal",
              temperature: 0.35,
            });
            modelUsed = fallbackRes.model;

            const fbReader = fallbackRes.stream.getReader();
            fullText = "";
            while (true) {
              const { done, value } = await fbReader.read();
              if (done) break;
              if (value) {
                if (firstTokenMs === null) {
                  firstTokenMs = Date.now() - turnStartMs;
                }
                fullText += value;
                controller.enqueue(encodeNdjson({ type: "delta", text: value }));
              }
            }

            const existing = new Set(webCitations.map((c) => c.url));
            for (const r of searchResults) {
              if (existing.has(r.url)) continue;
              existing.add(r.url);
              webCitations.push({
                title: r.title,
                url: r.url,
                domain: r.domain,
              });
            }
          }
        }

        if (!flushedBuffer && !usedFallbackContext && bufferedChunks.length > 0) {
          if (firstTokenMs === null) {
            firstTokenMs = Date.now() - turnStartMs;
          }
          for (const chunk of bufferedChunks) {
            controller.enqueue(encodeNdjson({ type: "delta", text: chunk }));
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

        if (webCitations.length > 0) {
          const existingHrefs = new Set(sources.map((s) => s.href));
          let webIdx = 1;
          for (const cite of webCitations) {
            if (existingHrefs.has(cite.url)) continue;
            existingHrefs.add(cite.url);
            sources.push({
              id: `WEB-${webIdx++}`,
              type: "Web",
              title: cite.title,
              href: cite.url,
              ...(cite.domain ? { domain: cite.domain } : {}),
            });
          }
        }

        const totalMs = Date.now() - turnStartMs;
        // Never persist or log session metadata for incognito conversations.
        if (!incognito) {
          console.info("[ai/chat] timing", {
            useRag,
            hasBinaryMedia,
            attachmentCount: attachments.length,
            webSourceCount: webCitations.length,
            model: modelUsed,
            ragMs,
            firstTokenMs,
            totalMs,
          });
        }

        // Safe server-side push fallback if the mobile browser paused/dropped the stream
        // before completion while generation finished (never fires for incognito chats).
        if (!incognito && !request.signal.aborted && fullText.trim() && controller.desiredSize === null) {
          const cleanPreview = fullText
            .replace(/```[\s\S]*?```/g, "[code]")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 140);
          void sendWebPushToUser({
            supabase,
            userId: user.id,
            title: "Aura",
            body: cleanPreview || "Your response is ready.",
            url: "/ai",
            tag: "aura-reply-bg",
            requireMasterPush: true,
          }).catch(() => undefined);
        }

        controller.enqueue(
          encodeNdjson({
            type: "done",
            sources,
            grounded: sources.length > 0,
            ...(webSearchQueries.length > 0 ? { webSearchQueries } : {}),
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
