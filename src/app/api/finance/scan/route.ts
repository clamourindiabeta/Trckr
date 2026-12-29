import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";
import {
  sanitizeScannedTransactions,
  validateScanImageFile,
  type ExistingTransactionKey,
} from "@/lib/validations/finance-scan";

export const runtime = "nodejs";

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-2.5-flash"] as const;
const INVALID_KEY_MESSAGE =
  "Invalid GEMINI_API_KEY — check .env.local and restart dev server.";

class ScanApiError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "ScanApiError";
    this.status = status;
  }
}

function buildExtractionPrompt(fallbackDate: string, defaultCurrency: string): string {
  const currentYear = Number(fallbackDate.slice(0, 4)) || 2026;
  const currentMonth = Number(fallbackDate.slice(5, 7)) || 12;

  return [
    "You are an accurate receipt, bill, Indian UPI transaction history screenshot (Google Pay dark mode, PhonePe, Paytm), and bank statement transaction extractor.",
    "Extract EVERY visible financial transaction as a strict JSON array only (no markdown fences, no commentary).",
    "Each item must match this exact shape:",
    `[{"local_date":"YYYY-MM-DD","amount":478.80,"currency":"${defaultCurrency}","type":"expense","category":"Food","note":"Merchant or person name","confidence":"high"}]`,
    `EXACT PARSING RULES:
- Current reference date is "${fallbackDate}" (year ${currentYear}, month ${currentMonth}).
- Dates without a year (e.g. "28 December"): assume year ${currentYear}. If the extracted month number is greater than ${currentMonth}, use the previous year (${currentYear - 1}).
- Sign & color detection (critical for dark-mode Google Pay / UPI screenshots):
  * GREEN amounts or amounts with a leading "+" (e.g., "+ ₹1", "+ ₹60", "+ ₹233") MUST be type: "income" (credit).
  * Plain WHITE, grey, or black amounts WITHOUT "+" (e.g., "₹40", "₹25", "₹478.80", "₹460") MUST be type: "expense" (debit).
- Preserve exact decimal amounts (e.g., 478.80 stays 478.80, never round to integer).
- Extract EVERY row including rewards/cashback (e.g. "Google Pay rewards" +₹1 -> type: "income", category: "Income").
- Merchant parent-company aliases: append a friendly label inside the note when recognized:
  * "Bundl Technologies" -> "Bundl Technologies (Swiggy)"
  * "Eternal" -> "Eternal (Zomato)"
  * "One97" -> "One97 (Paytm)"
  * "Grofers" -> "Grofers (Blinkit)"
- Subtitles like "• UPI Circle": include "(UPI Circle)" cleanly at the end of the note when visible.
- Personal names (e.g., "Amber Priyadarshi", "Shivam Yadav", "Sachin Kumar"): categorize as "Transfer" rather than Food or Shopping.
- Allowed categories: Food, Transport, Shopping, Bills, Entertainment, Health, Education, Income, Transfer, Other.
- Keep EVERY transaction on the same day separate (e.g., multiple "Go Grab" payments of ₹40, ₹25, and ₹20 on the same day MUST be separate objects). NEVER merge or deduplicate rows.
- local_date must be YYYY-MM-DD. If no date is visible at all, use "${fallbackDate}".
- confidence must be "high", "medium", or "low".
- Return [] if no financial transaction is visible.`,
  ].join("\n");
}

function parseProviderErrorMessage(bodyText: string): string {
  if (!bodyText) return "";
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; status?: string };
      message?: string;
    };
    return (parsed.error?.message || parsed.message || "").trim();
  } catch {
    return bodyText.slice(0, 260).trim();
  }
}

async function callSingleGeminiModel(
  model: string,
  apiKey: string,
  base64Image: string,
  mimeType: string,
  prompt: string,
): Promise<{ ok: true; text: string } | { ok: false; status: number; detail: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64Image } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    const detail = parseProviderErrorMessage(await res.text());
    return { ok: false, status: res.status, detail };
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
    promptFeedback?: { blockReason?: string };
  };

  if (json.promptFeedback?.blockReason) {
    return {
      ok: false,
      status: 422,
      detail: `Gemini blocked the image (${json.promptFeedback.blockReason}).`,
    };
  }

  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) {
    const reason = json.candidates?.[0]?.finishReason ?? "empty response";
    return {
      ok: false,
      status: 502,
      detail: `Gemini returned no text (${reason}).`,
    };
  }

  return { ok: true, text };
}

