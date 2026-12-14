import { describe, expect, it } from "vitest";
import { merchantPosition } from "./merchantRoute.ts";
import { buildingCenter, getTile, isLandTile, isWaterTile } from "./pathfinding.ts";
import { serializeGameState } from "./save.ts";
import { createInitialState, getKontor } from "./simulation.ts";
import type { GameState, GridPos } from "./types.ts";

const APPROACH_TICKS = 48;
const DEPART_TICKS = 48;

/**
 * Real generated seeds from the 0..255 scan where linear interpolation cuts
 * through land, plus edge-case geometries (dual headlands, southernmost Kontor,
 * tightest cove, and default showcase island).
 */
const PROBLEMATIC_SEEDS = [
  3, // eastern headland blocks departure
  4, // eastern headland blocks departure
  8, // western headland blocks approach near dock
  15, // tightest western cove mouth
  16, // eastern headland near southern edge
  19, // western headland blocks approach
  38, // eastern headland blocks departure
  43, // both western and eastern headlands enclose harbor cove
  56, // western headland blocks approach
  28, // southernmost Kontor (kc.y = 40)
  746, // tightest offshore clearance in 1024-seed scan
  788, // steep western headland + tight dock mouth
  1492, // default starter island
] as const;

function nearestLandDistance(state: GameState, p: GridPos, radius = 4): number {
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  let bestSq = radius * radius;
  for (let dy = -radius; dy <= radius; dy++) {
    const ty = cy + dy;
    if (ty < 0 || ty >= state.mapHeight) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = cx + dx;
      if (tx < 0 || tx >= state.mapWidth) continue;
      if (!isLandTile(getTile(state, tx, ty))) continue;
      const d2 = (p.x - tx) * (p.x - tx) + (p.y - ty) * (p.y - ty);
      if (d2 < bestSq) bestSq = d2;
    }
  }
  return Math.sqrt(bestSq);
}

function distToLighthouseZone(kc: GridPos, p: GridPos): number {
  const minX = kc.x + 1.5;
  const maxX = kc.x + 5.5;
  const minY = kc.y - 0.5;
  const maxY = kc.y + 4.2;
  const dx = p.x < minX ? minX - p.x : p.x > maxX ? p.x - maxX : 0;
  const dy = p.y < minY ? minY - p.y : p.y > maxY ? p.y - maxY : 0;
  return Math.hypot(dx, dy);
}

