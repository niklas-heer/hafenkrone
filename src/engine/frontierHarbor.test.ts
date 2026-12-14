import { describe, expect, it } from "vitest";
import { encodeFrontierSeed, FRONTIER_SHAPES, FRONTIER_SIZES } from "./frontiers.ts";
import { generateIsland } from "./mapgen.ts";
import { isLandTile, isWaterTile } from "./pathfinding.ts";

describe("starter harbor on a generated coastline", () => {
  // A former 96-tile delta left the wharf stranded on just its starting meadow.
  const charts = FRONTIER_SHAPES.flatMap((shape) =>
    FRONTIER_SIZES.map((size) => ({ shape, size, number: 1492 })),
  );
  it.each(charts)("can expand from the wharf on $shape, size $size", (settings) => {
    const seed = encodeFrontierSeed(settings);
    const island = generateIsland(seed);
    const { tiles, width, kontorPos: k } = island;
    expect(width).toBe(settings.size);
    expect(JSON.stringify(generateIsland(seed))).toEqual(JSON.stringify(island));
    expect(isWaterTile(tiles[(k.y + 3) * width + k.x + 1])).toBe(true);
    for (let y = k.y - 6; y < k.y; y++) {
      for (let x = k.x - 4; x <= k.x + 6; x++) expect(tiles[y * width + x]?.terrain).toBe("grass");
    }

    const reachable = new Set([k.y * width + k.x]);
    for (const i of reachable) {
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (Math.abs((i % width) - (j % width)) <= 1 && isLandTile(tiles[j])) reachable.add(j);
      }
    }
    expect(reachable.size).toBeGreaterThan(tiles.filter(isLandTile).length * 0.8);
  });
});
