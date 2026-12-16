import { uploadActive } from "./instanceUpdates.ts";
import * as THREE from "#island-scene";

/** Sheep share four shapes. The original skeletons still drive grazing,
 * footsteps and picking, with one instance per moving part. */
export class Flock extends THREE.Group {
  private pools = new Map<string, THREE.InstancedMesh>();
  private farms = new WeakMap<THREE.Group, THREE.Mesh[]>();

  begin() {
    for (const pool of this.pools.values()) pool.count = 0;
  }

  submit(farm: THREE.Group) {
    let parts = this.farms.get(farm);
    if (!parts) {
      const meshes: THREE.Mesh[] = [];
      farm.traverse((part) => {
        if (part instanceof THREE.Mesh && part.name.startsWith("sheep-")) {
          meshes.push(part);
          part.layers.set(1);
        }
      });
      parts = meshes;
      this.farms.set(farm, parts);
    }
    for (const part of parts) {
      let pool = this.pools.get(part.name);
      if (!pool || pool.count === pool.instanceMatrix.count) {
        const previous = pool;
        // A farm can be demolished while other farms still share the pool.
        pool = new THREE.InstancedMesh(
          previous?.geometry ?? part.geometry.clone(),
          previous?.material ?? (part.material as THREE.Material).clone(),
          previous ? previous.count * 2 : 128,
        );
        pool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        pool.name = part.name;
        pool.castShadow = part.castShadow;
        pool.receiveShadow = part.receiveShadow;
        pool.frustumCulled = false;
        pool.count = previous?.count ?? 0;
        if (previous) {
          pool.instanceMatrix.array.set(previous.instanceMatrix.array);
          this.remove(previous);
          previous.dispose();
        }
        this.add(pool);
        this.pools.set(part.name, pool);
      }
      pool.setMatrixAt(pool.count++, part.matrixWorld);
    }
  }

  finish() {
    for (const pool of this.pools.values()) {
      pool.visible = pool.count > 0;
      if (pool.visible) uploadActive(pool.instanceMatrix, pool.count);
    }
  }

  dispose() {
    for (const pool of this.pools.values()) {
      pool.dispose();
      pool.geometry.dispose();
      (pool.material as THREE.Material).dispose();
    }
    this.clear();
    this.pools.clear();
  }
}
