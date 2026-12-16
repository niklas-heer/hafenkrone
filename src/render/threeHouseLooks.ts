import * as THREE from "#island-scene";
import type { CitizenTier } from "../engine/types.ts";
import { createFramedWindow, makeMesh } from "./threeModelParts.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

// Paint multiplies the pale plaster and the cream woodwork. Each tier keeps its
// own roof material, so height and roof still tell the tiers apart.
const WALLS: Record<CitizenTier, readonly number[]> = {
  1: [0xffffff, 0xf3dfb4, 0xe6d5c0, 0xdde3cc, 0xf2cfae],
  2: [0xffffff, 0xf7d488, 0xeeb495, 0xc6dabb, 0xbfd5e2],
  3: [0xfff6e4, 0xf5c766, 0xe59a82, 0xa9cdb9, 0xa6c4dc],
};
const ROOFS: Record<CitizenTier, readonly number[]> = {
  1: [0xffffff, 0xdcd6c2, 0xeccb9c],
  2: [0xffffff, 0xf2c8a4, 0xdfb7ae],
  3: [0xffffff, 0xdcaeb4, 0xf8d0b8],
};
const PAINTS = [0x2f6b58, 0x2f5f88, 0x9d3b30, 0x8a5a34, 0x5f8a7c, 0xd09a3c] as const;

export interface HouseLook {
  /** One of four silhouettes within the tier. Consecutive building IDs always differ. */
  form: 0 | 1 | 2 | 3;
  /** Swap chimney, dormer, shed and oriel sides. The door and garden stay put. */
  mirrored: boolean;
  wall: number;
  roof: number;
  shutter: number;
  door: number;
  bloom: "pennantRed" | "pennantOchre" | "woolWhite";
  yard: 0 | 1 | 2;
}

function pick(seed: number, salt: number, count: number): number {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) % count;
}

/** The building ID alone decides the look, so it survives moves, upgrades and reloads. */
export function houseLook(tier: CitizenTier, seedId: number): HouseLook {
  const seed = Math.abs(Math.trunc(seedId));
  const shutter = pick(seed, 3, PAINTS.length);
  return {
    form: ((seed + Math.floor(seed / 4)) % 4) as HouseLook["form"],
    mirrored: pick(seed, 1, 2) === 1,
    wall: WALLS[tier][(seed * 2 + Math.floor(seed / 5)) % 5]!,
    roof: ROOFS[tier][pick(seed, 2, 3)]!,
    shutter: PAINTS[shutter]!,
    door: PAINTS[(shutter + 1 + pick(seed, 4, PAINTS.length - 1)) % PAINTS.length]!,
    bloom: (["pennantRed", "pennantOchre", "woolWhite"] as const)[pick(seed, 5, 3)]!,
    yard: pick(seed, 6, 3) as HouseLook["yard"],
  };
}

/** Record a paint colour for the town batch. Every colour shares one draw call per material. */
export function tint(root: THREE.Object3D, material: THREE.Material, hex: number): void {
  if (hex === 0xffffff) return;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material === material) obj.userData.tint = hex;
  });
}

/** Reflect a symmetric kit of parts across x=0 without negative scales. */
export function mirrorPlan(root: THREE.Object3D): void {
  for (const child of root.children) {
    child.position.x *= -1;
    child.rotation.y *= -1;
    child.rotation.z *= -1;
    mirrorPlan(child);
  }
}

/** Half of a gable outline from the eave to the peak, as [x, y] fractions. */
const GABLES = {
  stepped: [[1, 0], [1, 0.24], [0.78, 0.24], [0.78, 0.48], [0.53, 0.48], [0.53, 0.74], [0.26, 0.74], [0.26, 1]],
  curved: [[1, 0], [1, 0.2], [0.88, 0.26], [0.76, 0.38], [0.7, 0.54], [0.66, 0.62], [0.52, 0.62], [0.46, 0.74], [0.34, 0.88], [0.18, 0.97], [0, 1]],
} as const;

/** A Hanseatic show gable facing +Z, with stone coping and lit loft windows. */
export function createShowGable(
  style: keyof typeof GABLES,
  halfWidth: number,
  height: number,
  mats: PaintedMaterialBank,
): THREE.Group {
  const g = new THREE.Group();
  const side = GABLES[style].map(([x, y]) => [x * halfWidth, y * height] as const);
  const outline = [...side, ...side.map(([x, y]) => [-x, y] as const).reverse()];
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  g.add(makeMesh(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }), mats.plasterPlain));

  // One coping slab per edge. Vertical risers stay bare so the steps read crisply.
  for (let i = 0; i + 1 < outline.length; i++) {
    const [ax, ay] = outline[i]!;
    const [bx, by] = outline[i + 1]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (length < 0.01 || Math.abs(bx - ax) < 0.005) continue;
    const slab = makeMesh(new THREE.BoxGeometry(length + 0.05, 0.05, 0.2), mats.stoneDark, true, false);
    slab.position.set((ax + bx) / 2, (ay + by) / 2 + 0.015, 0.06);
    slab.rotation.z = Math.atan2(ay - by, ax - bx);
    g.add(slab);
  }

  const w = Math.min(0.22, halfWidth * 0.36);
  const low = height * 0.25;
  const spots = halfWidth > 0.6 ? [[-0.34, low], [0.34, low], [0, height * 0.6]] : [[0, height * 0.42]];
  for (const [x, y] of spots) {
    const win = createFramedWindow(w, w * 1.25, mats.woodDark, mats.windowGlow);
    win.position.set(x!, y!, 0.125);
    g.add(win);
  }
  return g;
}
