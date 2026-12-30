import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildProtocolPrintHtml,
  generateProtocolPdfBytes,
  protocolDocHasDevanagari,
} from "@/lib/ai/export-pdf";
import {
  buildProtocolFilename,
  formatProtocolDisplayDate,
  getUserLocalDateString,
  shouldUseLandscape,
  validateProtocolPdfJson,
  type ProtocolPdfDocOk,
} from "@/lib/ai/pdf-protocol";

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

describe("PDF Generation Protocol validator", () => {
  it("accepts the protocol's sample schedule JSON", () => {
    const sample = JSON.stringify({
      status: "ok",
      doc_type: "schedule",
      title: "Weekly Work and Life Schedule",
      orientation: "landscape",
      blocks: [
        {
          kind: "table",
          columns: ["Time", "Mon & Wed", "Tue & Thu", "Friday", "Weekend"],
          rows: [
            [
              "07:30 AM",
              "Morning routine, light exercise",
              "Morning routine, light exercise",
              "Morning routine, light exercise",
              "Slow wake-up and breakfast",
            ],
            [
              "09:00 AM",
              "Deep work: priority tasks",
              "Learning and reading",
              "Deep work: finish tasks",
              "Personal projects",
            ],
          ],
        },
      ],
    });

    const doc = validateProtocolPdfJson(sample);
    expect(doc.status).toBe("ok");
    if (doc.status === "ok") {
      expect(doc.title).toBe("Weekly Work and Life Schedule");
      expect(doc.blocks).toHaveLength(1);
    }
  });

  it("accepts valid needs_input and rejects missing question", () => {
    const okNeedsInput = validateProtocolPdfJson(
      JSON.stringify({
        status: "needs_input",
        question: "Which week should this schedule cover?",
      }),
    );
    expect(okNeedsInput).toEqual({
      status: "needs_input",
      question: "Which week should this schedule cover?",
    });

    expect(() =>
      validateProtocolPdfJson(JSON.stringify({ status: "needs_input" })),
    ).toThrow(/missing question/i);
  });

  it("rejects empty documents, chat filler, code fences, extra keys, and bad tables", () => {
    expect(() =>
      validateProtocolPdfJson(
        "```json\n" + JSON.stringify({ status: "needs_input", question: "Date?" }) + "\n```",
      ),
    ).toThrow(/no code fences/i);

    expect(() =>
      validateProtocolPdfJson(
        JSON.stringify({ status: "ok", title: "Empty Doc", blocks: [] }),
      ),
    ).toThrow(/empty document/i);

    expect(() =>
      validateProtocolPdfJson(
        JSON.stringify({
          status: "ok",
          title: "Daily Plan",
          blocks: [{ kind: "paragraph", text: "Let me know if you'd like changes." }],
        }),
      ),
    ).toThrow(/chat text in document/i);

    expect(() =>
      validateProtocolPdfJson(
        JSON.stringify({
          status: "ok",
          title: "Daily Plan",
          extraField: "nope",
          blocks: [{ kind: "paragraph", text: "Focus on core work." }],
        }),
      ),
    ).toThrow(/unexpected property/i);

    expect(() =>
      validateProtocolPdfJson(
        JSON.stringify({
          status: "ok",
          title: "Bad Table",
          blocks: [
            {
              kind: "table",
              columns: ["Time", "Task"],
              rows: [["09:00 AM"]],
            },
          ],
        }),
      ),
    ).toThrow(/table shape mismatch/i);

    expect(() =>
      validateProtocolPdfJson(
        JSON.stringify({
          status: "ok",
          title: "Too Many Cols",
          blocks: [
            {
              kind: "table",
              columns: ["A", "B", "C", "D", "E", "F"],
              rows: [["1", "2", "3", "4", "5", "6"]],
            },
          ],
        }),
      ),
    ).toThrow(/maxItems 5/i);

    expect(() =>
      validateProtocolPdfJson(
        JSON.stringify({
          status: "ok",
          title: "X".repeat(71),
          blocks: [{ kind: "paragraph", text: "Body." }],
        }),
      ),
    ).toThrow(/maxLength 70/i);
  });

  it("uses one local date across display formatting and filename slug", () => {
    const fixedUtc = new Date("2026-12-30T20:00:00.000Z"); // 2026-12-31 01:30 AM in Asia/Kolkata
    const istDate = getUserLocalDateString("Asia/Kolkata", fixedUtc);
    expect(istDate).toBe("2026-12-31");
    expect(formatProtocolDisplayDate(istDate)).toBe("31 December 2026");
    expect(buildProtocolFilename("Weekly Work and Life Schedule", istDate)).toBe(
      "weekly-work-and-life-schedule-2026-12-31.pdf",
    );
  });
});

