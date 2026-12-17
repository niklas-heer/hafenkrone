// Stream the complete scene, including districts outside today's frustum.
// Repack on edits so retired districts don't reappear in the alternative renderer.

import { identity, product } from "./transforms.mjs";
import { linearRgbFromHex } from "./color.mjs";
import { createMotion } from "./motion.mjs";

const ROLE_OPAQUE = 0;
const ROLE_TERRAIN = 1;
const ROLE_WATER = 2;
const ROLE_FOAM = 3;
const ROLE_ROAD = 4;

const WORLD_CELL_SIZE = 24;
const WORLD_SPLIT_MIN_TRIS = 256;
const INSTANCED_CELL_SIZE = 32;
const INSTANCED_SPLIT_MIN_COUNT = 16;

const TERRAIN_KEY_BASE = 0x10000000;
const ROAD_KEY_BASE = 0x20000000;
const UNBATCHED_KEY_BASE = 0x30000000;
const FOREST_INST_KEY_BASE = 0x10000000;
const NATURE_INST_KEY_BASE = 0x20000000;
const NATURE_NO_SHADOW_KEY_BASE = 0x28000000;

const KIND_STANDARD = 0;
const KIND_TERRAIN = 1;
const KIND_WATER = 2;
const KIND_FOLIAGE = 3;
const KIND_FOAM = 4;
const KIND_RIPPLE = 5;
// Spare top bit of the kind nibble. Buildings dissolve in front of a followed traveller.
const SIGHTLINE_BIT = 1 << 27;

export function pack(r, state) {
  const t = r.terrainRig;
  const all = { intersectsBox: () => true };
  const networks = new Set([...r.roadNetworks.values()].map(item => item.network));
  for (const net of networks) net.cullToFrusta(all, all);
  r.mergedTown.cull(all, null);

  const waterStart = t.terrainMesh.geometry.attributes.position.count;
  const waterEnd = waterStart + t.waterMesh.geometry.attributes.position.count;
  const parts = [[t.terrainMesh, t.terrainChunks.fullIndices],
    [t.waterMesh, t.waterMesh.geometry.index.array]];
  const add = mesh => {
    const g = mesh.geometry;
    parts.push([mesh, g.index.array.subarray(0, g.drawRange.count)]);
  };
  for (const net of networks) net.group.children.forEach(add);
  const baseCount = parts.reduce((sum, [, indices]) => sum + indices.length, 0);
  r.mergedTown.group.children.forEach(add);

  return {...geometry(parts, t), ...objects(r, state, true), baseCount, waterStart, waterEnd};
}

function paintedColor(mesh) {
  let {r,g,b} = mesh.material?.color ?? {r:1,g:1,b:1};
  const tint = mesh.userData?.tint;
  if (tint !== undefined) {
    const [red,green,blue] = linearRgbFromHex(tint);
    r *= red;
    g *= green;
    b *= blue;
  }
  return {r,g,b};
}

const swatches = new WeakMap();
function geometry(parts, t) {
  const count = parts.reduce((sum, [m]) => sum + m.geometry.attributes.position.count, 0);
  const verts = new Float32Array(count * 6);
  const indices = new Uint32Array(parts.reduce((sum, [, idx]) => sum + idx.length, 0));
  let base = 0, at = 0;
  const swatch = document.createElement("canvas");
  swatch.width = swatch.height = 1;
  const ctx = swatch.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  for (const [m, idx] of parts) {
    const {position:p, normal:n, color:c} = m.geometry.attributes;
    const paint = paintedColor(m);
    const image = m.material.map?.image;
    if (image && m !== t.terrainMesh && m !== t.waterMesh) {
      if (!swatches.has(image)) {
        ctx.clearRect(0,0,1,1);
        ctx.drawImage(image, 0,0,1,1);
        const [red,green,blue] = ctx.getImageData(0,0,1,1).data;
        swatches.set(image, linearRgbFromHex((red<<16) | (green<<8) | blue));
      }
      const [red,green,blue] = swatches.get(image);
      paint.r *= red;
      paint.g *= green;
      paint.b *= blue;
    }
    for (let j = 0; j < p.count; j++) {
      const d = (base+j)*6;
      verts[d] = p.getX(j);
      verts[d+1] = p.getY(j);
      verts[d+2] = p.getZ(j);
      const shade = .49 + .58 * Math.max(0, -.42*n.getX(j)+.8*n.getY(j)+.42*n.getZ(j));
      verts[d+3] = shade * (c ? c.getX(j) : 1) * paint.r;
      verts[d+4] = shade * (c ? c.getY(j) : 1) * paint.g;
      verts[d+5] = shade * (c ? c.getZ(j) : 1) * paint.b;
    }
    for (const i of idx) indices[at++] = base+i;
    base += p.count;
  }
  for (let i=0; i<verts.length; i++) if (!Number.isFinite(verts[i])) throw Error("Invalid vertex");
  for (let i=0; i<indices.length; i++) if (indices[i]>=count) throw Error("Invalid index");
  return {verts, indices};
}

