import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISPLAY_QUOTA_BYTES,
  STARTER_RESOURCE_FOLDERS,
  extractBookmarkUrl,
  formatRelativeUpdatedLabel,
  formatStorageSummary,
  isResourceScopeView,
} from "@/lib/validations/resources";

describe("resources library redesign helpers", () => {
  it("supports the folders view scope and ships 4 starter folders", () => {
    expect(isResourceScopeView("folders")).toBe(true);
    expect(isResourceScopeView("favorites")).toBe(true);
    expect(STARTER_RESOURCE_FOLDERS.map((f) => f.name)).toEqual([
      "Startup & Venture",
      "Health & Training",
      "Reading & Bookmarks",
      "Design & Inspiration",
    ]);
  });

  it("formats storage usage cleanly against real or 2.0 GB default quota", () => {
    const summary = formatStorageSummary(432 * 1024 * 1024, DEFAULT_DISPLAY_QUOTA_BYTES);
    expect(summary.label).toBe("432 MB / 2.0 GB used");
    expect(summary.percent).toBeGreaterThan(20);
    expect(summary.percent).toBeLessThan(23);
  });

  it("extracts safe http/https bookmark URLs and formats relative timestamps", () => {
    expect(extractBookmarkUrl("Read later https://example.com/guide")).toBe(
      "https://example.com/guide",
    );
    expect(extractBookmarkUrl("javascript:alert(1)")).toBeNull();
    expect(formatRelativeUpdatedLabel(null)).toBe("Recently added");
    expect(formatRelativeUpdatedLabel(new Date().toISOString())).toBe("Updated today");
  });
});
