import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const CLOUDFLARE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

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

    const json = (await res.json()) as {
      success?: boolean;
      result?: { image?: string };
      errors?: Array<{ message?: string }>;
    };

    const base64Image = json.result?.image;
    if (!base64Image) {
      console.error("Aura Cloudflare image missing payload:", JSON.stringify(json).slice(0, 400));
      return NextResponse.json(
        { error: "Aura received an empty image response. Please try again." },
        { status: 502 },
      );
    }

    console.info("[aura/generate-image] success", { model: CLOUDFLARE_MODEL });

    return NextResponse.json({
      imageUrl: `data:image/jpeg;base64,${base64Image}`,
      mimeType: "image/jpeg",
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