describe("PDF Generation Protocol template renderer", () => {
  it("uses A4 landscape for 4-column tables and omits page numbers on single-page PDFs", async () => {
    const spec: ProtocolPdfDocOk = {
      status: "ok",
      doc_type: "schedule",
      title: "Four Column Weekly Plan",
      subtitle: "Week 1 focus blocks",
      blocks: [
        {
          kind: "table",
          columns: ["Time", "Mon", "Wed", "Fri"],
          rows: [
            ["09:00 AM", "Deep work", "Planning", "Review"],
            ["11:00 AM", "Design", "Build", "Ship"],
          ],
        },
      ],
    };

    expect(shouldUseLandscape(spec)).toBe(true);
    const { bytes, filename } = await generateProtocolPdfBytes({
      doc: spec,
      localDate: "2026-12-31",
      fontData,
    });

    expect(filename).toBe("four-column-weekly-plan-2026-12-31.pdf");
    const pdfAscii = Buffer.from(bytes).toString("latin1");
    expect(pdfAscii).toMatch(
      /\/MediaBox\s*\[\s*0(\.0+)?\s+0(\.0+)?\s+841\.\d+\s+595\.\d+\s*\]/,
    );
    const pageMatches = pdfAscii.match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
    expect(pageMatches.length).toBe(1);
    expect(pdfAscii).not.toContain("Page 1 of 1");
  });

  it("uses A4 portrait for <=3 columns and adds page numbers only on 2+ pages", async () => {
    const spec: ProtocolPdfDocOk = {
      status: "ok",
      doc_type: "report",
      title: "Annual Expense Summary",
      blocks: [
        {
          kind: "table",
          columns: ["Month", "Category", "Amount"],
          rows: Array.from({ length: 50 }, (_, i) => [
            `Entry ${i + 1}`,
            "Operations",
            `₹${(i + 1) * 200}`,
          ]),
        },
      ],
    };

    expect(shouldUseLandscape(spec)).toBe(false);
    const { bytes } = await generateProtocolPdfBytes({
      doc: spec,
      localDate: "2026-12-31",
      fontData,
    });

    const pdfAscii = Buffer.from(bytes).toString("latin1");
    expect(pdfAscii).toMatch(
      /\/MediaBox\s*\[\s*0(\.0+)?\s+0(\.0+)?\s+595\.\d+\s+841\.\d+\s*\]/,
    );
    const pageMatches = pdfAscii.match(/\/Type\s*\/Page\b(?!s)/g) ?? [];
    expect(pageMatches.length).toBeGreaterThanOrEqual(2);
  });

  it("emits Noto Sans Devanagari print HTML for Hindi docs with matching rules", () => {
    const spec: ProtocolPdfDocOk = {
      status: "ok",
      doc_type: "schedule",
      title: "साप्ताहिक कार्य योजना",
      blocks: [
        { kind: "heading", text: "मुख्य समय-सारणी" },
        {
          kind: "table",
          columns: ["समय", "सोमवार", "बुधवार", "शुक्रवार"],
          rows: [["09:00", "योजना", "कार्य", "समीक्षा"]],
        },
      ],
    };

    expect(protocolDocHasDevanagari(spec)).toBe(true);
    const html = buildProtocolPrintHtml(spec, "2026-12-31");
    expect(html).toContain("Noto Sans Devanagari");
    expect(html).toContain("size: A4 landscape");
    expect(html).toContain("31 December 2026");
    expect(html).toContain("font-size: 22pt");
    expect(html).toContain("font-size: 14pt");
    expect(html).toContain("font-size: 10.5pt");
    expect(html).toContain("font-size: 9.5pt");
    expect(html).not.toContain("<script>");
    expect((html.match(/<h1[\s>]/gi) ?? []).length).toBe(1);
  });
});

describe("POST /api/ai/pdf-export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "u-1" } } });
  });

  it("retries once on invalid JSON and succeeds on valid retry", async () => {
    const { POST } = await import("@/app/api/ai/pdf-export/route");
    mockGenerateRawJsonWithSystem
      .mockResolvedValueOnce({
        raw: JSON.stringify({
          status: "ok",
          title: "My Notes",
          blocks: [{ kind: "paragraph", text: "Hope this helps!" }],
        }),
        model: "gemini-3.5-flash-lite",
      })
      .mockResolvedValueOnce({
        raw: JSON.stringify({
          status: "ok",
          doc_type: "notes",
          title: "Project Launch Notes",
          blocks: [{ kind: "paragraph", text: "Release target is Friday." }],
        }),
        model: "gemini-3.5-flash-lite",
      });

    const req = new Request("http://localhost/api/ai/pdf-export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        request: "Export my launch notes as PDF",
        source: "Release target is Friday.",
        today: "2026-12-31",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.filename).toBe("project-launch-notes-2026-12-31.pdf");
    expect(mockGenerateRawJsonWithSystem).toHaveBeenCalledTimes(2);
    expect(String(mockGenerateRawJsonWithSystem.mock.calls[1]?.[1])).toContain(
      "chat text in document",
    );
  });

  it("returns 422 with clear error when both attempts fail validation", async () => {
    const { POST } = await import("@/app/api/ai/pdf-export/route");
    mockGenerateRawJsonWithSystem
      .mockResolvedValueOnce({ raw: "not json", model: "gemini-3.5-flash-lite" })
      .mockResolvedValueOnce({ raw: "still bad", model: "gemini-3.5-flash-lite" });

    const req = new Request("http://localhost/api/ai/pdf-export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        request: "Export PDF",
        source: "Some notes",
        today: "2026-12-31",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error).toMatch(/Could not produce a valid PDF document/i);
    expect(mockGenerateRawJsonWithSystem).toHaveBeenCalledTimes(2);
  });

  it("returns needs_input question directly without generating a document", async () => {
    const { POST } = await import("@/app/api/ai/pdf-export/route");
    mockGenerateRawJsonWithSystem.mockResolvedValueOnce({
      raw: JSON.stringify({
        status: "needs_input",
        question: "What date range should the schedule cover?",
      }),
      model: "gemini-3.5-flash-lite",
    });

    const req = new Request("http://localhost/api/ai/pdf-export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        request: "Export my schedule as PDF",
        source: "",
        today: "2026-12-31",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      status: "needs_input",
      question: "What date range should the schedule cover?",
      today: "2026-12-31",
    });
  });
});