describe("merchantPosition offshore routing", () => {
  it("preserves exact Kontor dock coordinates, west-to-east travel, and progress clamping", () => {
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const expectedDockX = kc.x - 1.5;
    const expectedDockY = kc.y + 3.6;
    const expectedStartX = Math.max(1, kc.x - 16);
    const expectedEndX = Math.min(state.mapWidth - 2, kc.x + 16);

    const appStart = merchantPosition(state, "approaching", 0);
    const appEnd = merchantPosition(state, "approaching", 1);
    const depStart = merchantPosition(state, "departing", 0);
    const depEnd = merchantPosition(state, "departing", 1);

    expect(appStart.x).toBeCloseTo(expectedStartX, 6);
    expect(appEnd.x).toBeCloseTo(expectedDockX, 6);
    expect(appEnd.y).toBeCloseTo(expectedDockY, 6);

    expect(depStart.x).toBeCloseTo(expectedDockX, 6);
    expect(depStart.y).toBeCloseTo(expectedDockY, 6);
    expect(depEnd.x).toBeCloseTo(expectedEndX, 6);

    // Out-of-range and non-finite progress values clamp safely
    expect(merchantPosition(state, "approaching", -0.5)).toEqual(appStart);
    expect(merchantPosition(state, "approaching", 1.8)).toEqual(appEnd);
    expect(merchantPosition(state, "departing", Number.NaN)).toEqual(depStart);
    expect(merchantPosition(state, "departing", 2)).toEqual(depEnd);
  });

  it("keeps the merchant off land across all problematic generated seeds with hull clearance", () => {
    // Sanity check: confirm linear interpolation fails on seed 3 (east) and seed 15 (west)
    for (const [seed, phase] of [
      [3, "departing"],
      [15, "approaching"],
    ] as const) {
      const s = createInitialState(seed);
      const kc = buildingCenter(getKontor(s)!);
      const dockX = kc.x - 1.5;
      const dockY = kc.y + 3.6;
      const startX = Math.max(1, kc.x - 16);
      const endX = Math.min(s.mapWidth - 2, kc.x + 16);
      const laneY = Math.min(s.mapHeight - 2, kc.y + 7.5);
      let linearHitLand = false;
      for (let tick = 1; tick <= 48; tick++) {
        const t = tick / 48;
        const lx = phase === "approaching" ? startX + (dockX - startX) * t : dockX + (endX - dockX) * t;
        const ly = phase === "approaching" ? laneY + (dockY - laneY) * t : dockY + (laneY - dockY) * t;
        if (isLandTile(getTile(s, Math.round(lx), Math.round(ly)))) {
          linearHitLand = true;
          break;
        }
      }
      expect(linearHitLand, `expected linear path to hit land on seed ${seed} (${phase})`).toBe(true);
    }

    // Routed path stays strictly in water at every tick and clears headlands by >= 2 tiles
    for (const seed of PROBLEMATIC_SEEDS) {
      const state = createInitialState(seed);
      const kc = buildingCenter(getKontor(state)!);
      const dock = { x: kc.x - 1.5, y: kc.y + 3.6 };

      for (const [phase, ticks] of [
        ["approaching", APPROACH_TICKS],
        ["departing", DEPART_TICKS],
      ] as const) {
        for (let tick = 0; tick <= ticks; tick++) {
          const p = merchantPosition(state, phase, tick / ticks);
          const tile = getTile(state, Math.round(p.x), Math.round(p.y));
          expect(
            isWaterTile(tile),
            `seed ${seed} ${phase} tick ${tick}: (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) hit ${tile?.terrain}`,
          ).toBe(true);

          // Outside the immediate dock mouth, keep full hull clearance off land
          if (Math.hypot(p.x - dock.x, p.y - dock.y) >= 2.5) {
            const clearance = nearestLandDistance(state, p);
            expect(
              clearance,
              `seed ${seed} ${phase} tick ${tick}: too close to land (${clearance.toFixed(2)})`,
            ).toBeGreaterThanOrEqual(2.0);
          }
        }
      }
    }
  });

  it("stays off land at every tick across the full 256-seed sweep", () => {
    for (let seed = 0; seed < 256; seed++) {
      const state = createInitialState(seed);
      for (const [phase, ticks] of [
        ["approaching", APPROACH_TICKS],
        ["departing", DEPART_TICKS],
      ] as const) {
        for (let tick = 0; tick <= ticks; tick++) {
          const p = merchantPosition(state, phase, tick / ticks);
          const tile = getTile(state, Math.round(p.x), Math.round(p.y));
          expect(
            isWaterTile(tile),
            `seed ${seed} ${phase} tick ${tick} landed on ${tile?.terrain}`,
          ).toBe(true);
        }
      }
    }
  });

  it("keeps the ship well away from the planned lighthouse east of the Kontor quay", () => {
    for (const seed of [1492, 3, 15, 28, 43, 788]) {
      const state = createInitialState(seed);
      const kc = buildingCenter(getKontor(state)!);

      for (const phase of ["approaching", "departing"] as const) {
        for (let tick = 0; tick <= 48; tick++) {
          const p = merchantPosition(state, phase, tick / 48);
          const dLighthouse = distToLighthouseZone(kc, p);
          expect(
            dLighthouse,
            `seed ${seed} ${phase} tick ${tick}: too close to eastern lighthouse (${dLighthouse.toFixed(2)})`,
          ).toBeGreaterThanOrEqual(1.5);

          // When passing east of the Kontor quay, stay well south in open water
          if (p.x >= kc.x + 1.5 && p.x <= kc.x + 6.0) {
            expect(
              p.y,
              `seed ${seed} ${phase} tick ${tick}: passed too close to east quay`,
            ).toBeGreaterThanOrEqual(kc.y + 5.5);
          }
        }
      }
    }
  });

  it("glides continuously at consistent speed without stalls or teleports", () => {
    for (const seed of [1492, 3, 15, 43]) {
      const state = createInitialState(seed);
      for (const phase of ["approaching", "departing"] as const) {
        let minStep = Infinity;
        let maxStep = 0;
        let prev = merchantPosition(state, phase, 0);
        for (let tick = 1; tick <= 48; tick++) {
          const curr = merchantPosition(state, phase, tick / 48);
          expect(Number.isFinite(curr.x) && Number.isFinite(curr.y)).toBe(true);
          const step = Math.hypot(curr.x - prev.x, curr.y - prev.y);
          if (step < minStep) minStep = step;
          if (step > maxStep) maxStep = step;
          prev = curr;
        }
        expect(minStep).toBeGreaterThan(0.15);
        expect(maxStep).toBeLessThan(1.2);
        // Arc-length parameterization keeps per-tick chord speed nearly constant
        expect(maxStep / minStep).toBeLessThan(1.3);
      }
    }
  });

  it("is pure, deterministic, and handles synthetic coastal reefs and missing kontor", () => {
    const state = createInitialState(43);
    const before = serializeGameState(state);

    const a = merchantPosition(state, "approaching", 0.37);
    const b = merchantPosition(state, "approaching", 0.37);
    const fresh = merchantPosition(createInitialState(43), "approaching", 0.37);

    expect(a).toEqual(b);
    expect(a).toEqual(fresh);
    expect(serializeGameState(state)).toBe(before);

    // Synthetic reefs added in place after an initial query still reroute cleanly (cache invalidation)
    const reefState = createInitialState(1492);
    const kc = buildingCenter(getKontor(reefState)!);
    // Warm route cache before mutating terrain
    merchantPosition(reefState, "approaching", 0.5);
    merchantPosition(reefState, "departing", 0.5);

    for (let y = Math.floor(kc.y) + 2; y <= Math.floor(kc.y) + 5; y++) {
      for (const x of [Math.floor(kc.x) - 6, Math.floor(kc.x) - 5, Math.floor(kc.x) + 4, Math.floor(kc.x) + 5]) {
        const tile = getTile(reefState, x, y);
        if (tile) {
          tile.terrain = "sand";
          tile.elevation = 1;
        }
      }
    }
    for (const phase of ["approaching", "departing"] as const) {
      for (let tick = 0; tick <= 48; tick++) {
        const p = merchantPosition(reefState, phase, tick / 48);
        expect(isWaterTile(getTile(reefState, Math.round(p.x), Math.round(p.y)))).toBe(true);
      }
    }

    // Defensive fallback if no Kontor exists in state
    const noKontor: GameState = {
      ...createInitialState(1492),
      buildings: [],
    };
    expect(merchantPosition(noKontor, "approaching", 0.5)).toEqual({
      x: noKontor.trader.x,
      y: noKontor.trader.y,
    });
  });
});
