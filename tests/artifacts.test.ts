import { describe, expect, it } from "vitest";
import {
  buildSandboxedSrcDoc,
  classifyArtifactLanguage,
  extractArtifactsFromMessage,
  isPreviewableArtifact,
} from "@/lib/ai/artifacts";
import { parseGeneratedFiles } from "@/lib/file-exporter";

describe("Aura artifact detection & sandbox builder", () => {
  it("extracts and builds a sandboxed HTML page preview", () => {
    const reply = `Here is a sample page:\n\n\`\`\`html\n<!DOCTYPE html>\n<html><head><title>Pomodoro Timer</title></head><body><h1>Focus</h1></body></html>\n\`\`\``;
    const list = extractArtifactsFromMessage("m1", reply, false);
    expect(list).toHaveLength(1);
    const art = list[0]!;
    expect(art.kind).toBe("html");
    expect(art.title).toBe("Pomodoro Timer");
    expect(art.filename).toBe("pomodoro-timer.html");
    expect(isPreviewableArtifact(art.kind)).toBe(true);

    const srcDoc = buildSandboxedSrcDoc(art, false);
    expect(srcDoc).toContain("Focus");
    expect(srcDoc).toContain("__aura_err");
    expect(srcDoc).not.toContain("GEMINI_API_KEY");
  });

  it("extracts an SVG graphic with strict CSP", () => {
    const reply = `\`\`\`svg\n<svg aria-label="Sun Icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" /></svg>\n\`\`\``;
    const list = extractArtifactsFromMessage("m2", reply, false);
    expect(list).toHaveLength(1);
    expect(list[0]!.kind).toBe("svg");
    expect(list[0]!.title).toBe("Sun Icon");

    const srcDoc = buildSandboxedSrcDoc(list[0]!, true);
    expect(srcDoc).toContain("default-src 'none'");
    expect(srcDoc).toContain("<circle");
  });

  it("classifies Python snippets as non-executable highlighted code only", () => {
    const reply = `\`\`\`python\ndef fibonacci(n):\n    return n if n <= 1 else fibonacci(n-1) + fibonacci(n-2)\n\`\`\``;
    const list = extractArtifactsFromMessage("m3", reply, false);
    expect(list).toHaveLength(1);
    expect(list[0]!.kind).toBe("code");
    expect(list[0]!.title).toContain("fibonacci");
    expect(list[0]!.filename.endsWith(".py")).toBe(true);
    expect(isPreviewableArtifact(list[0]!.kind)).toBe(false);
  });

  it("detects multiple artifacts in a long reply and unclosed streaming blocks", () => {
    const longReply = [
      "Intro paragraph.\n".repeat(40),
      "```css\n.btn { background: purple; }\n```",
      "Middle explanation.\n".repeat(20),
      "```jsx\nexport default function CounterCard() { return <button>Hi</button>; }\n```",
      "```html\n<div>Streaming partial HTML",
    ].join("\n\n");

    const list = extractArtifactsFromMessage("m4", longReply, true);
    expect(list).toHaveLength(3);
    expect(list[0]!.kind).toBe("html");
    expect(list[1]!.kind).toBe("react");
    expect(list[1]!.title).toBe("CounterCard");
    expect(list[2]!.streaming).toBe(true);
  });

  it("extracts generated PDF file blocks as PDF artifacts", () => {
    const reply = `Here is your document:\n\n:::file{name="semester-plan.pdf" format="pdf"}\n# Semester Plan\n- Week 1: Algebra\n- Week 2: Calculus\n:::`;
    const list = extractArtifactsFromMessage("m5", reply, false);
    expect(list).toHaveLength(1);
    expect(list[0]!.kind).toBe("pdf");
    expect(list[0]!.filename).toBe("semester-plan.pdf");
    expect(isPreviewableArtifact(list[0]!.kind)).toBe(true);
  });

  it("classifies markdown and java accurately", () => {
    expect(classifyArtifactLanguage("markdown", "# Notes\nBody")).toBe("markdown");
    expect(classifyArtifactLanguage("java", "public class Main {}")).toBe("code");
  });

  it("never leaks raw :::file or truncated HTML into cleanText when cut off mid-stream", () => {
    const truncated = `I built the pitch deck for you.\n\n:::file{name='pitch-deck.html' format='html'}\n<!doctype html><html><head><link href="https://fonts`;
    const parsed = parseGeneratedFiles(truncated, false);
    expect(parsed.hasTruncatedFile).toBe(true);
    expect(parsed.hasPendingFile).toBe(false);
    expect(parsed.cleanText).toBe("I built the pitch deck for you.");
    expect(parsed.cleanText).not.toContain(":::file");
    expect(parsed.cleanText).not.toContain("<link");
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0]!.name).toBe("pitch-deck.html");
  });
});
