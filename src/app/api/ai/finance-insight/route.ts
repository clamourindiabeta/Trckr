import { NextResponse } from "next/server";
import { GeminiApiError, generateJson } from "@/lib/ai/gemini";
import { createClient } from "@/lib/data/supabase/server";
import { getToday, parseCalendarDate } from "@/lib/dates";

export const runtime = "nodejs";

export interface FinanceInsightResult {
  summary: string;
  topCategory: string;
  topSpend: number;
  currency: string;
  tips: string[];
  model: string;
}

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const [todayRes, profileRes] = await Promise.all([
    supabase.rpc("my_today"),
    supabase.from("profiles").select("timezone,currency").eq("user_id", user.id).maybeSingle(),
  ]);

  const timeZone = profileRes.data?.timezone || "UTC";
  const currency = profileRes.data?.currency?.trim().toUpperCase() || "INR";
  const today =
    !todayRes.error && typeof todayRes.data === "string"
      ? (parseCalendarDate(todayRes.data) ?? getToday(timeZone))
      : getToday(timeZone);
  const monthPrefix = today.slice(0, 7);

  const { data: rows, error } = await supabase
    .from("money_transactions")
    .select("amount,type,category,note,local_date,currency")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .gte("local_date", `${monthPrefix}-01`)
    .lte("local_date", today)
    .order("local_date", { ascending: false })
    .limit(200);

  if (error) {
    return NextResponse.json(
      { error: "Could not load transactions for insight." },
      { status: 500 },
    );
  }

  const filtered = (rows ?? []).filter(
    (r) => (r.currency?.trim().toUpperCase() || currency) === currency,
  );

  if (filtered.length === 0) {
    return NextResponse.json({
      summary: "No transactions logged yet this month — add or scan a receipt to unlock spending insights.",
      topCategory: "None",
      topSpend: 0,
      currency,
      tips: ["Log daily expenses or tap Scan photo to import UPI receipts."],
      model: "local",
    } satisfies FinanceInsightResult);
  }

  let totalIncome = 0;
  let totalExpense = 0;
  const byCategory = new Map<string, number>();

  for (const r of filtered) {
    const amt = Number(r.amount) || 0;
    if (r.type === "income") {
      totalIncome += amt;
    } else {
      totalExpense += amt;
      const cat = (r.category || "Other").trim();
      byCategory.set(cat, (byCategory.get(cat) ?? 0) + amt);
    }
  }

  const sortedCategories = Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1]);
  const [topCategory, topSpend] = sortedCategories[0] ?? ["Other", 0];
  const breakdownLine = sortedCategories
    .slice(0, 6)
    .map(([cat, amt]) => `${cat}: ${currency} ${amt.toFixed(0)}`)
    .join(", ");

  const prompt = [
    "You are a concise, practical personal finance coach.",
    `Month: ${monthPrefix}. Currency: ${currency}.`,
    `Total income: ${totalIncome.toFixed(0)}. Total expenses: ${totalExpense.toFixed(0)}. Net: ${(totalIncome - totalExpense).toFixed(0)}.`,
    `Expense breakdown by category: ${breakdownLine || "none"}.`,
    `Top spending category: ${topCategory} (${currency} ${topSpend.toFixed(0)}).`,
    "Give one crisp 1-sentence summary of the spending pattern and exactly 2 short, concrete, non-judgmental saving tips (max 14 words each). No emojis.",
  ].join("\n");

  try {
    const res = await generateJson<{ summary?: string; tips?: string[] }>(
      prompt,
      '{"summary":"One concise sentence.","tips":["Tip 1","Tip 2"]}',
      { temperature: 0.35, maxOutputTokens: 240 },
    );

    const summary =
      typeof res.data?.summary === "string" && res.data.summary.trim()
        ? res.data.summary.trim().slice(0, 220)
        : `Top spend this month is ${topCategory} (${currency} ${Math.round(topSpend)}).`;
    const tips = Array.isArray(res.data?.tips)
      ? res.data.tips
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 120))
          .slice(0, 3)
      : [];

    return NextResponse.json({
      summary,
      topCategory,
      topSpend: Math.round(topSpend * 100) / 100,
      currency,
      tips: tips.length > 0 ? tips : ["Set a soft weekly cap on your top category."],
      model: res.model,
    } satisfies FinanceInsightResult);
  } catch (err) {
    console.error("[ai/finance-insight]", err);
    if (err instanceof GeminiApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Could not generate spending insight right now." },
      { status: 502 },
    );
  }
}
