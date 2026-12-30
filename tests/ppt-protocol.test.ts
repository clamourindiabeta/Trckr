import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildEditorialPrintHtml,
  generatePdfBytes,
  generateProtocolPdfBytes,
} from "@/lib/ai/export-pdf";
import { generateProtocolPptBytes } from "@/lib/ai/export-ppt";
import { buildProtocolFilename } from "@/lib/ai/pdf-protocol";
import {
  buildPptFilename,
  validateProtocolPptJson,
  type ProtocolPptDeckOk,
} from "@/lib/ai/ppt-protocol";
import { PPT_SYSTEM_PROMPT } from "@/lib/ai/ppt-system-prompt";

const fontData = {
  regularBase64: readFileSync(
    resolve(process.cwd(), "public/fonts/NotoSans-Regular.ttf"),
  ).toString("base64"),
  boldBase64: readFileSync(
    resolve(process.cwd(), "public/fonts/NotoSans-Bold.ttf"),
  ).toString("base64"),
};

const mockGetUser = vi.fn();
const mockGenerateRawJsonWithSystem = vi.fn();

vi.mock("@/lib/data/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: mockGetUser,
    },
  }),
}));

vi.mock("@/lib/ai/gemini", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/gemini")>(
    "@/lib/ai/gemini",
  );
  return {
    ...actual,
    generateRawJsonWithSystem: (...args: unknown[]) =>
      mockGenerateRawJsonWithSystem(...args),
  };
});

const SAMPLE_DECK: ProtocolPptDeckOk = {
  status: "ok",
  deck_title: "Quarterly Operations Review",
  slides: [
    {
      layout: "title",
      title: "Quarterly Operations Review",
      subtitle: "Delivery milestones and Q1 priorities",
      notes: "Opening slide for leadership review.",
    },
    {
      layout: "bullets",
      title: "Core milestones shipped on schedule",
      bullets: [
        "Billing rewrite cut invoice errors by half",
        "Onboarding time dropped from six days to two",
      ],
      notes: "Highlight engineering and support coordination.",
    },
    {
      layout: "two_column",
      title: "Support costs fell while response speed rose",
      columns: [
        {
          heading: "What improved",
          bullets: [
            "First reply time under 15 minutes",
            "Weekend ticket backlog cleared",
          ],
        },
        {
          heading: "Still open",
          bullets: [
            "Invoice PDF layout on older phones",
            "Regional tax summary wording",
          ],
        },
      ],
    },
    {
      layout: "table",
      title: "Regional throughput stayed within target bands",
      header: ["Region", "Orders", "On time", "Refunds"],
      rows: [
        ["North", "420", "98%", "1.2%"],
        ["West", "385", "96%", "1.8%"],
        ["South", "510", "99%", "0.9%"],
      ],
    },
    {
      layout: "big_number",
      title: "Net retention held steady across renewals",
      number: "94%",
      caption: "Percentage of annual customers renewing in the fourth quarter.",
    },
  ],
};

