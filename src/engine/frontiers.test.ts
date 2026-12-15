import { describe, expect, it } from "vitest";
import {
  encodeFrontierSeed,
  FRONTIER_SHAPES,
  FRONTIER_SIZES,
  frontierSettings,
  type FrontierSettings,
  type FrontierShape,
} from "./frontiers.ts";
import { generateIsland, type GeneratedIsland, VOYAGE_SEEDS } from "./mapgen.ts";
import { merchantPosition } from "./merchantRoute.ts";
import { getTile, isLandTile, isWaterTile } from "./pathfinding.ts";
import { canPlaceBuilding, createInitialState, getKontor, woodcutterEfficiency } from "./simulation.ts";
import type { BuildingType, GameState, GridPos } from "./types.ts";

const seedOf = (size: FrontierSettings["size"], shape: FrontierShape, number: number): number =>
  encodeFrontierSeed({ size, shape, number });

// --- Terrain measurements ---------------------------------------------------------

function water(island: GeneratedIsland, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= island.width || y >= island.height) return true;
  return island.tiles[y * island.width + x]!.terrain.endsWith("water");
}

/** Sizes of 4-connected land regions, largest first, plus the region holding `at`. */
function landRegions(island: GeneratedIsland, at: GridPos): { sizes: number[]; atSize: number; land: number } {
  const n = island.width;
  const label = new Int32Array(n * n).fill(-1);
  const sizes: number[] = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== -1 || water(island, start % n, Math.floor(start / n))) continue;
    const stack = [start];
    label[start] = sizes.length;
    let size = 0;
    while (stack.length > 0) {
      const i = stack.pop()!;
      size++;
      const x = i % n;
      const y = (i - x) / n;
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        if (water(island, nx, ny) || label[ny * n + nx] !== -1) continue;
        label[ny * n + nx] = sizes.length;
        stack.push(ny * n + nx);
      }
    }
    sizes.push(size);
  }
  const atSize = sizes[label[at.y * n + at.x]!] ?? 0;
  const land = sizes.reduce((a, b) => a + b, 0);
  return { sizes: [...sizes].sort((a, b) => b - a), atSize, land };
}

/** Open water bodies away from the map edge: wide water that is neither the sea nor a stream. */
function inlandBasins(island: GeneratedIsland): number {
  const n = island.width;
  const open = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!water(island, x + dx, y + dy)) return false;
    return true;
  };
  const seen = new Uint8Array(n * n);
  let basins = 0;
  for (let start = 0; start < n * n; start++) {
    const sx = start % n;
    const sy = (start - sx) / n;
    if (seen[start] || !open(sx, sy)) continue;
    const stack = [start];
    seen[start] = 1;
    let size = 0;
    let sea = false;
    while (stack.length > 0) {
      const i = stack.pop()!;
      size++;
      const x = i % n;
      const y = (i - x) / n;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) sea = true;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n || seen[ny * n + nx] || !open(nx, ny)) continue;
          seen[ny * n + nx] = 1;
          stack.push(ny * n + nx);
        }
      }
    }
    if (!sea && size >= 4) basins++;
  }
  return basins;
}

interface Signature {
  sand: number;
  forest: number;
  /** Shallow water with no land within four tiles: only a lagoon holds it. */
  openShallows: number;
  /** Narrow water between close banks (rivers, fjords) per land tile. */
  channels: number;
  /** Coast length relative to the square root of land area. */
  ragged: number;
  islets: number;
  basins: number;
  /** Meadow at least three tiles from any water: room for whole town blocks. */
  openMeadow: number;
}

function signature(island: GeneratedIsland): Signature {
  const n = island.width;
  let land = 0;
  let sand = 0;
  let forest = 0;
  let coast = 0;
  let channels = 0;
  let openShallows = 0;
  let openMeadow = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const terrain = island.tiles[y * n + x]!.terrain;
      const dry = (dx: number, dy: number): boolean => !water(island, x + dx, y + dy);
      if (!terrain.endsWith("water")) {
        land++;
        if (terrain === "sand") sand++;
        if (terrain === "forest") forest++;
        if (!dry(1, 0) || !dry(-1, 0) || !dry(0, 1) || !dry(0, -1)) coast++;
        if (terrain === "grass") {
          let open = true;
          for (let dy = -3; dy <= 3 && open; dy++) for (let dx = -3; dx <= 3; dx++) if (!dry(dx, dy)) open = false;
          if (open) openMeadow++;
        }
        continue;
      }
      if (((dry(-1, 0) || dry(-2, 0)) && (dry(1, 0) || dry(2, 0))) || ((dry(0, -1) || dry(0, -2)) && (dry(0, 1) || dry(0, 2)))) {
        channels++;
      }
      if (terrain !== "shallow_water") continue;
      let clear = true;
      for (let dy = -4; dy <= 4 && clear; dy++) for (let dx = -4; dx <= 4; dx++) if (dry(dx, dy)) clear = false;
      if (clear) openShallows++;
    }
  }
  const regions = landRegions(island, island.kontorPos);
  return {
    sand: sand / land,
    forest: forest / land,
    openShallows,
    channels: channels / land,
    ragged: coast / Math.sqrt(land),
    islets: regions.sizes.length - 1,
    basins: inlandBasins(island),
    openMeadow: openMeadow / land,
  };
}

