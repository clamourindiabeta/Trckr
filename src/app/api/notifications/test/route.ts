import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import { sendWebPushToUser } from "@/lib/notifications/server-push";

export const runtime = "nodejs";

/**
 * Authenticated test-notification endpoint used by Settings → "Send Test Notification".
 * Uses the exact same `sendWebPushToUser` / `web-push` pipeline as scheduled reminders.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  let body: { title?: unknown; body?: unknown; url?: unknown; tag?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // Allow empty body.
  }

  const title =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 80)
      : "Aura test reminder";
  const message =
    typeof body.body === "string" && body.body.trim()
      ? body.body.trim().slice(0, 180)
      : "Web Push notifications are active on this device.";
  const url = typeof body.url === "string" ? body.url : "/dashboard";
  const tag = typeof body.tag === "string" && body.tag.trim() ? body.tag.trim() : "aura-test";

  const result = await sendWebPushToUser({
    supabase,
    userId: user.id,
    title,
    body: message,
    url,
    tag,
    detailedPreview: true,
    requireMasterPush: false,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : result.status });
}