async function callGeminiVision(
  apiKey: string,
  base64Image: string,
  mimeType: string,
  prompt: string,
): Promise<{ text: string; model: string }> {
  let lastStatus = 502;
  let lastDetail = "";

  for (let i = 0; i < GEMINI_MODELS.length; i += 1) {
    const model = GEMINI_MODELS[i]!;
    const result = await callSingleGeminiModel(
      model,
      apiKey,
      base64Image,
      mimeType,
      prompt,
    );
    if (result.ok) {
      return { text: result.text, model };
    }

    lastStatus = result.status;
    lastDetail = result.detail;

    // Invalid or rejected API key — return immediately with clear setup message.
    if (
      result.status === 401 ||
      result.status === 403 ||
      (result.status === 400 && /api[_\s]?key|invalid.*key|unauthenticated/i.test(result.detail))
    ) {
      throw new ScanApiError(INVALID_KEY_MESSAGE, result.status);
    }

    // Try fallback model only if the current model was not found (404).
    if (result.status === 404 && i < GEMINI_MODELS.length - 1) {
      console.warn(`Scan model ${model} returned 404; trying fallback ${GEMINI_MODELS[i + 1]}`);
      continue;
    }

    break;
  }

  if (lastStatus === 429) {
    throw new ScanApiError(
      `Gemini quota exceeded (429)${lastDetail ? `: ${lastDetail}` : "."}`,
      429,
    );
  }
  if (lastStatus === 404) {
    throw new ScanApiError(
      `Gemini vision model not found (404)${lastDetail ? `: ${lastDetail}` : "."}`,
      502,
    );
  }

  throw new ScanApiError(
    `Gemini API error (${lastStatus})${lastDetail ? `: ${lastDetail}` : "."}`,
    502,
  );
}

async function callOpenAiVision(
  apiKey: string,
  base64Image: string,
  mimeType: string,
  prompt: string,
): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.1,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: { url: `data:${mimeType};base64,${base64Image}` },
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const detail = parseProviderErrorMessage(await res.text());
    if (res.status === 401 || res.status === 403) {
      throw new ScanApiError(
        `Invalid OPENAI_API_KEY (${res.status})${detail ? `: ${detail}` : "."}`,
        res.status,
      );
    }
    throw new ScanApiError(
      `OpenAI API error (${res.status})${detail ? `: ${detail}` : "."}`,
      res.status === 429 ? 429 : 502,
    );
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content ?? "[]";
}

function normalizeJsonArrayOutput(rawText: string): string {
  const cleaned = rawText.replace(/```json|```/g, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (parseErr) {
    const preview = cleaned.slice(0, 180);
    throw new ScanApiError(
      `Failed to parse JSON from vision model (${parseErr instanceof Error ? parseErr.message : "invalid JSON"}). Preview: ${preview}`,
      502,
    );
  }

  if (Array.isArray(parsed)) {
    return JSON.stringify(parsed);
  }
  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.transactions)) {
      return JSON.stringify(obj.transactions);
    }
    if (Array.isArray(obj.items)) {
      return JSON.stringify(obj.items);
    }
  }
  throw new ScanApiError(
    "Vision model returned valid JSON, but not a transaction array.",
    502,
  );
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in to scan receipts." },
      { status: 401 },
    );
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const openAiKey = process.env.OPENAI_API_KEY?.trim() || "";
  if (!geminiKey && !openAiKey) {
    return NextResponse.json(
      {
        error:
          "Photo scanning requires GEMINI_API_KEY or OPENAI_API_KEY in your server environment variables.",
      },
      { status: 503 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (err) {
    console.error("Scan error:", err);
    return NextResponse.json(
      { error: "Invalid multipart form upload." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Attach a JPG, PNG, or WebP photo." },
      { status: 400 },
    );
  }

  const fileError = validateScanImageFile(file);
  if (fileError) {
    return NextResponse.json({ error: fileError }, { status: 400 });
  }

  const [todayRes, profileRes, existingRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase
      .from("profiles")
      .select("timezone,currency")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("money_transactions")
      .select("local_date,amount,type,note")
      .eq("user_id", user.id)
      .is("deleted_at", null)
      .order("local_date", { ascending: false })
      .limit(300),
  ]);

  const timeZone = profileRes.data?.timezone || "UTC";
  const defaultCurrency =
    profileRes.data?.currency?.trim().toUpperCase() || "INR";
  const fallbackDate =
    !todayRes.error && typeof todayRes.data === "string"
      ? (parseCalendarDate(todayRes.data) ?? getToday(timeZone))
      : getToday(timeZone);

  const bytes = await file.arrayBuffer();
  const base64Image = Buffer.from(bytes).toString("base64");
  const prompt = buildExtractionPrompt(fallbackDate, defaultCurrency);

  try {
    let rawOutput: string;
    let modelUsed: string | undefined;

    if (geminiKey) {
      const geminiRes = await callGeminiVision(
        geminiKey,
        base64Image,
        file.type,
        prompt,
      );
      rawOutput = geminiRes.text;
      modelUsed = geminiRes.model;
    } else {
      rawOutput = await callOpenAiVision(
        openAiKey,
        base64Image,
        file.type,
        prompt,
      );
      modelUsed = "gpt-4o-mini";
    }

    const cleanJsonArray = normalizeJsonArrayOutput(rawOutput);
    const existingRows = (existingRes.data ?? []) as ExistingTransactionKey[];

    const transactions = sanitizeScannedTransactions(
      cleanJsonArray,
      fallbackDate,
      defaultCurrency,
      existingRows,
    );

    return NextResponse.json({
      transactions,
      provider: geminiKey ? "gemini" : "openai",
      model: modelUsed,
    });
  } catch (err) {
    console.error("Scan error:", err);

    if (err instanceof ScanApiError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status },
      );
    }

    const detail =
      err instanceof Error && err.message
        ? err.message
        : "Unexpected error while reading transactions from this photo.";
    return NextResponse.json({ error: detail }, { status: 502 });
  }
}
