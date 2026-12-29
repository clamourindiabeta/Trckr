// Central server-only Gemini helper for all TRCKR smart/AI features.
// Never import this module from Client Components or prefix GEMINI_API_KEY with NEXT_PUBLIC_.

export const DEFAULT_GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-2.5-flash",
] as const;

export const INVALID_GEMINI_KEY_MESSAGE =
  "Invalid GEMINI_API_KEY — check .env.local and restart dev server.";

export const MISSING_GEMINI_KEY_MESSAGE =
  "GEMINI_API_KEY is not configured on the server. Add it to .env.local and restart the dev server.";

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
    throw new GeminiApiError("Gemini returned an empty response.", 502);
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
      "Could not parse structured JSON from Gemini response.",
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

function buildFriendlyGeminiError(status: number, detail: string): GeminiApiError {
  if (
    status === 401 ||
    (status === 400 && /api[_ ]?key/i.test(detail)) ||
    status === 403
  ) {
    return new GeminiApiError(
      detail ? `${INVALID_GEMINI_KEY_MESSAGE} (${detail})` : INVALID_GEMINI_KEY_MESSAGE,
      401,
    );
  }
  if (status === 429) {
    return new GeminiApiError(
      detail
        ? `Gemini rate limit exceeded (429): ${detail}`
        : "Gemini rate limit exceeded (429). Please wait a moment and try again.",
      429,
    );
  }
  if (status === 404) {
    return new GeminiApiError(
      detail
        ? `Gemini model not found (404): ${detail}`
        : "Configured Gemini model was not found (404).",
      502,
    );
  }
  return new GeminiApiError(
    detail ? `Gemini request failed (${status}): ${detail}` : `Gemini request failed (${status}).`,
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

    const res = await fetch(endpoint, {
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

    if (!res.ok) {
      const detail = parseProviderErrorMessage(await res.text());
      lastStatus = res.status;
      lastDetail = detail;

      const isModelUnavailable =
        res.status === 404 ||
        (res.status === 400 && /not found|not supported|unknown model/i.test(detail));

      if (isModelUnavailable && i < models.length - 1) {
        console.warn(`[gemini] model "${model}" unavailable (${res.status}); trying fallback.`);
        continue;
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
      throw new GeminiApiError(
        `Gemini blocked the request (${json.promptFeedback.blockReason}).`,
        422,
      );
    }

    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!text) {
      const reason = json.candidates?.[0]?.finishReason ?? "empty response";
      throw new GeminiApiError(`Gemini returned no content (${reason}).`, 502);
    }

    return { text, model };
  }

  throw buildFriendlyGeminiError(lastStatus, lastDetail);
}

/** Generates concise plain text using the configured Gemini model. */
export async function generateText(
  prompt: string,
  opts: GeminiRequestOptions = {},
): Promise<{ text: string; model: string }> {
  return callGeminiParts([{ text: prompt }], {
    ...opts,
    jsonMode: false,
  });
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
