import { NextResponse } from "next/server";
import { analyzeImage, generateText, hasGeminiKey } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const CLOUDFLARE_MODEL = "@cf/black-forest-labs/flux-2-dev";
const MAX_REF_BASE64_CHARS = 7_000_000; // ~5 MB binary
const CF_TIMEOUT_MS = 45_000;
const POLLINATIONS_TIMEOUT_MS = 26_000;

export type ImageEngineId = "cloudflare" | "pollinations";

export interface EngineImageResult {
  engine: ImageEngineId;
  label: string;
  ok: boolean;
  imageUrl?: string;
  mimeType?: string;
  durationMs: number;
  error?: string;
}

function detectImageMime(base64: string): string {
  const head = base64.slice(0, 16);
  if (head.startsWith("iVBOR")) return "image/png";
  if (head.startsWith("UklGR")) return "image/webp";
  if (head.startsWith("R0lGOD")) return "image/gif";
  return "image/jpeg";
}

function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...init, signal: controller.signal }).finally(() =>
    clearTimeout(timer),
  );
}

async function enhancePromptWithGemini(params: {
  rawPrompt: string;
  refData: string;
  refMime: string;
}): Promise<{ prompt: string; bridged: boolean }> {
  const { rawPrompt, refData, refMime } = params;
  if (!hasGeminiKey()) {
    return { prompt: rawPrompt, bridged: false };
  }

  // Case A: Attached reference image (edit/recolor request) -> Gemini Vision bridge.
  if (refData && refData.length <= MAX_REF_BASE64_CHARS) {
    const safeMime = refMime.startsWith("image/") ? refMime : "image/jpeg";
    const visionBridge = await analyzeImage<{ prompt?: string }>(
      refData,
      safeMime,
      [
        "You are an expert prompt writer for FLUX.2 Dev image editing.",
        "Inspect the attached reference image carefully and rewrite the request in this exact order:",
        "1. Subject (exact character/object, pose, expression, clothing, accessories)",
        "2. Action / Setting (exact framing, placement, background elements)",
        "3. Lighting & Camera Optics (light direction, softness, lens length & aperture if photographic)",
        "4. Natural Textures / Exact Hex Colors (material finish, authentic grain, exact hex color codes for requested color edits)",
        `Apply the user's requested edit faithfully while preserving everything else: "${rawPrompt.replace(/"/g, '\\"')}"`,
        "STRICTLY AVOID buzzwords like '4K', '8K', 'photorealistic', 'hyperrealistic', 'ultra realistic', or 'masterpiece'.",
        "Output ONLY valid JSON matching {\"prompt\":\"...\"} under 850 characters.",
      ].join("\n"),
      {
        temperature: 0.25,
        maxOutputTokens: 420,
        thinkingLevel: "minimal",
        timeoutMs: 18_000,
      },
    );
    const rewritten = visionBridge.data?.prompt?.trim();
    if (rewritten) {
      return { prompt: rewritten.slice(0, 950), bridged: true };
    }
    throw new Error("Vision prompt bridge returned an empty description.");
  }

  // Case B: Text-only prompt -> structured Subject -> Action/Setting -> Lighting & Camera Optics -> Natural Textures/Exact Hex Colors.
  try {
    const { text } = await generateText(
      [
        "Rewrite the following image request into ONE crisp visual prompt for FLUX.2 Dev using this exact order:",
        "Subject → Action/Setting → Lighting & Camera Optics (e.g., 35mm lens, f/2.2, soft daylight) → Natural Textures / Exact Hex Colors.",
        "If the user requests an illustration, logo, or stylized art, preserve that exact style cleanly instead of forcing photography cues.",
        "STRICTLY AVOID buzzwords like: 4K, 8K, UHD, photorealistic, hyperrealistic, ultra realistic, masterpiece, trending on artstation.",
        "Return ONLY the final rewritten prompt string—no quotes, no labels, no preamble. Keep under 700 characters.",
        `User request: ${rawPrompt}`,
      ].join("\n"),
      {
        temperature: 0.45,
        maxOutputTokens: 280,
        thinkingLevel: "minimal",
        timeoutMs: 10_000,
      },
    );
    const cleaned = text.replace(/^["'`]+|["'`]+$/g, "").trim();
    if (cleaned.length >= 12) {
      return { prompt: cleaned.slice(0, 950), bridged: false };
    }
  } catch (err) {
    console.warn("[aura/generate-image] prompt enhancer fallback:", err);
  }

  return { prompt: rawPrompt, bridged: false };
}

async function runCloudflareFlux(
  prompt: string,
  refData = "",
  refMime = "",
): Promise<EngineImageResult> {
  const startedAt = Date.now();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || "";

  if (!accountId || !apiToken) {
    return {
      engine: "cloudflare",
      label: "Cloudflare FLUX",
      ok: false,
      durationMs: Date.now() - startedAt,
      error: "Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN.",
    };
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${CLOUDFLARE_MODEL}`;

  const formData = new FormData();
  formData.append("prompt", prompt);
  formData.append("width", "1024");
  formData.append("height", "1024");
  formData.append("steps", "25");

  if (refData && refData.length <= MAX_REF_BASE64_CHARS) {
    const safeMime = refMime.startsWith("image/") ? refMime : "image/jpeg";
    const ext = safeMime.includes("png")
      ? "png"
      : safeMime.includes("webp")
        ? "webp"
        : "jpg";
    const bytes = Buffer.from(refData, "base64");
    const refBlob = new Blob([bytes], { type: safeMime });
    formData.append("input_image_0", refBlob, `input_image_0.${ext}`);
  }

  try {
    // Do NOT set Content-Type manually so fetch attaches the multipart boundary automatically.
    const res = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
        },
        body: formData,
      },
      CF_TIMEOUT_MS,
    );

    if (!res.ok) {
      const rawError = await res.text();
      console.error(
        "Aura Cloudflare image error:",
        res.status,
        res.statusText,
        rawError.slice(0, 500),
      );
      return {
        engine: "cloudflare",
        label: "Cloudflare FLUX",
        ok: false,
        durationMs: Date.now() - startedAt,
        error:
          res.status === 429
            ? "Cloudflare rate limit reached."
            : res.status === 401 || res.status === 403
              ? "Cloudflare credentials rejected."
              : `Cloudflare returned HTTP ${res.status}.`,
      };
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.startsWith("image/")) {
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength === 0) {
        return {
          engine: "cloudflare",
          label: "Cloudflare FLUX",
          ok: false,
          durationMs: Date.now() - startedAt,
          error: "Cloudflare returned an empty image.",
        };
      }
      const mimeType = contentType.split(";")[0]?.trim() || "image/png";
      const base64 = Buffer.from(buffer).toString("base64");
      return {
        engine: "cloudflare",
        label: "Cloudflare FLUX",
        ok: true,
        imageUrl: `data:${mimeType};base64,${base64}`,
        mimeType,
        durationMs: Date.now() - startedAt,
      };
    }

    const json = (await res.json().catch(() => null)) as {
      result?: { image?: string };
      errors?: Array<{ message?: string }>;
    } | null;

    const rawImage = json?.result?.image?.trim();
    if (!rawImage) {
      return {
        engine: "cloudflare",
        label: "Cloudflare FLUX",
        ok: false,
        durationMs: Date.now() - startedAt,
        error: json?.errors?.[0]?.message || "Cloudflare returned no image payload.",
      };
    }

    const alreadyDataUrl = rawImage.startsWith("data:image/");
    const imageUrl = alreadyDataUrl ? rawImage : `data:image/png;base64,${rawImage}`;

    return {
      engine: "cloudflare",
      label: "Cloudflare FLUX",
      ok: true,
      imageUrl,
      mimeType: "image/png",
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    console.error("Aura Cloudflare image error:", err);
    return {
      engine: "cloudflare",
      label: "Cloudflare FLUX",
      ok: false,
      durationMs: Date.now() - startedAt,
      error:
        err instanceof Error && err.name === "AbortError"
          ? "Cloudflare timed out."
          : "Cloudflare network error.",
    };
  }
}

async function runPollinationsFlux(prompt: string): Promise<EngineImageResult> {
  const startedAt = Date.now();
  const apiKey = process.env.POLLINATIONS_API_KEY?.trim() || "";
  const url = `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?model=flux&width=1024&height=1024&nologo=true`;

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetchWithTimeout(
      url,
      { method: "GET", headers },
      POLLINATIONS_TIMEOUT_MS,
    );

    if (!res.ok) {
      const rawError = await res.text().catch(() => "");
      console.error(
        "Aura Pollinations image error:",
        res.status,
        res.statusText,
        rawError.slice(0, 400),
      );
      return {
        engine: "pollinations",
        label: "Pollinations FLUX",
        ok: false,
        durationMs: Date.now() - startedAt,
        error:
          res.status === 429
            ? "Pollinations rate limit reached."
            : res.status === 401 || res.status === 403
              ? "Pollinations credentials rejected."
              : `Pollinations returned HTTP ${res.status}.`,
      };
    }

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength === 0) {
      return {
        engine: "pollinations",
        label: "Pollinations FLUX",
        ok: false,
        durationMs: Date.now() - startedAt,
        error: "Pollinations returned an empty image.",
      };
    }

    const contentType = res.headers.get("content-type") || "image/jpeg";
    const base64 = Buffer.from(buffer).toString("base64");
    const mimeType = contentType.startsWith("image/")
      ? contentType.split(";")[0]?.trim() || "image/jpeg"
      : detectImageMime(base64);

    return {
      engine: "pollinations",
      label: "Pollinations FLUX",
      ok: true,
      imageUrl: `data:${mimeType};base64,${base64}`,
      mimeType,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    console.error("Aura Pollinations image error:", err);
    return {
      engine: "pollinations",
      label: "Pollinations FLUX",
      ok: false,
      durationMs: Date.now() - startedAt,
      error:
        err instanceof Error && err.name === "AbortError"
          ? "Pollinations timed out."
          : "Pollinations network error.",
    };
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: {
    prompt?: unknown;
    mode?: unknown;
    model?: unknown;
    referenceImage?: {
      mimeType?: unknown;
      dataBase64?: unknown;
    };
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const rawPrompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const mode: "auto" | "compare" = body.mode === "compare" ? "compare" : "auto";
  const selectedModel: "aurora-1" | "ash-flash" =
    body.model === "ash-flash" ? "ash-flash" : "aurora-1";

  if (!rawPrompt) {
    return NextResponse.json(
      { error: "Describe the image you want to create." },
      { status: 400 },
    );
  }
  if (rawPrompt.length > 1000) {
    return NextResponse.json(
      { error: "Keep image descriptions under 1,000 characters." },
      { status: 400 },
    );
  }

  const refMime =
    typeof body.referenceImage?.mimeType === "string"
      ? body.referenceImage.mimeType.trim().toLowerCase()
      : "";
  const refData =
    typeof body.referenceImage?.dataBase64 === "string"
      ? body.referenceImage.dataBase64.trim()
      : "";

  let prompt = rawPrompt;
  let bridged = false;

  try {
    const enhanced = await enhancePromptWithGemini({
      rawPrompt,
      refData,
      refMime,
    });
    prompt = enhanced.prompt;
    bridged = enhanced.bridged;
  } catch (err) {
    console.error("Aura image prompt bridge failed:", err);
    return NextResponse.json(
      {
        error:
          "Aura couldn't analyze the attached reference image right now. Please try again.",
      },
      { status: 502 },
    );
  }

  // Compare mode: run both Cloudflare and Pollinations in parallel with the exact same enhanced prompt.
  if (mode === "compare") {
    const settled = await Promise.allSettled([
      runCloudflareFlux(prompt, refData, refMime),
      runPollinationsFlux(prompt),
    ]);

    const results: EngineImageResult[] = settled.map((s, idx) => {
      if (s.status === "fulfilled") return s.value;
      const isCf = idx === 0;
      return {
        engine: isCf ? "cloudflare" : "pollinations",
        label: isCf ? "Cloudflare FLUX" : "Pollinations FLUX",
        ok: false,
        durationMs: 0,
        error: isCf ? "Cloudflare failed." : "Pollinations failed.",
      };
    });

    if (!results.some((r) => r.ok)) {
      return NextResponse.json(
        {
          error:
            results.map((r) => r.error).filter(Boolean).join(" · ") ||
            "Both image engines failed. Please try again.",
          results,
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      mode: "compare",
      prompt,
      bridged,
      results,
    });
  }

  // Auto mode: route strictly by selected model ("aurora-1" primary CF, "ash-flash" primary Pollinations) with automatic fallback.
  const primaryRes =
    selectedModel === "ash-flash"
      ? await runPollinationsFlux(prompt)
      : await runCloudflareFlux(prompt, refData, refMime);
  if (primaryRes.ok && primaryRes.imageUrl) {
    return NextResponse.json({
      mode: "auto",
      model: selectedModel,
      imageUrl: primaryRes.imageUrl,
      mimeType: primaryRes.mimeType,
      prompt,
      bridged,
    });
  }

  console.warn(
    `[aura/generate-image] primary (${selectedModel}) failed, trying fallback:`,
    primaryRes.error,
  );

  const fallbackRes =
    selectedModel === "ash-flash"
      ? await runCloudflareFlux(prompt, refData, refMime)
      : await runPollinationsFlux(prompt);
  if (fallbackRes.ok && fallbackRes.imageUrl) {
    return NextResponse.json({
      mode: "auto",
      model: selectedModel,
      imageUrl: fallbackRes.imageUrl,
      mimeType: fallbackRes.mimeType,
      prompt,
      bridged,
    });
  }

  return NextResponse.json(
    { error: "Aura could not generate that image right now. Please try again." },
    { status: 502 },
  );
}
