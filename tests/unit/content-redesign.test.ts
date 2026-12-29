import { describe, expect, it } from "vitest";
import {
  countPostedInMonth,
  formatWeekRangeLabel,
  generateContentRecommendations,
  getPipelineStageMeta,
  getRecommendationTargetDates,
  parseContentNotesMeta,
  resolveWeekDays,
  sanitizeContentTopics,
  serializeContentNotesMeta,
} from "@/lib/content/recommendations";
import type { ContentPost } from "@/types/content";

function makePost(overrides: Partial<ContentPost> = {}): ContentPost {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    user_id: "00000000-0000-0000-0000-000000000002",
    title: "Sample post",
    platform: "Instagram",
    publish_date: "2027-01-13",
    status: "idea",
    notes: null,
    link: null,
    asset_path: null,
    created_at: "2027-01-10T09:00:00Z",
    updated_at: "2027-01-10T09:00:00Z",
    deleted_at: null,
    version: 1,
    ...overrides,
  };
}

describe("content calendar redesign helpers", () => {
  it("maps exact DB status enum to 4-stage pipeline labels", () => {
    expect(getPipelineStageMeta("idea").label).toBe("Idea");
    expect(getPipelineStageMeta("draft").label).toBe("Filmed");
    expect(getPipelineStageMeta("ready").label).toBe("Edited");
    expect(getPipelineStageMeta("published").label).toBe("Posted");
    expect(getPipelineStageMeta("cancelled").label).toBe("Cancelled");
  });

  it("round-trips optional category metadata inside notes while preserving legacy text", () => {
    expect(parseContentNotesMeta("Plain legacy note")).toEqual({
      category: null,
      notes: "Plain legacy note",
    });

    const plain = serializeContentNotesMeta("Keep it simple", null);
    expect(plain).toBe("Keep it simple");

    const encoded = serializeContentNotesMeta("Hook outline here", "Educational");
    expect(parseContentNotesMeta(encoded)).toEqual({
      category: "Educational",
      notes: "Hook outline here",
    });
  });

  it("counts posted (published) items for the active month excluding soft-deleted rows", () => {
    const posts = [
      makePost({ id: "1", status: "published", publish_date: "2027-01-05" }),
      makePost({ id: "2", status: "published", publish_date: "2027-01-11" }),
      makePost({ id: "3", status: "published", publish_date: "2027-02-01" }),
      makePost({
        id: "4",
        status: "published",
        publish_date: "2027-01-12",
        deleted_at: "2027-01-12T10:00:00Z",
      }),
      makePost({ id: "5", status: "ready", publish_date: "2027-01-13" }),
    ];
    expect(countPostedInMonth(posts, "2027-01-13")).toBe(2);
  });

  it("builds a 7-day week range label cleanly", () => {
    const week = resolveWeekDays("2027-01-13", 1);
    expect(week.start).toBe("2027-01-11");
    expect(week.end).toBe("2027-01-17");
    expect(week.days).toHaveLength(7);
    expect(formatWeekRangeLabel(week.start, week.end)).toBe(
      "Week of 11 Jan to 17 Jan",
    );
  });

  it("generates 3 personalized recommendations with upcoming slot dates", () => {
    const targets = getRecommendationTargetDates("2027-01-13");
    expect(targets.monday).toBe("2027-01-18");
    expect(targets.friday).toBe("2027-01-15");
    expect(targets.nextWeek).toBe("2027-01-18");

    const recs = generateContentRecommendations(
      {
        today: "2027-01-13",
        habits: ["Read 20 pages", "Morning walk"],
        goals: ["Launch v1"],
        wordOfYear: "Focus",
        annualTheme: "Calm growth",
        topics: ["Startup", "Design"],
        recentTitles: [],
      },
      0,
    );
    expect(recs).toHaveLength(3);
    expect(recs.map((r) => r.targetLabel)).toEqual([
      "Monday",
      "Friday",
      "Next Week",
    ]);
    expect(sanitizeContentTopics(["Startup", "startup", "  Design  ", ""])).toEqual([
      "Startup",
      "Design",
    ]);
  });
});
