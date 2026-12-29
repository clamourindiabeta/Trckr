import { describe, expect, it } from "vitest";
import {
  needsWorkspaceRag,
  scoreTextRelevance,
  selectTopContextBlocks,
  tokenizeQuery,
  type RagContextBlock,
} from "@/lib/ai/rag";

describe("TRCKR AI grounded RAG helpers", () => {
  it("tokenizes queries and strips stop words", () => {
    const tokens = tokenizeQuery("What's in my Startup & Venture folder?");
    expect(tokens).toContain("startup");
    expect(tokens).toContain("venture");
    expect(tokens).toContain("folder");
    expect(tokens).not.toContain("what");
  });

  it("scores matching text higher than unrelated records", () => {
    const tokens = tokenizeQuery("spending Swiggy food");
    const hit = scoreTextRelevance(tokens, "Expense INR 478 Bundl Technologies (Swiggy) Food", 2);
    const miss = scoreTextRelevance(tokens, "Habit Morning Walk 10 days", 2);
    expect(hit).toBeGreaterThan(miss);
  });

  it("skips workspace RAG for general math, greetings, advice, and planning", () => {
    expect(needsWorkspaceRag("hi what is 2+2?")).toBe(false);
    expect(needsWorkspaceRag("plan my birthday day")).toBe(false);
    expect(needsWorkspaceRag("how can I manage my finances?")).toBe(false);
    expect(needsWorkspaceRag("brainstorm weekend project ideas")).toBe(false);
  });

  it("enables workspace RAG for personal record lookups", () => {
    expect(needsWorkspaceRag("what are my tasks for today?")).toBe(true);
    expect(needsWorkspaceRag("review my spending this week")).toBe(true);
    expect(needsWorkspaceRag("what's in my Startup & Venture folder?")).toBe(true);
    expect(needsWorkspaceRag("check my habit streaks")).toBe(true);
  });

  it("ranks and trims context blocks cleanly", () => {
    const blocks: RagContextBlock[] = [
      { source: { id: "SRC-1", type: "Task", title: "Low", href: "/tasks" }, text: "a", score: 1 },
      { source: { id: "SRC-2", type: "Resource", title: "Playbook", href: "/resources" }, text: "b", score: 12 },
      { source: { id: "SRC-3", type: "Expense", title: "Swiggy", href: "/finances" }, text: "c", score: 8 },
    ];
    const selected = selectTopContextBlocks(blocks, 2);
    expect(selected.map((b) => b.source.id)).toEqual(["SRC-2", "SRC-3"]);
  });
});
