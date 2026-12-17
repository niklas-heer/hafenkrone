import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { Flock } from "./threeFlock.ts";
import { batchArchitecture, VillagerBatch } from "./threeBatch.ts";
import { buildBuilding3D } from "./threeModels.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";
import { disposeObject3D } from "./threeRenderer.ts";

it("keeps the woodcutter's hand tools visible when batching the worker", () => {
  const mats = createPaintedMaterialBank();
  const farm = buildBuilding3D("woodcutter", 1, mats, 1);
  batchArchitecture(farm);
  const batch = new VillagerBatch(true);
  expect(batch.registerBuilding(1, farm.group)).toBe(true);
  let tools = 0;
  farm.group.traverseVisible(root => {
    if (!root.userData.isVillager) return;
    root.traverseVisible(o => {
      if (o instanceof THREE.Mesh && o.layers.isEnabled(0)) tools++;
    });
  });
  expect(tools).toBeGreaterThanOrEqual(2);
  batch.dispose();
  disposeObject3D(farm.group, collectBankMaterials(mats));
  disposePaintedMaterialBank(mats);
});

it("keeps all four grazing sheep in pose through culling, pool growth and demolition", () => {
  const mats = createPaintedMaterialBank();
  const flock = new Flock();
  const farm = buildBuilding3D("sheep_farm", 1, mats, 1);
  batchArchitecture(farm);
  const legs: THREE.Mesh[] = [];
  farm.group.traverse(o => {
    if (o instanceof THREE.Mesh && o.name === "sheep-leg") legs.push(o);
  });
  expect(legs).toHaveLength(16);
  const first = new THREE.Matrix4();
  const actual = new THREE.Matrix4();
  for (const n of [1, 10, 0, 1]) {
    flock.begin();
    for (let i = 0; i < n; i++) {
      farm.group.position.x = 3 * i;
      farm.animate(15 + i);
      farm.group.updateMatrixWorld(true);
      if (!i) first.copy(legs[0]!.matrixWorld);
      flock.submit(farm.group);
    }
    flock.finish();
    expect(flock.children).toHaveLength(4);
    const pool = flock.getObjectByName("sheep-leg") as THREE.InstancedMesh;
    expect(pool.count).toBe(16 * n);
    expect(pool.visible).toBe(n > 0);
    if (!n) continue;
    pool.getMatrixAt(0, actual);
    expect(actual.elements).toEqual(first.elements.map(Math.fround));
    pool.getMatrixAt(pool.count - 1, actual);
    expect(actual.elements).toEqual(legs.at(-1)!.matrixWorld.elements.map(Math.fround));
    expect(legs.every(l => l.layers.isEnabled(1) && !l.layers.isEnabled(0))).toBe(true);
    expect(pool.geometry).not.toBe(legs[0]!.geometry);
  }
  const pool = flock.children[0] as THREE.InstancedMesh;
  const released = vi.fn();
  pool.geometry.addEventListener("dispose", released);
  disposeObject3D(farm.group, collectBankMaterials(mats));
  expect(released).not.toHaveBeenCalled();
  flock.dispose();
  expect(released).toHaveBeenCalledOnce();
  disposePaintedMaterialBank(mats);
});

it("keeps all four grazing sheep separated across a full animation cycle", () => {
  const mats = createPaintedMaterialBank();
  const farm = buildBuilding3D("sheep_farm", 1, mats, 7);
  const sheepRoots = farm.group.children.filter(c => c.userData.animated && c.children.length > 0);
  expect(sheepRoots).toHaveLength(4);
  let minPairDist = Infinity;
  for (let step = 0; step <= 400; step++) {
    farm.animate(step * 0.1);
    for (let i = 0; i < sheepRoots.length; i++) {
      for (let j = i + 1; j < sheepRoots.length; j++) {
        const a = sheepRoots[i]!.position;
        const b = sheepRoots[j]!.position;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < minPairDist) minPairDist = d;
      }
    }
  }
  // Fleece body + grazing head/tail combined clearance requires >= 0.36
  expect(minPairDist).toBeGreaterThanOrEqual(0.36);
  disposeObject3D(farm.group, collectBankMaterials(mats));
  disposePaintedMaterialBank(mats);
});
