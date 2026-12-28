import * as THREE from "#island-scene";
import { StaticMeshBuilder } from "./threeIndustryGeo.ts";
import { uploadActive } from "./instanceUpdates.ts";
import { LimbPool } from "./threeLimbPool.ts";
import type { AnimatedModel } from "./threeModels.ts";

// Painted facades and roofs carry a colour in userData.tint. Keep one builder per
// colour up to the district level. MergedTownLayer turns the colours into vertex
// data, so a street of different houses still draws once per material.
class TintedBuilders {
  private readonly builders = new Map<number, StaticMeshBuilder>();

  for(mesh: THREE.Mesh): StaticMeshBuilder {
    const tint = (mesh.userData.tint as number | undefined) ?? 0xffffff;
    let builder = this.builders.get(tint);
    if (!builder) this.builders.set(tint, (builder = new StaticMeshBuilder()));
    return builder;
  }

  buildInto(parent: THREE.Object3D, prefix: string): void {
    for (const [tint, builder] of this.builders) {
      for (const mesh of builder.buildInto(parent, prefix)) if (tint !== 0xffffff) mesh.userData.tint = tint;
    }
  }
}

const paintedMaterials = new WeakMap<THREE.Material, THREE.Material>();

/** The same material with vertex colours. It is released together with its original. */
function paintedMaterial(source: THREE.Material): THREE.Material {
  let painted = paintedMaterials.get(source);
  if (!painted) {
    const copy = source.clone();
    copy.vertexColors = true;
    const release = () => {
      source.removeEventListener("dispose", release);
      paintedMaterials.delete(source);
      copy.dispose();
    };
    source.addEventListener("dispose", release);
    paintedMaterials.set(source, (painted = copy));
  }
  return painted;
}

// World-space radius of small fittings that disappear at overview zoom.
const DETAIL_RADIUS = 0.145;

/** Bake fixed architecture into one mesh per material. The model still owns
 * its moving parts, named picking targets, material lifetimes and world pose.
 * Compare local transforms at two phases to exclude legacy animation rigs. */
