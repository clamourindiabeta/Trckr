import { describe, expect, it } from "vitest";
import {
  formatBytes,
  mapResourceDbError,
  mustForceDownload,
  normalizeResourceTags,
  validateFolderName,
  validateResourceColor,
  validateResourceDescription,
} from "@/lib/validations/resources";

describe("resources validation matching schema.sql", () => {
  it("enforces folder name SQL CHECK constraints strictly", () => {
    expect(validateFolderName("  Reading Notes  ")).toEqual({
      error: null,
      name: "Reading Notes",
    });
    expect(validateFolderName("")).toMatchObject({ name: null });
    expect(validateFolderName(".")).toMatchObject({ name: null });
    expect(validateFolderName("..")).toMatchObject({ name: null });
    expect(validateFolderName("a/b")).toMatchObject({ name: null });
    expect(validateFolderName("a\\b")).toMatchObject({ name: null });
    expect(validateFolderName("a".repeat(256))).toMatchObject({ name: null });
  });

  it("normalizes comma-separated tags up to 30 unique entries", () => {
    expect(normalizeResourceTags(" Design, reading, design , , Focus ")).toEqual([
      "Design",
      "reading",
      "Focus",
    ]);
    const forty = Array.from({ length: 40 }, (_, i) => `t${i}`).join(",");
    expect(normalizeResourceTags(forty)).toHaveLength(30);
  });

  it("validates colors, description length, byte formatting, and SVG download safety", () => {
    expect(validateResourceColor("#47705A")).toBe("#47705A");
    expect(validateResourceColor("green")).toBeNull();
    expect(validateResourceDescription("a".repeat(5001)).error).toBeTruthy();

    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");

    // SVG must ALWAYS force download (never render inline).
    expect(mustForceDownload("svg", "image/svg+xml")).toBe(true);
    expect(mustForceDownload("png", "image/svg+xml")).toBe(true);
    expect(mustForceDownload("pdf", "application/pdf")).toBe(false);

    expect(mapResourceDbError("duplicate key")).toMatch(/already exists/i);
    expect(mapResourceDbError("row-level security")).toMatch(/do not have permission/i);
    expect(
      mapResourceDbError({
        code: "42501",
        message: "permission denied for table resource_folders",
      }),
    ).toMatch(/42501.*permission denied for table resource_folders/i);
    expect(
      mapResourceDbError({
        code: "23503",
        message: "foreign key violation on parent_id",
      }),
    ).toMatch(/23503.*foreign key violation/);
  });
});
