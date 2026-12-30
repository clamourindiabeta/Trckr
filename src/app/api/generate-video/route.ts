import { NextResponse } from "next/server";
import { generateText, hasGeminiKey } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const POLLINATIONS_BASE = "https://gen.pollinations.ai";
const VIDEO_TIMEOUT_MS = 65_000;
const MODEL_CACHE_TTL_MS = 15 * 60 * 1000;

interface ResolvedVideoModel {
  id: string;
  allowedDurations?: number[];
  minDuration?: number;
  maxDuration?: number;
}

const VIDEO_MODEL_CACHE_KEY = "video-models-v2";
const NON_VIDEO_MODEL_RE = /(?:image|flux|sdxl|turbo|z-image|gpt-image)/i;
const VIDEO_FAMILY_RE = /(?:veo|wan|seedance|kling|ltx|minimax|hailuo|sora|runway|pika)/i;

let cachedVideoModelV2: { key: string; model: ResolvedVideoModel; expiresAt: number } | null = null;

const EMPTY_VIDEO_SUBJECT_RE =
  /^(?:(?:hey|hi|aura|buddy)[,!\s]+)?(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:generate|create|make|produce|render)\s+(?:me\s+)?(?:(?:a|an|the|some|one)\s+)?(?:(?:short|quick|cool|nice|new|little|fun|awesome|amazing|realistic|cinematic|ai)\s+)*(?:video|clip|animation|reel|short|timelapse)(?:\s+(?:please|for\s+me|now|right\s+now|thanks|thank\s+you))?[.!?,]*$/i;

function extractVideoSubject(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || EMPTY_VIDEO_SUBJECT_RE.test(trimmed)) return "";
  const stripped = trimmed
    .replace(
      /^(?:(?:hey|hi|aura|buddy)[,!\s]+)?(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:generate|create|make|produce|render)\s+(?:me\s+)?(?:(?:a|an|the)\s+)?(?:(?:short|quick|cool|nice|new)\s+)*(?:video|clip|animation|reel|short|timelapse)\s+(?:of|about|showing|featuring|with)\s+/i,
      "",
    )
    .replace(/^video\s+of\s+/i, "")
    .replace(/\s+(?:please|for\s+me)[.!?,]*$/i, "")
    .replace(/^[.!?,;:\s]+|[.!?,;:\s]+$/g, "")
    .trim();
  if (!stripped) return "";
  if (
    /^(?:a|an|the|it|this|that|something|anything|one|video|clip|animation)$/i.test(
      stripped,
    )
  ) {
    return "";
  }
  return stripped;
}

interface RawModelEntry {
  id?: string;
  name?: string;
  type?: string;
  category?: string;
  output_modalities?: string[];
  allowed_durations?: unknown;
  min_duration?: unknown;
  max_duration?: unknown;
}

function toFinitePositiveNumber(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
  if (typeof val === "string") {
    const parsed = Number(val);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function normalizeModelEntry(entry: RawModelEntry): ResolvedVideoModel | null {
  const id = (entry.id ?? entry.name ?? "").trim();
  if (!id) return null;

  const allowedDurations = Array.isArray(entry.allowed_durations)
    ? Array.from(
        new Set(
          entry.allowed_durations
            .map((v) => toFinitePositiveNumber(v))
            .filter((v): v is number => v !== undefined),
        ),
      ).sort((a, b) => a - b)
    : undefined;

  const minDuration = toFinitePositiveNumber(entry.min_duration);
  const maxDuration = toFinitePositiveNumber(entry.max_duration);

  return {
    id,
    ...(allowedDurations && allowedDurations.length > 0 ? { allowedDurations } : {}),
    ...(minDuration !== undefined ? { minDuration } : {}),
    ...(maxDuration !== undefined ? { maxDuration } : {}),
  };
}

function isVideoModelEntry(entry: RawModelEntry): boolean {
  const id = (entry.id ?? entry.name ?? "").trim().toLowerCase();
  if (!id) return false;
  if (NON_VIDEO_MODEL_RE.test(id)) return false;

  const type = (entry.type ?? "").trim().toLowerCase();
  const cat = (entry.category ?? "").trim().toLowerCase();
  const mods = Array.isArray(entry.output_modalities)
    ? entry.output_modalities.map((v) => String(v).trim().toLowerCase())
    : [];

  return (
    mods.includes("video") ||
    type === "video" ||
    cat === "video" ||
    cat.includes("video") ||
    VIDEO_FAMILY_RE.test(id)
  );
}

function pickModelFromList(
  raw: unknown,
  preferredId?: string,
  fromDedicatedVideoEndpoint = false,
): ResolvedVideoModel | null {
  const candidates: RawModelEntry[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string" && item.trim()) {
        candidates.push({ id: item.trim() });
      } else if (item && typeof item === "object") {
        candidates.push(item as RawModelEntry);
      }
    }
  } else if (raw && typeof raw === "object") {
    const obj = raw as { data?: unknown; models?: unknown };
    const nested = Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.models)
        ? obj.models
        : [];
    return pickModelFromList(nested, preferredId, fromDedicatedVideoEndpoint);
  }

  if (preferredId) {
    const exact = candidates.find(
      (m) => (m.id ?? m.name ?? "").trim().toLowerCase() === preferredId.toLowerCase(),
    );
    if (exact && !NON_VIDEO_MODEL_RE.test((exact.id ?? exact.name ?? "").trim())) {
      return normalizeModelEntry(exact);
    }
    return null;
  }

  const strictMatches = candidates.filter((m) => isVideoModelEntry(m));
  if (strictMatches.length > 0) {
    return normalizeModelEntry(strictMatches[0]!);
  }

  // Only on the dedicated /video/models endpoint, allow an entry without modality tags
  // as long as it does NOT match any excluded image/turbo pattern.
  if (fromDedicatedVideoEndpoint) {
    const safeFallback = candidates.find((m) => {
      const id = (m.id ?? m.name ?? "").trim();
      return id.length > 0 && !NON_VIDEO_MODEL_RE.test(id);
    });
    if (safeFallback) {
      return normalizeModelEntry(safeFallback);
    }
  }

  // Never fall back to candidates[0] from mixed /v1/models (prevents picking image models).
  return null;
}