function objects(r, state, includeFallbackTrees = true, rotors = true) {
  const props = [], fixtures = [];
  if (includeFallbackTrees) {
    for (const tile of state.tiles) {
      if (tile.terrain !== "forest" || tile.buildingId !== null) continue;
      props.push(tile.x, r.walkingHeight(tile.x, tile.y), tile.y, 2);
    }
    fixtures.push(...props);
  }
  for (const entry of r.buildingEntries.values()) {
    const {cx, groundY, cz, model, type, isSite} = entry;
    props.push(cx, groundY, cz, 3);
    if (isSite && includeFallbackTrees) fixtures.push(cx, groundY+.04, cz, 3);
    if (!rotors || type !== "windmill" || isSite) continue;
    const rotor = model.group.getObjectByName("windmill-rotor");
    if (!rotor) continue;
    rotor.updateWorldMatrix(true, false);
    const m = rotor.matrixWorld.elements;
    fixtures.push(m[12], m[13], m[14], 20 + Math.atan2(m[8], m[10]));
  }
  if (!props.every(Number.isFinite)) throw Error("Invalid props");
  return {props: new Float32Array(props), fixtures};
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function packMaterial(layer, roughness, emissive, kind, metallic) {
  const r8 = Math.round(clamp01(roughness) * 255) & 0xff;
  const e8 = Math.round(clamp01(emissive / 2.55) * 255) & 0xff;
  const flags = metallic ? 1 : 0;
  return ((layer & 0xff) | (r8 << 8) | (e8 << 16) | ((kind & 0xf) << 24) | ((flags & 0xf) << 28)) >>> 0;
}

const reliefEnabled = typeof location === "undefined" ||
  new URLSearchParams(location.search).get("relief") !== "0";

export function richGeometry(parts, textureLayer) {
  let vertCount = 0;
  let indexCount = 0;
  let overviewTotal = 0;
  let hasOverviewSplit = false;
  for (const part of parts) {
    const m = part[0];
    const idx = part[1];
    const opts = part[2];
    const p = m.geometry?.attributes?.position;
    if (!p || !p.count) continue;
    const len = idx ? idx.length : p.count;
    vertCount += p.count;
    indexCount += len;
    if (opts?.splitOverview) {
      const ov = m.geometry.userData?.overviewCount;
      const partOv = ov !== undefined ? Math.max(0, Math.min(len, ov)) : len;
      overviewTotal += partOv;
      if (partOv < len) hasOverviewSplit = true;
    } else {
      overviewTotal += len;
    }
  }
  const buf = new ArrayBuffer(vertCount * 48);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  const indices = new Uint32Array(indexCount);
  let base = 0;
  let at = 0;
  let detailAt = hasOverviewSplit ? overviewTotal : indexCount;

  for (const part of parts) {
    const [m, idx, opts = {}] = part;
    const g = m.geometry;
    const attrs = g?.attributes;
    const p = attrs?.position;
    if (!p || !p.count) continue;
    const n = attrs.normal;
    const uv = attrs.uv;
    const c = attrs.color;
    const mask = attrs.aTerrainMask;
    const wavePhase = attrs.aWavePhase;
    const coastExp = attrs.aCoastExposure;

    const mat = m.material;
    const kind = opts.kind ?? KIND_STANDARD;
    const {r:pr, g:pg, b:pb} = paintedColor(m);
    const tex = mat?.map ?? null;
    const rawBump =
      reliefEnabled &&
      kind === KIND_STANDARD &&
      !mat?.transparent &&
      opts.layer === undefined &&
      uv &&
      mat?.bumpMap &&
      (mat.bumpScale ?? 0) > 0
        ? mat.bumpMap
        : null;
    const bumpImg = rawBump?.image;
    const bumpTex =
      bumpImg && (
        (typeof HTMLCanvasElement !== "undefined" && bumpImg instanceof HTMLCanvasElement) ||
        (typeof HTMLImageElement !== "undefined" && bumpImg instanceof HTMLImageElement) ||
        (typeof ImageBitmap !== "undefined" && bumpImg instanceof ImageBitmap) ||
        (typeof OffscreenCanvas !== "undefined" && bumpImg instanceof OffscreenCanvas)
      )
        ? rawBump
        : null;
    const layer = opts.layer !== undefined ? opts.layer : textureLayer(tex, bumpTex);
    const uvTex = tex ?? (layer ? bumpTex : null);
    const repX = uvTex?.repeat?.x ?? 1;
    const repY = uvTex?.repeat?.y ?? 1;
    const offX = uvTex?.offset?.x ?? 0;
    const offY = uvTex?.offset?.y ?? 0;
    const flipY = uvTex ? uvTex.flipY !== false : false;

    const roughness = mat?.roughness ?? 0.86;
    const metalness = mat?.metalness ?? 0;
    const hasEmissive = Boolean(
      mat?.emissive &&
      (mat.emissiveIntensity ?? 0) > 0.01 &&
      (mat.emissive.r + mat.emissive.g + mat.emissive.b) > 0.05
    );
    const bumpBits = bumpTex && layer > 0
      ? Math.max(1, Math.min(7, Math.round((mat.bumpScale ?? 0) / 0.0052)))
      : 0;
    const packed = (packMaterial(layer, roughness, hasEmissive ? 1.0 : 0.0, kind, metalness > 0.25) |
      (bumpBits << 29) | (opts.sightline ? SIGHTLINE_BIT : 0)) >>> 0;

    const wm = opts.worldMatrix ? opts.worldMatrix.elements : null;
    // Upper 3x3 for transforming normals (handles uniform/non-uniform scale safely via normalize in shader)
    const m00 = wm ? wm[0] : 1, m01 = wm ? wm[4] : 0, m02 = wm ? wm[8] : 0, m03 = wm ? wm[12] : 0;
    const m10 = wm ? wm[1] : 0, m11 = wm ? wm[5] : 1, m12 = wm ? wm[9] : 0, m13 = wm ? wm[13] : 0;
    const m20 = wm ? wm[2] : 0, m21 = wm ? wm[6] : 0, m22 = wm ? wm[10] : 1, m23 = wm ? wm[14] : 0;

    const pArr = !p.isInterleavedBufferAttribute ? p.array : null;
    const nArr = n && !n.isInterleavedBufferAttribute ? n.array : null;
    const uvArr = uv && !uv.isInterleavedBufferAttribute ? uv.array : null;
    const cArr = c && !c.isInterleavedBufferAttribute ? c.array : null;

    if (pArr && !wm && kind !== KIND_TERRAIN && kind !== KIND_FOAM && kind !== KIND_RIPPLE) {
      const count = p.count;
      for (let j = 0; j < count; j++) {
        const d = (base + j) * 12;
        const j3 = j * 3;
        f32[d] = pArr[j3];
        f32[d + 1] = pArr[j3 + 1];
        f32[d + 2] = pArr[j3 + 2];
        if (nArr) {
          f32[d + 3] = nArr[j3];
          f32[d + 4] = nArr[j3 + 1];
          f32[d + 5] = nArr[j3 + 2];
        } else {
          f32[d + 3] = 0; f32[d + 4] = 1; f32[d + 5] = 0;
        }
        if (uvArr) {
          const j2 = j * 2;
          f32[d + 6] = uvArr[j2] * repX + offX;
          const vRaw = uvArr[j2 + 1] * repY + offY;
          f32[d + 7] = flipY ? 1.0 - vRaw : vRaw;
        } else {
          f32[d + 6] = 0; f32[d + 7] = 0;
        }
        if (cArr) {
          f32[d + 8] = cArr[j3] * pr;
          f32[d + 9] = cArr[j3 + 1] * pg;
          f32[d + 10] = cArr[j3 + 2] * pb;
        } else {
          f32[d + 8] = pr;
          f32[d + 9] = pg;
          f32[d + 10] = pb;
        }
        u32[d + 11] = packed;
      }
    } else {
      for (let j = 0; j < p.count; j++) {
        const d = (base + j) * 12;
        const px = p.getX(j), py = p.getY(j), pz = p.getZ(j);
        if (wm) {
          f32[d] = m00 * px + m01 * py + m02 * pz + m03;
          f32[d + 1] = m10 * px + m11 * py + m12 * pz + m13;
          f32[d + 2] = m20 * px + m21 * py + m22 * pz + m23;
        } else {
          f32[d] = px;
          f32[d + 1] = py;
          f32[d + 2] = pz;
        }

        if (kind === KIND_FOAM || kind === KIND_RIPPLE) {
          f32[d + 3] = wavePhase ? wavePhase.getX(j) : 0;
          f32[d + 4] = coastExp ? coastExp.getX(j) : 0.5;
          f32[d + 5] = opts.baseOpacity ?? 0.55;
        } else {
          const nx = n ? n.getX(j) : 0;
          const ny = n ? n.getY(j) : 1;
          const nz = n ? n.getZ(j) : 0;
          if (wm) {
            const tx = m00 * nx + m01 * ny + m02 * nz;
            const ty = m10 * nx + m11 * ny + m12 * nz;
            const tz = m20 * nx + m21 * ny + m22 * nz;
            const inv = 1 / (Math.hypot(tx, ty, tz) || 1);
            f32[d + 3] = tx * inv;
            f32[d + 4] = ty * inv;
            f32[d + 5] = tz * inv;
          } else {
            f32[d + 3] = nx;
            f32[d + 4] = ny;
            f32[d + 5] = nz;
          }
        }

        if (kind === KIND_TERRAIN) {
          const w8 = Math.round(clamp01(mask ? mask.getX(j) : 0) * 255) & 0xff;
          const s8 = Math.round(clamp01(mask ? mask.getY(j) : 0) * 255) & 0xff;
          const r8 = Math.round(clamp01(mask ? mask.getZ(j) : 0) * 255) & 0xff;
          const f8 = Math.round(clamp01(mask ? mask.getW(j) : 0) * 255) & 0xff;
          u32[d + 6] = (w8 | (s8 << 8) | (r8 << 16) | (f8 << 24)) >>> 0;
          f32[d + 7] = py;
        } else if (kind === KIND_FOAM || kind === KIND_RIPPLE) {
          f32[d + 6] = uv ? uv.getX(j) * repX + offX : 0;
          f32[d + 7] = uv ? uv.getY(j) : 0;
        } else {
          const u = uv ? uv.getX(j) * repX + offX : 0;
          const vRaw = uv ? uv.getY(j) * repY + offY : 0;
          f32[d + 6] = u;
          f32[d + 7] = flipY ? 1.0 - vRaw : vRaw;
        }

        f32[d + 8] = (c ? c.getX(j) : 1) * pr;
        f32[d + 9] = (c ? c.getY(j) : 1) * pg;
        f32[d + 10] = (c ? c.getZ(j) : 1) * pb;
        u32[d + 11] = packed;
      }
    }

    if (hasOverviewSplit && opts.splitOverview) {
      const len = idx ? idx.length : p.count;
      const ov = g.userData?.overviewCount;
      const partOv = ov !== undefined ? Math.max(0, Math.min(len, ov)) : len;
      if (idx) {
        for (let k = 0; k < partOv; k++) indices[at++] = base + idx[k];
        for (let k = partOv; k < len; k++) indices[detailAt++] = base + idx[k];
      } else {
        for (let k = 0; k < partOv; k++) indices[at++] = base + k;
        for (let k = partOv; k < len; k++) indices[detailAt++] = base + k;
      }
    } else if (idx) {
      for (let k = 0; k < idx.length; k++) indices[at++] = base + idx[k];
    } else {
      for (let k = 0; k < p.count; k++) indices[at++] = base + k;
    }
    base += p.count;
  }

  return hasOverviewSplit ? { verts: f32, indices, overviewCount: overviewTotal } : { verts: f32, indices };
}

/** Moving parts belong to their building, but people and sheep stay solid. */
export function machineryGeometry(parts, textureLayer) {
  return richGeometry(parts.map(([mesh, indices, opts]) => {
    let sightline = !mesh.name.startsWith("sheep-");
    for (let at = mesh; at && sightline; at = at.parent) sightline = !at.userData.isVillager;
    return [mesh, indices, { ...opts, sightline }];
  }), textureLayer);
}

// Two stone footways beside the wheel tracks. Leave the mouths of side
// streets open for turning carts and crossings. Reuse the road chunk lifetime.
function sidewalksRich(state, r, cobbleLayer) {
  const roads = new Set(state.buildings.filter(b => b.type === "road" && b.buildProgress >= 100)
    .map(b => b.y * 256 + b.x));
  const verts = [], indices = [];
  const packed = packMaterial(cobbleLayer, 0.92, 0.0, KIND_STANDARD, false);
  const scratch = new Float32Array(1);
  const scratchU32 = new Uint32Array(scratch.buffer);
  scratchU32[0] = packed;
  const packedFloat = scratch[0];

  for (const tile of roads) {
    const x = tile % 256, z = Math.floor(tile / 256);
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      if (roads.has(tile + dx + 256 * dz)) continue;
      const base = verts.length / 12;
      for (const offset of [.305, .465]) {
        for (const end of [-.49, .49]) {
          const px = x + dx * offset + dz * end, pz = z + dz * offset - dx * end;
          const shade = offset < .4 ? .82 : 1;
          verts.push(
            px, r.walkingHeight(px, pz) + .018, pz,
            0, 1, 0,
            px * 0.9, pz * 0.9,
            0.78 * shade, 0.72 * shade, 0.62 * shade,
            packedFloat,
          );
        }
      }
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  return { verts: new Float32Array(verts), indices: new Uint32Array(indices) };
}

function packInstances(mesh, swayAmp) {
  const count = mesh.count ?? 0;
  const out = new Float32Array(count * 20);
  const mats = mesh.instanceMatrix?.array;
  const cols = mesh.instanceColor?.array;
  if (!mats || count === 0) return out;
  for (let i = 0; i < count; i++) {
    const src = i * 16;
    const dst = i * 20;
    for (let k = 0; k < 16; k++) out[dst + k] = mats[src + k];
    if (cols) {
      out[dst + 16] = cols[i * 3];
      out[dst + 17] = cols[i * 3 + 1];
      out[dst + 18] = cols[i * 3 + 2];
    } else {
      out[dst + 16] = 1;
      out[dst + 17] = 1;
      out[dst + 18] = 1;
    }
    out[dst + 19] = swayAmp;
  }
  return out;
}

/**
 * Partitions an interleaved 12-float world mesh into XZ grid cells with
 * compacted vertex buffers (bit-exact Uint32 copy to preserve packed masks).
 */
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

function collectUnbatchedParts(root, parts, skipRotor = true, skip = null) {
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
export function stream(viewer, partition = true, animate = false, nativeCells = true) {
  function uploadTrees(key, keys, verts, indices, data) {
    // The Rust path shares the mesh and transforms across all spatial cells.
    if (partition && nativeCells && viewer.upload_tree_cells) {
      const count = viewer.upload_tree_cells(key, verts, indices, data);
      for (let i = 0; i < count; i++) keys.add(key + i);
      stats.uploads += count;
      return key + count;
    }
    for (const cell of partition ? splitInstances(data) : [data]) {
      keys.add(key);
      viewer.upload_instanced(key++, verts, indices, cell);
      stats.uploads++;
    }
    return key;
  }
  let chunks = new Map();
  const splitGroups = new Map();
  let forestKeys = new Set();
  let natureKeys = new Set();
  let layout, forestHash, occupancyHash, terrainRef, siteSig, fixtures;
  let canopyColorSig = "";
  let motionTick, motionState, planning;
  let shipRoot, sailPosition, mooring, sailVersion, tied;
  const traderInst = new Float32Array(20);
  traderInst[16] = traderInst[17] = traderInst[18] = 1;
  traderInst[19] = 0;

  // Texture atlas allocator (layer 0 = built-in solid white in Rust)
  const texSize = typeof viewer.texture_size === "function" ? viewer.texture_size() : 256;
  const texLayers = new WeakMap();
  const bumpCaches = new WeakMap();
  let nextLayer = 1;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = texCanvas.height = texSize;
  const texCtx = texCanvas.getContext("2d", { willReadFrequently: true });
  texCtx.imageSmoothingQuality = "high";

  const stats = { draws: 0, uploads: 0, triangles: 0, textures: 0 };

  function textureLayer(tex, bumpTex = null) {
    const isDrawable = src =>
      (typeof HTMLCanvasElement !== "undefined" && src instanceof HTMLCanvasElement) ||
      (typeof HTMLImageElement !== "undefined" && src instanceof HTMLImageElement) ||
      (typeof ImageBitmap !== "undefined" && src instanceof ImageBitmap) ||
      (typeof OffscreenCanvas !== "undefined" && src instanceof OffscreenCanvas);

    const img = isDrawable(tex?.image) ? tex.image : null;
    const bumpImg = isDrawable(bumpTex?.image) ? bumpTex.image : null;
    if (!img && !bumpImg) return 0;

    if (!bumpImg) {
      const cached = texLayers.get(img);
      if (cached !== undefined) return cached;
      if (nextLayer >= 64) return 0;
      texCtx.clearRect(0, 0, texSize, texSize);
      texCtx.drawImage(img, 0, 0, texSize, texSize);
      const pixels = texCtx.getImageData(0, 0, texSize, texSize).data;
      const layer = nextLayer++;
      viewer.upload_texture(layer, new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
      texLayers.set(img, layer);
      stats.textures++;
      return layer;
    }

    let entry = bumpCaches.get(bumpImg);
    if (!entry) {
      entry = { plain: undefined, maps: new WeakMap() };
      bumpCaches.set(bumpImg, entry);
    }
    const cached = img ? entry.maps.get(img) : entry.plain;
    if (cached !== undefined) return cached;
    if (nextLayer >= 64) return 0;

    texCtx.clearRect(0, 0, texSize, texSize);
    if (img) {
      texCtx.drawImage(img, 0, 0, texSize, texSize);
    } else {
      texCtx.fillStyle = "#ffffff";
      texCtx.fillRect(0, 0, texSize, texSize);
    }
    const pixels = texCtx.getImageData(0, 0, texSize, texSize).data;
    texCtx.clearRect(0, 0, texSize, texSize);
    texCtx.drawImage(bumpImg, 0, 0, texSize, texSize);
    const bumpPixels = texCtx.getImageData(0, 0, texSize, texSize).data;
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i + 3] = bumpPixels[i];
    }
    const layer = nextLayer++;
    viewer.upload_texture(layer, new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
    if (img) entry.maps.set(img, layer);
    else entry.plain = layer;
    stats.textures++;
    return layer;
  }

  const motion = animate ? createMotion(viewer, machineryGeometry, textureLayer, stats) : null;

  function update(r, state, frame, district) {
    const start = performance.now();
    const before = stats.uploads;
    const t = r.terrainRig;
    const next = new Map();
    // Two islands can have the same topology version and building layout.
    if (terrainRef !== t) splitGroups.clear();

    function syncWorld(key, version, role, build) {
      let chunk = chunks.get(key);
      if (!chunk || chunk.version !== version) {
        const { verts, indices, overviewCount } = build();
        if (indices.length) {
          viewer.upload_world(key, verts, indices, role);
          if (overviewCount !== undefined && overviewCount < indices.length) {
            viewer.set_world_overview?.(key, overviewCount);
          }
        } else {
          viewer.remove_world(key);
        }
        chunk = { version, triangles: indices.length / 3 };
        stats.uploads++;
      }
      next.set(key, chunk);
    }

    function syncWorldSplit(baseKey, version, role, build) {
      const prev = splitGroups.get(baseKey);
      if (prev && prev.version === version) {
        for (const entry of prev.entries) next.set(entry.key, entry.chunk);
        return;
      }
      const { verts, indices } = build();
      const entries = [];
      function record(key, triangles) {
        const chunk = { version, triangles };
        next.set(key, chunk);
        entries.push({ key, chunk });
        stats.uploads++;
      }
      if (partition && nativeCells && viewer.upload_world_cells) {
        const counts = viewer.upload_world_cells(baseKey, verts, indices, role);
        for (let i = 0; i < counts.length; i++) record(baseKey+i, counts[i]);
      } else {
        const parts = partition ? splitWorldGeometry(verts, indices) : [{verts, indices}];
        for (const [i, part] of parts.entries()) {
          viewer.upload_world(baseKey+i, part.verts, part.indices, role);
          record(baseKey+i, part.indices.length/3);
        }
      }
      splitGroups.set(baseKey, { version, entries });
    }

    // 1. Terrain, Water & Coastal Surf/Foam (synced on terrain rebuild or seasonal recolor)
    if (t) {
      const terrainColorVersion = t.terrainMesh?.geometry?.attributes?.color?.version ?? 0;
      syncWorldSplit(TERRAIN_KEY_BASE, terrainColorVersion, ROLE_TERRAIN, () => {
        const full = t.terrainChunks?.fullIndices ?? t.terrainMesh.geometry.index.array;
        return richGeometry([[t.terrainMesh, full, { kind: KIND_TERRAIN }]], textureLayer);
      });
      syncWorld(3, t, ROLE_WATER, () =>
        richGeometry([[t.waterMesh, t.waterMesh.geometry.index.array, { kind: KIND_WATER }]], textureLayer)
      );
      syncWorld(4, t, ROLE_FOAM, () => {
        const foamParts = [];
        if (t.foamMesh?.geometry?.index) {
          foamParts.push([
            t.foamMesh,
            t.foamMesh.geometry.index.array,
            { kind: KIND_FOAM, layer: textureLayer(t.foamTexture), baseOpacity: 0.66 },
          ]);
        }
        if (t.rippleMesh?.geometry?.index) {
          foamParts.push([
            t.rippleMesh,
            t.rippleMesh.geometry.index.array,
            { kind: KIND_RIPPLE, layer: textureLayer(t.rippleTexture), baseOpacity: 0.44 },
          ]);
        }
        return richGeometry(foamParts, textureLayer);
      });
    }

    // 2. Road networks (with real cobblestone/dirt textures; flat on terrain, never cast shadows)
    syncWorldSplit(ROAD_KEY_BASE, r.roadTopologyVersion, ROLE_ROAD, () => {
      const parts = [], all = { intersectsBox: () => true };
      const networks = new Set([...r.roadNetworks.values()].map(item => item.network));
      for (const net of networks) {
        net.cullToFrusta?.(all, all);
        for (const m of net.group.children) {
          const g = m.geometry;
          parts.push([m, g.index.array.subarray(0, g.drawRange.count)]);
        }
      }
      return richGeometry(parts, textureLayer);
    });

    // 3. District stone footways (textured with cobblestone; flat on terrain)
    if (district) {
      const cobbleLayer = textureLayer(r.mats?.cobble?.map);
      syncWorld(0xffffffff, r.roadTopologyVersion, ROLE_ROAD, () => sidewalksRich(state, r, cobbleLayer));
    }

    // 4. Incremental town blocks (unchanged blocks stay on the GPU)
    for (const { mesh } of r.blocks.entries()) {
      if (mesh.children.length) {
        syncWorld(mesh.id + 10, mesh.children[0], ROLE_OPAQUE, () =>
          richGeometry(mesh.children.map(m => [m, m.geometry.index.array, { sightline: true, splitOverview: true }]), textureLayer)
        );
      }
    }

    // 5. Unbatched building meshes (construction sites, small buildings, piers, landmarks)
    if (motion && (motionState !== state || terrainRef !== t || layout !== r.lastBuildingLayoutHash || r.hasConstructionSites)) {
      motion.sync(r, state);
      motionTick = state.tick;
      motionState = state;
    }
    let curSiteSig = `${r.lastBuildingLayoutHash}:${r.honorMask}:${r.buildingGroup?.children?.length ?? 0}`;
    if (r.hasConstructionSites) {
      for (const entry of r.buildingEntries.values()) {
        if (entry.isSite) curSiteSig += `:${entry.x},${entry.y}`;
      }
    }
    syncWorldSplit(UNBATCHED_KEY_BASE, curSiteSig, ROLE_OPAQUE, () => {
      const parts = [];
      collectUnbatchedParts(r.buildingGroup, parts, true, motion?.claims);
      if (!stats.effects) collectUnbatchedParts(r.honors?.group, parts, false);
      return richGeometry(parts, textureLayer);
    });

    // The renderer stores the island clock of the current frame here. It stands
    // still on pause. With ?cpu=legacy it stays NaN and Three poses the models.
    motion?.pose(r, r.crowdCacheTimeSec, r.crowdCacheHour);

    for (const key of chunks.keys()) {
      if (!next.has(key)) viewer.remove_world(key);
    }

    // 6. Ground wear (courtyard paving & worn earth around buildings)
    if (t?.groundWear?.image?.data && (terrainRef !== t || layout !== r.lastBuildingLayoutHash || siteSig !== curSiteSig)) {
      const gw = t.groundWear.image;
      viewer.upload_ground_wear(gw.width, gw.height, gw.data);
    }

    // 7. Real sculpted GPU-instanced forest trees & natural ground details
    let curCanopySig = "";
    const canopies = r.forestLayer?.canopyGroup?.children;
    if (canopies) {
      for (let i = 0; i < canopies.length; i++) {
        curCanopySig += `${canopies[i].geometry?.attributes?.color?.version ?? 0},`;
      }
    }
    const forestChanged =
      terrainRef !== t ||
      forestHash !== r.forestHash ||
      planning !== r.forestPlanning ||
      canopyColorSig !== curCanopySig;
    const natureChanged = terrainRef !== t || occupancyHash !== r.occupancyHash;
    if (forestChanged) {
      const all = { intersectsBox: () => true };
      const nextForest = new Set();
      let key = FOREST_INST_KEY_BASE;

      if (r.forestLayer) {
        r.forestLayer.cullToFrusta?.(all, all);
        const seen = new Set();
        const addForestGroup = (grp, isCanopy) => {
          if (!grp) return;
          grp.traverse(obj => {
            if (!obj.isInstancedMesh || seen.has(obj)) return;
            seen.add(obj);
            const kind = isCanopy || obj.name.includes("foliage") ? KIND_FOLIAGE : KIND_STANDARD;
            const sway = kind === KIND_FOLIAGE ? 0.024 : 0.0;
            const { verts, indices } = richGeometry([[obj, obj.geometry.index?.array ?? null, { kind }]], textureLayer);
            if (!indices.length) return;
            key = uploadTrees(key, nextForest, verts, indices, packInstances(obj, sway));
          });
        };
        addForestGroup(r.forestLayer.group, false);
        addForestGroup(r.forestLayer.canopyGroup, true);
      }

      for (const oldKey of forestKeys) {
        if (!nextForest.has(oldKey)) viewer.remove_instanced(oldKey);
      }
      forestKeys = nextForest;
      forestHash = r.forestHash;
      planning = r.forestPlanning;
      canopyColorSig = curCanopySig;
    }

    if (natureChanged) {
      const all = { intersectsBox: () => true };
      const nextNature = new Set();
      let shadowKey = NATURE_INST_KEY_BASE;
      let plainKey = NATURE_NO_SHADOW_KEY_BASE;

      if (r.natureLayer?.group) {
        r.natureLayer.cullToFrusta?.(all, all);
        const swaySet = new Set(r.natureLayer.swayMeshes ?? []);
        r.natureLayer.group.traverse(obj => {
          if (!obj.isInstancedMesh) return;
          const sway = swaySet.has(obj) ? 0.015 : 0.0;
          const kind = sway > 0 ? KIND_FOLIAGE : KIND_STANDARD;
          const { verts, indices } = richGeometry([[obj, obj.geometry.index?.array ?? null, { kind }]], textureLayer);
          if (!indices.length) return;
          if (obj.castShadow) {
            shadowKey = uploadTrees(shadowKey, nextNature, verts, indices, packInstances(obj, sway));
          } else {
            plainKey = uploadTrees(plainKey, nextNature, verts, indices, packInstances(obj, sway));
          }
        });
      }

      for (const oldKey of natureKeys) {
        if (!nextNature.has(oldKey)) viewer.remove_instanced(oldKey);
      }
      natureKeys = nextNature;
      occupancyHash = r.occupancyHash;
    }

    // Keep the hull in local space. The same model changes shape when the
    // crew gathers the sails and attaches the gangplank at the quay.
    if (r.traderShip?.group) {
      const shipGroup = r.traderShip.group;
      if (shipGroup.visible && shipRoot !== shipGroup) {
        sailPosition = shipGroup.getObjectByName("trader-main")?.geometry.attributes.position;
        mooring = shipGroup.getObjectByName("trader-mooring");
      }
      if (!shipGroup.visible) {
        if (shipRoot) viewer.remove_instanced(900);
        shipRoot = undefined;
      } else if (shipRoot !== shipGroup || sailVersion !== sailPosition?.version || tied !== mooring?.visible) {
        shipGroup.updateMatrixWorld(true);
        const parts = [];
        shipGroup.traverseVisible(obj => {
          if (
            obj.isMesh &&
            !obj.isInstancedMesh &&
            obj.material &&
            !Array.isArray(obj.material) &&
            !obj.material.transparent
          ) {
            const localMat = { elements: identity() };
            for (let part = obj; part !== shipGroup; part = part.parent) {
              product(localMat.elements,part.matrix.elements,localMat.elements);
            }
            parts.push([obj, obj.geometry?.index?.array ?? null, { worldMatrix: localMat }]);
          }
        });
        const { verts, indices } = richGeometry(parts, textureLayer);
        if (indices.length) {
          traderInst.set(shipGroup.matrixWorld.elements, 0);
          viewer.upload_instanced(900, verts, indices, traderInst);
          shipRoot = shipGroup;
          sailVersion = sailPosition?.version;
          tied = mooring?.visible;
          stats.uploads++;
        }
      } else {
        shipGroup.updateMatrixWorld(true);
        traderInst.set(shipGroup.matrixWorld.elements, 0);
        viewer.update_instances(900, traderInst);
      }
    }

    const changed = before !== stats.uploads || chunks.size !== next.size || terrainRef !== t;
    chunks = next;
    terrainRef = t;
    siteSig = curSiteSig;

    if (changed || layout !== r.lastBuildingLayoutHash || !fixtures) {
      fixtures = objects(r, state, !r.forestLayer, !motion).fixtures;
      layout = r.lastBuildingLayoutHash;
      stats.uploadMs = performance.now() - start;
      stats.triangles = [...chunks.values()].reduce((sum, c) => sum + c.triangles, 0);
    }

    return fixtures;
  }

  return { update, stats, textureLayer };
}

export function project(camera) {
  return product(new Array(16), camera.projectionMatrix.elements, camera.matrixWorldInverse.elements);
}
