import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import { executeAuraTool } from "@/lib/execute-aura-tool";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { ok: false, action: "unauthorized", error: "Unauthorized", message: "Please sign in first." },
        { status: 401 },
      );
    }

    let body: { name?: unknown; args?: Record<string, unknown> };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { ok: false, action: "invalid_json", error: "Invalid JSON body", message: "Invalid JSON body." },
        { status: 400 },
      );
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json(
        { ok: false, action: "missing_name", error: "Tool name is required.", message: "Tool name is required." },
        { status: 400 },
      );
    }
    const args = body.args && typeof body.args === "object" ? body.args : {};

    const result = await executeAuraTool(name, args, {
      supabase,
      userId: user.id,
    });

    // Return HTTP 200 for domain-level not_found / ambiguous_match so callers can surface
    // the clarification message cleanly without treating it as a network error.
    const status =
      result.ok || result.needsClarification || result.action === "not_found"
        ? 200
        : result.action === "unknown_tool" || result.action === "invalid_args"
          ? 400
          : 500;

    return NextResponse.json(
      {
        ...result,
        result: result.item ?? (result.items ? { items: result.items } : { ok: result.ok }),
      },
      { status },
    );
  } catch (err) {
    console.error("[Aura Execute Tool API Error]", err);
    return NextResponse.json(
      {
        ok: false,
        action: "server_error",
        error: "Could not complete workspace action.",
        message: "Could not complete workspace action.",
      },
      { status: 500 },
    );
  }
}
