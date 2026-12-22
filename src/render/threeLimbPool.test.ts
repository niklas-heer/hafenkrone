import * as THREE from "three";
import { expect, it } from "vitest";
import { VillagerBatch } from "./threeBatch.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";
import { applyWalkPose, createVillager3D, type VillagerRig } from "./threeWorkers.ts";

const mats = createPaintedMaterialBank();

function workers(n: number) {
  const batch = new VillagerBatch(false);
  const rigs: VillagerRig[] = [];
  for (let id = 0; id < n; id++) {
    const rig = createVillager3D(mats, 0x335577, undefined, { seed: id });
    const root = new THREE.Group();
    root.add(rig.group);
    root.position.set(id * 2, 0, id);
    root.rotation.y = id;
    expect(batch.registerBuilding(id, root)).toBe(true);
    rigs.push(rig);
  }
  const frame = (phase: number, visible: (id: number) => boolean) => {
    batch.rebuildIfDirty();
    rigs.forEach((rig, id) => {
      applyWalkPose(rig, phase + id);
      rig.group.parent!.updateMatrixWorld(true);
      batch.syncBuilding(id, visible(id));
    });
    batch.finish();
    batch.group.updateMatrixWorld(true);
  };
  return { batch, rigs, frame, pool: () => batch.group.children[0] as THREE.SkinnedMesh };
}

function limbsOf(rig: VillagerRig): THREE.Mesh[] {
  const limbs: THREE.Mesh[] = [];
  rig.group.traverse((o) => {
    if (o instanceof THREE.Mesh) limbs.push(o);
  });
  return limbs;
}

/** Posed, coloured corners in draw order, computed as the vertex shader does. */
function drawnCorners(mesh: THREE.SkinnedMesh): number[][] {
  const { position, color, skinIndex, skinWeight } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
  const matrices = mesh.skeleton.boneTexture!.image.data as Float32Array;
  const index = mesh.geometry.getIndex()!;
  const p = new THREE.Vector3(), m = new THREE.Matrix4();
  return Array.from({ length: mesh.geometry.drawRange.count }, (_, i) => {
    const v = index.getX(i);
    expect([skinWeight!.getX(v), skinWeight!.getY(v), skinWeight!.getZ(v), skinWeight!.getW(v)]).toEqual([1, 0, 0, 0]);
    p.fromBufferAttribute(position!, v).applyMatrix4(m.fromArray(matrices, skinIndex!.getX(v) * 16));
    return [p.x, p.y, p.z, color!.getX(v), color!.getY(v), color!.getZ(v)];
  });
}

function separateCorners(rigs: readonly VillagerRig[]): number[][] {
  const p = new THREE.Vector3();
  return rigs.flatMap(limbsOf).flatMap((limb) => {
    const { position, color } = limb.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const index = limb.geometry.getIndex()!;
    return Array.from({ length: index.count }, (_, i) => {
      const v = index.getX(i);
      p.fromBufferAttribute(position!, v).applyMatrix4(limb.matrixWorld);
      return [p.x, p.y, p.z, color!.getX(v), color!.getY(v), color!.getZ(v)];
    });
  });
}

/** The pool draws whole workers in any order. Puts the expected workers in the order that was drawn. */
function inDrawnOrder(drawn: number[][], rigs: readonly VillagerRig[]): number[][] {
  const waiting = rigs.map((rig) => separateCorners([rig]));
  const out: number[][] = [];
  while (waiting.length) {
    const next = waiting.findIndex((corners) => corners.slice(0, 9).every((c, i) =>
      c.every((x, k) => Math.abs(x - (drawn[out.length + i]?.[k] ?? Infinity)) < 1e-4)));
    expect(next).toBeGreaterThanOrEqual(0);
    out.push(...waiting.splice(next, 1)[0]!);
  }
  return out;
}

function largestGap(a: number[][], b: number[][]): number {
  expect(a).toHaveLength(b.length);
  return a.reduce((worst, corner, i) => Math.max(worst, ...corner.map((x, k) => Math.abs(x - b[i]![k]!))), 0);
}

it("draws articulated workers as one ordinary mesh without multi-draw", () => {
  const { batch, rigs, frame, pool } = workers(3);
  for (const phase of [0, 0.7, 1.9]) {
    frame(phase, () => true);
    expect(batch.group.children).toHaveLength(1);
    expect(pool()).not.toBeInstanceOf(THREE.BatchedMesh);
    expect(pool().castShadow && pool().receiveShadow && pool().visible).toBe(true);
    expect(largestGap(drawnCorners(pool()), separateCorners(rigs))).toBeLessThan(1e-5);
  }
  batch.dispose();
});

it("draws only shown buildings through hiding, returning and demolition", () => {
  const { batch, rigs, frame, pool } = workers(4);
  for (const shown of [[0, 1, 2, 3], [0, 2, 3], [3], [], [1, 3], [0, 1, 3]]) {
    frame(shown.length, (id) => shown.includes(id));
    expect(pool().visible).toBe(shown.length > 0);
    const drawn = drawnCorners(pool());
    expect(largestGap(drawn, inDrawnOrder(drawn, shown.map((id) => rigs[id]!)))).toBeLessThan(1e-4);
  }
  batch.unregisterBuilding(1);
  frame(2, () => true);
  expect(largestGap(drawnCorners(pool()), separateCorners([0, 2, 3].map((id) => rigs[id]!)))).toBeLessThan(1e-5);
  batch.clear();
  expect(batch.group.children).toHaveLength(0);
  batch.dispose();
});

it("uploads every shown limb, few hidden ones, and never a range across texture rows", () => {
  const n = 90; // Enough limbs for three texture rows.
  const { batch, rigs, frame, pool } = workers(n);
  const perWorker = limbsOf(rigs[0]!).length;
  frame(0, () => true);
  const texture = pool().skeleton.boneTexture!;
  const index = pool().geometry.getIndex()!;
  const rowFloats = texture.image.width! * 4;
  // Three clears ranges after it uploads them.
  texture.clearUpdateRanges();
  index.clearUpdateRanges();
  const version = index.version;
  const previousUpload = texture.version;

  frame(1, () => true);
  expect(texture.version).toBe(previousUpload + 1);
  expect(index.version).toBe(version); // Walking alone leaves the index buffer untouched.
  expect(texture.updateRanges.length).toBeLessThanOrEqual(texture.image.height!);
  expect(texture.updateRanges.reduce((sum, r) => sum + r.count, 0)).toBe(n * perWorker * 16);

  const shown = [3, 4, 5, 50, 51, 52];
  frame(2, (id) => shown.includes(id));
  const ranges = texture.updateRanges;
  for (const r of ranges) {
    expect(Math.floor(r.start / rowFloats)).toBe(Math.floor((r.start + r.count - 1) / rowFloats));
  }
  for (const id of shown) {
    for (let limb = id * perWorker; limb < (id + 1) * perWorker; limb++) {
      expect(ranges.some((r) => r.start <= limb * 16 && r.start + r.count >= (limb + 1) * 16)).toBe(true);
    }
  }
  expect(ranges.reduce((sum, r) => sum + r.count, 0)).toBeLessThan(n * perWorker * 16 * 0.2);
  expect(index.updateRanges).toHaveLength(1);
  expect(index.updateRanges[0]!.start + index.updateRanges[0]!.count).toBe(pool().geometry.drawRange.count);
  batch.dispose();
  disposePaintedMaterialBank(mats);
});
