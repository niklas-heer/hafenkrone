import { uploadActive } from "./instanceUpdates.ts";
import * as THREE from "#island-scene";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import { buildCarrier3D, type Carrier3D } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import type { GoodType } from "../engine/types.ts";

/** Merge static child meshes of `container` into one mesh per (material, castShadow, receiveShadow)
 * in `container`'s local space, skipping meshes with vertex colors or animated descendants. */
function mergeDirectStaticMeshes(container: THREE.Group, prefix: string, recurse: boolean): void {
  container.updateMatrixWorld(true);
  const inv = container.matrixWorld.clone().invert();
  const candidates: THREE.Mesh[] = [];

  const collect = (obj: THREE.Object3D): void => {
    for (let i = 0; i < obj.children.length; i++) {
      const child = obj.children[i]!;
      if (child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh)) {
        if (!Array.isArray(child.material) && !child.geometry.getAttribute("color")) {
          candidates.push(child);
        }
      } else if (recurse && child.children.length > 0 && !child.userData?.isVillager) {
        collect(child);
      }
    }
  };
  collect(container);

  if (candidates.length <= 1) return;

  const builder = new StaticMeshBuilder();
  const tmpMat = new THREE.Matrix4();
  for (let i = 0; i < candidates.length; i++) {
    const mesh = candidates[i]!;
    if (Array.isArray(mesh.material)) continue;
    tmpMat.multiplyMatrices(inv, mesh.matrixWorld);
    builder.add(mesh.geometry, mesh.material, {
      matrix: tmpMat,
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
      keepGeometry: true,
    });
    mesh.removeFromParent();
  }
  builder.buildInto(container, prefix);
}

interface FleetSlot {
  mesh: THREE.Mesh;
  /** Visibility chain up to rig.group (checked without closure allocations). */
  ancestors: THREE.Object3D[];
  batchKey: string;
}

/** One articulated prototype supplies the world transforms of each cart.
 * Scene draw calls scale with the number of merged moving parts, not the population. */
export class CarrierFleet {
  readonly group = new THREE.Group();
  private rig: Carrier3D;
  private capacity = 0;
  private slots: FleetSlot[] = [];
  private batchDefs: Array<{
    key: string;
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    castShadow: boolean;
    receiveShadow: boolean;
    perCartMultiplier: number;
  }> = [];
  private batches = new Map<string, THREE.InstancedMesh>();
  private batchList: THREE.InstancedMesh[] = [];
  private slotBatches: THREE.InstancedMesh[] = [];

  constructor(bank: PaintedMaterialBank) {
    this.rig = buildCarrier3D(bank);
    this.compactPrototype();
  }

