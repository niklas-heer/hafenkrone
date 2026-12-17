// Spatial partitioning for world triangles, instanced trees, and unbatched building parts.
const WORLD_CELL_SIZE = 24;
const WORLD_SPLIT_MIN_TRIS = 256;
const INSTANCED_CELL_SIZE = 32;
const INSTANCED_SPLIT_MIN_COUNT = 16;

export function splitWorldGeometry(verts, indices, cellSize = WORLD_CELL_SIZE) {
  if (!verts.length || !indices.length) return [];
  if (indices.length <= WORLD_SPLIT_MIN_TRIS * 3) return [{ verts, indices }];

  const buckets = new Map();
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const i0 = indices[t];
    const i1 = indices[t + 1];
    const i2 = indices[t + 2];
    const o0 = i0 * 12;
    const o1 = i1 * 12;
    const o2 = i2 * 12;
    const cx = (verts[o0] + verts[o1] + verts[o2]) * (1 / 3);
    const cz = (verts[o0 + 2] + verts[o1 + 2] + verts[o2 + 2]) * (1 / 3);
    const bx = Number.isFinite(cx) ? Math.floor(cx / cellSize) : 0;
    const bz = Number.isFinite(cz) ? Math.floor(cz / cellSize) : 0;
    const bucketKey = (bx + 32768) * 65536 + (bz + 32768);
    let list = buckets.get(bucketKey);
    if (!list) {
      list = [];
      buckets.set(bucketKey, list);
    }
    list.push(i0, i1, i2);
  }
  if (buckets.size <= 1) return [{ verts, indices }];

  const vertCount = Math.floor(verts.length / 12);
  const srcU32 = new Uint32Array(verts.buffer, verts.byteOffset, verts.length);
  const remap = new Int32Array(vertCount).fill(-1);
  const out = [];

  for (const bucketIdx of buckets.values()) {
    const used = [];
    const outIdx = new Uint32Array(bucketIdx.length);
    for (let k = 0; k < bucketIdx.length; k++) {
      const vi = bucketIdx[k];
      let mapped = remap[vi];
      if (mapped === -1) {
        mapped = used.length;
        remap[vi] = mapped;
        used.push(vi);
      }
      outIdx[k] = mapped;
    }
    const buf = new ArrayBuffer(used.length * 48);
    const dstU32 = new Uint32Array(buf);
    for (let u = 0; u < used.length; u++) {
      const srcOff = used[u] * 12;
      const dstOff = u * 12;
      for (let w = 0; w < 12; w++) dstU32[dstOff + w] = srcU32[srcOff + w];
      remap[used[u]] = -1;
    }
    out.push({ verts: new Float32Array(buf), indices: outIdx });
  }
  return out;
}

/**
 * Partitions 20-float instance buffers by world XZ translation into grid cells
 * so frustum culling skips distant woodland and ground-detail instances.
 */
export function splitInstances(instData, cellSize = INSTANCED_CELL_SIZE) {
  const count = Math.floor(instData.length / 20);
  if (count === 0) return [];
  if (count <= INSTANCED_SPLIT_MIN_COUNT) return [instData];

  const buckets = new Map();
  for (let i = 0; i < count; i++) {
    const base = i * 20;
    const tx = instData[base + 12];
    const tz = instData[base + 14];
    const bx = Number.isFinite(tx) ? Math.floor(tx / cellSize) : 0;
    const bz = Number.isFinite(tz) ? Math.floor(tz / cellSize) : 0;
    const bucketKey = (bx + 32768) * 65536 + (bz + 32768);
    let list = buckets.get(bucketKey);
    if (!list) {
      list = [];
      buckets.set(bucketKey, list);
    }
    list.push(i);
  }
  if (buckets.size <= 1) return [instData];

  const out = [];
  for (const list of buckets.values()) {
    const cell = new Float32Array(list.length * 20);
    for (let k = 0; k < list.length; k++) {
      const src = list[k] * 20;
      cell.set(instData.subarray(src, src + 20), k * 20);
    }
    out.push(cell);
  }
  return out;
}

export function collectUnbatchedParts(root, parts, skipRotor = true, skip = null) {
  if (!root || !root.visible) return;
  root.updateMatrixWorld(true);
  const walk = obj => {
    if (!obj.visible) return;
    if (skipRotor && obj.name === "windmill-rotor") return;
    if (
      obj.isMesh &&
      !skip?.(obj) &&
      !obj.isInstancedMesh &&
      !obj.isSkinnedMesh &&
      (obj.layers.mask & 1) !== 0 &&
      obj.material &&
      !Array.isArray(obj.material) &&
      // Include the nearly opaque beacon glass. The halo and beam need a
      // separate additive pass and must stay out of the solid geometry.
      ((!obj.material.transparent && obj.renderOrder === 0) ||
       (obj.material.isMeshStandardMaterial && obj.material.transparent &&
        obj.material.opacity > .9 && obj.material.emissiveIntensity > .5)) &&
      !obj.userData?.ignorePick &&
      !obj.userData?.transient
    ) {
      const g = obj.geometry;
      const idx = g?.index ? g.index.array : null;
      parts.push([obj, idx, { worldMatrix: obj.matrixWorld, sightline: true }]);
    }
    for (const child of obj.children) walk(child);
  };
  walk(root);
}

// A TownBlocks flush replaces the children of each changed 12x12 district.
// Keep other buffers alive, even when a construction site becomes a house.
// With animate, moving building parts are instanced and follow the models' clocks.