/** FNV-1a over every tile, the Kontor and the final RNG state. */
function fingerprint(island: GeneratedIsland): string {
  const code: Record<string, number> = { deep_water: 0, shallow_water: 1, sand: 2, grass: 3, forest: 4 };
  let h = 0x811c9dc5;
  const feed = (n: number): void => {
    h ^= n;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const t of island.tiles) feed(code[t.terrain]! * 4 + t.variant);
  feed(island.kontorPos.x);
  feed(island.kontorPos.y);
  feed(island.rngState >>> 0);
  return h.toString(16).padStart(8, "0");
}

/** Smallest Kontor landmass each map size must offer. */
const MIN_MAINLAND: Record<FrontierSettings["size"], number> = { 72: 1100, 96: 2000, 128: 3600, 160: 5600 };

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

// --- A start like the player's: every spot near the Kontor ------------------------

function spotsNearKontor(state: GameState, type: BuildingType): GridPos[] {
  const kontor = getKontor(state)!;
  const spots: GridPos[] = [];
  for (let dy = -18; dy <= 18; dy++) {
    for (let dx = -18; dx <= 18; dx++) {
      if (canPlaceBuilding(state, type, kontor.x + dx, kontor.y + dy).ok) spots.push({ x: kontor.x + dx, y: kontor.y + dy });
    }
  }
  return spots;
}

// --- Tests --------------------------------------------------------------------------

describe("frontier seeds", () => {
  it("round-trips every size, shape and number edge through the reserved range", () => {
    for (const size of FRONTIER_SIZES) {
      for (const shape of FRONTIER_SHAPES) {
        for (const number of [1, 2, 4242, 999_998, 999_999]) {
          const seed = encodeFrontierSeed({ size, shape, number });
          expect(seed).toBeGreaterThanOrEqual(1_000_000_000);
          expect(seed).toBeLessThanOrEqual(1_999_999_999);
          expect(frontierSettings(seed)).toEqual({ size, shape, number });
        }
      }
    }
    // The digits stay readable: 1, size, shape, then the island number.
    expect(encodeFrontierSeed({ size: 96, shape: "lagoon", number: 42 })).toBe(1_120_000_042);
    expect(encodeFrontierSeed({ size: 128, shape: "fjord", number: 42 })).toBe(1_200_000_042);
    expect(encodeFrontierSeed({ size: 160, shape: "cape", number: 42 })).toBe(1_340_000_042);
    const all = FRONTIER_SIZES.flatMap((size) => FRONTIER_SHAPES.map((shape) => seedOf(size, shape, 7)));
    expect(new Set(all).size).toBe(20);
  });

  it("keeps every size and shape index that saved seeds already use", () => {
    // New options are appended; reordering would silently re-map existing saves.
    expect(FRONTIER_SIZES.slice(0, 2)).toEqual([72, 96]);
    expect(FRONTIER_SHAPES.slice(0, 4)).toEqual(["fjord", "delta", "lagoon", "lake"]);
    expect(FRONTIER_SIZES).toEqual([72, 96, 128, 160]);
    expect(FRONTIER_SHAPES).toEqual(["fjord", "delta", "lagoon", "lake", "cape"]);
  });

  it("still draws the exact islands that existing frontier seeds produced", () => {
    const golden: [number, string][] = [
      [1000000001, "a13dc670"],
      [1000424242, "f99bb838"],
      [1010000001, "d101bb57"],
      [1010424242, "6b6b76d9"],
      [1020000001, "b1da65f9"],
      [1020424242, "70f8de36"],
      [1030000001, "b83b2704"],
      [1030424242, "8a9ee56d"],
      [1100000001, "8dc6c1b1"],
      [1100424242, "7ae58845"],
      [1110000001, "4a6492bc"],
      [1110424242, "b291e1e9"],
      [1120000001, "6b35cd02"],
      [1120424242, "23eb5f65"],
      [1130000001, "4b1290ca"],
      [1130424242, "5ec95ffc"],
    ];
    for (const [seed, hash] of golden) expect(fingerprint(generateIsland(seed)), String(seed)).toBe(hash);
  });

  it("rejects seeds and settings outside the frontier pattern", () => {
    for (const seed of [
      0,
      1492,
      VOYAGE_SEEDS.krone,
      999_999_999,
      1_000_000_000, // island number 0
      1_001_000_000, // island number above 999999
      1_050_000_001, // no sixth shape
      1_400_000_001, // no fifth size
      1_999_999_999,
      2_000_000_000,
      -1_100_000_001,
      1_100_000_001.5,
      Number.NaN,
    ]) {
      expect(frontierSettings(seed), String(seed)).toBeNull();
    }
    expect(() => encodeFrontierSeed({ size: 48 as 72, shape: "fjord", number: 1 })).toThrow(RangeError);
    expect(() => encodeFrontierSeed({ size: 192 as 72, shape: "cape", number: 1 })).toThrow(RangeError);
    expect(() => encodeFrontierSeed({ size: 72, shape: "volcano" as FrontierShape, number: 1 })).toThrow(RangeError);
    for (const number of [0, -3, 1_000_000, 2.5, Number.NaN]) {
      expect(() => encodeFrontierSeed({ size: 72, shape: "lake", number })).toThrow(RangeError);
    }
  });

  it("leaves every seed outside the frontier pattern on the classic generator", () => {
    for (const seed of [1492, VOYAGE_SEEDS.bucht, 999_999_999, 1_000_000_000, 1_999_999_999, 2_000_000_000]) {
      const island = generateIsland(seed);
      expect(island.width, String(seed)).toBe(48);
      expect(JSON.stringify(generateIsland(seed))).toBe(JSON.stringify(island));
    }
  });
});