export function batchArchitecture(model: AnimatedModel, { splitDetail = false } = {}): void {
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
      versions.get(obj) === obj.geometry.attributes.position?.version &&
      obj.matrixWorld.determinant() > 0
    ) {
      fixed.push(obj);
    }
    for (const child of obj.children) gather(child);
  }
  for (const child of group.children) gather(child);
  if (fixed.length > 8) {
    const batch = new TintedBuilders();
    for (const mesh of fixed) {
      if (Array.isArray(mesh.material)) continue;
      const geometry = mesh.geometry;
      if (splitDetail && !geometry.boundingSphere) geometry.computeBoundingSphere();
      const detail = splitDetail && geometry.boundingSphere!.radius * mesh.matrixWorld.getMaxScaleOnAxis() < DETAIL_RADIUS;
      batch.for(mesh).add(geometry, mesh.material, {
        overviewCount: detail ? 0 : undefined,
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
  private blockSize = 12;
  /** Rises with every rebuilt or cleared block, so a presenter can tell when to upload again. */
  revision = 0;

  change(model: THREE.Group, add: boolean) {
    const key = Math.floor(model.position.x / this.blockSize) + "," + Math.floor(model.position.z / this.blockSize);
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

  /** Rebuilds changed blocks, but no more than `most` at once. */
  flush(most = Infinity): boolean {
    if (this.dirty.size === 0) return false;
    this.revision++;
    for (const key of this.dirty) {
      if (most-- <= 0) break;
      this.dirty.delete(key);
      const block = this.blocks.get(key)!;
      this.release(block.mesh);
      if (!block.members.size) {
        this.group.remove(block.mesh);
        this.blocks.delete(key);
        continue;
      }
      const batch = new TintedBuilders();
      for (const model of block.members) {
        model.updateMatrixWorld(true);
        for (const m of model.children) {
          if (!(m instanceof THREE.Mesh) || !m.userData.architecture) continue;
          batch.for(m).add(m.geometry, m.material, {
            overviewCount: m.geometry.userData.overviewCount,
            matrix: m.matrixWorld,
            castShadow: m.castShadow,
            receiveShadow: m.receiveShadow,
            keepGeometry: true,
          });
          m.layers.set(1);
          m.matrixAutoUpdate = false;
        }
      }
      batch.buildInto(block.mesh, "district");
    }
    return true;
  }

  entries(): IterableIterator<{ members: Set<THREE.Group>; mesh: THREE.Group }> {
    return this.blocks.values();
  }

  private release(group: THREE.Group) {
    for (const m of group.children) if (m instanceof THREE.Mesh) m.geometry.dispose();
    group.clear();
  }

  // Change the grid only when all old keys are being discarded.
  clear(blockSize: 6 | 12 = 12) {
    for (const block of this.blocks.values()) this.release(block.mesh);
    this.blockSize = blockSize;
    this.revision++;
    this.group.clear();
    this.blocks.clear();
    this.dirty.clear();
  }
}

// ============================================================================
// Frustum-Culled Spatial Compaction Helpers (zero extra draw calls!)
// Uses tight Box3 tests + Three.js onBeforeShadow/onAfterShadow so BOTH main
// pass and shadow pass draw ONLY triangles inside their respective frusta.
// ============================================================================

export interface SpatialIndexChunk {
  retired?: boolean;
  readonly overviewCount?: number;
  readonly box: THREE.Box3;
  readonly start: number;
  readonly count: number;
}

/**
 * Compacts contiguous spatial chunks of a single indexed BufferGeometry into:
 *   [0 .. camOnlyEnd)            : chunks in camFrustum only
 *   [camOnlyEnd .. mainEnd)      : chunks in BOTH camFrustum & shadowFrustum
 *   [mainEnd .. totalEnd)        : chunks in shadowFrustum only
 * Main pass draws [0, mainEnd); shadow pass swaps drawRange to [camOnlyEnd, totalEnd - camOnlyEnd)
 * via onBeforeShadow/onAfterShadow — exact culling for BOTH passes with 0 extra draw calls.
 */
export class SpatialIndexChunks {
  readonly mesh: THREE.Mesh;
  readonly castShadow: boolean;
  private readonly chunks: readonly SpatialIndexChunk[];
  private readonly fullIndices: Uint16Array | Uint32Array;
  private readonly lastCamMask: Uint32Array;
  private readonly nextCamMask: Uint32Array;
  private readonly lastShdMask: Uint32Array;
  private readonly nextShdMask: Uint32Array;
  private mainCount = 0;
  private shadowStart = 0;
  private shadowCount = 0;
  private overview = false;
  private initialized = false;

  constructor(
    mesh: THREE.Mesh,
    chunks: readonly SpatialIndexChunk[],
    fullIndices: Uint16Array | Uint32Array,
    castShadow: boolean,
  ) {
    this.mesh = mesh;
    mesh.geometry.index?.setUsage(THREE.DynamicDrawUsage);
    this.chunks = chunks;
    this.fullIndices = fullIndices;
    this.castShadow = castShadow;
    const words = Math.max(1, Math.ceil(chunks.length / 32));
    this.lastCamMask = new Uint32Array(words);
    this.nextCamMask = new Uint32Array(words);
    this.lastShdMask = new Uint32Array(words);
    this.nextShdMask = new Uint32Array(words);

    if (castShadow) {
      mesh.onBeforeShadow = () => {
        mesh.geometry.setDrawRange(this.shadowStart, this.shadowCount);
      };
      mesh.onAfterShadow = () => {
        mesh.geometry.setDrawRange(0, this.mainCount);
      };
    }
  }

  cull(camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null, reuseShadow = false, overview = false): void {
    const chunks = this.chunks;
    const nextCam = this.nextCamMask;
    const nextShd = this.nextShdMask;
    nextCam.fill(0);
    if (reuseShadow) nextShd.set(this.lastShdMask);
    else nextShd.fill(0);

    const checkShadow = this.castShadow && shadowFrustum !== null;
    for (let i = 0; i < chunks.length; i++) {
      if (chunks[i]!.retired) continue;
      const box = chunks[i]!.box;
      const word = i >>> 5;
      const bit = 1 << (i & 31);
      if (camFrustum.intersectsBox(box)) nextCam[word]! |= bit;
      if (checkShadow && !reuseShadow && shadowFrustum.intersectsBox(box)) nextShd[word]! |= bit;
    }

    if (this.initialized && overview === this.overview) {
      let same = true;
      for (let w = 0; w < nextCam.length; w++) {
        if (nextCam[w] !== this.lastCamMask[w] || nextShd[w] !== this.lastShdMask[w]) {
          same = false;
          break;
        }
      }
      if (same) return;
    }

    this.lastCamMask.set(nextCam);
    this.lastShdMask.set(nextShd);
    this.overview = overview;
    this.initialized = true;

    const indexAttr = this.mesh.geometry.getIndex();
    if (!indexAttr) return;
    const dst = indexAttr.array as Uint16Array | Uint32Array;
    const src = this.fullIndices;

    let write = 0;
    const append = (ch: SpatialIndexChunk) => {
      const count = overview ? ch.overviewCount ?? ch.count : ch.count;
      if (!count) return;
      dst.set(src.subarray(ch.start, ch.start + count), write);
      write += count;
    };
    // Segment 1: camOnly (in camFrustum && !shadowFrustum)
    for (let i = 0; i < chunks.length; i++) {
      const word = i >>> 5;
      const bit = 1 << (i & 31);
      if ((nextCam[word]! & bit) !== 0 && (nextShd[word]! & bit) === 0) {
        append(chunks[i]!);
      }
    }
    const shadowStart = write;

    // Segment 2: both (in camFrustum && shadowFrustum)
    for (let i = 0; i < chunks.length; i++) {
      const word = i >>> 5;
      const bit = 1 << (i & 31);
      if ((nextCam[word]! & bit) !== 0 && (nextShd[word]! & bit) !== 0) {
        append(chunks[i]!);
      }
    }
    const mainCount = write;

    // Segment 3: shadowOnly (!camFrustum && shadowFrustum)
    if (checkShadow) {
      for (let i = 0; i < chunks.length; i++) {
        const word = i >>> 5;
        const bit = 1 << (i & 31);
        if ((nextCam[word]! & bit) === 0 && (nextShd[word]! & bit) !== 0) {
          append(chunks[i]!);
        }
      }
    }
    const shadowCount = write - shadowStart;

    this.mainCount = mainCount;
    this.shadowStart = shadowStart;
    this.shadowCount = shadowCount;

    this.mesh.geometry.setDrawRange(0, mainCount);
    this.mesh.visible = mainCount > 0 || shadowCount > 0;
    this.mesh.castShadow = this.castShadow && shadowCount > 0;
    uploadActive(indexAttr, write);
  }
}

export interface SpatialInstanceCell {
  readonly box: THREE.Box3;
  readonly start: number;
  readonly count: number;
}

/**
 * Compacts spatial cells of one or more synchronized InstancedMeshes into:
 *   [0 .. shadowCount)       : cells intersecting shadowFrustum
 *   [shadowCount .. total)   : cells intersecting camFrustum only
 * Shadow pass swaps `mesh.count = shadowCount` via onBeforeShadow/onAfterShadow
 * so distant off-shadow trees/rocks/shrubs never enter the 2048x2048 shadow map!
 */
export class SpatialInstancePool {
  private readonly meshes: readonly THREE.InstancedMesh[];
  private readonly cells: readonly SpatialInstanceCell[];
  private readonly origMatrices: readonly Float32Array[];
  private altMatrices: readonly Float32Array[] | null = null;
  private readonly origColors: readonly (Float32Array | null)[];
  readonly castShadow: boolean;
  private readonly lastCamMask: Uint32Array;
  private readonly nextCamMask: Uint32Array;
  private readonly lastShdMask: Uint32Array;
  private readonly nextShdMask: Uint32Array;
  private totalCount = 0;
  private shadowCount = 0;
  private lastUseAlt = false;
  private initialized = false;

  constructor(
    meshes: readonly THREE.InstancedMesh[],
    cells: readonly SpatialInstanceCell[],
    origMatrices: readonly Float32Array[],
    origColors: readonly (Float32Array | null)[],
    castShadow: boolean,
  ) {
    this.meshes = meshes;
    this.cells = cells;
    this.origMatrices = origMatrices;
    this.origColors = origColors;
    this.castShadow = castShadow;
    const words = Math.max(1, Math.ceil(cells.length / 32));
    this.lastCamMask = new Uint32Array(words);
    this.nextCamMask = new Uint32Array(words);
    this.lastShdMask = new Uint32Array(words);
    this.nextShdMask = new Uint32Array(words);

    if (castShadow) {
      for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i]!;
        mesh.onBeforeShadow = () => {
          mesh.count = this.shadowCount;
        };
        mesh.onAfterShadow = () => {
          mesh.count = this.totalCount;
        };
      }
    }
  }

  setAltMatrices(alt: readonly Float32Array[] | null): void {
    this.altMatrices = alt;
  }

  cull(camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null, useAlt = false): void {
    const cells = this.cells;
    const nextCam = this.nextCamMask;
    const nextShd = this.nextShdMask;
    nextCam.fill(0);
    nextShd.fill(0);

    const checkShadow = this.castShadow && shadowFrustum !== null;
    for (let i = 0; i < cells.length; i++) {
      const box = cells[i]!.box;
      const word = i >>> 5;
      const bit = 1 << (i & 31);
      if (camFrustum.intersectsBox(box)) nextCam[word]! |= bit;
      if (checkShadow && shadowFrustum.intersectsBox(box)) nextShd[word]! |= bit;
    }

    if (this.initialized && this.lastUseAlt === useAlt) {
      let same = true;
      for (let w = 0; w < nextCam.length; w++) {
        if (nextCam[w] !== this.lastCamMask[w] || nextShd[w] !== this.lastShdMask[w]) {
          same = false;
          break;
        }
      }
      if (same) return;
    }

    this.lastCamMask.set(nextCam);
    this.lastShdMask.set(nextShd);
    this.lastUseAlt = useAlt;
    this.initialized = true;

    const srcMatList = useAlt && this.altMatrices ? this.altMatrices : this.origMatrices;
    let shadowCount = 0;
    let totalCount = 0;

    for (let m = 0; m < this.meshes.length; m++) {
      const mesh = this.meshes[m]!;
      const srcMat = srcMatList[m]!;
      const dstMat = mesh.instanceMatrix.array as Float32Array;
      const srcCol = this.origColors[m] ?? null;
      const dstCol = mesh.instanceColor ? (mesh.instanceColor.array as Float32Array) : null;

      let write = 0;
      // Pass 1: all shadow-casting cells first [0 .. shadowCount)
      if (checkShadow) {
        for (let i = 0; i < cells.length; i++) {
          if ((nextShd[i >>> 5]! & (1 << (i & 31))) === 0) continue;
          const cell = cells[i]!;
          dstMat.set(srcMat.subarray(cell.start * 16, (cell.start + cell.count) * 16), write * 16);
          if (srcCol && dstCol) {
            dstCol.set(srcCol.subarray(cell.start * 3, (cell.start + cell.count) * 3), write * 3);
          }
          write += cell.count;
        }
      }
      shadowCount = write;

      // Pass 2: cam-only cells [shadowCount .. totalCount)
      for (let i = 0; i < cells.length; i++) {
        const word = i >>> 5;
        const bit = 1 << (i & 31);
        if ((nextCam[word]! & bit) === 0 || (nextShd[word]! & bit) !== 0) continue;
        const cell = cells[i]!;
        dstMat.set(srcMat.subarray(cell.start * 16, (cell.start + cell.count) * 16), write * 16);
        if (srcCol && dstCol) {
          dstCol.set(srcCol.subarray(cell.start * 3, (cell.start + cell.count) * 3), write * 3);
        }
        write += cell.count;
      }
      totalCount = write;

      mesh.count = totalCount;
      mesh.visible = totalCount > 0;
      mesh.castShadow = this.castShadow && shadowCount > 0;
      uploadActive(mesh.instanceMatrix, totalCount);
      if (mesh.instanceColor) uploadActive(mesh.instanceColor, totalCount);
    }

    this.shadowCount = shadowCount;
    this.totalCount = totalCount;
  }
}

// ============================================================================
// MergedTownLayer: merges 12x12 TownBlocks by material (~25-48 draw calls total)
// with per-block tight Box3 SpatialIndexChunks frustum & shadow culling!
// ============================================================================

const TINT = new THREE.Color();

interface TownBucketSource {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  meshes: THREE.Mesh[];
  totalVerts: number;
  totalIndices: number;
}

export class MergedTownLayer {
  readonly group = new THREE.Group();
  private chunkers: SpatialIndexChunks[] = [];
  private base = new Map<number, SpatialIndexChunk>();
  private baseCount = 0;

  constructor() {
    this.group.name = "merged-town-architecture";
  }

  syncFrom(blocks: TownBlocks): void {
    const sources = Array.from(blocks.entries(), block => block.mesh.children).flat();
    const changed = sources.filter(obj => !this.base.has(obj.id));
    const retained = sources.length - changed.length;
    // Keep an immutable city and a smaller batch for edited districts.
    // Once a quarter of the city changes, compact back to one batch.
    const compact = !this.base.size || retained < 0.75 * Math.max(this.base.size, sources.length);
    if (compact) {
      this.clear();
    } else {
      for (const chunk of this.base.values()) chunk.retired = true;
      for (const source of sources) {
        const chunk = this.base.get(source.id);
        if (chunk) chunk.retired = false;
      }
      for (const { mesh } of this.chunkers.splice(this.baseCount)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
      }
    }

    const matIds = new Map<THREE.Material, number>();
    let nextId = 1;
    const buckets = new Map<string, TownBucketSource>();

    for (const obj of compact ? sources : changed) {
      if (!(obj instanceof THREE.Mesh) || Array.isArray(obj.material)) continue;
      const pos = obj.geometry.getAttribute("position");
      const idx = obj.geometry.getIndex();
      if (!pos || pos.count === 0 || !idx || idx.count === 0) continue;

      let mid = matIds.get(obj.material);
      if (mid === undefined) {
        mid = nextId++;
        matIds.set(obj.material, mid);
      }
      const key = `${mid}:${obj.castShadow ? 1 : 0}:${obj.receiveShadow ? 1 : 0}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material: obj.material,
          castShadow: obj.castShadow,
          receiveShadow: obj.receiveShadow,
          meshes: [],
          totalVerts: 0,
          totalIndices: 0,
        };
        buckets.set(key, bucket);
      }
      bucket.meshes.push(obj);
      bucket.totalVerts += pos.count;
      bucket.totalIndices += idx.count;
    }

    let meshIdx = this.chunkers.length;
    for (const bucket of buckets.values()) {
      const positions = new Float32Array(bucket.totalVerts * 3);
      const normals = new Float32Array(bucket.totalVerts * 3);
      const uvs = new Float32Array(bucket.totalVerts * 2);
      const painted = bucket.meshes.some(
        (m) => m.userData.tint !== undefined || Boolean(m.geometry.getAttribute("color")),
      );
      const colors = painted ? new Uint8Array(bucket.totalVerts * 4).fill(255) : null;
      const useUint32 = bucket.totalVerts > 65535;
      const fullIndices = useUint32
        ? new Uint32Array(bucket.totalIndices)
        : new Uint16Array(bucket.totalIndices);
      const gpuIndices = useUint32
        ? new Uint32Array(bucket.totalIndices)
        : new Uint16Array(bucket.totalIndices);

      const chunks: SpatialIndexChunk[] = [];
      const bounds = new THREE.Box3();
      let vOff = 0;
      let iOff = 0;

      for (let m = 0; m < bucket.meshes.length; m++) {
        const src = bucket.meshes[m]!;
        const g = src.geometry;
        const pos = g.getAttribute("position") as THREE.BufferAttribute;
        const norm = g.getAttribute("normal") as THREE.BufferAttribute | undefined;
        const uv = g.getAttribute("uv") as THREE.BufferAttribute | undefined;
        const idx = g.getIndex()!;

        positions.set(pos.array as Float32Array, vOff * 3);
        if (norm) normals.set(norm.array as Float32Array, vOff * 3);
        if (uv) uvs.set(uv.array as Float32Array, vOff * 2);

        if (colors) {
          const srcCol = g.getAttribute("color") as THREE.BufferAttribute | undefined;
          const hasTint = src.userData.tint !== undefined;
          if (hasTint) TINT.setHex(src.userData.tint as number);
          const tr = hasTint ? TINT.r : 1;
          const tg = hasTint ? TINT.g : 1;
          const tb = hasTint ? TINT.b : 1;
          if (srcCol) {
            for (let j = 0; j < pos.count; j++) {
              const v = (vOff + j) * 4;
              colors[v] = Math.min(255, Math.round(srcCol.getX(j) * tr * 255));
              colors[v + 1] = Math.min(255, Math.round(srcCol.getY(j) * tg * 255));
              colors[v + 2] = Math.min(255, Math.round(srcCol.getZ(j) * tb * 255));
            }
          } else if (hasTint) {
            const red = Math.round(tr * 255);
            const green = Math.round(tg * 255);
            const blue = Math.round(tb * 255);
            for (let v = vOff * 4; v < (vOff + pos.count) * 4; v += 4) {
              colors[v] = red;
              colors[v + 1] = green;
              colors[v + 2] = blue;
            }
          }
        }

        const srcIdx = idx.array;
        for (let k = 0; k < idx.count; k++) {
          fullIndices[iOff + k] = srcIdx[k]! + vOff;
        }

        if (!g.boundingBox) g.computeBoundingBox();
        bounds.union(g.boundingBox!);
        chunks.push({
          box: g.boundingBox!.clone(),
          overviewCount: g.userData.overviewCount,
          start: iOff,
          count: idx.count,
        });

        if (compact) this.base.set(src.id, chunks[chunks.length - 1]!);
        vOff += pos.count;
        iOff += idx.count;
      }

      gpuIndices.set(fullIndices);

      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
      if (colors) geo.setAttribute("color", new THREE.BufferAttribute(colors, 4, true));
      geo.setIndex(new THREE.BufferAttribute(gpuIndices, 1));
      // The district boxes already cover every vertex. Reuse them for
      // sorting instead of scanning the entire city twice after each edit.
      geo.boundingBox = bounds;
      geo.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());

      const mesh = new THREE.Mesh(geo, painted ? paintedMaterial(bucket.material) : bucket.material);
      mesh.name = `town-merged-${meshIdx++}`;
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);

      this.chunkers.push(new SpatialIndexChunks(mesh, chunks, fullIndices, bucket.castShadow));
    }
    if (compact) this.baseCount = this.chunkers.length;
  }

  cull(camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null, reuseShadow = false, overview = false): void {
    for (let i = 0; i < this.chunkers.length; i++) {
      const ch = this.chunkers[i]!;
      ch.cull(camFrustum, ch.castShadow ? shadowFrustum : null, reuseShadow, overview);
    }
  }

  clear(): void {
    for (let i = 0; i < this.group.children.length; i++) {
      const child = this.group.children[i]!;
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    this.group.clear();
    this.chunkers = [];
    this.base.clear();
    this.baseCount = 0;
  }
}

// ============================================================================
// SmokePool: 1 single transparent InstancedMesh for ALL chimney smoke puffs
// ============================================================================

export interface SmokeEmitterSpec {
  originX: number;
  originY: number;
  originZ: number;
  count: number;
  color: number;
  maxRise: number;
  baseRadius: number;
  maxOpacity: number;
  speed: number;
  phaseOffset: number;
  kind: "house" | "industry";
  host: THREE.Object3D;
  cr?: number;
  cg?: number;
  cb?: number;
}

const SMOKE_COLOR = new THREE.Color();
/** Pool puffs per authored puff. A plume needs overlap. */
const PLUME_PUFFS = 3;

export class SmokePool {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private opacityAttr: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private capacity: number;
  private cursor = 0;

  constructor(initialCapacity = 512) {
    this.group.name = "instanced-smoke-pool";
    this.capacity = initialCapacity;
    this.geometry = new THREE.SphereGeometry(1, 6, 4);
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      roughness: 1,
      depthWrite: false,
    });
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float aSmokeOpacity;\nvarying float vSmokeOpacity;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvSmokeOpacity = aSmokeOpacity;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vSmokeOpacity;")
        .replace(
          "#include <dithering_fragment>",
          "gl_FragColor.a *= .72 * vSmokeOpacity * pow(max(0., dot(normal, normalize(vViewPosition))), 3.);\n#include <dithering_fragment>",
        );
    };
    this.material.customProgramCacheKey = () => "hafenkrone-smoke-pool-v2";

    const opacities = new Float32Array(this.capacity);
    this.opacityAttr = new THREE.InstancedBufferAttribute(opacities, 1);
    this.opacityAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("aSmokeOpacity", this.opacityAttr);

    this.mesh = this.createMesh(this.capacity);
    this.group.add(this.mesh);
  }

  private createMesh(cap: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, cap);
    mesh.name = "chimney-smoke-puffs";
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.ignorePick = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, SMOKE_COLOR.setHex(0xffffff));
    if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  private ensureCapacity(needed: number): void {
    if (needed <= this.capacity) return;
    const nextCap = Math.max(this.capacity * 2, 1 << Math.ceil(Math.log2(needed)));
    const oldMatrices = this.mesh.instanceMatrix.array as Float32Array;
    const oldColors = this.mesh.instanceColor ? (this.mesh.instanceColor.array as Float32Array) : null;
    const oldOpacities = this.opacityAttr.array as Float32Array;

    this.group.remove(this.mesh);
    this.mesh.dispose();

    const nextOpacities = new Float32Array(nextCap);
    nextOpacities.set(oldOpacities.subarray(0, this.cursor));
    this.opacityAttr = new THREE.InstancedBufferAttribute(nextOpacities, 1);
    this.opacityAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("aSmokeOpacity", this.opacityAttr);

    this.capacity = nextCap;
    this.mesh = this.createMesh(nextCap);
    (this.mesh.instanceMatrix.array as Float32Array).set(oldMatrices.subarray(0, this.cursor * 16));
    if (oldColors && this.mesh.instanceColor) {
      (this.mesh.instanceColor.array as Float32Array).set(oldColors.subarray(0, this.cursor * 3));
    }
    this.group.add(this.mesh);
  }

  begin(): void {
    this.cursor = 0;
  }

  emit(spec: SmokeEmitterSpec, timeSec: number): void {
    this.ensureCapacity(this.cursor + spec.count * PLUME_PUFFS);

    const e = spec.host.matrixWorld.elements;
    const e0 = e[0]!, e1 = e[1]!, e2 = e[2]!;
    const e4 = e[4]!, e5 = e[5]!, e6 = e[6]!;
    const e8 = e[8]!, e9 = e[9]!, e10 = e[10]!;
    const e12 = e[12]!, e13 = e[13]!, e14 = e[14]!;

    const matArr = this.mesh.instanceMatrix.array as Float32Array;
    const colArr = this.mesh.instanceColor!.array as Float32Array;
    const opArr = this.opacityAttr.array as Float32Array;
    let cr = spec.cr;
    let cg = spec.cg;
    let cb = spec.cb;
    if (cr === undefined || cg === undefined || cb === undefined) {
      SMOKE_COLOR.setHex(spec.color);
      cr = spec.cr = SMOKE_COLOR.r;
      cg = spec.cg = SMOKE_COLOR.g;
      cb = spec.cb = SMOKE_COLOR.b;
    }

    const count = spec.count * PLUME_PUFFS;
    const ox = spec.originX;
    const oy = spec.originY;
    const oz = spec.originZ;
    const r = spec.baseRadius;

    const wx0 = e0 * ox + e4 * oy + e8 * oz + e12;
    const wy0 = e1 * ox + e5 * oy + e9 * oz + e13;
    const wz0 = e2 * ox + e6 * oy + e10 * oz + e14;
    const pace = timeSec * spec.speed * 0.42 + spec.phaseOffset;

    // Puffs follow one bent path, so neighbours overlap into a single plume.
    for (let i = 0; i < count; i++) {
      const age = (((pace + i / count) % 1) + 1) % 1;
      // Where the wind stood when this puff left the chimney.
      const born = (pace - age) * 5.3 + spec.phaseOffset * 2.1;
      const drift = age * (0.35 + age * 0.95);
      const sway = 0.16 * age;
      const wx = wx0 + drift * 0.92 + Math.sin(born) * sway;
      const wy = wy0 + spec.maxRise * 1.45 * (age * 1.35 - age * age * 0.45);
      const wz = wz0 - drift * 0.38 + Math.cos(born * 0.8) * sway;
      const s = (0.62 + Math.sqrt(age) * 1.1 + age * 2.1) * r;
      const sx = s * 1.08;
      const sy = s;
      const sz = s * 1.08;
      const opacity = Math.min(1, age * 9) * Math.pow(1 - age, 1.35) * spec.maxOpacity * 1.15;

      const idx = this.cursor++;
      const o = idx * 16;
      matArr[o] = sx;
      matArr[o + 1] = 0;
      matArr[o + 2] = 0;
      matArr[o + 3] = 0;
      matArr[o + 4] = 0;
      matArr[o + 5] = sy;
      matArr[o + 6] = 0;
      matArr[o + 7] = 0;
      matArr[o + 8] = 0;
      matArr[o + 9] = 0;
      matArr[o + 10] = sz;
      matArr[o + 11] = 0;
      matArr[o + 12] = wx;
      matArr[o + 13] = wy;
      matArr[o + 14] = wz;
      matArr[o + 15] = 1;

      const cOff = idx * 3;
      colArr[cOff] = cr;
      colArr[cOff + 1] = cg;
      colArr[cOff + 2] = cb;
      opArr[idx] = opacity;
    }
  }

  end(): void {
    this.mesh.count = this.cursor;
    this.mesh.visible = this.cursor > 0;
    if (this.cursor > 0) {
      uploadActive(this.mesh.instanceMatrix, this.cursor);
      if (this.mesh.instanceColor) uploadActive(this.mesh.instanceColor, this.cursor);
      uploadActive(this.opacityAttr, this.cursor);
    }
  }

  dispose(): void {
    this.group.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ============================================================================
// VillagerBatch: ALL building villagers in 1 main + 1 shadow draw.
// With WEBGL_multi_draw this is a THREE.BatchedMesh. Without it Three would issue
// one draw per limb and pass, so a LimbPool draws the same limbs as one mesh.
// ============================================================================

interface BuildingVillagerRecord {
  readonly meshes: THREE.Mesh[];
  instanceIds: number[];
  /** Group in the limb pool when multi-draw is unavailable. */
  poolGroup: number;
  visible: boolean;
}

export class VillagerBatch {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshStandardMaterial;
  private batchedMesh: import("three").BatchedMesh | null = null;
  private pool: LimbPool | null = null;
  private records = new Map<number, BuildingVillagerRecord>();
  private dirty = false;

  constructor(private readonly multiDraw = false) {
    this.group.name = "batched-building-villagers";
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.04,
    });
  }

  /** Collects any `createVillager3D` limbs inside `buildingRoot`, moving them to Layer 1. */
  registerBuilding(buildingId: number, buildingRoot: THREE.Object3D): boolean {
    const meshes: THREE.Mesh[] = [];
    buildingRoot.traverse((obj) => {
      if (!obj.userData?.isVillager) return;
      // Hand-held tools keep their own materials and still need their parents.
      let hasAccessories = false;
      obj.traverse((child) => {
        if (
          child instanceof THREE.Mesh &&
          !(child instanceof THREE.InstancedMesh) &&
          child.geometry.getAttribute("color") &&
          child.geometry.getIndex()
        ) {
          child.layers.set(1);
          meshes.push(child);
        } else if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
          hasAccessories = true;
        }
      });
      if (!hasAccessories) obj.visible = false;
    });

    if (meshes.length === 0) return false;
    this.records.set(buildingId, { meshes, instanceIds: [], poolGroup: -1, visible: false });
    this.dirty = true;
    return true;
  }

  unregisterBuilding(buildingId: number): void {
    if (this.records.delete(buildingId)) {
      this.dirty = true;
    }
  }

  rebuildIfDirty(): void {
    if (!this.dirty) {
      this.pool?.begin();
      return;
    }
    this.dirty = false;
    this.releaseMeshes();

    if (!this.multiDraw || !THREE.BatchedMesh) {
      this.buildPool();
      return;
    }

    let totalInstances = 0;
    let totalVerts = 0;
    let totalIndices = 0;

    for (const rec of this.records.values()) {
      for (let i = 0; i < rec.meshes.length; i++) {
        const geo = rec.meshes[i]!.geometry;
        totalInstances++;
        totalVerts += geo.getAttribute("position").count;
        totalIndices += geo.getIndex()!.count;
      }
    }

    if (totalInstances === 0) return;

    const bm = new THREE.BatchedMesh(
      totalInstances,
      Math.max(16, totalVerts),
      Math.max(16, totalIndices),
      this.material,
    );
    bm.name = "building-villagers-batch";
    bm.castShadow = true;
    bm.receiveShadow = true;
    bm.frustumCulled = false;
    // The building bounds already reject off-screen workers.
    bm.perObjectFrustumCulled = false;
    bm.sortObjects = false;
    bm.matrixAutoUpdate = false;
    bm.updateMatrix();

    for (const rec of this.records.values()) {
      rec.instanceIds = new Array<number>(rec.meshes.length);
      rec.visible = false;
      for (let i = 0; i < rec.meshes.length; i++) {
        const mesh = rec.meshes[i]!;
        const geoId = bm.addGeometry(mesh.geometry);
        const instId = bm.addInstance(geoId);
        bm.setVisibleAt(instId, false);
        rec.instanceIds[i] = instId;
      }
    }

    this.batchedMesh = bm;
    this.group.add(bm);
  }

  private buildPool(): void {
    if (this.records.size === 0) return;
    const limbs: THREE.BufferGeometry[][] = [];
    for (const rec of this.records.values()) {
      rec.poolGroup = limbs.length;
      rec.visible = false;
      limbs.push(rec.meshes.map((mesh) => mesh.geometry));
    }
    this.pool = new LimbPool(limbs, this.material);
    this.pool.mesh.name = "building-villagers-batch";
    this.pool.mesh.castShadow = true;
    this.pool.mesh.receiveShadow = true;
    this.group.add(this.pool.mesh);
  }

  private releaseMeshes(): void {
    if (this.batchedMesh) {
      this.group.remove(this.batchedMesh);
      this.batchedMesh.dispose();
      this.batchedMesh = null;
    }
    if (this.pool) {
      this.group.remove(this.pool.mesh);
      this.pool.dispose();
      this.pool = null;
    }
  }

  syncBuilding(buildingId: number, visible: boolean, changed = true): void {
    const rec = this.records.get(buildingId);
    if (!rec || (!changed && rec.visible === visible)) return;
    if (this.pool) {
      if (rec.visible !== visible) this.pool.setVisible(rec.poolGroup, (rec.visible = visible));
      if (visible) this.pool.pose(rec.poolGroup, rec.meshes);
      return;
    }
    const bm = this.batchedMesh;
    if (!bm) return;

    if (!visible) {
      if (rec.visible) {
        rec.visible = false;
        const ids = rec.instanceIds;
        for (let i = 0; i < ids.length; i++) {
          bm.setVisibleAt(ids[i]!, false);
        }
      }
      return;
    }

    if (!rec.visible) {
      rec.visible = true;
      const ids = rec.instanceIds;
      for (let i = 0; i < ids.length; i++) {
        bm.setVisibleAt(ids[i]!, true);
      }
    }

    for (let i = 0; i < rec.meshes.length; i++) {
      bm.setMatrixAt(rec.instanceIds[i]!, rec.meshes[i]!.matrixWorld);
    }
  }

  finish() {
    this.pool?.finish();
  }

  clear(): void {
    this.releaseMeshes();
    this.records.clear();
    this.dirty = false;
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}
