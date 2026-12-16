import * as THREE from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import cog from "./art/cog.obj?raw";
import kontor from "./art/kontor.obj?raw";
import type { PaintedMaterialBank } from "./threeTextures.ts";

const models = { kontor, cog };

/** Project the town's painted materials at tile scale. Adjacent planks and
 * masonry share a texture origin, including across separate Blender objects. */
function projectPaint(geometry: THREE.BufferGeometry, glass: boolean) {
  const pos = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(normal.getX(i));
    const y = Math.abs(normal.getY(i));
    const z = Math.abs(normal.getZ(i));
    const top = y > x && y > z;
    uv[2 * i] = !top && x > z ? pos.getZ(i) : pos.getX(i);
    uv[2 * i + 1] = top ? -pos.getZ(i) : pos.getY(i);
  }
  // The exporter emits each window quad as a pair of triangles. Fit one
  // sash to the pane, regardless of which wall it faces or its size.
  if (glass) {
    for (let start = 0; start + 12 <= uv.length; start += 12) {
      for (let axis = 0; axis < 2; axis++) {
        let min = Infinity, max = -Infinity;
        for (let i = start + axis; i < start + 12; i += 2) {
          min = Math.min(min, uv[i]!);
          max = Math.max(max, uv[i]!);
        }
        if (max > min) {
          for (let i = start + axis; i < start + 12; i += 2) uv[i] = (uv[i]! - min) / (max - min);
        }
      }
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** The OBJ is bundled locally. Every island owns its geometry and uses the
 * renderer's material bank, so picking, batching and disposal work as usual. */
export function harborModel(name: keyof typeof models, mats: PaintedMaterialBank) {
  const group = new OBJLoader().parse(models[name]);
  group.name = name;
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.Mesh) || !Object.hasOwn(mats, mesh.name)) {
      throw new Error(`Unknown paint in ${name}: ${mesh.name}`);
    }
    mesh.material.dispose();
    mesh.material = mats[mesh.name as keyof PaintedMaterialBank];
    mesh.name = "";
    mesh.castShadow = mesh.receiveShadow = true;
    projectPaint(mesh.geometry, mesh.material === mats.windowGlow);
  }
  return group;
}