function parseRequestedDuration(raw: string): number {
  const match = /\b(\d{1,2})\s*(?:s|sec|secs|second|seconds)\b/i.exec(raw);
  if (!match) return 5;
  const n = Number.parseInt(match[1]!, 10);
  if (!Number.isFinite(n)) return 5;
  return Math.max(1, n);
}

function clampDurationForModel(
  requested: number,
  model: ResolvedVideoModel | null,
): number {
  if (model?.allowedDurations && model.allowedDurations.length > 0) {
    let best = model.allowedDurations[0]!;
    let bestDiff = Math.abs(best - requested);
    for (const candidate of model.allowedDurations) {
      const diff = Math.abs(candidate - requested);
      if (diff < bestDiff) {
        best = candidate;
        bestDiff = diff;
      }
    }
    return best;
  }

  const min = model?.minDuration ?? 1;
  const max = model?.maxDuration ?? 10;
  const safeMax = Math.max(min, max);
  return Math.min(safeMax, Math.max(min, requested));
}

function hasValidVideoMagic(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const bytes = new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength));
  // ISO BMFF / MP4: "ftyp" at offset 4..8
  const isMp4 =
    bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  // WebM / Matroska EBML header: 1A 45 DF A3
  const isWebm =
    bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  // Reject obvious JSON/HTML/text error payloads starting with '{', '[', '<'
  const first = bytes[0];
  if (first === 0x7b || first === 0x5b || first === 0x3c) return false;
  return isMp4 || isWebm;
}

async function resolveVideoModel(apiKey: string): Promise<ResolvedVideoModel | null> {
  const envModel = process.env.POLLINATIONS_VIDEO_MODEL?.trim() || undefined;
  const cacheKey = `${VIDEO_MODEL_CACHE_KEY}:${envModel ?? "auto"}`;

  if (
    cachedVideoModelV2 &&
    cachedVideoModelV2.key === cacheKey &&
    cachedVideoModelV2.expiresAt > Date.now() &&
    !NON_VIDEO_MODEL_RE.test(cachedVideoModelV2.model.id)
  ) {
    return cachedVideoModelV2.model;
  }

  const headers: Record<string, string> = apiKey
    ? { Authorization: `Bearer ${apiKey}` }
    : {};

  // Prefer /video/models FIRST (not mixed /v1/models) so we get video-only models & duration metadata.
  const endpoints: Array<{ url: string; dedicatedVideo: boolean }> = [
    { url: `${POLLINATIONS_BASE}/video/models`, dedicatedVideo: true },
    { url: `${POLLINATIONS_BASE}/v1/models`, dedicatedVideo: false },
  ];

  for (const { url: modelsUrl, dedicatedVideo } of endpoints) {
    try {
      const res = await fetch(modelsUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.warn("[aura/generate-video] models lookup non-OK:", {
          url: modelsUrl,
          status: res.status,
          body: errBody.slice(0, 300),
        });
        continue;
      }
      const json: unknown = await res.json();
      const picked = pickModelFromList(json, envModel, dedicatedVideo);
      if (picked && !NON_VIDEO_MODEL_RE.test(picked.id)) {
        cachedVideoModelV2 = {
          key: cacheKey,
          model: picked,
          expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
        };
        return picked;
      }
    } catch (err) {
      console.warn("[aura/generate-video] models lookup error:", modelsUrl, err);
    }
  }

  return envModel && !NON_VIDEO_MODEL_RE.test(envModel) ? { id: envModel } : null;
}

