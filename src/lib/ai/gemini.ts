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
  parts: Array<{ text: string }>;
}

export interface GeminiStreamOptions extends GeminiRequestOptions {
  signal?: AbortSignal;
  systemInstruction?: string;
  idleTimeoutMs?: number;
}

/**
 * Streams plain text tokens from a multi-turn Gemini `contents` conversation via SSE
 * (`streamGenerateContent?alt=sse`). Uses an initial TTFB timeout and resets an idle
 * watchdog per received chunk so long responses never abort mid-sentence.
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

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i]!;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    let includeThinkingConfig = Boolean(opts.thinkingLevel);

    for (let attempt = 0; attempt < 2; attempt += 1) {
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
        };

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
          `attempt ${attempt + 1}/2`,
          rawBody.slice(0, 1000),
        );

        // If a model rejects thinkingConfig field, retry cleanly once without it.
        if (
          includeThinkingConfig &&
          res.status === 400 &&
          /thinking/i.test(detail) &&
          attempt === 0
        ) {
          includeThinkingConfig = false;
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

      const extractDeltaFromLine = (rawLine: string): string => {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) return "";
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") return "";
        try {
          const parsed = JSON.parse(payload) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          return (parsed.candidates?.[0]?.content?.parts ?? [])
            .map((p) => p.text ?? "")
            .join("");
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
