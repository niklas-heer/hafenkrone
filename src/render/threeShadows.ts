import * as THREE from "three";

/** A light-space box only matters if its shadow can reach the picture.
 * Test the most favourable corner against each camera plane, allowing for
 * projection down to the sea floor and a little camera motion between maps. */
export class IslandShadowFrustum extends THREE.Frustum {
  constructor(private view: THREE.Frustum, private sun: THREE.Vector3) {
    super();
  }

  override intersectsBox(box: THREE.Box3) {
    if (!super.intersectsBox(box)) return false;
    if (this.sun.y <= 0) return true;
    const { min, max } = box;
    const reach = Math.max(0, max.y + 1.2) / this.sun.y;
    for (const plane of this.view.planes) {
      const n = plane.normal;
      const farthest = plane.constant + n.x * (n.x > 0 ? max.x : min.x) +
        n.y * (n.y > 0 ? max.y : min.y) + n.z * (n.z > 0 ? max.z : min.z);
      if (farthest + 2 < Math.min(0, n.dot(this.sun) * reach)) return false;
    }
    return true;
  }
}

/** Align the map in the sun's own projection so a slow pan doesn't make
 * roof edges crawl. Translate the target and light together to preserve yaw. */
export function alignShadowMap(light: THREE.DirectionalLight) {
  const camera = light.shadow.camera;
  const axes = camera.matrixWorld.elements;
  const texel = (camera.right - camera.left) / light.shadow.mapSize.x;
  for (let i = 0; i <= 4; i += 4) {
    const x = axes[i]!, y = axes[i + 1]!, z = axes[i + 2]!;
    const p = light.position;
    const offset = p.x * x + p.y * y + p.z * z;
    const shift = Math.round(offset / texel) * texel - offset;
    p.x += shift * x;
    p.y += shift * y;
    p.z += shift * z;
    const target = light.target.position;
    target.x += shift * x;
    target.y += shift * y;
    target.z += shift * z;
  }
}
