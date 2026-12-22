import { describe, expect, it } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { encodeFrontierSeed, type FrontierShape } from "../engine/frontiers.ts";
import { buildThreeTerrain, disposeTerrainRig, sculptedSurfaceY } from "./threeTerrain.ts";

const free = (size: 72 | 96 | 128 | 160, shape: FrontierShape, number: number): [string, number, undefined] => [
  `${shape} ${size}`,
  encodeFrontierSeed({ size, shape, number }),
  undefined,
];
const islands: [string, number, number | undefined][] = [
  ["starter", 1492, 48],
  ["classic", 7, undefined],
  free(72, "lagoon", 3),
  free(96, "delta", 1492),
  free(128, "cape", 1492),
  free(128, "fjord", 21),
  free(160, "lake", 8),
];

describe("Island outlines", () => {
  it.each(islands)("keeps every tile of the %s island on its own side of the waterline", (_, seed, size) => {
    const state = createInitialState(seed, size);
    const rig = buildThreeTerrain(state);
    const water = (x: number, y: number) => state.tiles[y * state.mapWidth + x]!.terrain.endsWith("water");
    for (const t of state.tiles) {
      const h = rig.sampleHeight(t.x, t.y);
      if (water(t.x, t.y)) expect(h, `water at ${t.x},${t.y}`).toBeLessThan(0);
      else expect(h, `land at ${t.x},${t.y}`).toBeGreaterThan(0);
    }

    // Follow every straight stretch of tile edge. The waterline must not follow it too.
    let runs = 0;
    for (let y = 1; y < state.mapHeight - 2; y++) {
      for (let x = 1; x < state.mapWidth - 6; x++) {
        const stretch = [0, 1, 2, 3, 4, 5];
        if (!stretch.every((k) => !water(x + k, y) && water(x + k, y + 1))) continue;
        const crossings: number[] = [];
        for (let k = 0; k <= 5; k += 0.25) {
          let a = y;
          let b = y + 1;
          for (let n = 0; n < 12; n++) {
            const mid = (a + b) / 2;
            if (rig.sampleHeight(x + k, mid) > 0) a = mid;
            else b = mid;
          }
          crossings.push(a);
        }
        runs++;
        expect(Math.max(...crossings) - Math.min(...crossings), `shore at ${x},${y}`).toBeGreaterThan(0.05);
      }
    }
    if (state.mapWidth > 100) expect(runs).toBeGreaterThan(0);
    disposeTerrainRig(rig);
  });

  it("joins fine and coarse ground without cracks", () => {
    const state = createInitialState(1240001492);
    const rig = buildThreeTerrain(state);
    const geo = rig.terrainMesh.geometry;
    const index = geo.getIndex()!.array;
    const pos = geo.getAttribute("position");
    const edges = new Map<number, number>();
    let area = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
      const up =
        (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) -
        (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
      expect(up).toBeGreaterThan(0);
      area += up / 2;
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const key = Math.min(p, q) * pos.count + Math.max(p, q);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect(area).toBeGreaterThan(1000);
    // An edge with one triangle is a hole, unless it lies at the culled deep seabed.
    for (const [key, n] of edges) {
      expect(n).toBeLessThanOrEqual(2);
      if (n === 1) expect(Math.max(pos.getY(key % pos.count), pos.getY(Math.floor(key / pos.count)))).toBeLessThan(-0.75);
    }
    // Each corner lies on the ground that buildings and walkers use.
    for (let i = 0; i < pos.count; i += 7) {
      const h = rig.sampleHeight(pos.getX(i), pos.getZ(i));
      if (h > -0.5) expect(pos.getY(i)).toBeCloseTo(sculptedSurfaceY(h), 4);
    }
    disposeTerrainRig(rig);
  });
});
