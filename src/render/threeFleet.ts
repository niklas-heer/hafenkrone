import * as THREE from "three";
import { buildCarrier3D, type Carrier3D } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import type { GoodType } from "../engine/types.ts";

/** One articulated prototype supplies the world transforms of each cart.
 * Scene draw calls scale with the number of moving parts, not the population. */
export class CarrierFleet {
  readonly group = new THREE.Group();
  private rig: Carrier3D;
  private capacity = 0;
  private parts = new Map<THREE.Mesh, THREE.InstancedMesh>();

  constructor(bank: PaintedMaterialBank) {
    this.rig = buildCarrier3D(bank);
  }

  begin(count: number) {
    if (count > this.capacity) {
      this.capacity = Math.max(8, 2 ** Math.ceil(Math.log2(count)));
      for (const m of this.parts.values()) m.dispose();
      this.parts.clear();
      this.group.clear();
      this.rig.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const batch = new THREE.InstancedMesh(obj.geometry, obj.material, this.capacity);
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.frustumCulled = false;
        batch.receiveShadow = obj.receiveShadow;
        batch.castShadow = obj.castShadow;
        this.parts.set(obj, batch);
        this.group.add(batch);
      });
    }
    for (const batch of this.parts.values()) batch.count = 0;
  }

  add(x: number, y: number, z: number, yaw: number, good: GoodType | null, phase: number) {
    const { rig } = this;
    rig.group.position.set(x, y, z);
    rig.group.rotation.y = yaw;
    rig.setCargo(good);
    rig.animate(phase, true);
    rig.group.updateMatrixWorld(true);
    rig.group.traverseVisible((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const batch = this.parts.get(obj)!;
      batch.setMatrixAt(batch.count++, obj.matrixWorld);
    });
  }

  end() {
    for (const batch of this.parts.values()) {
      batch.visible = batch.count > 0;
      if (batch.visible) batch.instanceMatrix.needsUpdate = true;
    }
  }
}
