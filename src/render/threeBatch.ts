import * as THREE from "three";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import type { AnimatedModel } from "./threeModels.ts";

/** Bake fixed architecture into one mesh per material. The model still owns
 * its moving parts, named picking targets, material lifetimes and world pose.
 * Compare local transforms at two phases to exclude legacy animation rigs. */
export function batchArchitecture(model: AnimatedModel): void {
  const { group } = model;
  const before = new Map<THREE.Object3D, THREE.Matrix4>();
  const versions = new Map<THREE.Object3D, number>();
  model.animate(0);
  group.updateMatrixWorld(true);
  group.traverseVisible((obj) => {
    before.set(obj, obj.matrix.clone());
    if (obj instanceof THREE.Mesh) versions.set(obj, obj.geometry.attributes.position?.version);
  });
  model.animate(1.371);
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const fixed: THREE.Mesh[] = [];
  function gather(obj: THREE.Object3D) {
    if (!obj.visible || obj.userData.animated || obj.userData.ignorePick || !before.get(obj)?.equals(obj.matrix))
      return;
    if (
      obj instanceof THREE.Mesh &&
      obj.children.length === 0 &&
      !obj.name &&
      !(obj instanceof THREE.InstancedMesh) &&
      !Array.isArray(obj.material) &&
      !obj.material.transparent &&
      obj.renderOrder === 0 &&
      !obj.geometry.getAttribute("color") &&
      versions.get(obj) === obj.geometry.attributes.position?.version &&
      obj.matrixWorld.determinant() > 0
    ) {
      fixed.push(obj);
    }
    for (const child of obj.children) gather(child);
  }
  for (const child of group.children) gather(child);
  if (fixed.length > 8) {
    const batch = new StaticMeshBuilder();
    for (const mesh of fixed) {
      if (Array.isArray(mesh.material)) continue;
      batch.add(mesh.geometry, mesh.material, {
        matrix: new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld),
        castShadow: mesh.castShadow,
        receiveShadow: true,
        keepGeometry: true,
      });
      // Dropped geometries were never uploaded. Moving meshes may still share them.
      mesh.removeFromParent();
    }
    batch.buildInto(group, "architecture");
  }
  model.animate(0);
}

// Keep the originals in the raycaster's second layer so each roof retains its
// building ID. Only the combined geometry goes to the GPU. A house upgrade
// invalidates one block, even on an island with hundreds of buildings.
export class TownBlocks {
  readonly group = new THREE.Group();
  private blocks = new Map<string, { members: Set<THREE.Group>; mesh: THREE.Group }>();
  private dirty = new Set<string>();

  change(model: THREE.Group, add: boolean) {
    const key = Math.floor(model.position.x / 12) + "," + Math.floor(model.position.z / 12);
    let block = this.blocks.get(key);
    if (!block) {
      if (!add) return;
      block = { members: new Set(), mesh: new THREE.Group() };
      this.blocks.set(key, block);
      this.group.add(block.mesh);
    }
    if (add) block.members.add(model);
    else block.members.delete(model);
    this.dirty.add(key);
  }

  flush() {
    for (const key of this.dirty) {
      const block = this.blocks.get(key)!;
      this.release(block.mesh);
      if (!block.members.size) {
        this.group.remove(block.mesh);
        this.blocks.delete(key);
        continue;
      }
      const batch = new StaticMeshBuilder();
      for (const model of block.members) {
        model.updateMatrixWorld(true);
        for (const m of model.children) {
          if (!(m instanceof THREE.Mesh) || !m.userData.architecture) continue;
          batch.add(m.geometry, m.material, {
            matrix: m.matrixWorld,
            castShadow: m.castShadow,
            receiveShadow: m.receiveShadow,
            keepGeometry: true,
          });
          m.layers.set(1);
        }
      }
      batch.buildInto(block.mesh, "district");
    }
    this.dirty.clear();
  }

  private release(group: THREE.Group) {
    for (const m of group.children) if (m instanceof THREE.Mesh) m.geometry.dispose();
    group.clear();
  }

  clear() {
    for (const block of this.blocks.values()) this.release(block.mesh);
    this.group.clear();
    this.blocks.clear();
    this.dirty.clear();
  }
}