  private compactPrototype(): void {
    const root = this.rig.group;

    // 1. Merge static direct cart chassis meshes (bed, sides, headboard, handles, axle) -> 2 meshes
    //    Ensure the primary bed material mesh stays first so children[0] tracks cart world position.
    mergeDirectStaticMeshes(root, "cart-body", false);

    // 2. Merge each wheel's rim/hub/spokes and share the wheel geometry across both wheels
    //    and merge each cargo variant's static pieces into 1 mesh per material.
    const wheelGroups: THREE.Group[] = [];
    for (let i = 0; i < root.children.length; i++) {
      const child = root.children[i]!;
      if (!(child instanceof THREE.Group) || child.userData?.isVillager) continue;
      // Cargo container has 11 child groups (one per GoodType); wheel groups contain direct meshes
      const hasSubGroups = child.children.some((c) => c instanceof THREE.Group && c.children.length > 0);
      if (hasSubGroups) {
        for (let j = 0; j < child.children.length; j++) {
          const cargo = child.children[j]!;
          if (cargo instanceof THREE.Group) {
            mergeDirectStaticMeshes(cargo, "cart-cargo", true);
          }
        }
      } else if (child.children.length > 1) {
        mergeDirectStaticMeshes(child, "cart-wheel", true);
        wheelGroups.push(child);
      }
    }

    // Deduplicate identical left/right wheel meshes into a shared batch key
    if (wheelGroups.length === 2) {
      const w0 = wheelGroups[0]!;
      const w1 = wheelGroups[1]!;
      if (w0.children.length === w1.children.length) {
        for (let i = 0; i < w0.children.length; i++) {
          const m0 = w0.children[i]!;
          const m1 = w1.children[i]!;
          if (m0 instanceof THREE.Mesh && m1 instanceof THREE.Mesh && m0.material === m1.material) {
            m1.geometry.dispose();
            m1.geometry = m0.geometry;
          }
        }
      }
    }

    // Build flat slot table & deduplicated batch descriptors (same geometry + material share 1 InstancedMesh)
    const geoIds = new Map<THREE.BufferGeometry, number>();
    const matIds = new Map<THREE.Material | THREE.Material[], number>();
    let nextGeo = 1;
    let nextMat = 1;
    const defMap = new Map<string, (typeof this.batchDefs)[number]>();

    const collectSlots = (obj: THREE.Object3D, chain: THREE.Object3D[]): void => {
      if (obj instanceof THREE.Mesh) {
        let gid = geoIds.get(obj.geometry);
        if (gid === undefined) {
          gid = nextGeo++;
          geoIds.set(obj.geometry, gid);
        }
        let mid = matIds.get(obj.material);
        if (mid === undefined) {
          mid = nextMat++;
          matIds.set(obj.material, mid);
        }
        const key = `${gid}:${mid}:${obj.castShadow ? 1 : 0}:${obj.receiveShadow ? 1 : 0}`;
        let def = defMap.get(key);
        if (!def) {
          def = {
            key,
            geometry: obj.geometry,
            material: obj.material,
            castShadow: obj.castShadow,
            receiveShadow: obj.receiveShadow,
            perCartMultiplier: 0,
          };
          defMap.set(key, def);
          this.batchDefs.push(def);
        }
        def.perCartMultiplier++;
        this.slots.push({ mesh: obj, ancestors: chain.slice(), batchKey: key });
      }
      for (let i = 0; i < obj.children.length; i++) {
        const child = obj.children[i]!;
        chain.push(child);
        collectSlots(child, chain);
        chain.pop();
      }
    };

    // Traverse direct cart-body meshes first so children[0] is always the cart body mesh
    for (let i = 0; i < root.children.length; i++) {
      const child = root.children[i]!;
      if (child instanceof THREE.Mesh) collectSlots(child, [child]);
    }
    for (let i = 0; i < root.children.length; i++) {
      const child = root.children[i]!;
      if (!(child instanceof THREE.Mesh)) collectSlots(child, [child]);
    }
  }

  begin(count: number) {
    if (count > this.capacity) {
      this.capacity = Math.max(8, 2 ** Math.ceil(Math.log2(count)));
      for (let i = 0; i < this.batchList.length; i++) this.batchList[i]!.dispose();
      this.batches.clear();
      this.batchList = [];
      this.group.clear();

      for (let i = 0; i < this.batchDefs.length; i++) {
        const def = this.batchDefs[i]!;
        const batch = new THREE.InstancedMesh(
          def.geometry,
          def.material,
          this.capacity * def.perCartMultiplier,
        );
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.frustumCulled = false;
        batch.receiveShadow = def.receiveShadow;
        batch.castShadow = def.castShadow;
        batch.matrixAutoUpdate = false;
        batch.updateMatrix();
        this.batches.set(def.key, batch);
        this.batchList.push(batch);
        this.group.add(batch);
      }
      this.slotBatches = this.slots.map((s) => this.batches.get(s.batchKey)!);
    }
    for (let i = 0; i < this.batchList.length; i++) {
      this.batchList[i]!.count = 0;
    }
  }

  add(x: number, y: number, z: number, yaw: number, good: GoodType | null, phase: number,
      scale = 1, moving = true) {
    const { rig } = this;
    rig.group.position.set(x, y, z);
    rig.group.scale.setScalar(scale);
    rig.group.rotation.y = yaw;
    rig.setCargo(good);
    rig.animate(phase, moving);
    rig.group.updateMatrixWorld(true);

    const slots = this.slots;
    const slotBatches = this.slotBatches;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!;
      const anc = slot.ancestors;
      let vis = true;
      for (let a = 0; a < anc.length; a++) {
        if (!anc[a]!.visible) {
          vis = false;
          break;
        }
      }
      if (!vis) continue;
      const batch = slotBatches[i]!;
      batch.setMatrixAt(batch.count++, slot.mesh.matrixWorld);
    }
  }

  end() {
    for (let i = 0; i < this.batchList.length; i++) {
      const batch = this.batchList[i]!;
      batch.visible = batch.count > 0;
      if (batch.visible) uploadActive(batch.instanceMatrix, batch.count);
    }
  }
}
