import { Group } from "#island-scene";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { chapter, THREADS, type Thread } from "../engine/neighborhood.ts";
import type { GameState } from "../engine/types.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { createLocalRng } from "./threeIndustryGeo.ts";
import { boat, DRIFTWOOD, paint, settle, Yard } from "./threeLandmarkKit.ts";
import { councilQuay } from "./councilQuay.ts";

// The near piers reach the actual beach. Where a classic island puts the
// trade lane in between, connect the outer decks on their seaward side
// and moor a tender instead of laying a bridge across the trader's route.
export function addBoardwalk(
  parent: Group,
  m: PaintedMaterialBank,
  s: GameState,
  thread: Thread,
  level: number,
  x: number,
  y: number,
  ground: (x: number, z: number) => number,
) {
  const y0 = new Yard(m, 61), random = createLocalRng(17);
  const k = s.buildings.find((o) => o.type === "kontor")!;
  const outer = y > k.y + 8;
  const direction = outer ? 1 : -1;
  const offset = thread === "sail" ? -0.7 : 0;
  const depth = (
    thread === "garden"
      ? [1.18, 1.4, 1.54]
      : thread === "craft"
        ? [1.12, 1.32, 1.46]
        : outer
          ? [1.06, 1.32, 1.48]
          : [1.24, 1.4, 1.52]
  )[Math.min(2, level - 1)]!;
  const wx = x + offset;
  let length = 2.55,
    height = 0.28;
  let reachedShore = false;
  if (!outer) {
    for (let z = Math.floor(y - 2); z >= Math.max(0, y - 24); z--) {
      const tile = getTile(s, Math.round(wx), z);
      if (!isLandTile(tile)) continue;
      reachedShore = true;
      length = y - z - (tile?.buildingId != null ? 0.52 : 0);
      height = Math.max(0.29, ground(wx, y - length) + 0.04);
      break;
    }
  }
  // A jetty of single boards on driven piles, with a handrail and a lantern on every fourth post.
  const planks = (cx: number, cz: number, endX: number, endZ: number, rise: number) => {
    const distance = Math.hypot(endX - cx, endZ - cz), width = 0.72, top = 0.275;
    y0.at([cx, top, cz], Math.atan2(endX - cx, endZ - cz), () => {
      const at = (f: number): number => rise * f, tilt = -Math.atan2(rise, distance);
      const count = Math.ceil(distance / 0.128), step = distance / count;
      for (let i = 0; i < count; i++) {
        const f = (i + 0.5) / count, light = 0.86 + 0.24 * random();
        y0.block(width + 0.03 * random(), 0.034, step - 0.007, m.woodPlank, [0.012 * (random() - 0.5), at(f) - 0.017 + 0.004 * random(), distance * f], { rot: [tilt, 0.012 * (random() - 0.5), 0], tint: [light, light, light], bevel: 0.007 });
      }
      for (const side of [-1, 1]) {
        const px = side * 0.33, rail = 0.235;
        y0.beam([side * 0.29, -0.075, 0], [side * 0.29, at(1) - 0.075, distance], 0.05, 0.075, m.woodDark, DRIFTWOOD);
        const n = Math.max(1, Math.ceil(distance / 1.35));
        for (let i = 0; i <= n; i++) {
          const f = i / n, z = distance * f, lit = i % 4 === 0;
          y0.pile(px, z, at(f) + rail + (lit ? 0.06 : 0.03), 0.046, -top - 0.34);
          y0.ring(0.049, 0.011, m.ropeHemp, [px, at(f) + 0.1, z], [Math.PI / 2, 0, 0], undefined, 10, 5);
          if (lit) y0.lamp([px, at(f) + rail + 0.068, z], 0.86);
          if (!i) continue;
          const g = (i - 1) / n;
          y0.beam([px, at(g) + rail, distance * g], [px, at(f) + rail, z], 0.05, 0.034, m.woodDark, DRIFTWOOD);
          y0.rope([px, at(g) + 0.1, distance * g], [px, at(f) + 0.1, z], 0.045, 0.0095, 7);
        }
      }
      for (let i = 1; i < distance / 1.35; i++) y0.block(0.68, 0.06, 0.06, m.woodDark, [0, at((i * 1.35) / distance) - 0.13, i * 1.35], { tint: DRIFTWOOD });
    });
  };
  planks(offset, direction * (depth - 0.015), offset, direction * length, height - 0.28);
  if (!reachedShore) {
    const previous = THREADS[THREADS.indexOf(thread) - 1];
    const connected = outer && previous && chapter(s, previous) && councilQuay(s, previous).y === y;
    if (connected) planks(-4.5, length, offset, length, 0);
    else {
      // A tender waits where no bridge can cross the trade lane.
      y0.at([offset, 0.03, direction * (length + 0.42)], 0.08, () => {
        const hull = boat(y0, { length: 1.2, beam: 0.46, depth: 0.25, paint: paint(0xa83a2c), band: paint(0xf2e6cc), transom: true });
        for (const x of [-0.34, 0.02, 0.32]) y0.block(0.09, 0.018, 0.36, m.woodPlank, [x, hull.deck + 0.075, 0]);
        for (const side of [-1, 1]) y0.block(0.8, 0.012, 0.02, m.woodPlank, [-0.02, hull.deck + 0.1, side * 0.08]);
      });
    }
  }
  const walk = new Group();
  walk.name = "council-walk";
  y0.build(walk, "council-walk-static");
  settle(walk);
  parent.add(walk);
}
