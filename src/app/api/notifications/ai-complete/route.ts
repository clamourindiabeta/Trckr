import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import { sendWebPushToUser } from "@/lib/notifications/server-push";

export const runtime = "nodejs";

/**
 * Sends a Web Push notification when Aura finishes generating a reply while
 * the user is away from the Aura tab / minimized Chrome / locked phone.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { preview?: unknown; threadId?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // Allow empty body.
  }

  const rawPreview =
    typeof body.preview === "string"
      ? body.preview.replace(/```[\s\S]*?```/g, "[code]").replace(/\s+/g, " ").trim()
      : "";
  const snippet = rawPreview
    ? rawPreview.length > 140
      ? `${rawPreview.slice(0, 137)}…`
      : rawPreview
    : "Your response is ready.";
  const threadId =
    typeof body.threadId === "string" && body.threadId.trim()
      ? body.threadId.trim().slice(0, 80)
      : "";

  const targetUrl = threadId ? `/ai?thread=${encodeURIComponent(threadId)}` : "/ai";

  const result = await sendWebPushToUser({
    supabase,
    userId: user.id,
    title: "Aura",
    body: snippet,
    url: targetUrl,
    tag: threadId ? `aura-reply-${threadId}` : "aura-reply",
    requireMasterPush: true,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : result.status });
}
