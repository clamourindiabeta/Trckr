// Server-only URL normalization and lightweight HTML fetch fallback for Aura web/URL reading.
// Used when Gemini's url_context/google_search tools fail or return no grounding metadata.

export interface WebsiteSnapshot {
  url: string;
  domain: string;
  title: string;
  description: string;
  text: string;
}

const MAX_FETCH_CHARS = 6000;
const FETCH_TIMEOUT_MS = 6000;
const MAX_URLS_PER_MESSAGE = 2;

const COMMON_TLDS = new Set([
  "com", "in", "org", "net", "io", "ai", "app", "dev", "co", "me", "edu", "gov",
  "info", "biz", "store", "shop", "site", "online", "tech", "xyz", "cloud", "uk",
  "us", "ca", "au", "de", "fr", "jp", "sg", "tv", "gg", "fm", "ly", "to", "cc",
  "pro", "club", "blog", "design", "agency", "studio", "live", "world", "news",
  "media", "art", "finance", "health", "life", "work", "space", "fun", "page",
  "link", "click", "wiki", "so", "sh", "ac", "int", "mil",
]);

// Compound TLDs like .co.in, .com.au, .co.uk
const COMPOUND_TLD_SECOND = new Set(["co", "com", "org", "net", "ac", "edu", "gov"]);

const FULL_URL_RE = /https?:\/\/[^\s<>"')]+/gi;
const BARE_DOMAIN_RE =
  /(?<![@/\w.-])((?:www\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,18}(?:\/[^\s<>"')]*)?)/gi;

function splitTrailingPunctuation(raw: string): { clean: string; trailing: string } {
  const match = raw.match(/^(.*?)([.,;:!?)}\]"']+)$/);
  if (!match) return { clean: raw, trailing: "" };
  return { clean: match[1]!, trailing: match[2]! };
}

function isLikelyBareDomain(candidate: string): boolean {
  const hostPart = candidate.split("/")[0]?.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
  if (!hostPart || hostPart.length < 4 || hostPart.includes("..")) return false;
  if (hostPart.startsWith("www.")) return true;

  const labels = hostPart.split(".");
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1]!;
  if (!COMMON_TLDS.has(tld)) return false;

  // Reject bare numeric strings like "3.14" or common short filenames unless compound TLD.
  const prev = labels[labels.length - 2]!;
  if (/^\d+$/.test(prev) && /^\d+$/.test(tld)) return false;
  if (labels.length === 2 && !COMPOUND_TLD_SECOND.has(tld)) {
    return /^[a-z0-9-]+$/i.test(prev) && prev.length >= 2;
  }
  return true;
}

function safeDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return rawUrl;
  }
}

/**
 * Normalizes bare domains (e.g. `kanhaiyacollection.com`, `example.in`, `www.site.com`)
 * into full `https://` URLs in the prompt and returns deduplicated detected URLs.
 */
export function normalizeBareDomains(text: string): {
  normalizedText: string;
  urls: string[];
} {
  const seen = new Set<string>();
  const urls: string[] = [];

  const recordUrl = (url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      const canonical = parsed.toString().replace(/\/$/, "") === `${parsed.protocol}//${parsed.host}`
        ? `${parsed.protocol}//${parsed.host}`
        : parsed.toString();
      if (!seen.has(canonical)) {
        seen.add(canonical);
        urls.push(canonical);
      }
    } catch {
      // Ignore malformed URLs.
    }
  };

  // Preserve existing full URLs verbatim via temporary tokens so bare-domain pass skips them.
  const placeholders: string[] = [];
  const masked = text.replace(FULL_URL_RE, (rawMatch) => {
    const { clean, trailing } = splitTrailingPunctuation(rawMatch);
    recordUrl(clean);
    const token = `__AURA_URL_${placeholders.length}__`;
    placeholders.push(clean);
    return `${token}${trailing}`;
  });

  const normalizedMasked = masked.replace(BARE_DOMAIN_RE, (rawMatch) => {
    const { clean, trailing } = splitTrailingPunctuation(rawMatch);
    if (!isLikelyBareDomain(clean)) return rawMatch;
    const full = `https://${clean}`;
    recordUrl(full);
    return `${full}${trailing}`;
  });

  const normalizedText = normalizedMasked.replace(
    /__AURA_URL_(\d+)__/g,
    (_, idx) => placeholders[Number(idx)] ?? "",
  );

  return { normalizedText, urls: urls.slice(0, MAX_URLS_PER_MESSAGE) };
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : " ";
    });
}

function extractTagContent(html: string, regex: RegExp): string {
  const match = html.match(regex);
  if (!match?.[1]) return "";
  return decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function htmlToCleanText(html: string): { title: string; description: string; text: string } {
  const title = extractTagContent(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const description =
    extractTagContent(
      html,
      /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i,
    ) ||
    extractTagContent(
      html,
      /<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i,
    ) ||
    extractTagContent(
      html,
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i,
    );

  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
    .replace(/<\/?(?:p|div|br|li|h[1-6]|tr|section|article|header|footer|nav)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const decoded = decodeHtmlEntities(stripped)
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, MAX_FETCH_CHARS);

  return { title, description, text: decoded };
}

/**
 * Lightweight server-side HTML fetch fallback used when Gemini's url_context/google_search
 * fails or returns no grounding metadata for a detected URL.
 */
export async function fetchWebsiteSnapshot(rawUrl: string): Promise<WebsiteSnapshot | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (isBlockedHost(parsed.hostname)) return null;

  try {
    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      console.error("[Aura Web/URL Tool Error] Direct fetch failed:", res.status, parsed.toString());
      return null;
    }

    const finalUrl = res.url || parsed.toString();
    try {
      const finalParsed = new URL(finalUrl);
      if (isBlockedHost(finalParsed.hostname)) return null;
    } catch {
      return null;
    }

    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml") &&
      !contentType.includes("text/plain")
    ) {
      return null;
    }

    const rawBody = await res.text();
    const { title, description, text } = htmlToCleanText(rawBody);
    if (!title && !description && text.length < 40) {
      return null;
    }

    const domain = safeDomain(finalUrl);
    return {
      url: finalUrl,
      domain,
      title: title || domain,
      description,
      text,
    };
  } catch (err) {
    console.error("[Aura Web/URL Tool Error] Direct fetch exception:", parsed.toString(), err);
    return null;
  }
}

