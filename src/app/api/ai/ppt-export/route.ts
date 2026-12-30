import { NextResponse } from "next/server";
import { GeminiApiError, generateRawJsonWithSystem } from "@/lib/ai/gemini";
import { getUserLocalDateString } from "@/lib/ai/pdf-protocol";
import {
  buildPptFilename,
  PptValidationError,
  validateProtocolPptJson,
  type ProtocolPptDeck,
} from "@/lib/ai/ppt-protocol";
import { PPT_SYSTEM_PROMPT } from "@/lib/ai/ppt-system-prompt";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const MAX_REQUEST_CHARS = 4_000;
const MAX_SOURCE_CHARS = 48_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function neutralizeTag(raw: string, tag: string): string {
  return raw.replace(new RegExp(`</?${tag}\\s*>`, "gi"), "");
}

function buildComposerUserPrompt(
  requestText: string,
  sourceText: string,
  localDate: string,
): string {
  const safeReq = neutralizeTag(requestText, "request");
  const safeSource = neutralizeTag(sourceText, "source");
  const safeDate = neutralizeTag(localDate, "today");
  return `<request>${safeReq}</request>\n<source>${safeSource}</source>\n<today>${safeDate}</today>`;
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please sign in to export presentations." },
        { status: 401 },
      );
    }

    let body: {
      request?: unknown;
      source?: unknown;
      today?: unknown;
      clientTimeZone?: unknown;
    };

    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 },
      );
    }

    const requestText =
      typeof body.request === "string"
        ? body.request.trim().slice(0, MAX_REQUEST_CHARS)
        : "";
    if (!requestText) {
      return NextResponse.json(
        { error: "Please describe what you want to include in the presentation." },
        { status: 400 },
      );
    }

    const sourceText =
      typeof body.source === "string"
        ? body.source.trim().slice(0, MAX_SOURCE_CHARS)
        : "";
    const clientTimeZone =
      typeof body.clientTimeZone === "string"
        ? body.clientTimeZone.trim()
        : undefined;
    const rawToday = typeof body.today === "string" ? body.today.trim() : "";
    const localDate = ISO_DATE_RE.test(rawToday)
      ? rawToday
      : getUserLocalDateString(clientTimeZone);

    const basePrompt = buildComposerUserPrompt(requestText, sourceText, localDate);

    // Attempt 1 — uses hardcoded server-only PPT_SYSTEM_PROMPT.
    const first = await generateRawJsonWithSystem(PPT_SYSTEM_PROMPT, basePrompt, {
      temperature: 0.25,
      maxOutputTokens: 4096,
    });

    let validated: ProtocolPptDeck;
    try {
      validated = validateProtocolPptJson(first.raw);
    } catch (firstErr) {
      const firstReason =
        firstErr instanceof Error ? firstErr.message : "validation failed";
      console.warn(
        "[PPT Protocol] Attempt 1 failed validation; retrying once:",
        firstReason,
      );

      // Single retry sending exact validation error back to the model.
      const retryPrompt = `${basePrompt}

Your previous output failed validation with this error:
${firstReason}

Previous output:
${first.raw.slice(0, 8000)}

Fix the error and return ONLY one valid JSON object matching the schema. No code fences, no extra text.`;

      const second = await generateRawJsonWithSystem(PPT_SYSTEM_PROMPT, retryPrompt, {
        temperature: 0.1,
        maxOutputTokens: 4096,
      });

      try {
        validated = validateProtocolPptJson(second.raw);
      } catch (secondErr) {
        const secondReason =
          secondErr instanceof PptValidationError
            ? secondErr.message
            : secondErr instanceof Error
              ? secondErr.message
              : "invalid presentation structure";
        console.error("[PPT Protocol] Retry failed validation:", secondReason);
        return NextResponse.json(
          {
            error: `Could not produce a valid presentation (${secondReason}). Please refine your request and try again.`,
          },
          { status: 422 },
        );
      }
    }

    if (validated.status === "needs_input") {
      return NextResponse.json({
        status: "needs_input",
        question: validated.question,
        today: localDate,
      });
    }

    const filename = buildPptFilename(validated.deck_title, localDate);
    return NextResponse.json({
      status: "ok",
      deck: validated,
      filename,
      today: localDate,
    });
  } catch (err) {
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[PPT Protocol] Unexpected error:", err);
    return NextResponse.json(
      { error: "Could not export presentation right now. Please try again." },
      { status: 500 },
    );
  }
}
