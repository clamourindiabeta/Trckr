import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  DEFAULT_EXPORT_THEME,
  EXPORT_THEME_LIST,
  EXPORT_THEMES,
  isNumericCell,
} from "@/lib/ai/export-design";
import {
  buildProtocolPrintHtml,
  generateProtocolPdfBytes,
  type ExportFontBundle,
} from "@/lib/ai/export-pdf";
import { generateProtocolPptBytes } from "@/lib/ai/export-ppt";
import type { ProtocolPdfDocOk } from "@/lib/ai/pdf-protocol";
import { PDF_PROTOCOL_SYSTEM_PROMPT } from "@/lib/ai/pdf-system-prompt";
import type { ProtocolPptDeckOk } from "@/lib/ai/ppt-protocol";

const fontData: ExportFontBundle = {
  regularBase64: readFileSync(
    resolve(process.cwd(), "public/fonts/NotoSans-Regular.ttf"),
  ).toString("base64"),
  boldBase64: readFileSync(
    resolve(process.cwd(), "public/fonts/NotoSans-Bold.ttf"),
  ).toString("base64"),
  serifRegularBase64: readFileSync(
    resolve(process.cwd(), "public/fonts/NotoSerif-Regular.ttf"),
  ).toString("base64"),
  serifBoldBase64: readFileSync(
    resolve(process.cwd(), "public/fonts/NotoSerif-Bold.ttf"),
  ).toString("base64"),
};

const SAMPLE_OUT_DIR = resolve(
  "C:/Users/works/.gemini/antigravity/brain/062c2ad3-267b-4178-ae17-68f689dc3c9b/theme-samples",
);

const WEEKLY_SCHEDULE_PDF: ProtocolPdfDocOk = {
  status: "ok",
  doc_type: "schedule",
  title: "Weekly Work and Life Schedule",
  subtitle: "Morning deep work blocks and evening recovery",
  orientation: "landscape",
  blocks: [
    {
      kind: "table",
      columns: ["Time", "Mon & Wed", "Tue & Thu", "Friday", "Weekend"],
      rows: [
        [
          "07:30 AM",
          "Morning walk, breakfast",
          "Morning walk, breakfast",
          "Morning walk, breakfast",
          "Slow morning, coffee",
        ],
        [
          "09:00 AM",
          "Deep work: priority tasks",
          "Reading and study",
          "Deep work: wrap open items",
          "Personal projects",
        ],
        [
          "01:00 PM",
          "Lunch and short break",
          "Lunch and short break",
          "Lunch and short break",
          "Lunch with family",
        ],
        [
          "02:30 PM",
          "Meetings and reviews",
          "Build and testing",
          "Weekly review and notes",
          "Errands or outdoors",
        ],
        [
          "06:30 PM",
          "Strength training",
          "Rest or light stretch",
          "Walk and dinner",
          "Dinner and downtime",
        ],
      ],
    },
    { kind: "heading", text: "Key Notes" },
    {
      kind: "bullets",
      items: [
        "Protect 9:00 AM to 12:30 PM from messages and unscheduled calls.",
        "Keep Friday afternoons open for finishing carry-over work.",
      ],
    },
  ],
};

const WEEKLY_SCHEDULE_PPT: ProtocolPptDeckOk = {
  status: "ok",
  deck_title: "Weekly Work and Life Schedule",
  slides: [
    {
      layout: "title",
      title: "Weekly Work and Life Schedule",
      subtitle: "Morning deep work blocks and evening recovery",
    },
    {
      layout: "table",
      title: "Mornings stay protected for focused work",
      header: ["Time", "Mon-Thu", "Friday", "Weekend"],
      rows: [
        ["07:30 AM", "Walk and breakfast", "Walk and breakfast", "Slow morning"],
        ["09:00 AM", "Deep work block", "Wrap open items", "Personal projects"],
        ["02:30 PM", "Meetings and build", "Weekly review", "Errands"],
        ["06:30 PM", "Exercise or rest", "Walk and dinner", "Downtime"],
      ],
    },
    {
      layout: "bullets",
      title: "Two habits keep the week steady",
      bullets: [
        "Mute messages from 9:00 AM to 12:30 PM",
        "Leave Friday afternoon open for weekly review",
      ],
    },
  ],
};

