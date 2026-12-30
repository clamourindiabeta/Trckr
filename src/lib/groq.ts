// Server-only Groq backup streaming LLM helper for Aura (/api/ai/chat).
// Automatically used when Gemini hits rate limits (429) or transient outages on text turns.
// Never import this module from Client Components or prefix GROQ_API_KEY with NEXT_PUBLIC_.

export interface GroqChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GroqStreamOptions {
  messages: GroqChatMessage[];
  systemInstruction?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
] as const;

export function hasGroqKey(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function resolveGroqModels(): ReadonlyArray<string> {
  const envModel = process.env.GROQ_MODEL?.trim();
  if (envModel) {
    return [envModel, ...DEFAULT_GROQ_MODELS.filter((m) => m !== envModel)];
  }
  return DEFAULT_GROQ_MODELS;
}

/**
 * Streams plain text tokens from Groq's OpenAI-compatible SSE endpoint.
 * Falls back across configured Groq models before throwing.
 */
export async function streamGroqChat({
  messages,
  systemInstruction,
  temperature = 0.55,
  maxTokens = 4096,
  signal,
}: GroqStreamOptions): Promise<{ stream: ReadableStream<string>; model: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured on the server.");
  }

  const fullMessages: GroqChatMessage[] = [
    ...(systemInstruction ? [{ role: "system" as const, content: systemInstruction }] : []),
    ...messages,
  ];

  const models = resolveGroqModels();
  let lastError: Error | null = null;

  for (const model of models) {
    try {
      const res = await fetch(GROQ_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal,
        body: JSON.stringify({
          model,
          messages: fullMessages,
          temperature,
          max_tokens: maxTokens,
          stream: true,
        }),
      });

      if (!res.ok || !res.body) {
        const bodyText = await res.text().catch(() => "");
        console.error("[Aura Groq Error]", model, res.status, bodyText.slice(0, 300));
        lastError = new Error(`Groq HTTP ${res.status}`);
        if (res.status === 401 || res.status === 403) {
          throw lastError;
        }
        continue;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const stream = new ReadableStream<string>({
        async pull(controller) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                buffer += decoder.decode();
                if (buffer.trim()) {
                  const tail = extractGroqDelta(buffer);
                  if (tail) controller.enqueue(tail);
                }
                controller.close();
                return;
              }
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";
              let emitted = false;
              for (const rawLine of lines) {
                const delta = extractGroqDelta(rawLine);
                if (delta) {
                  controller.enqueue(delta);
                  emitted = true;
                }
              }
              if (emitted) return;
            }
          } catch (err) {
            if (signal?.aborted) {
              controller.close();
              return;
            }
            controller.error(err);
          }
        },
        cancel() {
          void reader.cancel().catch(() => {});
        },
      });

      return { stream, model: `groq/${model}` };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
      console.error("[Aura Groq Error]", model, lastError.message);
    }
  }

  throw lastError ?? new Error("Groq fallback failed.");
}

function extractGroqDelta(rawLine: string): string {
  const line = rawLine.trim();
  if (!line.startsWith("data:")) return "";
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") return "";
  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string } }>;
    };
    return parsed.choices?.[0]?.delta?.content ?? "";
  } catch {
    return "";
  }
}
