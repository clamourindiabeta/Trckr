// Central server-only Gemini helper for all Aura smart/AI features.
// Never import this module from Client Components or prefix GEMINI_API_KEY with NEXT_PUBLIC_.

export const DEFAULT_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash-lite",
  "gemini-3.8-flash",
] as const;

export const FAST_CHAT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash-lite",
] as const;

export const BUSY_GEMINI_MESSAGE =
  "Aura is briefly busy. Please try again in a moment.";

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504, 513]);
const RETRY_DELAYS_MS = [300, 800] as const;
const STREAM_RETRY_DELAY_MS = 300;
const DEFAULT_STREAM_TIMEOUT_MS = 25000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 30000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createLinkedAbortController(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): { controller: AbortController; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Upstream timeout after ${timeoutMs}ms`));
  }, timeoutMs);

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export const INVALID_GEMINI_KEY_MESSAGE =
  "Aura is not configured properly. Please check your server key.";

export const MISSING_GEMINI_KEY_MESSAGE =
  "Aura is not configured on the server yet.";

export class GeminiApiError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "GeminiApiError";
    this.status = status;
  }
}

export interface GeminiRequestOptions {
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: "minimal" | "low";
  timeoutMs?: number;
  models?: ReadonlyArray<string>;
  systemInstruction?: string;
}

export function getGeminiApiKey(): string {
  return process.env.GEMINI_API_KEY?.trim() || "";
}

export function hasGeminiKey(): boolean {
  return Boolean(getGeminiApiKey());
}

export function resolveGeminiModels(
  override?: ReadonlyArray<string>,
): ReadonlyArray<string> {
  if (override && override.length > 0) return override;
  const envModel = process.env.GEMINI_MODEL?.trim();
  if (envModel) {
    return [
      envModel,
      ...DEFAULT_GEMINI_MODELS.filter((m) => m !== envModel),
    ];
  }
  return DEFAULT_GEMINI_MODELS;
}

/** Strips optional markdown ```json fences and parses structured JSON safely. */
export function parseJsonFromModelText<T>(raw: string): T {
  const cleaned = raw
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  if (!cleaned) {
    throw new GeminiApiError("Aura returned an empty response.", 502);
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fallback: locate the outermost JSON object or array.
    const arrStart = cleaned.indexOf("[");
    const arrEnd = cleaned.lastIndexOf("]");
    const objStart = cleaned.indexOf("{");
    const objEnd = cleaned.lastIndexOf("}");

    const useArray =
      arrStart !== -1 &&
      arrEnd > arrStart &&
      (objStart === -1 || arrStart < objStart);

    const start = useArray ? arrStart : objStart;
    const end = useArray ? arrEnd : objEnd;

    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        // Fall through to clear error below.
      }
    }

    throw new GeminiApiError(
      "Could not parse structured data from Aura.",
      502,
    );
  }
}

function parseProviderErrorMessage(bodyText: string): string {
  if (!bodyText) return "";
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; status?: string };
      message?: string;
    };
    return (parsed.error?.message || parsed.message || "").trim();
  } catch {
    return bodyText.slice(0, 260).trim();
  }
}

function buildFriendlyGeminiError(status: number, _detail: string): GeminiApiError {
  void _detail;
  if (status === 401 || status === 403) {
    return new GeminiApiError(INVALID_GEMINI_KEY_MESSAGE, 401);
  }
  if (TRANSIENT_STATUSES.has(status)) {
    return new GeminiApiError(BUSY_GEMINI_MESSAGE, status === 429 ? 429 : 503);
  }
  if (status === 404) {
    return new GeminiApiError(
      "Aura model is currently unavailable. Please try again shortly.",
      502,
    );
  }
  return new GeminiApiError(
    "Aura could not complete that request. Please try again.",
    status >= 400 && status < 500 ? status : 502,
  );
}

type GeminiPart =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