describe("Design Protocol shared config & content rules", () => {
  it("defaults to Classic and defines exact theme hex colors and fonts", () => {
    expect(DEFAULT_EXPORT_THEME).toBe("classic");
    expect(EXPORT_THEMES.classic).toMatchObject({
      accentHex: "#1F3A5F",
      tintHex: "#EEF2F7",
      textHex: "#1F2328",
      headingFont: "Noto Serif",
      bodyFont: "Noto Sans",
    });
    expect(EXPORT_THEMES.fresh).toMatchObject({
      accentHex: "#1E5945",
      tintHex: "#EDF5F1",
      textHex: "#202624",
      headingFont: "Noto Sans",
      bodyFont: "Noto Sans",
    });
    expect(EXPORT_THEMES.warm).toMatchObject({
      accentHex: "#9C4A2F",
      tintHex: "#FAF1EC",
      textHex: "#2B2522",
      headingFont: "Noto Serif",
      bodyFont: "Noto Sans",
    });
  });

  it("passes black-and-white / WCAG print contrast checks for all 3 themes", () => {
    const white = [255, 255, 255] as const;
    for (const theme of EXPORT_THEME_LIST) {
      expect(contrastRatio(theme.textRgb, white)).toBeGreaterThanOrEqual(12);
      expect(contrastRatio(theme.accentRgb, white)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(white, theme.accentRgb)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme.textRgb, theme.tintRgb)).toBeGreaterThanOrEqual(10);
    }
  });

  it("detects numeric table cells accurately without misclassifying times", () => {
    expect(isNumericCell("₹24,500")).toBe(true);
    expect(isNumericCell("98%")).toBe(true);
    expect(isNumericCell("420")).toBe(true);
    expect(isNumericCell("1.2%")).toBe(true);
    expect(isNumericCell("$1,250.50")).toBe(true);
    expect(isNumericCell("09:00 AM")).toBe(false);
    expect(isNumericCell("2026-12-31")).toBe(false);
    expect(isNumericCell("Deep work")).toBe(false);
  });

  it("includes all verbatim CONTENT RULES inside server-only PDF system prompt", () => {
    expect(PDF_PROTOCOL_SYSTEM_PROMPT).toContain("CONTENT RULES");
    expect(PDF_PROTOCOL_SYSTEM_PROMPT).toContain(
      "Write like the person who owns the document, in plain words.",
    );
    expect(PDF_PROTOCOL_SYSTEM_PROMPT).toContain(
      "Start with the information, not an introduction about it.",
    );
    expect(PDF_PROTOCOL_SYSTEM_PROMPT).toContain("Vary sentence length naturally.");
  });
});

describe("Three-theme sample export comparison (PDF & PPTX)", () => {
  it("exports the same weekly schedule in Classic, Fresh, and Warm with zero branding", async () => {
    mkdirSync(SAMPLE_OUT_DIR, { recursive: true });

    for (const theme of EXPORT_THEME_LIST) {
      // PDF export
      const pdfOut = await generateProtocolPdfBytes({
        doc: WEEKLY_SCHEDULE_PDF,
        localDate: "2026-12-31",
        filename: `weekly-schedule-${theme.id}.pdf`,
        themeId: theme.id,
        fontData,
      });

      writeFileSync(resolve(SAMPLE_OUT_DIR, pdfOut.filename), pdfOut.bytes);

      expect(pdfOut.bytes.byteLength).toBeGreaterThan(5000);
      const pdfAscii = Buffer.from(pdfOut.bytes).toString("latin1");
      expect(pdfAscii).toMatch(/^%PDF-/);
      // 5 columns -> A4 Landscape (~841 x 595 pt)
      expect(pdfAscii).toMatch(
        /\/MediaBox\s*\[\s*0(\.0+)?\s+0(\.0+)?\s+841\.\d+\s+595\.\d+\s*\]/,
      );
      // 1-page schedule -> zero Page 1 of 1 footer
      expect(pdfAscii).not.toContain("Page 1 of 1");
      // Zero branding
      expect(pdfAscii).not.toMatch(/generated by|aura|jspdf|pptxgenjs|python-pptx/i);

      // Verify print HTML applies exact theme hex & font
      const html = buildProtocolPrintHtml(WEEKLY_SCHEDULE_PDF, "2026-12-31", theme.id);
      expect(html).toContain(theme.accentHex);
      expect(html).toContain(theme.tintHex);
      expect(html).toContain(theme.textHex);
      expect(html).toContain(theme.headingFont);

      // PPTX export
      const pptOut = await generateProtocolPptBytes({
        deck: WEEKLY_SCHEDULE_PPT,
        localDate: "2026-12-31",
        filename: `weekly-schedule-${theme.id}.pptx`,
        themeId: theme.id,
      });

      writeFileSync(resolve(SAMPLE_OUT_DIR, pptOut.filename), pptOut.bytes);

      const zip = await JSZip.loadAsync(pptOut.bytes);
      const coreXml = await zip.file("docProps/core.xml")!.async("string");
      expect(coreXml).toContain("<dc:title>Weekly Work and Life Schedule</dc:title>");
      expect(coreXml).toContain("<dc:creator></dc:creator>");
      expect(coreXml).toContain("<cp:lastModifiedBy></cp:lastModifiedBy>");

      const slide2Xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
      expect(slide2Xml.toUpperCase()).toContain(theme.accentHex.replace("#", ""));

      for (const entryPath of Object.keys(zip.files)) {
        if (!entryPath.endsWith(".xml")) continue;
        const xml = await zip.file(entryPath)!.async("string");
        const visible = xml.replace(/<[^>]+>/g, " ");
        expect(visible).not.toMatch(/\b(?:aura|ai|generated|pptxgenjs|python-pptx)\b/i);
      }
    }
  });
});