export function looksLikeBrowseRefusal(text: string): boolean {
  return (
    /\b(?:cannot|can't|unable to|do not|don't)\s+(?:directly\s+)?(?:browse|access|fetch|visit|open|read|crawl)\s+(?:live\s+)?(?:web|website|internet|url|link|external|page|data)/i.test(
      text,
    ) ||
    /\b(?:don't|do not)\s+have\s+(?:live\s+)?(?:internet|web|browsing)\s+access\b/i.test(text)
  );
}

export function looksLikeRealtimeRefusal(text: string): boolean {
  return (
    looksLikeBrowseRefusal(text) ||
    /\b(?:do not|don't)\s+have\s+(?:access\s+to\s+)?(?:real[- ]?time|live|current|up[- ]to[- ]date)\s*(?:access|data|information|updates?)?/i.test(
      text,
    ) ||
    /\b(?:cannot|can't|unable to)\s+(?:provide|check|give|retrieve|look\s+up|tell\s+you)\s+(?:real[- ]?time|live|current)\s+(?:data|aqi|weather|news|prices?|scores?|updates?|information)/i.test(
      text,
    ) ||
    /\bmy\s+(?:knowledge\s+)?cutoff\b/i.test(text)
  );
}

export interface WebSearchResult {
  title: string;
  url: string;
  domain: string;
  snippet: string;
}

const MAX_SEARCH_RESULTS = 5;

function unwrapDuckDuckGoUrl(rawHref: string): string | null {
  const decoded = decodeHtmlEntities(rawHref).trim();
  if (!decoded) return null;

  let target = decoded;
  if (decoded.startsWith("//")) {
    target = `https:${decoded}`;
  } else if (decoded.startsWith("/l/?")) {
    target = `https://duckduckgo.com${decoded}`;
  }

  try {
    const parsed = new URL(target);
    if (
      parsed.hostname.endsWith("duckduckgo.com") &&
      parsed.pathname.startsWith("/l/")
    ) {
      const uddg = parsed.searchParams.get("uddg");
      if (!uddg) return null;
      const unwrapped = new URL(uddg);
      if (unwrapped.protocol !== "http:" && unwrapped.protocol !== "https:") return null;
      if (isBlockedHost(unwrapped.hostname)) return null;
      return unwrapped.toString();
    }
    if (parsed.hostname.endsWith("duckduckgo.com") && parsed.pathname.startsWith("/y.js")) {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (isBlockedHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function stripTagsClean(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lightweight free-tier web search fallback using DuckDuckGo HTML results.
 * Returns up to 5 parsed results with titles, URLs, domains, and snippets.
 */
export async function searchWebDuckDuckGo(query: string): Promise<WebSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`;
  try {
    const res = await fetch(endpoint, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Accept-Language": "en-US,en;q=0.9",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      console.error("[Aura Search Error] DuckDuckGo fallback HTTP error:", res.status, trimmed);
      return [];
    }

    const html = await res.text();
    const results: WebSearchResult[] = [];
    const seenUrls = new Set<string>();

    // Walk each DuckDuckGo result block (<a class="result__a"> paired with its snippet).
    const linkRe =
      /<a\b[^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const altLinkRe =
      /<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;

    const matches: Array<{ index: number; end: number; href: string; rawTitle: string }> = [];
    for (const m of html.matchAll(linkRe)) {
      if (m[1] && m[2]) {
        matches.push({
          index: m.index ?? 0,
          end: (m.index ?? 0) + m[0].length,
          href: m[1],
          rawTitle: m[2],
        });
      }
    }
    if (matches.length === 0) {
      for (const m of html.matchAll(altLinkRe)) {
        if (m[1] && m[2]) {
          matches.push({
            index: m.index ?? 0,
            end: (m.index ?? 0) + m[0].length,
            href: m[1],
            rawTitle: m[2],
          });
        }
      }
    }

    for (let i = 0; i < matches.length && results.length < MAX_SEARCH_RESULTS; i += 1) {
      const entry = matches[i]!;
      const url = unwrapDuckDuckGoUrl(entry.href);
      if (!url || seenUrls.has(url)) continue;

      const title = stripTagsClean(entry.rawTitle);
      if (!title) continue;

      const nextStart = matches[i + 1]?.index ?? html.length;
      const chunk = html.slice(entry.end, Math.min(nextStart, entry.end + 2500));
      const snippetMatch = chunk.match(
        /<(?:a|div)\b[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/i,
      );
      const snippet = snippetMatch?.[1] ? stripTagsClean(snippetMatch[1]) : "";

      seenUrls.add(url);
      results.push({
        title,
        url,
        domain: safeDomain(url),
        snippet,
      });
    }

    return results;
  } catch (err) {
    console.error("[Aura Search Error] DuckDuckGo fallback exception:", trimmed, err);
    return [];
  }
}
