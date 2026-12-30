// Server-only Tavily web search helper for Aura (/api/ai/chat).
// Never import this module from Client Components or prefix TAVILY_API_KEY with NEXT_PUBLIC_.

export interface TavilySearchResult {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  score?: number;
}

export interface TavilySearchResponseData {
  answer: string | null;
  results: TavilySearchResult[];
}

const TAVILY_ENDPOINT = "https://api.tavily.com/search";
const TAVILY_TIMEOUT_MS = 7000;

function safeDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return rawUrl;
  }
}

export function hasTavilyKey(): boolean {
  return Boolean(process.env.TAVILY_API_KEY?.trim());
}

/**
 * Queries Tavily live web search API (`search_depth: "basic"`, `include_answer: true`).
 * Returns `null` gracefully if `TAVILY_API_KEY` is missing or the request fails.
 */
export async function searchWithTavily(
  query: string,
  maxResults = 5,
): Promise<TavilySearchResponseData | null> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  const trimmed = query.trim();
  if (!apiKey || !trimmed) return null;

  try {
    const res = await fetch(TAVILY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query: trimmed,
        search_depth: "basic",
        max_results: maxResults,
        include_answer: true,
      }),
      signal: AbortSignal.timeout(TAVILY_TIMEOUT_MS),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(
        "[Aura Tavily Error]",
        res.status,
        errText.slice(0, 300),
      );
      return null;
    }

    const json = (await res.json()) as {
      answer?: string | null;
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        score?: number;
      }>;
    };

    const rawResults = Array.isArray(json.results) ? json.results : [];
    const results: TavilySearchResult[] = [];
    const seen = new Set<string>();

    for (const item of rawResults) {
      const url = typeof item.url === "string" ? item.url.trim() : "";
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const domain = safeDomain(url);
      const title =
        typeof item.title === "string" && item.title.trim()
          ? item.title.trim()
          : domain;
      const snippet =
        typeof item.content === "string"
          ? item.content.replace(/\s+/g, " ").trim().slice(0, 600)
          : "";
      results.push({
        title,
        url,
        domain,
        snippet,
        ...(typeof item.score === "number" ? { score: item.score } : {}),
      });
    }

    const answer =
      typeof json.answer === "string" && json.answer.trim()
        ? json.answer.trim()
        : null;

    if (!answer && results.length === 0) return null;
    return { answer, results };
  } catch (err) {
    console.error(
      "[Aura Tavily Error]",
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export function formatTavilyContext(data: TavilySearchResponseData): string {
  const parts: string[] = ["Live web search results:"];
  if (data.answer) {
    parts.push(`Quick summary: ${data.answer}`);
  }
  data.results.forEach((r, idx) => {
    parts.push(
      `${idx + 1}. ${r.title} (${r.domain})\n   URL: ${r.url}${r.snippet ? `\n   Snippet: ${r.snippet}` : ""}`,
    );
  });
  return parts.join("\n\n");
}
