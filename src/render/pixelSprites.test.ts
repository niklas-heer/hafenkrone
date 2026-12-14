import { describe, expect, it } from "vitest";
import { BUILD_MENU_ORDER } from "../engine/buildings.ts";
import {
  bakePixelAtlasData,
  buildingSpriteKey,
  PIXEL_TILE_H,
  PIXEL_TILE_W,
} from "./pixelSprites.ts";

describe("Style B 32-bit isometric pixel sprite baker", () => {
  it("bakes all terrain tiles, trees, roads, buildings, and maritime entities deterministically", () => {
    const atlas = bakePixelAtlasData();

    // Terrain frames & variants match exact 2:1 isometric tile width
    for (const [terrain, sprites] of Object.entries(atlas.terrain)) {
      expect(sprites.length, `${terrain} variants`).toBe(4);
      for (const sprite of sprites) {
        expect(sprite.buffer.width).toBe(PIXEL_TILE_W);
        expect(sprite.buffer.height).toBeGreaterThanOrEqual(PIXEL_TILE_H);
        expect(sprite.buffer.countOpaquePixels()).toBeGreaterThan(800);
      }
    }

    // All 16 road bitmasks
    expect(atlas.roads.length).toBe(16);
    for (const road of atlas.roads) {
      expect(road.buffer.countOpaquePixels()).toBeGreaterThan(80);
    }

    // Tree clusters
    expect(atlas.trees.length).toBe(4);
    for (const tree of atlas.trees) {
      expect(tree.buffer.countOpaquePixels()).toBeGreaterThan(300);
    }

    // Every non-road building plus Kontor and all 3 citizen house tiers
    const requiredKeys = [
      "kontor",
      "house_1",
      "house_2",
      "house_3",
      ...BUILD_MENU_ORDER.filter((t) => t !== "road" && t !== "house").map((t) =>
        buildingSpriteKey(t),
      ),
    ];

    for (const key of requiredKeys) {
      const sprite = atlas.buildings[key];
      expect(sprite, `missing sprite for ${key}`).toBeDefined();
      expect(sprite!.buffer.countOpaquePixels(), `empty sprite for ${key}`).toBeGreaterThan(350);
    }

    // Carts, trading cog, and seagulls
    expect(atlas.cartEmpty.buffer.countOpaquePixels()).toBeGreaterThan(40);
    expect(atlas.cartLoaded.buffer.countOpaquePixels()).toBeGreaterThan(
      atlas.cartEmpty.buffer.countOpaquePixels(),
    );
    expect(atlas.traderShip.buffer.countOpaquePixels()).toBeGreaterThan(700);
    expect(atlas.seagulls.length).toBe(2);
  });
});
