import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { LanternPools } from "./threeLanterns.ts";
import { buildBuilding3D } from "./threeModels.ts";
import { disposeObject3D } from "./threeRenderer.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

it("turns the amber pools with the model, drops them by day and releases their shared map", () => {
  const pools = new LanternPools();
  const bank = createPaintedMaterialBank();
  const shared = collectBankMaterials(bank);
  const fountain = buildBuilding3D("fountain", 1, bank, 18);
  const house = buildBuilding3D("house", 1, bank, 19);
  const linden = buildBuilding3D("linden", 1, bank, 20);
  fountain.group.position.set(6, 0.5, 8);
  fountain.group.rotation.y = Math.PI / 2;
  for (const night of [1, 0, 0.5]) {
    pools.begin(night);
    for (const model of [fountain, house, linden]) pools.illuminate(model);
    pools.finish();
    expect(pools.count).toBe(night ? 4 : 0);
    expect(pools.visible).toBe(night > 0);
    if (!night) continue;
    const transform = new THREE.Matrix4();
    pools.getMatrixAt(0, transform);
    const pos = new THREE.Vector3().setFromMatrixPosition(transform);
    expect(pos.x).toBeCloseTo(6.77);
    expect(pos.z).toBeCloseTo(8.44);
  }
  const release = vi.spyOn(pools.material.map!, "dispose");
  disposeObject3D(pools, shared);
  expect(release).toHaveBeenCalledOnce();
  for (const model of [fountain, house, linden]) disposeObject3D(model.group, shared);
  disposePaintedMaterialBank(bank);
});