describe("PPT Generation Protocol prompt and validator", () => {
  it("hardcodes the protocol prompt with the WRITE LIKE A PERSON section", () => {
    expect(PPT_SYSTEM_PROMPT).toContain("You are Aura's presentation composer.");
    expect(PPT_SYSTEM_PROMPT).toContain("RULE 1: SLIDES ONLY");
    expect(PPT_SYSTEM_PROMPT).toContain("WRITE LIKE A PERSON");
    expect(PPT_SYSTEM_PROMPT).toContain(
      "Avoid these words: delve, leverage, seamless, robust, unlock, elevate, empower, game-changer, cutting-edge, landscape.",
    );
    expect(PPT_SYSTEM_PROMPT).toContain("Never invent stories, opinions or experiences to sound human.");
  });

  it("validates a complete 5-layout deck and strips branding from filenames", () => {
    const validated = validateProtocolPptJson(JSON.stringify(SAMPLE_DECK));
    expect(validated.status).toBe("ok");
    if (validated.status === "ok") {
      expect(validated.slides).toHaveLength(5);
    }

    expect(buildPptFilename("Quarterly Operations Review", "2026-12-31")).toBe(
      "quarterly-operations-review-2026-12-31.pptx",
    );
    expect(buildPptFilename("Aura Export Weekly Review", "2026-12-31")).toBe(
      "weekly-review-2026-12-31.pptx",
    );
    expect(buildProtocolFilename("Aura Export Budget Plan", "2026-12-31")).toBe(
      "budget-plan-2026-12-31.pdf",
    );
  });

  it("enforces all 6 protocol checks and rejects bad decks", () => {
    expect(() =>
      validateProtocolPptJson(
        JSON.stringify({ status: "needs_input" }),
      ),
    ).toThrow(/missing question/i);

    expect(() =>
      validateProtocolPptJson(
        "```json\n" + JSON.stringify(SAMPLE_DECK) + "\n```",
      ),
    ).toThrow(/no code fences/i);

    expect(() =>
      validateProtocolPptJson(
        JSON.stringify({ ...SAMPLE_DECK, extra: true }),
      ),
    ).toThrow(/unexpected property/i);

    expect(() =>
      validateProtocolPptJson(
        JSON.stringify({
          status: "ok",
          deck_title: "Bad Slide Order",
          slides: [
            { layout: "bullets", title: "One", bullets: ["Alpha", "Beta"] },
            { layout: "title", title: "Late Title" },
          ],
        }),
      ),
    ).toThrow(/first slide only/i);

    expect(() =>
      validateProtocolPptJson(
        JSON.stringify({
          status: "ok",
          deck_title: "Too Few Bullets",
          slides: [{ layout: "bullets", title: "One", bullets: ["Only one"] }],
        }),
      ),
    ).toThrow(/at least 2/i);

    expect(() =>
      validateProtocolPptJson(
        JSON.stringify({
          status: "ok",
          deck_title: "Mismatched Table",
          slides: [
            {
              layout: "table",
              title: "Mismatch",
              header: ["A", "B"],
              rows: [["1"]],
            },
          ],
        }),
      ),
    ).toThrow(/table shape mismatch/i);

    expect(() =>
      validateProtocolPptJson(
        JSON.stringify({
          status: "ok",
          deck_title: "Chatty Deck",
          slides: [
            {
              layout: "bullets",
              title: "Plan",
              bullets: ["Step one", "Let me know if you need more"],
            },
          ],
        }),
      ),
    ).toThrow(/chat text/i);
  });
});

describe("Sample PPTX and PDF branding audit", () => {
  it("exports an editable .pptx with clean properties and zero Aura/AI/Generated/library branding", async () => {
    const { bytes, filename } = await generateProtocolPptBytes({
      deck: SAMPLE_DECK,
      localDate: "2026-12-31",
    });

    expect(filename).toBe("quarterly-operations-review-2026-12-31.pptx");
    expect(filename).not.toMatch(/aura|export/i);
    expect(bytes.byteLength).toBeGreaterThan(10_000);

    const zip = await JSZip.loadAsync(bytes);

    // Inspect core.xml properties explicitly.
    const coreXml = await zip.file("docProps/core.xml")!.async("string");
    expect(coreXml).toContain("<dc:title>Quarterly Operations Review</dc:title>");
    expect(coreXml).toContain("<dc:creator></dc:creator>");
    expect(coreXml).toContain("<cp:lastModifiedBy></cp:lastModifiedBy>");
    expect(coreXml).toContain("<dc:description></dc:description>");
    expect(coreXml).toContain("<dc:subject></dc:subject>");

    // Inspect app.xml properties explicitly.
    const appXml = await zip.file("docProps/app.xml")!.async("string");
    expect(appXml).toContain("<Application></Application>");
    expect(appXml).toContain("<Company></Company>");

    // Scan EVERY XML file in the .pptx zip (slides, notes, docProps, themes, masters).
    const forbiddenHits: string[] = [];
    const forbiddenRe = /\b(?:aura|ai|generated|pptxgenjs|python-pptx)\b/i;

    for (const entryPath of Object.keys(zip.files)) {
      if (!entryPath.endsWith(".xml")) continue;
      const content = await zip.file(entryPath)!.async("string");
      // Strip XML tag names/attributes containing namespace URLs before checking human-visible values/metadata.
      const visibleText = content.replace(/<[^>]+>/g, " ");
      const m = forbiddenRe.exec(visibleText);
      if (m) {
        forbiddenHits.push(`${entryPath}: matched "${m[0]}"`);
      }
      if (/pptxgenjs|python-pptx|generated by aura/i.test(content)) {
        forbiddenHits.push(`${entryPath}: raw library/app string found`);
      }
    }

    expect(forbiddenHits).toEqual([]);
  });

  it("exports PDFs (protocol, legacy, Devanagari print HTML) with zero Aura/Generated/jsPDF branding", async () => {
    const protocolResult = await generateProtocolPdfBytes({
      doc: {
        status: "ok",
        doc_type: "report",
        title: "Quarterly Operations Summary",
        subtitle: "Regional delivery metrics",
        blocks: [
          {
            kind: "paragraph",
            text: "All three regions delivered above 96 percent on time.",
          },
          {
            kind: "table",
            columns: ["Region", "Orders", "On time"],
            rows: [
              ["North", "420", "98%"],
              ["West", "385", "96%"],
            ],
          },
        ],
      },
      localDate: "2026-12-31",
      fontData,
    });

    expect(protocolResult.filename).toBe("quarterly-operations-summary-2026-12-31.pdf");
    const protoAscii = Buffer.from(protocolResult.bytes).toString("latin1");
    expect(protoAscii).not.toMatch(/generated by aura|jspdf|pptxgenjs|python-pptx/i);
    expect(protoAscii).not.toContain("Aura");

    const legacyResult = await generatePdfBytes({
      content: "# Budget Summary\n\nMonthly target: ₹25,000.",
      title: "Document",
      date: new Date("2026-12-31T00:00:00Z"),
      fontData,
    });
    expect(legacyResult.filename).toBe("document-2026-12-31.pdf");
    const legacyAscii = Buffer.from(legacyResult.bytes).toString("latin1");
    expect(legacyAscii).not.toMatch(/generated by aura|jspdf|pptxgenjs|python-pptx/i);
    expect(legacyAscii).not.toContain("Aura Document");

    const printHtml = buildEditorialPrintHtml({
      content: "# साप्ताहिक कार्य सूची\n\nमुख्य बिंदु: समय पर वितरण।",
      title: "Document",
      date: new Date("2026-12-31T00:00:00Z"),
    });
    expect(printHtml).not.toMatch(/generated by aura|aura document|jspdf/i);
  });
});

