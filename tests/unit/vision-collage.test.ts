import { describe, expect, it } from "vitest";
import {
  CURATED_VISION_SEEDS,
  VISION_MOOD_PRESETS,
  clampToCanvas,
  computeVisionLayout,
  isPresetArtPath,
  isVirtualNotePath,
  parseVisionBoardPrefs,
  parseVisionMeta,
  serializeVisionMeta,
} from "@/lib/vision/collage";
import type { VisionBoardDisplayItem } from "@/types/vision";

function makeDisplayItem(id: string, kind: "photo" | "note" = "photo"): VisionBoardDisplayItem {
  const image_path =
    kind === "note" ? `trckr-note://${id}` : `trckr-preset://bali`;
  return {
    item: {
      id,
      user_id: "00000000-0000-0000-0000-000000000001",
      image_path,
      caption: `Item ${id}`,
      alt_text: serializeVisionMeta({ kind, title: `Title ${id}`, rotation: 2 }),
      pos_x: 0,
      pos_y: 0,
      width: 224,
      height: kind === "note" ? 152 : 236,
      goal_id: null,
      created_at: "2027-01-01T00:00:00Z",
      updated_at: "2027-01-01T00:00:00Z",
      deleted_at: null,
      version: 1,
    },
    imageUrl: null,
    goalTitle: null,
  };
}

describe("vision board collage helpers", () => {
  it("round-trips metadata cleanly and keeps legacy plain alt text intact", () => {
    expect(parseVisionMeta("Sunlit mountain peak").alt).toBe("Sunlit mountain peak");
    expect(parseVisionMeta("Sunlit mountain peak").kind).toBe("photo");

    const encoded = serializeVisionMeta({
      kind: "note",
      title: "Daily Mantra",
      rotation: -3.5,
      pinned: true,
      accent: "butter",
      sticker: "pin",
      goalHint: "Build trckr",
    });
    expect(parseVisionMeta(encoded, "trckr-note://abc")).toMatchObject({
      kind: "note",
      title: "Daily Mantra",
      rotation: -3.5,
      pinned: true,
      accent: "butter",
      sticker: "pin",
      goalHint: "Build trckr",
    });
  });

  it("identifies preset illustrations and virtual note paths", () => {
    expect(isPresetArtPath("trckr-preset://bali")).toBe("bali");
    expect(isPresetArtPath("trckr-preset://unknown")).toBeNull();
    expect(isVirtualNotePath("trckr-note://123")).toBe(true);
    expect(isVirtualNotePath("trckr-quote://123")).toBe(true);
    expect(isVirtualNotePath("user-1/photo.jpg")).toBe(false);
  });

  it("clamps dragged coordinates inside the canvas bounds", () => {
    expect(clampToCanvas(-100, -50, 200, 200, 1000, 600, 16)).toEqual({
      x: 16,
      y: 16,
    });
    expect(clampToCanvas(950, 580, 200, 200, 1000, 600, 16)).toEqual({
      x: 784,
      y: 384,
    });
  });

  it("computes bounded layouts across auto, organic, and masonry modes", () => {
    const items = [
      makeDisplayItem("a"),
      makeDisplayItem("b"),
      makeDisplayItem("c"),
      makeDisplayItem("d", "note"),
    ];
    const auto = computeVisionLayout(items, "auto", 1100, 700);
    expect(Object.keys(auto)).toHaveLength(4);
    for (const box of Object.values(auto)) {
      expect(box.x).toBeGreaterThanOrEqual(16);
      expect(box.x + box.width).toBeLessThanOrEqual(1100);
      expect(box.y).toBeGreaterThanOrEqual(66);
      expect(box.y + box.height).toBeLessThanOrEqual(700);
    }

    const masonry = computeVisionLayout(items, "masonry", 420, 640);
    expect(Object.values(masonry).every((b) => b.rotation === 0)).toBe(true);
  });

  it("ships 7 curated seeds, 4 mood presets, and safe preference parsing", () => {
    expect(CURATED_VISION_SEEDS).toHaveLength(7);
    expect(VISION_MOOD_PRESETS).toHaveLength(4);
    expect(parseVisionBoardPrefs({ layoutMode: "organic", moodPreset: "midnight-glow" })).toEqual({
      layoutMode: "organic",
      moodPreset: "midnight-glow",
    });
    expect(parseVisionBoardPrefs(null)).toEqual({
      layoutMode: "auto",
      moodPreset: "warm-dawn",
    });
  });
});
