import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const CLOUDFLARE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

function detectImageMime(base64: string): string {
  const head = base64.slice(0, 16);
  if (head.startsWith("iVBOR")) return "image/png";
  if (head.startsWith("UklGR")) return "image/webp";
  if (head.startsWith("R0lGOD")) return "image/gif";
  return "image/jpeg";
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { prompt?: unknown };
  try {
    body = (await request.json()) as { prompt?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON request." }, { status: 400 });
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return NextResponse.json(
      { error: "Describe the image you want to create." },
      { status: 400 },
    );
  }
  if (prompt.length > 1000) {
    return NextResponse.json(
      { error: "Keep image descriptions under 1,000 characters." },
      { status: 400 },
    );
  }

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || "";

  if (!accountId || !apiToken) {
    const missing = [
      !accountId ? "CLOUDFLARE_ACCOUNT_ID" : null,
      !apiToken ? "CLOUDFLARE_API_TOKEN" : null,
    ].filter(Boolean);
    return NextResponse.json(
      {
        error: `Image generation is not configured yet. Missing ${missing.join(" and ")} in server environment variables.`,
      },
      { status: 503 },
    );
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${CLOUDFLARE_MODEL}`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prompt }),
    });

    if (!res.ok) {
      const rawError = await res.text();
      console.error(
        "Aura Cloudflare image error:",
        res.status,
        res.statusText,
        rawError.slice(0, 600),
      );
      if (res.status === 401 || res.status === 403) {
        return NextResponse.json(
          {
            error:
              "Image generation credentials were rejected. Check CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN permissions.",
          },
          { status: 502 },
        );
      }
      if (res.status === 429) {
        return NextResponse.json(
          {
            error: "Image generation limit reached briefly. Please try again in a moment.",
          },
          { status: 429 },
        );
      }
      return NextResponse.json(
        {
          error: "Aura could not generate that image right now. Please try another description.",
        },
        { status: 502 },
      );
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.startsWith("image/")) {
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength === 0) {
        console.error("Aura Cloudflare image returned empty binary payload.");
        return NextResponse.json(
          { error: "Aura received an empty image response. Please try again." },
          { status: 502 },
        );
      }
      const mimeType = contentType.split(";")[0]?.trim() || "image/jpeg";
      const base64 = Buffer.from(buffer).toString("base64");
      console.info("[aura/generate-image] success (binary)", {
        model: CLOUDFLARE_MODEL,
        mimeType,
        bytes: buffer.byteLength,
      });
      return NextResponse.json({
        imageUrl: `data:${mimeType};base64,${base64}`,
        mimeType,
        prompt,
      });
    }

    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      result?: { image?: string };
      errors?: Array<{ message?: string }>;
    } | null;

    const rawImage = json?.result?.image?.trim();
    if (!rawImage) {
      const cfError = json?.errors?.[0]?.message;
      console.error(
        "Aura Cloudflare image missing result.image:",
        JSON.stringify(json).slice(0, 600),
      );
      return NextResponse.json(
        {
          error:
            cfError ||
            "Aura received an empty image response from the image generator. Please try again.",
        },
        { status: 502 },
      );
    }

    const alreadyDataUrl = rawImage.startsWith("data:image/");
    const mimeType = alreadyDataUrl
      ? rawImage.slice(5, rawImage.indexOf(";")) || "image/jpeg"
      : detectImageMime(rawImage);
    const imageUrl = alreadyDataUrl ? rawImage : `data:${mimeType};base64,${rawImage}`;

    console.info("[aura/generate-image] success", {
      model: CLOUDFLARE_MODEL,
      mimeType,
      base64Length: rawImage.length,
    });

    return NextResponse.json({
      imageUrl,
      mimeType,
      prompt,
    });
  } catch (err) {
    console.error("Aura Cloudflare image network error:", err);
    return NextResponse.json(
      { error: "Network error while generating image. Please try again." },
      { status: 502 },
    );
  }
}
