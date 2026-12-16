import type { Group } from "#island-scene";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { chapter, THREADS, type Thread } from "../engine/neighborhood.ts";
import type { GameState } from "../engine/types.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import { bakeGroupIntoBuilder } from "./threeCouncilGeo.ts";
import { createCurvedBoatHull } from "./threeModelParts.ts";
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
  const b = new StaticMeshBuilder();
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
  const planks = (cx: number, cz: number, endX: number, endZ: number, rise: number) => {
    const distance = Math.hypot(endX - cx, endZ - cz);
    const count = Math.ceil(distance / 0.18);
    const yaw = Math.atan2(endX - cx, endZ - cz);
    const slope = -Math.sign(endZ - cz) * Math.atan2(rise, distance);
    const width = 0.72;
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      b.addBox(width, 0.096, distance / count - 0.006, i % 7 === 1 ? m.timberLog : m.woodPlank, {
        pos: [cx + (endX - cx) * f, 0.227 + rise * f, cz + (endZ - cz) * f],
        rot: [slope, yaw, 0],
      });
    }
    for (const side of [-1, 1]) {
      const px = cx + side * 0.315 * Math.cos(yaw),
        pz = cz - side * 0.315 * Math.sin(yaw);
      const n = Math.max(1, Math.ceil(distance / 1.35));
      for (let i = 0; i <= n; i++) {
        const f = i / n,
          top = 0.52 + rise * f;
        const posX = px + (endX - cx) * f,
          posZ = pz + (endZ - cz) * f;
        b.addCylinder(0.054, 0.065, top + 0.29, 7, m.woodDark, { pos: [posX, (top - 0.29) / 2, posZ] });
        b.addCylinder(0.063, 0.063, 0.039, 7, m.ropeHemp, { pos: [posX, top - 0.05, posZ] });
        if (i % 4 === 0) {
          b.addBox(0.09, 0.15, 0.09, m.windowGlow, { pos: [posX, top + 0.07, posZ] });
          b.addCone(0.103, 0.087, 4, m.copperPatina, { pos: [posX, top + 0.185, posZ] });
        }
      }
      b.addBox(0.042, 0.046, Math.hypot(distance, rise), m.woodDark, {
        pos: [px + (endX - cx) / 2, 0.47 + rise / 2, pz + (endZ - cz) / 2],
        rot: [slope, yaw, 0],
      });
    }
  };
  planks(offset, direction * (depth - 0.015), offset, direction * length, height - 0.28);
  if (!reachedShore) {
    const previous = THREADS[THREADS.indexOf(thread) - 1];
    const connected = outer && previous && chapter(s, previous) && councilQuay(s, previous).y === y;
    if (connected) planks(-4.5, length, offset, length, 0);
    else {
      const boat = createCurvedBoatHull({
        length: 1.55,
        beam: 0.52,
        depth: 0.19,
        style: "pointed",
        hullMat: m.woodDark,
        deckMat: m.woodPlank,
        trimMat: m.pennantRed,
        stripeMat: m.pennantCream,
      });
      bakeGroupIntoBuilder(b, boat, [offset, 0.02, direction * (length + 0.41)]);
    }
  }
  b.buildInto(parent, "council-walk");
}