describe("POST /api/ai/ppt-export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "u-1" } } });
  });

  it("retries once on invalid JSON and succeeds on valid retry", async () => {
    const { POST } = await import("@/app/api/ai/ppt-export/route");
    mockGenerateRawJsonWithSystem
      .mockResolvedValueOnce({
        raw: JSON.stringify({
          status: "ok",
          deck_title: "Bad Deck",
          slides: [{ layout: "bullets", title: "One", bullets: ["Only one"] }],
        }),
        model: "gemini-3.5-flash-lite",
      })
      .mockResolvedValueOnce({
        raw: JSON.stringify(SAMPLE_DECK),
        model: "gemini-3.5-flash-lite",
      });

    const req = new Request("http://localhost/api/ai/ppt-export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        request: "Create a quarterly operations presentation",
        source: "Q4 delivery results...",
        today: "2026-12-31",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.filename).toBe("quarterly-operations-review-2026-12-31.pptx");
    expect(mockGenerateRawJsonWithSystem).toHaveBeenCalledTimes(2);
    expect(String(mockGenerateRawJsonWithSystem.mock.calls[1]?.[1])).toContain(
      "at least 2",
    );
  });

  it("returns 422 when retry fails validation and returns needs_input cleanly", async () => {
    const { POST } = await import("@/app/api/ai/ppt-export/route");

    mockGenerateRawJsonWithSystem
      .mockResolvedValueOnce({ raw: "not json", model: "gemini-3.5-flash-lite" })
      .mockResolvedValueOnce({ raw: "still bad", model: "gemini-3.5-flash-lite" });

    const badRes = await POST(
      new Request("http://localhost/api/ai/ppt-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: "Make slides", source: "x", today: "2026-12-31" }),
      }),
    );
    expect(badRes.status).toBe(422);

    mockGenerateRawJsonWithSystem.mockResolvedValueOnce({
      raw: JSON.stringify({
        status: "needs_input",
        question: "Who is the audience for this deck?",
      }),
      model: "gemini-3.5-flash-lite",
    });

    const askRes = await POST(
      new Request("http://localhost/api/ai/ppt-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: "Make slides", source: "", today: "2026-12-31" }),
      }),
    );
    expect(askRes.status).toBe(200);
    expect(await askRes.json()).toEqual({
      status: "needs_input",
      question: "Who is the audience for this deck?",
      today: "2026-12-31",
    });
  });
});