async function callGeminiParts(
  parts: GeminiPart[],
  opts: GeminiRequestOptions & { jsonMode: boolean },
): Promise<{ text: string; model: string }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new GeminiApiError(MISSING_GEMINI_KEY_MESSAGE, 503);
  }

  const models = resolveGeminiModels(opts.models);
  let lastStatus = 502;
  let lastDetail = "";

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i]!;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const maxAttempts = RETRY_DELAYS_MS.length + 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            ...(opts.systemInstruction
              ? { systemInstruction: { parts: [{ text: opts.systemInstruction }] } }
              : {}),
            generationConfig: {
              temperature: opts.temperature ?? (opts.jsonMode ? 0.1 : 0.4),
              ...(opts.maxOutputTokens ? { maxOutputTokens: opts.maxOutputTokens } : {}),
              ...(opts.jsonMode ? { responseMimeType: "application/json" } : {}),
            },
          }),
        });
      } catch (networkErr) {
        console.error(
          "Aura upstream error:",
          model,
          "network",
          networkErr instanceof Error ? networkErr.message : String(networkErr),
        );
        lastStatus = 503;
        lastDetail = networkErr instanceof Error ? networkErr.message : "Network error";
        if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]!);
          continue;
        }
        if (i < models.length - 1) {
          break;
        }
        throw new GeminiApiError(BUSY_GEMINI_MESSAGE, 503);
      }

      if (!res.ok) {
        const rawBody = await res.text();
        const detail = parseProviderErrorMessage(rawBody);
        lastStatus = res.status;
        lastDetail = detail;

        console.error(
          "Aura upstream error:",
          model,
          res.status,
          res.statusText,
          `attempt ${attempt + 1}/${maxAttempts}`,
          rawBody.slice(0, 1000),
        );

        // Retry transient capacity/rate-limit spikes with exponential backoff (700ms, 1600ms).
        if (TRANSIENT_STATUSES.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]!);
          continue;
        }

        const isModelUnavailable =
          res.status === 404 ||
          (res.status === 400 && /not found|not supported|unknown model/i.test(detail));

        // On persistent 503/429 or unavailable model, automatically try secondary fallback model.
        if (
          (isModelUnavailable || TRANSIENT_STATUSES.has(res.status)) &&
          i < models.length - 1
        ) {
          console.warn(
            `Aura: falling back from "${model}" (${res.status}) to "${models[i + 1]}".`,
          );
          break;
        }

        if (res.status === 400 && /api[_ ]?key/i.test(detail)) {
          throw new GeminiApiError(INVALID_GEMINI_KEY_MESSAGE, 401);
        }

        throw buildFriendlyGeminiError(res.status, detail);
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          finishReason?: string;
        }>;
        promptFeedback?: { blockReason?: string };
      };

      if (json.promptFeedback?.blockReason) {
        console.error(
          "Aura upstream blocked:",
          model,
          json.promptFeedback.blockReason,
        );
        throw new GeminiApiError(
          "Aura blocked this request for safety reasons.",
          422,
        );
      }

      const text = (json.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join("")
        .trim();

      if (!text) {
        const reason = json.candidates?.[0]?.finishReason ?? "empty response";
        console.error("Aura upstream empty:", model, reason);
        throw new GeminiApiError("Aura returned an empty response.", 502);
      }

      return { text, model };
    }
  }

  throw buildFriendlyGeminiError(lastStatus, lastDetail);
}

/** Generates concise plain text using the configured Aura model. */
export async function generateText(
  prompt: string,
  opts: GeminiRequestOptions = {},
): Promise<{ text: string; model: string }> {
  return callGeminiParts([{ text: prompt }], {
    ...opts,
    jsonMode: false,
  });
}

