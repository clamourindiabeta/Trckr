import { describe, expect, it } from "vitest";
import {
  VISION_MAX_FILE_BYTES,
  buildVisionStoragePath,
  isExternalHttpsImageUrl,
  isGenuineVisionNetworkError,
  isUserScopedPlannerPath,
  mapVisionDbError,
  validateVisionFile,
  validateVisionMetadata,
} from "@/lib/validations/vision";

describe("vision board file and path validation", () => {
  it("accepts JPG/PNG/WebP up to 5 MB and rejects invalid types or oversize files", () => {
    expect(validateVisionFile({ type: "image/jpeg", size: 1024 })).toEqual({
      error: null,
      extension: "jpg",
      contentType: "image/jpeg",
    });
    expect(validateVisionFile({ type: "image/png", size: VISION_MAX_FILE_BYTES })).toEqual({
      error: null,
      extension: "png",
      contentType: "image/png",
    });
    expect(validateVisionFile({ type: "image/webp", size: 500 }).extension).toBe("webp");
    expect(
      validateVisionFile({ type: "", size: 2_000_000, name: "lovematrix-story.png" }),
    ).toEqual({
      error: null,
      extension: "png",
      contentType: "image/png",
    });

    expect(validateVisionFile({ type: "image/svg+xml", size: 100 }).error).toBeTruthy();
    expect(validateVisionFile({ type: "", size: 100, name: "evil.svg" }).error).toBeTruthy();
    expect(validateVisionFile({ type: "application/pdf", size: 100 }).error).toBeTruthy();
    expect(validateVisionFile({ type: "image/png", size: 0 }).error).toBeTruthy();
    expect(
      validateVisionFile({ type: "image/png", size: VISION_MAX_FILE_BYTES + 1 }).error,
    ).toMatch(/5 MB/);
  });

  it("builds and checks user-scoped planner bucket paths safely", () => {
    const path = buildVisionStoragePath("user-123", "abc-def", "webp");
    expect(path).toBe("user-123/abc-def.webp");
    expect(isUserScopedPlannerPath(path, "user-123")).toBe(true);
    expect(isUserScopedPlannerPath("other-user/a.jpg", "user-123")).toBe(false);
    expect(isUserScopedPlannerPath("user-123/../secret.png", "user-123")).toBe(false);
  });

  it("allows only https external image URLs", () => {
    expect(isExternalHttpsImageUrl("https://images.example.com/a.jpg")).toBe(true);
    expect(isExternalHttpsImageUrl("http://images.example.com/a.jpg")).toBe(false);
    expect(isExternalHttpsImageUrl("javascript:alert(1)")).toBe(false);
    expect(isExternalHttpsImageUrl("")).toBe(false);
  });
});

describe("vision metadata validation and error mapping", () => {
  it("validates caption, alt text, goal_id, and converts blank optional fields to null", () => {
    const goalId = "550e8400-e29b-41d4-a716-446655440000";
    expect(
      validateVisionMetadata({
        caption: "  Quiet studio ",
        alt_text: "Sunlit desk with plants",
        goal_id: goalId,
        width: 260,
        height: 260,
        pos_x: 120,
        pos_y: 40,
      }),
    ).toEqual({
      error: null,
      normalized: {
        caption: "Quiet studio",
        alt_text: "Sunlit desk with plants",
        goal_id: goalId,
        width: 260,
        height: 260,
        pos_x: 120,
        pos_y: 40,
      },
    });

    expect(
      validateVisionMetadata({
        caption: "   ",
        alt_text: "",
        goal_id: "   ",
      }),
    ).toEqual({
      error: null,
      normalized: {
        caption: null,
        alt_text: null,
        goal_id: null,
      },
    });

    expect(
      validateVisionMetadata({
        caption: "",
        alt_text: "",
        goal_id: "not-a-uuid",
      }).error,
    ).toBeTruthy();

    expect(
      validateVisionMetadata({
        caption: "",
        alt_text: "",
        goal_id: "",
        width: 0,
      }).error,
    ).toBeTruthy();
  });

  it("distinguishes genuine network failures from Storage and Postgres errors", () => {
    expect(isGenuineVisionNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(
      isGenuineVisionNetworkError(new Error("Body exceeded 1 MB limit.")),
    ).toBe(false);
    expect(
      isGenuineVisionNetworkError(new Error("new row violates row-level security policy")),
    ).toBe(false);

    expect(mapVisionDbError("Bucket not found")).toMatch(/planner.*storage bucket/i);
    expect(mapVisionDbError("row-level security")).toMatch(/do not have permission/i);
    expect(mapVisionDbError({ statusCode: 413, message: "Body exceeded 1 MB limit" })).toMatch(
      /5 MB/i,
    );
    expect(mapVisionDbError({ code: "23503", message: "violates foreign key constraint" })).toMatch(
      /linked goal/i,
    );
    expect(mapVisionDbError({ code: "22P02", message: "invalid input syntax for type uuid" })).toMatch(
      /invalid format/i,
    );
    expect(mapVisionDbError({ code: "XX999", message: "Unexpected database constraint" })).toMatch(
      /XX999.*Unexpected database constraint/,
    );
  });
});
