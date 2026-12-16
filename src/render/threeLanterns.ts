import { uploadActive } from "./instanceUpdates.ts";
import * as THREE from "#island-scene";
import type { AnimatedModel } from "./threeModels.ts";

// Project a soft amber pool on the paving without adding lights to every shader.
function poolTexture(): THREE.DataTexture {
  const size = 48;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) * 2 / size - 1;
    const z = (Math.floor(i / size) + 0.5) * 2 / size - 1;
    const falloff = Math.max(0, 1 - x * x - z * z);
    pixels.set([255, 255, 255, Math.round(255 * falloff ** 3)], i * 4);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export class LanternPools extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  private transform = new THREE.Matrix4();

  constructor() {
    super(
      new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xffae52,
        map: poolTexture(),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      512,
    );
    this.name = "lantern-pools";
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.frustumCulled = false;
    this.visible = false;
    this.count = 0;
  }

  begin(night: number): void {
    this.count = 0;
    this.material.opacity = night * 0.36;
    this.visible = night > 0.03;
  }

  at(x: number, y: number, z: number): void {
    if (!this.visible || this.count >= this.instanceMatrix.count) return;
    this.setMatrixAt(this.count++, this.transform.makeTranslation(x, y, z));
  }

  illuminate({ lanterns, group }: AnimatedModel): void {
    if (!this.visible || !lanterns || this.count + lanterns.length > this.instanceMatrix.count) return;
    group.updateMatrix();
    for (const point of lanterns) {
      this.transform.makeTranslation(point.x, point.y, point.z).premultiply(group.matrix);
      this.setMatrixAt(this.count++, this.transform);
    }
  }

  finish(): void {
    this.visible = this.count > 0;
    if (this.visible) uploadActive(this.instanceMatrix, this.count);
  }
}