export interface GeminiContentTurn {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface GroundingCitation {
  title: string;
  url: string;
  domain?: string;
}

export interface GeminiGroundingMeta {
  citations: GroundingCitation[];
  webSearchQueries: string[];
}

export interface GeminiStreamOptions extends GeminiRequestOptions {
  signal?: AbortSignal;
  systemInstruction?: string;
  idleTimeoutMs?: number;
  tools?: Array<Record<string, unknown>>;
  onGroundingMetadata?: (meta: GeminiGroundingMeta) => void;
  onToolFallback?: (mode: "url_context_only" | "none") => void;
}

function getDomainFromUrl(rawUrl: string): string | undefined {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "") || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Streams plain text tokens from a multi-turn Gemini `contents` conversation via SSE
 * (`streamGenerateContent?alt=sse`). Uses an initial TTFB timeout and resets an idle
 * watchdog per received chunk so long responses never abort mid-sentence.
 * Gracefully strips restricted tools (e.g. `google_search` on free tier) -> `url_context` -> plain.
 */
export async function streamChat(
  contents: GeminiContentTurn[],
  opts: GeminiStreamOptions = {},
): Promise<{ stream: ReadableStream<string>; model: string }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new GeminiApiError(MISSING_GEMINI_KEY_MESSAGE, 503);
  }

  const models = resolveGeminiModels(opts.models);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_STREAM_TIMEOUT_MS;
  const idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  let lastStatus = 502;
  let lastDetail = "";

  // Track active tool tier so google_search restrictions degrade cleanly to url_context -> none.
  let activeTools: Array<Record<string, unknown>> | undefined =
    opts.tools && opts.tools.length > 0 ? [...opts.tools] : undefined;

  const hasTool = (list: Array<Record<string, unknown>> | undefined, key: string) =>
    Boolean(list?.some((t) => Object.prototype.hasOwnProperty.call(t, key)));

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i]!;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    let includeThinkingConfig = Boolean(opts.thinkingLevel);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const linked = createLinkedAbortController(opts.signal, timeoutMs);
      let res: Response;
      try {
        const generationConfig: Record<string, unknown> = {
          temperature: opts.temperature ?? 0.35,
          ...(opts.maxOutputTokens ? { maxOutputTokens: opts.maxOutputTokens } : {}),
          ...(includeThinkingConfig && opts.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: opts.thinkingLevel } }
            : {}),
        };

        const payload: Record<string, unknown> = {
          contents,
          generationConfig,
          ...(opts.systemInstruction
            ? { systemInstruction: { parts: [{ text: opts.systemInstruction }] } }
            : {}),
          ...(activeTools && activeTools.length > 0 ? { tools: activeTools } : {}),
        };

        if (activeTools && activeTools.length > 0) {
          console.log("[Aura Search] Sending tools:", {
            model,
            tools: activeTools.map((t) => Object.keys(t)[0]),
          });
        }

        res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: linked.controller.signal,
          body: JSON.stringify(payload),
        });
      } catch (networkErr) {
        linked.cleanup();
        if (opts.signal?.aborted) {
          throw networkErr;
        }
        if (activeTools && activeTools.length > 0) {
          console.error(
            "[Aura Search Error]",
            "network",
            networkErr instanceof Error ? networkErr.message : String(networkErr),
            { model, tools: activeTools.map((t) => Object.keys(t)[0]) },
          );
        }
        console.error(
          "Aura upstream stream error:",
          model,
          linked.didTimeout() ? `timeout(${timeoutMs}ms)` : "network",
          networkErr instanceof Error ? networkErr.message : String(networkErr),
        );
        lastStatus = 503;
        if (attempt === 0) {
          await sleep(STREAM_RETRY_DELAY_MS);
          continue;
        }
        if (i < models.length - 1) break;
        throw new GeminiApiError(BUSY_GEMINI_MESSAGE, 503);
      }

      if (!res.ok) {
        const rawBody = await res.text();
        linked.cleanup();
        const detail = parseProviderErrorMessage(rawBody);
        lastStatus = res.status;
        lastDetail = detail;

        console.error(
          "Aura upstream error:",
          model,
          res.status,
          res.statusText,
          `attempt ${attempt + 1}`,
          rawBody.slice(0, 1000),
        );

        // If a model rejects thinkingConfig field, retry cleanly once without it.
        if (
          includeThinkingConfig &&
          res.status === 400 &&
          /thinking/i.test(detail)
        ) {
          includeThinkingConfig = false;
          continue;
        }

        // Gracefully downgrade restricted/rate-limited google_search -> url_context -> plain generation.
        const isToolError =
          activeTools &&
          activeTools.length > 0 &&
          (res.status === 400 || res.status === 403 || res.status === 429) &&
          /google[_ ]?search|url[_ ]?context|grounding|tool|quota|billing|not supported|not available|permission|feature|invalid argument/i.test(
            detail,
          );

        if (activeTools && activeTools.length > 0) {
          console.error(
            "[Aura Search Error]",
            res.status,
            detail || rawBody.slice(0, 400),
            { model, tools: activeTools.map((t) => Object.keys(t)[0]) },
          );
        }

        if (isToolError && activeTools) {
          if (hasTool(activeTools, "google_search") && hasTool(activeTools, "url_context")) {
            console.warn(
              `Aura stream: google_search unavailable on "${model}" (${res.status}); retrying with url_context only.`,
            );
            activeTools = activeTools.filter(
              (t) => !Object.prototype.hasOwnProperty.call(t, "google_search"),
            );
            opts.onToolFallback?.("url_context_only");
            continue;
          }
          console.warn(
            `Aura stream: tools unavailable on "${model}" (${res.status}); retrying without tools.`,
          );
          activeTools = undefined;
          opts.onToolFallback?.("none");
          continue;
        }

        if (TRANSIENT_STATUSES.has(res.status) && attempt === 0) {
          await sleep(STREAM_RETRY_DELAY_MS);
          continue;
        }

        const isModelUnavailable =
          res.status === 404 ||
          (res.status === 400 && /not found|not supported|unknown model/i.test(detail));

        if (
          (isModelUnavailable || TRANSIENT_STATUSES.has(res.status)) &&
          i < models.length - 1
        ) {
          console.warn(
            `Aura stream: falling back from "${model}" (${res.status}) to "${models[i + 1]}".`,
          );
          break;
        }

        if (res.status === 400 && /api[_ ]?key/i.test(detail)) {
          throw new GeminiApiError(INVALID_GEMINI_KEY_MESSAGE, 401);
        }

        throw buildFriendlyGeminiError(res.status, detail);
      }

      if (!res.body) {
        linked.cleanup();
        throw new GeminiApiError("Aura returned an empty stream.", 502);
      }

      // Response headers arrived — clear initial TTFB timer so long streams finish freely.
      linked.cleanup();

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      // Keep SSE buffer across pull() calls so lines split across chunks are never dropped.
      let buffer = "";
      let idleTimer: ReturnType<typeof setTimeout> | null = null;

      const clearIdleTimer = () => {
        if (idleTimer !== null) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
      };

      const resetIdleTimer = () => {
        clearIdleTimer();
        idleTimer = setTimeout(() => {
          void reader.cancel(new Error(`Stream idle timeout after ${idleTimeoutMs}ms`)).catch(() => {});
        }, idleTimeoutMs);
      };

      const seenUrls = new Set<string>();
      const collectedCitations: GroundingCitation[] = [];
      const collectedQueries = new Set<string>();

      const emitCitation = (rawUrl?: string, rawTitle?: string) => {
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl.trim())) return;
        const url = rawUrl.trim();
        if (seenUrls.has(url)) return;
        seenUrls.add(url);
        const domain = getDomainFromUrl(url);
        const title = (rawTitle ?? "").trim() || domain || url;
        collectedCitations.push({ title, url, ...(domain ? { domain } : {}) });
      };

      const extractDeltaFromLine = (rawLine: string): string => {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) return "";
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") return "";
        try {
          const parsed = JSON.parse(payload) as {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  annotations?: Array<{
                    type?: string;
                    url_citation?: { url?: string; title?: string };
                    url?: string;
                    title?: string;
                  }>;
                }>;
              };
              groundingMetadata?: {
                webSearchQueries?: string[];
                groundingChunks?: Array<{
                  web?: { uri?: string; title?: string };
                }>;
              };
              urlContextMetadata?: {
                urlMetadata?: Array<{ retrievedUrl?: string; urlRetrievalStatus?: string }>;
              };
              citationMetadata?: {
                citationSources?: Array<{ uri?: string; title?: string }>;
              };
            }>;
          };

          const cand = parsed.candidates?.[0];
          const prevCount = collectedCitations.length;
          const prevQueryCount = collectedQueries.size;

          const gm = cand?.groundingMetadata;
          if (Array.isArray(gm?.webSearchQueries)) {
            for (const q of gm.webSearchQueries) {
              if (typeof q === "string" && q.trim()) collectedQueries.add(q.trim());
            }
          }
          if (Array.isArray(gm?.groundingChunks)) {
            for (const chunk of gm.groundingChunks) {
              emitCitation(chunk?.web?.uri, chunk?.web?.title);
            }
          }
          if (Array.isArray(cand?.urlContextMetadata?.urlMetadata)) {
            for (const um of cand.urlContextMetadata.urlMetadata) {
              const status = um?.urlRetrievalStatus;
              if (status && status !== "URL_RETRIEVAL_STATUS_SUCCESS") {
                console.error("[Aura Web/URL Tool Error] url_context retrieval status:", {
                  url: um?.retrievedUrl,
                  status,
                });
                continue;
              }
              emitCitation(um?.retrievedUrl);
            }
          }
          if (Array.isArray(cand?.citationMetadata?.citationSources)) {
            for (const cs of cand.citationMetadata.citationSources) {
              emitCitation(cs?.uri, cs?.title);
            }
          }

          const parts = cand?.content?.parts ?? [];
          for (const p of parts) {
            if (Array.isArray(p.annotations)) {
              for (const ann of p.annotations) {
                emitCitation(
                  ann?.url_citation?.url ?? ann?.url,
                  ann?.url_citation?.title ?? ann?.title,
                );
              }
            }
          }

          if (
            opts.onGroundingMetadata &&
            (collectedCitations.length !== prevCount ||
              collectedQueries.size !== prevQueryCount)
          ) {
            opts.onGroundingMetadata({
              citations: [...collectedCitations],
              webSearchQueries: Array.from(collectedQueries),
            });
          }

          return parts.map((p) => p.text ?? "").join("");
        } catch {
          return "";
        }
      };

      const stream = new ReadableStream<string>({
        async pull(controller) {
          resetIdleTimer();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                clearIdleTimer();
                buffer += decoder.decode();
                if (buffer.trim()) {
                  const trailing = extractDeltaFromLine(buffer);
                  buffer = "";
                  if (trailing) {
                    controller.enqueue(trailing);
                  }
                }
                controller.close();
                return;
              }
              resetIdleTimer();
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";

              let emitted = false;
              for (const rawLine of lines) {
                const delta = extractDeltaFromLine(rawLine);
                if (delta) {
                  controller.enqueue(delta);
                  emitted = true;
                }
              }
              if (emitted) return;
            }
          } catch (err) {
            clearIdleTimer();
            if (opts.signal?.aborted) {
              controller.close();
              return;
            }
            controller.error(err);
          }
        },
        cancel() {
          clearIdleTimer();
          void reader.cancel().catch(() => {});
        },
      });

      return { stream, model };
    }
  }

  throw buildFriendlyGeminiError(lastStatus, lastDetail);
}

