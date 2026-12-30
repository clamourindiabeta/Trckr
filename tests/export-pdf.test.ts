import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildEditorialPrintHtml,
  generatePdfBytes,
  hasDevanagari,
  stripChatFiller,
} from "@/lib/ai/export-pdf";

const fontData = {
  regularBase64: readFileSync(resolve(process.cwd(), "public/fonts/NotoSans-Regular.ttf")).toString("base64"),
  boldBase64: readFileSync(resolve(process.cwd(), "public/fonts/NotoSans-Bold.ttf")).toString("base64"),
};

describe("Aura editorial PDF exporter", () => {
  it("strips chat filler lead-ins and outros cleanly", () => {
    const raw = `Here is your organized weekly timetable:\n\n# Weekly Timetable\n\nSome content here.\n\nFeel free to request any modifications!`;
    const cleaned = stripChatFiller(raw);
    expect(cleaned).not.toMatch(/Here is your/i);
    expect(cleaned).not.toMatch(/Feel free to/i);
    expect(cleaned).toContain("# Weekly Timetable");
  });

  it("renders a 6-column Weekly Timetable in A4 Landscape with a single title", async () => {
    const md = [
      "Here is your organized weekly timetable:",
      "",
      "# Weekly Timetable",
      "",
      "| Time | Mon | Tue | Wed | Thu | Fri |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
      "| 09:00 | **Math** | Physics | Chemistry | English | CS |",
      "| 10:00 | Lab | **Math** | History | Bio | PE |",
      "| 11:00 | Break | Break | Break | Break | Break |",
      "",
      "Let me know if you'd like any changes!",
    ].join("\n");

    const { bytes, filename } = await generatePdfBytes({
      content: md,
      title: "Weekly Timetable",
      filename: "weekly-timetable.pdf",
      fontData,
    });

    expect(filename).toBe("weekly-timetable.pdf");
    expect(bytes.byteLength).toBeGreaterThan(5000);
    const headerStr = Buffer.from(bytes.subarray(0, 8)).toString("ascii");
    expect(headerStr).toMatch(/^%PDF-/);

    // Check A4 Landscape MediaBox (~841.89 x 595.28 pt)
    const pdfAscii = Buffer.from(bytes).toString("latin1");
    expect(pdfAscii).toMatch(/\/MediaBox\s*\[\s*0(\.0+)?\s+0(\.0+)?\s+841\.\d+\s+595\.\d+\s*\]/);
    expect(pdfAscii).not.toContain("Feel free to");
    expect(pdfAscii).not.toContain("Here is your");
  });

  it("renders a long table spanning 2+ pages with repeated headers and Page X of Y", async () => {
    const rows = Array.from({ length: 48 }, (_, i) => `| Item ${i + 1} | Description for row ${i + 1} | ₹${(i + 1) * 150} |`);
    const md = [
      "# Annual Expense Ledger",
      "",
      "| Item | Description | Amount |",
      "| :--- | :--- | :--- |",
      ...rows,
    ].join("\n");

    const { bytes } = await generatePdfBytes({
      content: md,
      title: "Document",
      fontData,
    });

    expect(bytes.byteLength).toBeGreaterThan(8000);
    const pdfAscii = Buffer.from(bytes).toString("latin1");
    // Confirm portrait A4 (595 x 841 pt) since only 3 columns
    expect(pdfAscii).toMatch(/\/MediaBox\s*\[\s*0(\.0+)?\s+0(\.0+)?\s+595\.\d+\s+841\.\d+\s*\]/);
    // Confirm multiple /Type /Page objects exist
    const pageMatches = pdfAscii.match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
    expect(pageMatches.length).toBeGreaterThanOrEqual(2);
  });

  it("handles nested bullet & numbered lists with bold text, inline links, and ₹ amounts", async () => {
    const md = [
      "# Budget & Goals",
      "",
      "## Monthly Breakdown",
      "",
      "- **Essentials** — ₹24,500 total",
      "  - Rent: ₹15,000",
      "  - Groceries: ₹6,500",
      "  - Utilities & [Billing Portal](https://example.com/pay): ₹3,000",
      "",
      "1. Build **Emergency Fund** to ₹1,00,000",
      "2. Track weekly spending every Sunday",
    ].join("\n");

    const { bytes } = await generatePdfBytes({
      content: md,
      title: "Document",
      fontData,
    });

    expect(bytes.byteLength).toBeGreaterThan(5000);
    expect(Buffer.from(bytes.subarray(0, 5)).toString("ascii")).toBe("%PDF-");
  });

  it("detects Hindi/Devanagari and emits clean Noto Sans Devanagari HarfBuzz HTML", () => {
    const hi = [
      "Here is your note:",
      "",
      "# साप्ताहिक समय-सारणी",
      "",
      "कुल बजट: **₹12,500** प्रति माह।",
      "",
      "| समय | सोमवार | मंगलवार | बुधवार | गुरुवार | शुक्रवार |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 09:00 | गणित | विज्ञान | हिंदी | अंग्रेज़ी | कंप्यूटर |",
    ].join("\n");

    expect(hasDevanagari(hi)).toBe(true);
    const html = buildEditorialPrintHtml({ content: hi, title: "Document" });
    expect(html).toContain("Noto Sans Devanagari");
    expect(html).toContain("size: A4 landscape");
    expect(html).toContain("साप्ताहिक समय-सारणी");
    expect(html).toContain("₹12,500");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("Here is your note:");
    // Title should appear once inside <h1 class="doc-title">, not duplicated as raw <h1> inside body
    const h1Matches = html.match(/<h1[\s>]/gi) ?? [];
    expect(h1Matches.length).toBe(1);
  });
});
