import * as THREE from "#island-scene";
import { LimbPool } from "./threeLimbPool.ts";

interface Batch {
  pool: LimbPool;
  parts: THREE.Mesh[];
  roots: THREE.Group[];
  ready: boolean;
}

/** Keep the original object's inverse-transpose normal transform even when
 * a flame, a rope or a stream stretches. Each vertex follows exactly one
 * matrix. Its bind matrix is identity and it has no tangent attribute. */
function machineryPaint(source: THREE.MeshStandardMaterial) {
  const material = source.clone();
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <skinnormal_vertex>",
      "objectNormal = transpose(inverse(mat3(boneMatX))) * objectNormal;",
    );
  };
  return material;
}

/** Each moving part keeps its own shape, rig and picking target. Draw all
 * opaque parts with the same paint and shadow settings in one indexed pass. */
export class Machinery extends THREE.Group {
  private batches = new Map<string, Batch>();
  private readonly owners = new WeakMap<THREE.Mesh, THREE.Group>();
  private readonly drawables = new WeakMap<THREE.Group, THREE.Object3D[]>();
  private readonly pooled = new Map<THREE.Group, number>();
  private byRoot = new WeakMap<THREE.Group, THREE.Mesh[]>();

  private pieces(root: THREE.Group) {
    const known = this.byRoot.get(root);
    if (known) return known;
    const pieces: THREE.Mesh[] = [];
    const draws: THREE.Object3D[] = [];
    root.traverse(part => {
      if (part instanceof THREE.Mesh || part instanceof THREE.Light || part instanceof THREE.Line ||
          part instanceof THREE.Points || part instanceof THREE.Sprite) draws.push(part);
      if (!(part instanceof THREE.Mesh) || part.layers.mask !== 1 || part.userData.architecture ||
          part.userData.transient || part instanceof THREE.InstancedMesh || part instanceof THREE.SkinnedMesh ||
          part.name.startsWith("sheep-") || part.renderOrder || part.userData.ignorePick ||
          !(part.material instanceof THREE.MeshStandardMaterial) || part.material.transparent ||
          part.material.vertexColors || part.matrixWorld.determinant() <= 0) return;
      const geo = part.geometry;
      if (!geo.index || !geo.hasAttribute("normal") || geo.drawRange.start || geo.drawRange.count !== Infinity ||
          Object.keys(geo.morphAttributes).length ||
          Object.keys(geo.attributes).some(k => !["position", "normal", "uv"].includes(k))) return;
      this.owners.set(part, root);
      pieces.push(part);
    });
    this.drawables.set(root, draws);
    this.byRoot.set(root, pieces);
    return pieces;
  }

  rebuild(roots: readonly THREE.Group[]) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const root of roots) for (const part of this.pieces(root)) {
      const key = [(part.material as THREE.Material).id, part.castShadow, part.receiveShadow].join("/");
      let parts = buckets.get(key);
      if (!parts) buckets.set(key, parts = []);
      parts.push(part);
    }
    // A house edit normally leaves every workshop in its original batch.
    for (const [key, batch] of this.batches) {
      const parts = buckets.get(key);
      if (parts?.length === batch.parts.length && parts.every((p, i) => p === batch.parts[i])) {
        buckets.delete(key);
      } else {
        this.drop(batch);
        this.batches.delete(key);
      }
    }
    for (const [key, parts] of buckets) {
      if (parts.length < 3) continue;
      const first = parts[0]!;
      const paint = machineryPaint(first.material as THREE.MeshStandardMaterial);
      const pool = new LimbPool(parts.map(part => [part.geometry]), paint);
      pool.mesh.castShadow = first.castShadow;
      pool.mesh.receiveShadow = first.receiveShadow;
      for (const part of parts) part.layers.set(1);
      this.add(pool.mesh);
      this.batches.set(key, { pool, parts, roots: parts.map(p => this.owners.get(p)!), ready: false });
    }
    this.pooled.clear();
    for (const root of roots) {
      if (this.drawables.get(root)!.every(obj => !(obj.layers.mask & 1))) {
        this.pooled.set(root, root.children.filter(child => !child.userData.transient).length);
      }
    }
  }

  pose(changed?: ReadonlySet<THREE.Group>) {
    for (const batch of this.batches.values()) {
      const { pool, parts } = batch;
      // The window material changes as night falls.
      const source = parts[0]!.material as THREE.MeshStandardMaterial;
      const paint = pool.mesh.material as THREE.MeshStandardMaterial;
      paint.color.copy(source.color);
      paint.emissive.copy(source.emissive);
      paint.emissiveIntensity = source.emissiveIntensity;
      pool.poseParts(parts, batch.roots, batch.ready ? changed : undefined);
      batch.ready = true;
    }
  }

  // The renderer restores camera visibility before each pose. Skip the
  // second traversal by Three, unless a temporary fire was added.
  hideBatchedSources() {
    for (const [root, count] of this.pooled) {
      if (root.children.length === count) root.visible = false;
    }
  }

  private drop({ pool, parts }: Batch) {
    for (const part of parts) part.layers.set(0);
    this.remove(pool.mesh);
    (pool.mesh.material as THREE.Material).dispose();
    pool.dispose();
  }

  release() {
    for (const batch of this.batches.values()) this.drop(batch);
    this.batches.clear();
    this.pooled.clear();
  }
}
