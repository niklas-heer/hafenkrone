import { Box3, Group, Mesh } from "three";
import { addBoardwalk } from "./threeBoardwalk.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";
import { expect, it } from "vitest";
import { createInitialState } from "../engine/simulation.ts";
import { merchantPosition } from "../engine/merchantRoute.ts";
import { createNeighborhood, THREADS } from "../engine/neighborhood.ts";
import { ISLANDS } from "../engine/voyages.ts";
import { FRONTIER_SHAPES, encodeFrontierSeed } from "../engine/frontiers.ts";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { councilQuay } from "./councilQuay.ts";

it("keeps all three landmarks in the water and outside the trader route", () => {
  const seeds = [
    ...ISLANDS.map((i) => i.seed),
    ...FRONTIER_SHAPES.map((shape) => encodeFrontierSeed({ size: 160, shape, number: 43 })),
  ];
  for (const seed of seeds) {
    const s = createInitialState(seed);
    const sites = THREADS.map((t) => councilQuay(s, t));
    for (const site of sites) {
      for (let x = Math.round(site.x - 1.85); x <= Math.round(site.x + 1.85); x++)
        for (let y = Math.round(site.y - 1.85); y <= Math.round(site.y + 1.85); y++)
          expect(isLandTile(getTile(s, x, y))).toBe(false);
    }
    for (const phase of ["approaching", "departing"] as const) {
      let nearest = Infinity;
      for (let n = 0; n <= 48; n++) {
        const p = merchantPosition(s, phase, n / 48);
        for (const site of sites) nearest = Math.min(nearest, Math.hypot(site.x - p.x, site.y - p.y));
      }
      expect(nearest).toBeGreaterThan(3);
    }
  }
});

it("lands a pier on the beach and joins offshore platforms clear of the trader", () => {
  const bank = createPaintedMaterialBank();
  for (const seed of [1492, 1340000042]) {
    const s = createInitialState(seed);
    s.neighborhood = createNeighborhood();
    s.neighborhood.picks.garden.push({ option: 0, tick: 0 });
    const { x, y } = councilQuay(s, "craft");
    const walk = new Group();
    addBoardwalk(walk, bank, s, "craft", 2, x, y, () => 0.46);
    const bounds = new Box3().setFromObject(walk);
    if (seed === 1492) {
      expect(bounds.min.z).toBeGreaterThan(1);
      expect(bounds.min.x).toBeLessThanOrEqual(-4.5);
    } else {
      const tile = getTile(s, Math.round(x), Math.round(y + bounds.min.z));
      expect(isLandTile(tile)).toBe(true);
    }
    expect(walk.children.length).toBeLessThanOrEqual(7);
    walk.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
  disposePaintedMaterialBank(bank);
});