/**
 * Streams plain text tokens via SSE (`streamGenerateContent?alt=sse`) so chat replies
 * display their first token in under ~1 second. Retries/falls back cleanly before emitting.
 */
export async function streamText(
  prompt: string,
  opts: GeminiRequestOptions & { signal?: AbortSignal } = {},
): Promise<{ stream: ReadableStream<string>; model: string }> {
  return streamChat([{ role: "user", parts: [{ text: prompt }] }], opts);
}

/** Generates strict structured JSON output and parses it safely. */
export async function generateJson<T>(
  prompt: string,
  schemaHint?: string,
  opts: GeminiRequestOptions = {},
): Promise<{ data: T; model: string; raw: string }> {
  const fullPrompt = schemaHint
    ? `${prompt}\n\nReturn ONLY valid JSON matching this shape (no markdown fences, no commentary):\n${schemaHint}`
    : prompt;

  const { text, model } = await callGeminiParts([{ text: fullPrompt }], {
    ...opts,
    jsonMode: true,
  });

  const data = parseJsonFromModelText<T>(text);
  return { data, model, raw: text };
}

export interface GeminiFunctionCallSpec {
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiToolLoopResult {
  text: string;
  model: string;
  callsMade: Array<{
    name: string;
    args: Record<string, unknown>;
    response: Record<string, unknown>;
  }>;
}

/**
 * Runs a multi-turn Gemini function-calling loop (`generateContent` with `functionDeclarations`).
 * Preserves the raw model `content` turn (including any `thoughtSignature` from Gemini 3+)
 * when feeding `functionResponse` parts back into the conversation.
 */
export async function runChatWithTools(
  initialContents: GeminiContentTurn[],
  opts: GeminiRequestOptions & {
    functionDeclarations: ReadonlyArray<Record<string, unknown>>;
    executeTool: (call: GeminiFunctionCallSpec) => Promise<Record<string, unknown>>;
    maxIterations?: number;
    signal?: AbortSignal;
  },
): Promise<GeminiToolLoopResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new GeminiApiError(MISSING_GEMINI_KEY_MESSAGE, 503);
  }

  const models = resolveGeminiModels(opts.models);
  const timeoutMs = opts.timeoutMs ?? 20000;
  const maxIterations = opts.maxIterations ?? 5;

  let lastStatus = 502;
  let lastDetail = "";

  for (let mIdx = 0; mIdx < models.length; mIdx += 1) {
    const model = models[mIdx]!;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const conversation: Array<{ role: string; parts: Array<Record<string, unknown>> }> =
      initialContents.map((t) => ({
        role: t.role,
        parts: t.parts.map((p) => ({ ...p })),
      }));
    const callsMade: GeminiToolLoopResult["callsMade"] = [];
    let failedModel = false;

    for (let iter = 0; iter < maxIterations; iter += 1) {
      const linked = createLinkedAbortController(opts.signal, timeoutMs);
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: linked.controller.signal,
          body: JSON.stringify({
            contents: conversation,
            ...(opts.systemInstruction
              ? { systemInstruction: { parts: [{ text: opts.systemInstruction }] } }
              : {}),
            tools: [{ functionDeclarations: opts.functionDeclarations }],
            generationConfig: {
              temperature: opts.temperature ?? 0.2,
              ...(opts.maxOutputTokens ? { maxOutputTokens: opts.maxOutputTokens } : {}),
            },
          }),
        });
      } catch (networkErr) {
        linked.cleanup();
        if (opts.signal?.aborted) throw networkErr;
        lastStatus = 503;
        lastDetail = networkErr instanceof Error ? networkErr.message : "Network error";
        // Only switch models if no mutating tool has executed yet.
        if (callsMade.length === 0 && mIdx < models.length - 1) {
          failedModel = true;
          break;
        }
        throw new GeminiApiError(BUSY_GEMINI_MESSAGE, 503);
      }

      if (!res.ok) {
        const rawBody = await res.text();
        linked.cleanup();
        const detail = parseProviderErrorMessage(rawBody);
        lastStatus = res.status;
        lastDetail = detail;
        console.error(
          "Aura tool-call error:",
          model,
          res.status,
          res.statusText,
          rawBody.slice(0, 600),
        );
        const isModelUnavailable =
          res.status === 404 ||
          (res.status === 400 && /not found|not supported|unknown model/i.test(detail));
        if (
          callsMade.length === 0 &&
          (isModelUnavailable || TRANSIENT_STATUSES.has(res.status)) &&
          mIdx < models.length - 1
        ) {
          failedModel = true;
          break;
        }
        throw buildFriendlyGeminiError(res.status, detail);
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            role?: string;
            parts?: Array<
              Record<string, unknown> & {
                text?: string;
                functionCall?: { name?: string; args?: Record<string, unknown> };
              }
            >;
          };
        }>;
      };
      linked.cleanup();

      const candidateContent = json.candidates?.[0]?.content;
      const parts = Array.isArray(candidateContent?.parts) ? candidateContent.parts : [];
      const functionCalls = parts
        .map((p) => p.functionCall)
        .filter(
          (fc): fc is { name: string; args?: Record<string, unknown> } =>
            Boolean(fc && typeof fc.name === "string" && fc.name.trim().length > 0),
        );

      if (functionCalls.length === 0) {
        const text = parts
          .map((p) => (typeof p.text === "string" ? p.text : ""))
          .join("")
          .trim();
        return { text, model, callsMade };
      }

      // Append exact model turn (preserving thoughtSignature / call ordering).
      conversation.push({
        role: candidateContent?.role || "model",
        parts,
      });

      const responseParts: Array<Record<string, unknown>> = [];
      for (const fc of functionCalls) {
        const callName = fc.name.trim();
        const callArgs = fc.args && typeof fc.args === "object" ? fc.args : {};
        const toolResp = await opts.executeTool({ name: callName, args: callArgs });
        callsMade.push({ name: callName, args: callArgs, response: toolResp });
        responseParts.push({
          functionResponse: {
            name: callName,
            response: toolResp,
          },
        });
      }

      conversation.push({ role: "user", parts: responseParts });
    }

    if (!failedModel) {
      return { text: "", model, callsMade };
    }
  }

  throw buildFriendlyGeminiError(lastStatus, lastDetail);
}

/**
 * Generates raw JSON text using a dedicated systemInstruction and JSON MIME mode.
 * Leaves parsing and schema validation to the caller (e.g. PDF Generation Protocol validator).
 */
export async function generateRawJsonWithSystem(
  systemInstruction: string,
  userPrompt: string,
  opts: Omit<GeminiRequestOptions, "systemInstruction"> = {},
): Promise<{ raw: string; model: string }> {
  const { text, model } = await callGeminiParts([{ text: userPrompt }], {
    ...opts,
    systemInstruction,
    jsonMode: true,
  });
  return { raw: text, model };
}

/** Analyzes an image (base64 + MIME type) and returns structured JSON output. */
export async function analyzeImage<T>(
  base64: string,
  mimeType: string,
  prompt: string,
  opts: GeminiRequestOptions = {},
): Promise<{ data: T; model: string; raw: string }> {
  const { text, model } = await callGeminiParts(
    [
      { text: prompt },
      { inline_data: { mime_type: mimeType, data: base64 } },
    ],
    {
      ...opts,
      temperature: opts.temperature ?? 0.1,
      jsonMode: true,
    },
  );

  const data = parseJsonFromModelText<T>(text);
  return { data, model, raw: text };
}
