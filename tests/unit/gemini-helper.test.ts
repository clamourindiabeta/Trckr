import { describe, expect, it } from "vitest";
import {
  DEFAULT_GEMINI_MODELS,
  GeminiApiError,
  parseJsonFromModelText,
  resolveGeminiModels,
} from "@/lib/ai/gemini";

describe("central Gemini helper", () => {
  it("strips markdown json fences and parses structured JSON", () => {
    const parsed = parseJsonFromModelText<{ title: string; priority: string }>(
      '```json\n{"title":"Submit lab report","priority":"high"}\n```',
    );
    expect(parsed).toEqual({ title: "Submit lab report", priority: "high" });
  });

  it("extracts JSON arrays wrapped in extra commentary", () => {
    const parsed = parseJsonFromModelText<number[]>(
      "Here is the output:\n[1, 2, 3]\nDone.",
    );
    expect(parsed).toEqual([1, 2, 3]);
  });

  it("throws a clear GeminiApiError on empty or invalid responses", () => {
    expect(() => parseJsonFromModelText("   ")).toThrow(GeminiApiError);
    expect(() => parseJsonFromModelText("not json at all")).toThrow(GeminiApiError);
  });

  it("returns active default model chain led by gemini-3.5-flash-lite with no deprecated gemini-2.5-flash", () => {
    const models = resolveGeminiModels();
    expect(models[0]).toBe(DEFAULT_GEMINI_MODELS[0]);
    expect(models).toContain("gemini-3.5-flash-lite");
    expect(models).toContain("gemini-3.8-flash-lite");
    expect(models).not.toContain("gemini-2.5-flash");
  });
});
