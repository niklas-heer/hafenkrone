// Rich vertex packing for world, foliage, terrain, road, foam, and machinery meshes.
import { identity, product } from "./transforms.mjs";
import { linearRgbFromHex } from "./color.mjs";

export const KIND_STANDARD = 0;
export const KIND_TERRAIN = 1;
export const KIND_WATER = 2;
export const KIND_HARVEST = 2; // solid crops, gone in winter (water has its own pass)
export const KIND_SHADE = 3; // needle boughs: only their shadow and mirror image show below the cards
export const KIND_FOAM = 4;
export const KIND_RIPPLE = 5;
export const KIND_CORE = 6; // the dark inside of a crown, below its leaf cards
// Stored in the glow byte. The shader paints natural stone instead of a texture.
export const ROCK_MARK = 2;
/** Bedded rock with cracks, as in a cliff. */
export const CLIFF_MARK = 2.2;
// Cloth, skin, hair and leather of people, in the order of `STUFF` in figureSculpt.ts.
const FIGURE_MARK = 230;
const FIGURE_ROUGHNESS = [.92, .6, .5, .42];
// Spare top bit of the kind nibble. Buildings dissolve in front of a followed traveller.
export const SIGHTLINE_BIT = 1 << 27;

/** Broad crowns keep a dark inside. Needle trees are open, so theirs stays hidden. */
export function coreKind(material) {
  const leaves = material?.userData?.leaves;
  if (material?.userData?.harvest) return KIND_HARVEST;
  return leaves === "needle" ? KIND_SHADE : leaves ? KIND_CORE : KIND_STANDARD;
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
    const kind = opts.kind ?? (coreKind(mat));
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
    const packed = (packMaterial(layer, roughness, mat?.userData?.rock ? (mat.userData.rock === "cliff" ? CLIFF_MARK : ROCK_MARK) : hasEmissive ? 1.0 : 0.0, kind, metalness > 0.25) |
      (bumpBits << 29) | (opts.sightline ? SIGHTLINE_BIT : 0)) >>> 0;

    const stuff = attrs.stuff?.array;
    const dressed = stuff && FIGURE_ROUGHNESS.map((rough, i) => packMaterial(layer, rough, (FIGURE_MARK + i) / 100, kind, false));

    const wm = opts.worldMatrix ? opts.worldMatrix.elements : null;
    // Upper 3x3 for transforming normals (handles uniform/non-uniform scale safely via normalize in shader)
    const m00 = wm ? wm[0] : 1, m01 = wm ? wm[4] : 0, m02 = wm ? wm[8] : 0, m03 = wm ? wm[12] : 0;
    const m10 = wm ? wm[1] : 0, m11 = wm ? wm[5] : 1, m12 = wm ? wm[9] : 0, m13 = wm ? wm[13] : 0;
    const m20 = wm ? wm[2] : 0, m21 = wm ? wm[6] : 0, m22 = wm ? wm[10] : 1, m23 = wm ? wm[14] : 0;

    const pArr = !p.isInterleavedBufferAttribute ? p.array : null;
    const nArr = n && !n.isInterleavedBufferAttribute ? n.array : null;
    const uvArr = uv && !uv.isInterleavedBufferAttribute ? uv.array : null;
    const cArr = c && !c.isInterleavedBufferAttribute ? c.array : null;

    if (pArr && (!wm || nArr) && kind !== KIND_TERRAIN && kind !== KIND_FOAM && kind !== KIND_RIPPLE) {
      const count = p.count;
      for (let j = 0; j < count; j++) {
        const d = (base + j) * 12;
        const j3 = j * 3;
        if (wm) {
          const px = pArr[j3], py = pArr[j3 + 1], pz = pArr[j3 + 2];
          f32[d] = m00 * px + m01 * py + m02 * pz + m03;
          f32[d + 1] = m10 * px + m11 * py + m12 * pz + m13;
          f32[d + 2] = m20 * px + m21 * py + m22 * pz + m23;
          const nx = nArr[j3], ny = nArr[j3 + 1], nz = nArr[j3 + 2];
          const tx = m00 * nx + m01 * ny + m02 * nz;
          const ty = m10 * nx + m11 * ny + m12 * nz;
          const tz = m20 * nx + m21 * ny + m22 * nz;
          const inv = 1 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
          f32[d + 3] = tx * inv;
          f32[d + 4] = ty * inv;
          f32[d + 5] = tz * inv;
        } else {
          f32[d] = pArr[j3];
          f32[d + 1] = pArr[j3 + 1];
          f32[d + 2] = pArr[j3 + 2];
        }
        if (!wm) {
          f32[d + 3] = nArr ? nArr[j3] : 0;
          f32[d + 4] = nArr ? nArr[j3 + 1] : 1;
          f32[d + 5] = nArr ? nArr[j3 + 2] : 0;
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
        u32[d + 11] = stuff ? dressed[stuff[j]] : packed;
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
        u32[d + 11] = stuff ? dressed[stuff[j]] : packed;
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
export function sidewalksRich(state, r, cobbleLayer) {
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

export function packInstances(mesh, swayAmp) {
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