describe("frontier islands", () => {
  it("are deterministic and take their map size from the seed", () => {
    for (const size of FRONTIER_SIZES) {
      for (const shape of FRONTIER_SHAPES) {
        const seed = seedOf(size, shape, 31337);
        const island = generateIsland(seed);
        expect(island.width).toBe(size);
        expect(island.height).toBe(size);
        expect(island.tiles).toHaveLength(size * size);
        // The caller's size argument never overrides a frontier seed.
        expect(JSON.stringify(generateIsland(seed, 48))).toBe(JSON.stringify(island));
        // Tiles keep the classic schema: elevation 0 water, 1 beach, 2 meadow or forest.
        const malformed = island.tiles.filter((t, i) => {
          const elevation = t.terrain.endsWith("water") ? 0 : t.terrain === "sand" ? 1 : 2;
          return (
            t.x !== i % size ||
            t.y !== Math.floor(i / size) ||
            t.elevation !== elevation ||
            !Number.isInteger(t.variant) ||
            t.variant < 0 ||
            t.variant > 3 ||
            t.buildingId !== null
          );
        });
        expect(malformed).toEqual([]);
      }
    }
  });

  it("draws a different coastline for every island number within a style", () => {
    for (const shape of FRONTIER_SHAPES) {
      const masks = [1, 2, 3, 4, 5].map((number) => {
        const island = generateIsland(seedOf(72, shape, number));
        return island.tiles.map((t) => !t.terrain.endsWith("water"));
      });
      for (let a = 0; a < masks.length; a++) {
        for (let b = a + 1; b < masks.length; b++) {
          let either = 0;
          let differ = 0;
          masks[a]!.forEach((land, i) => {
            if (land || masks[b]![i]) either++;
            if (land !== masks[b]![i]) differ++;
          });
          expect(differ / either, `${shape} ${a + 1} vs ${b + 1}`).toBeGreaterThan(0.2);
        }
      }
    }
  });

  for (const size of FRONTIER_SIZES) {
    for (const shape of FRONTIER_SHAPES) {
      it(`gives a ${size}-tile ${shape} island a safe, connected start`, () => {
        for (const number of [1, 2026, 424_242, 999_999]) {
          const seed = seedOf(size, shape, number);
          const label = `${shape} ${size} #${number}`;
          const island = generateIsland(seed);
          const state = createInitialState(seed);
          const kontor = getKontor(state)!;
          expect(state.mapWidth, label).toBe(size);
          expect({ x: kontor.x, y: kontor.y }).toEqual(island.kontorPos);

          // The Kontor sits on the southern coast with open sea along its quay.
          expect(kontor.y, label).toBeGreaterThan(size * 0.75);
          for (let dx = 0; dx < 3; dx++) expect(isWaterTile(getTile(state, kontor.x + dx, kontor.y + 3)), label).toBe(true);
          expect(state.buildings.filter((b) => b.type === "road"), label).toHaveLength(4);
          for (const p of island.starterRoadPositions) expect(isLandTile(getTile(state, p.x, p.y)), label).toBe(true);

          // One large playable region holds the Kontor.
          const regions = landRegions(island, { x: kontor.x + 1, y: kontor.y + 1 });
          expect(regions.atSize, label).toBe(regions.sizes[0]);
          expect(regions.atSize / regions.land, label).toBeGreaterThan(0.88);
          expect(regions.atSize, label).toBeGreaterThan(MIN_MAINLAND[size]);

          // Timber, fish and homes are all within reach of the first Kontor.
          const woodcutters = spotsNearKontor(state, "woodcutter");
          expect(Math.max(...woodcutters.map((s) => woodcutterEfficiency(state, s.x, s.y))), label).toBe(1);
          expect(spotsNearKontor(state, "fishery").length, label).toBeGreaterThan(3);
          expect(spotsNearKontor(state, "house").length, label).toBeGreaterThan(20);

          // The merchant's saved position must already be offshore before the first visit.
          expect(isWaterTile(getTile(state, state.trader.x, state.trader.y)), label).toBe(true);
          // The merchant sails in and out on water and docks south of the quay.
          for (const phase of ["approaching", "departing"] as const) {
            for (let tick = 0; tick <= 48; tick++) {
              const p = merchantPosition(state, phase, tick / 48);
              const tile = getTile(state, Math.round(p.x), Math.round(p.y));
              expect(isWaterTile(tile), `${label} ${phase} ${tick} on ${tile?.terrain}`).toBe(true);
            }
          }
          expect(merchantPosition(state, "approaching", 1).y, label).toBeGreaterThan(kontor.y + 2);
        }
      });
    }
  }

  it("gives each style its own geography", () => {
    const numbers = [3, 77, 1234, 50_505, 777_777, 999_001];
    const signatures = {} as Record<FrontierShape, Signature[]>;
    for (const shape of FRONTIER_SHAPES) {
      signatures[shape] = FRONTIER_SIZES.flatMap((size) => numbers.map((n) => signature(generateIsland(seedOf(size, shape, n)))));
    }
    const { fjord, delta, lagoon, lake, cape } = signatures;
    const avg = (shape: FrontierShape, key: keyof Signature): number => mean(signatures[shape].map((s) => s[key]));
    const others = (shape: FrontierShape): FrontierShape[] => FRONTIER_SHAPES.filter((s) => s !== shape);

    // Fjords: rocky, wooded, deeply cut coasts fringed by skerries.
    for (const s of fjord) {
      expect(s.sand).toBeLessThan(0.06);
      expect(s.islets).toBeGreaterThanOrEqual(4);
      expect(s.forest).toBeGreaterThan(0.3);
    }
    for (const other of others("fjord")) {
      expect(avg("fjord", "ragged")).toBeGreaterThan(avg(other, "ragged"));
      expect(avg("fjord", "islets")).toBeGreaterThan(avg(other, "islets"));
    }
    // Deltas: the most river channels, with sandy banks.
    for (const s of delta) {
      expect(s.channels).toBeGreaterThan(0.03);
      expect(s.sand).toBeGreaterThan(0.1);
    }
    for (const other of others("delta")) expect(avg("delta", "channels")).toBeGreaterThan(avg(other, "channels"));
    // Lagoons: wide shallow water that no other style has, and the broadest beaches.
    for (const s of lagoon) expect(s.openShallows).toBeGreaterThan(0);
    for (const other of others("lagoon")) {
      for (const s of signatures[other]) expect(s.openShallows).toBe(0);
      expect(avg("lagoon", "sand")).toBeGreaterThan(avg(other, "sand"));
    }
    // Lake districts: several separate lakes on every island.
    for (const s of lake) expect(s.basins).toBeGreaterThanOrEqual(2);
    for (const other of others("lake")) expect(avg("lake", "basins")).toBeGreaterThan(avg(other, "basins"));
    // Kapland: broad open meadows on smooth headlands; at most a narrow-mouthed cove, no lake district.
    for (const s of cape) {
      expect(s.openMeadow).toBeGreaterThan(0.35);
      expect(s.basins).toBeLessThanOrEqual(1);
      expect(s.forest).toBeGreaterThan(0.1);
    }
    for (const other of others("cape")) expect(avg("cape", "openMeadow")).toBeGreaterThan(avg(other, "openMeadow"));
    for (const other of ["fjord", "delta", "lake"] as const) expect(avg("cape", "ragged")).toBeLessThan(avg(other, "ragged"));
  });

  it("generates the largest maps quickly and identically on every run", () => {
    for (const shape of FRONTIER_SHAPES) {
      const seed = seedOf(160, shape, 8_080);
      const started = performance.now();
      const island = generateIsland(seed);
      // Generous bound for slow CI; a 160-tile island typically takes ~25 ms.
      expect(performance.now() - started, shape).toBeLessThan(1_000);
      expect(fingerprint(generateIsland(seed)), shape).toBe(fingerprint(island));
    }
  });
});
