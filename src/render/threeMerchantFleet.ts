import * as THREE from "#island-scene";
import { TICK_MS } from "../engine/buildings.ts";
import type { Ship } from "../engine/shipping.ts";
import type { GameState } from "../engine/types.ts";
import { createBillowingSail, createCurvedBoatHull, createSwallowtailFlag } from "./threeModelParts.ts";
import { batchArchitecture } from "./threeBatch.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

// Keep a free lane between the visiting trader and the exhibition. Each berth
// has its own outbound course. The sea continues past the playable land grid.
function coaster(m: PaintedMaterialBank, ship: Ship) {
  const group = new THREE.Group();
  const small = ship.kind === "jolle";
  const color = [m.pennantRed, m.pennantBlue, m.pennantOchre][ship.id % 3]!;
  group.add(
    createCurvedBoatHull({
      length: 2.55,
      beam: 0.91,
      depth: 0.55,
      style: small ? "pointed" : "cog",
      hullMat: m.woodDark,
      deckMat: m.woodPlank,
      trimMat: m.timberLog,
      stripeMat: color,
    }),
  );
  function spar(x: number, y: number, height: number, width: number, yard = false) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.7, width, height, 7), m.timberLog);
    mesh.position.set(x, y, 0);
    if (yard) mesh.rotation.x = Math.PI / 2;
    group.add(mesh);
  }
  function rig(x: number, scale: number) {
    spar(x, scale + 0.22, 2 * scale, 0.038);
    spar(x, 1.8 * scale, 1.48 * scale, 0.029, true);
    const sail = createBillowingSail(1.37 * scale, 1.22 * scale, 0.18 * scale, m.sailCloth);
    sail.position.set(x + 0.035, 1.2 * scale, 0);
    const flag = createSwallowtailFlag(0.7 * scale, 0.22 * scale, color);
    flag.rotation.y = Math.PI;
    flag.position.set(x, 2 * scale + 0.09, 0);
    group.add(sail, flag);
  }
  rig(0.1, 1);
  if (ship.kind === "fleute") rig(-0.74, 0.72);
  for (let i = 0; i < ship.level; i++) {
    const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.125, 0.32, 9), m.woodPlank);
    cask.position.set(0.37 + i * 0.21, 0.395, ((i % 2) - 0.5) * 0.34);
    group.add(cask);
  }
  batchArchitecture({ group, animate() {} });
  group.scale.setScalar(small ? 0.68 : ship.kind === "kogge" ? 0.94 : 1.13);
  group.name = "coaster-" + ship.id;
  return group;
}

export class MerchantFleet {
  readonly group = new THREE.Group();
  private signature = "";
  private edge = 0;
  private x = 0;

  constructor(
    private readonly materials: PaintedMaterialBank,
    private readonly clear: (group: THREE.Group) => void,
  ) {}

  update(state: GameState, t: number, reset: boolean) {
    const ships = state.shipping?.ships;
    if (!ships?.length && !this.group.children.length) return;
    const key = ships?.map((s) => s.id + "-" + s.kind + "-" + s.level).join("/") ?? "";
    if (reset || key !== this.signature) {
      this.clear(this.group);
      this.signature = key;
      if (!ships?.length) return;
      const quay = state.buildings.find((b) => b.type === "kontor")!;
      this.x = quay.x + 1;
      this.edge = quay.y + 11.5;
      for (const s of ships) this.group.add(coaster(this.materials, s));
      // A cove on a classic island may extend past the quay.
      for (const tile of state.tiles) {
        if (Math.abs(tile.x - this.x) < 20 && tile.terrain !== "shallow_water" && tile.terrain !== "deep_water")
          this.edge = Math.max(this.edge, tile.y + 2);
      }
    }
    const subTick = Math.max(0, Math.min(1, (t * 1000) / TICK_MS - state.tick));
    ships?.forEach((ship, i) => {
      const boat = this.group.children[i]!;
      const outbound = ship.status === "outbound";
      const progress = ship.total ? Math.max(0, (ship.ticks - subTick) / ship.total) : 0;
      const distance = ship.status === "docked" ? 0 : (outbound ? 1 - progress : progress) * 105;
      boat.visible = ship.status !== "at_port";
      const lane = i > 1 ? 1 - i : i;
      boat.position.set(
        this.x - 1 + lane * (3.25 + distance * 0.06),
        0.025 + 0.027 * Math.sin(t * 1.7 + i),
        this.edge + distance,
      );
      boat.rotation.set(
        0.036 * Math.sin(t * 1.49 + i),
        (outbound ? -1 : 1) * Math.min(1, distance / 2) * Math.PI * 0.5,
        0.025 * Math.cos(t * 2 + i),
      );
    });
  }
}