async function enhanceVideoPrompt(subject: string): Promise<string> {
  if (!hasGeminiKey()) return subject;
  try {
    const { text } = await generateText(
      [
        "Rewrite this video request into ONE concise, vivid text-to-video prompt describing subject, smooth natural motion, camera movement, lighting, and atmosphere.",
        "Avoid buzzwords like 4K, 8K, masterpiece, or hyperrealistic. Output ONLY the rewritten prompt under 450 characters.",
        `User request: ${subject}`,
      ].join("\n"),
      {
        temperature: 0.45,
        maxOutputTokens: 200,
        thinkingLevel: "minimal",
        timeoutMs: 9_000,
      },
    );
    const cleaned = text.replace(/^["'`]+|["'`]+$/g, "").trim();
    if (cleaned.length >= 10) return cleaned.slice(0, 600);
  } catch {
    // Fallback cleanly to the user's subject prompt.
  }
  return subject;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  // Flip VIDEO_GENERATION_ENABLED=true in env to re-enable the full video pipeline below.
  if (process.env.VIDEO_GENERATION_ENABLED !== "true") {
    return NextResponse.json(
      {
        status: "coming_soon",
        message:
          "Video generation is coming soon in Aura. For now, try generating an image with Aurora 1 or Ash Flash!",
      },
      { status: 200 },
    );
  }

  let body: { prompt?: unknown };
  try {
    body = (await request.json()) as { prompt?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const rawPrompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const subject = extractVideoSubject(rawPrompt);
  if (!subject) {
    return NextResponse.json(
      {
        error:
          "What scene would you like in the video? Describe the subject, setting, or motion and I'll generate it.",
        needsSubject: true,
      },
      { status: 400 },
    );
  }
  if (subject.length > 800) {
    return NextResponse.json(
      { error: "Keep video descriptions under 800 characters." },
      { status: 400 },
    );
  }

  const apiKey = process.env.POLLINATIONS_API_KEY?.trim() || "";
  if (!apiKey) {
    console.error("[aura/generate-video] missing POLLINATIONS_API_KEY env var");
    return NextResponse.json(
      { error: "Video generation is not configured on the server yet." },
      { status: 503 },
    );
  }

  const requestedDuration = parseRequestedDuration(rawPrompt);

  const [videoModel, enhancedPrompt] = await Promise.all([
    resolveVideoModel(apiKey),
    enhanceVideoPrompt(subject),
  ]);

  const durationSeconds = clampDurationForModel(requestedDuration, videoModel);

  const query = new URLSearchParams({
    duration: String(durationSeconds),
    aspectRatio: "16:9",
    nologo: "true",
  });
  if (videoModel?.id) {
    query.set("model", videoModel.id);
  }

  const url = `${POLLINATIONS_BASE}/video/${encodeURIComponent(enhancedPrompt)}?${query.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VIDEO_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => "");
      let errorMessage = "";
      try {
        const parsed = JSON.parse(rawErr) as {
          error?: { message?: unknown } | string;
          message?: unknown;
        };
        if (parsed && typeof parsed.error === "object" && typeof parsed.error?.message === "string") {
          errorMessage = parsed.error.message;
        } else if (typeof parsed?.error === "string") {
          errorMessage = parsed.error;
        } else if (typeof parsed?.message === "string") {
          errorMessage = parsed.message;
        }
      } catch {
        // Non-JSON error body; keep full rawErr below.
      }
      console.error("[aura/generate-video] upstream error:", {
        status: res.status,
        statusText: res.statusText,
        contentType: res.headers.get("content-type") || "",
        model: videoModel?.id ?? "(default)",
        duration: durationSeconds,
        errorMessage: errorMessage || "(none)",
        body: rawErr,
      });

      if (res.status === 400) {
        return NextResponse.json(
          { error: "That video description couldn't be processed. Try describing a clear scene." },
          { status: 400 },
        );
      }
      if (res.status === 401 || res.status === 403) {
        return NextResponse.json(
          { error: "Video generation access is unavailable right now. Please check server settings." },
          { status: 502 },
        );
      }
      if (res.status === 402) {
        return NextResponse.json(
          { error: "Video generation requires available balance on the server account." },
          { status: 402 },
        );
      }
      if (res.status === 429) {
        return NextResponse.json(
          { error: "Aura is briefly busy creating videos. Please try again shortly." },
          { status: 429 },
        );
      }
      return NextResponse.json(
        { error: "Aura couldn't create that video right now. Please try another description." },
        { status: 502 },
      );
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const isVideoHeader = contentType.includes("video") || contentType.includes("mp4");
    const buffer = await res.arrayBuffer();

    if (buffer.byteLength === 0 || !isVideoHeader || !hasValidVideoMagic(buffer)) {
      const sampleText = isVideoHeader
        ? `(binary, ${buffer.byteLength} bytes)`
        : new TextDecoder().decode(buffer.slice(0, 1000));
      console.error("[aura/generate-video] invalid video response:", {
        status: res.status,
        contentType,
        byteLength: buffer.byteLength,
        model: videoModel?.id ?? "(default)",
        duration: durationSeconds,
        body: sampleText,
      });
      return NextResponse.json(
        { error: "Aura received an invalid video response. Please try another prompt." },
        { status: 502 },
      );
    }

    return new Response(buffer, {
      status: 200,
      headers: {
        "Content-Type": "video/mp4",
        "Accept-Ranges": "bytes",
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[aura/generate-video] error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error && err.name === "AbortError"
            ? "Video generation took too long. Please try a shorter prompt."
            : "Aura hit a connection issue while creating your video.",
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timer);
  }
}
