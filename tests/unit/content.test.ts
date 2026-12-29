import { describe, expect, it } from "vitest";
import {
  getAdjacentContentStatus,
  isSafeHttpUrl,
  mapContentDbError,
  validateContentInput,
} from "@/lib/validations/content";

describe("content planner validation", () => {
  it("accepts a valid post and preserves publish_date as exact YYYY-MM-DD", () => {
    const res = validateContentInput({
      title: "  My launch post  ",
      platform: "YouTube",
      publish_date: "2028-02-29",
      status: "ready",
      notes: "Thumbnail approved.",
      link: "https://youtube.com/watch?v=abc",
    });
    expect(res.errors).toEqual({});
    expect(res.normalized).toEqual({
      title: "My launch post",
      platform: "YouTube",
      publish_date: "2028-02-29",
      status: "ready",
      notes: "Thumbnail approved.",
      link: "https://youtube.com/watch?v=abc",
    });
  });

  it("rejects blank title, invalid date, bad status, and unsafe URLs", () => {
    const res = validateContentInput({
      title: "   ",
      platform: "",
      publish_date: "2026-02-30",
      status: "archived",
      notes: "",
      link: "javascript:alert(1)",
    });
    expect(res.normalized).toBeNull();
    expect(res.errors.title).toBeTruthy();
    expect(res.errors.publish_date).toBeTruthy();
    expect(res.errors.status).toBeTruthy();
    expect(res.errors.link).toBeTruthy();

    expect(isSafeHttpUrl("https://example.com")).toBe(true);
    expect(isSafeHttpUrl("http://example.com")).toBe(true);
    expect(isSafeHttpUrl("ftp://example.com")).toBe(false);
  });

  it("moves statuses cleanly along Idea -> Draft -> Ready -> Published", () => {
    expect(getAdjacentContentStatus("idea", -1)).toBeNull();
    expect(getAdjacentContentStatus("idea", 1)).toBe("draft");
    expect(getAdjacentContentStatus("draft", 1)).toBe("ready");
    expect(getAdjacentContentStatus("ready", 1)).toBe("published");
    expect(getAdjacentContentStatus("published", 1)).toBeNull();
    expect(getAdjacentContentStatus("cancelled", 1)).toBe("idea");
    expect(mapContentDbError("Failed to fetch")).toMatch(/no connection/i);
  });
});
