import { describe, expect, it } from "vitest";
import { buildingCenter, getTile, isLandTile } from "../engine/pathfinding.ts";
import { createInitialState, getKontor } from "../engine/simulation.ts";
import type { GameState, TerrainType } from "../engine/types.ts";
import { fisheryWaterLayout, KONTOR_BEACON_CANDIDATES, QUAY_BEACON, kontorBeaconOffset } from "./coastLayout.ts";

/** Small all-grass map with a single water strip on one side of a 2x2 fishery at (4, 4). */
function stateWithWaterStrip(side: "south" | "east" | "west" | "north"): GameState {
  const state = createInitialState(7);
  for (const tile of state.tiles) {
    tile.terrain = "grass";
    tile.buildingId = null;
  }
  const setWater = (x: number, y: number, terrain: TerrainType = "shallow_water"): void => {
    const tile = getTile(state, x, y);
    if (tile) tile.terrain = terrain;
  };
  for (let i = 0; i < state.mapWidth; i++) {
    if (side === "south") setWater(i, 6);
    if (side === "north") setWater(i, 3);
    if (side === "east") setWater(6, i);
    if (side === "west") setWater(3, i);
  }
  return state;
}

/** World position of the moored boat for a fishery anchored at (4, 4). */
function boatWorld(state: GameState): { x: number; y: number } {
  const layout = fisheryWaterLayout(state, 4, 4);
  // Local frame: water side along +Z at 1.5 tiles out, boat at local X = boatAlong
  const lx = layout.boatAlong;
  const lz = 1.5;
  return {
    x: 4.5 + lx * Math.cos(layout.yaw) + lz * Math.sin(layout.yaw),
    y: 4.5 - lx * Math.sin(layout.yaw) + lz * Math.cos(layout.yaw),
  };
}

describe("fisheryWaterLayout", () => {
  for (const side of ["south", "east", "west", "north"] as const) {
    it(`moors the boat on the adjacent water tile when the sea lies ${side}`, () => {
      const state = stateWithWaterStrip(side);
      const layout = fisheryWaterLayout(state, 4, 4);
      expect(layout.hasWater).toBe(true);
      const boat = boatWorld(state);
      const tile = getTile(state, Math.round(boat.x), Math.round(boat.y));
      expect(tile?.terrain).toBe("shallow_water");
      // The boat tile touches the footprint edge rather than a corner
      expect(Math.abs(boat.x - 4.5) + Math.abs(boat.y - 4.5)).toBeCloseTo(2, 5);
    });
  }

  it("moors at the water tile of a side that is only half open", () => {
    const state = stateWithWaterStrip("north");
    for (const tile of state.tiles) if (tile.terrain !== "grass") tile.terrain = "grass";
    getTile(state, 5, 6)!.terrain = "shallow_water";
    const boat = boatWorld(state);
    expect(Math.round(boat.x)).toBe(5);
    expect(Math.round(boat.y)).toBe(6);
  });

  it("hides the boat when no water touches the footprint", () => {
    const state = stateWithWaterStrip("south");
    for (const tile of state.tiles) tile.terrain = "grass";
    expect(fisheryWaterLayout(state, 4, 4).hasWater).toBe(false);
  });
});

describe("kontorBeaconOffset", () => {
  it("keeps every candidate in the merchant keep-out zone and clear of the docked trader", () => {
    for (const c of KONTOR_BEACON_CANDIDATES) {
      expect(c.x).toBeGreaterThanOrEqual(1.5);
      expect(c.x).toBeLessThanOrEqual(5.5);
      expect(c.z).toBeGreaterThanOrEqual(-0.5);
      expect(c.z).toBeLessThanOrEqual(4.2);
      // Docked hull spans x -2.8..-0.2, z 3.0..4.2 around (kc.x - 1.5, kc.y + 3.6)
      const gapX = Math.max(0, c.x - -0.2);
      const gapZ = Math.max(0, 3.0 - c.z);
      expect(Math.hypot(gapX, gapZ)).toBeGreaterThan(1.6);
    }
  });

  it("stays on water or the quay even after the whole coast is developed", () => {
    let quayLights = 0;
    for (let seed = 0; seed < 256; seed++) {
      const state = createInitialState(seed);
      const kontor = getKontor(state)!;
      const kc = buildingCenter(kontor);
      const offset = kontorBeaconOffset(state, kc, kontor.id);
      if (offset === QUAY_BEACON) quayLights++;
      const tile = getTile(state, Math.round(kc.x + offset.x), Math.round(kc.y + offset.z));
      expect(tile?.buildingId === kontor.id || !isLandTile(tile)).toBe(true);
      for (const t of state.tiles) {
        if (isLandTile(t) && t.buildingId === null) t.buildingId = 999;
      }
      expect(kontorBeaconOffset(state, kc, kontor.id)).toEqual(offset);
    }
    expect(quayLights).toBeGreaterThan(0);
    expect(quayLights).toBeLessThan(128);
  });

  it("moves off the preferred spot when a land building occupies it", () => {
    const state = createInitialState(1492);
    const kontor = getKontor(state)!;
    const kc = buildingCenter(kontor);
    const first = KONTOR_BEACON_CANDIDATES[0]!;
    const tile = getTile(state, Math.round(kc.x + first.x), Math.round(kc.y + first.z))!;
    tile.terrain = "sand";
    tile.buildingId = 999;
    const offset = kontorBeaconOffset(state, kc, kontor.id);
    expect(offset).not.toEqual(first);
  });
});
