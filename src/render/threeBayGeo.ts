import * as THREE from "#island-scene";
import type { PaintedMaterialBank } from "./threeTextures.ts";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function configureEffectTexture(
  tex: THREE.DataTexture,
  wrapS: THREE.Wrapping = THREE.ClampToEdgeWrapping,
): THREE.DataTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface PorpoiseGeometryData {
  geometry: THREE.BufferGeometry;
  basePositions: Float32Array;
}

/**
 * Builds a sleek, organic harbor porpoise mesh (+Z forward, +Y dorsal up) with a
 * multi-station lofted fusiform body, gracefully curved falcate dorsal fin, swept
 * pectoral flippers, notched crescent tail flukes, and painterly countershaded
 * vertex colors. Returns rest-pose positions for zero-allocation spine flexing.
 */
export function createPorpoiseGeometry(): PorpoiseGeometryData {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const col = new THREE.Color();

  const dorsalDark = new THREE.Color().setRGB(0.15, 0.25, 0.34, THREE.SRGBColorSpace);
  const flankSlate = new THREE.Color().setRGB(0.34, 0.47, 0.56, THREE.SRGBColorSpace);
  const bellyPearl = new THREE.Color().setRGB(0.82, 0.87, 0.89, THREE.SRGBColorSpace);
  const finDark = new THREE.Color().setRGB(0.13, 0.22, 0.3, THREE.SRGBColorSpace);

  const pushVert = (x: number, y: number, z: number, c: THREE.Color): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    return idx;
  };

  // Lengthwise stations from snout (+0.68) to tail-stock base (-0.54)
  const stations: ReadonlyArray<{ z: number; cy: number; rx: number; ry: number }> = [
    { z: 0.64, cy: -0.014, rx: 0.024, ry: 0.022 },
    { z: 0.57, cy: -0.008, rx: 0.056, ry: 0.052 },
    { z: 0.48, cy: 0.006, rx: 0.088, ry: 0.086 },
    { z: 0.36, cy: 0.018, rx: 0.112, ry: 0.114 },
    { z: 0.22, cy: 0.024, rx: 0.124, ry: 0.132 },
    { z: 0.06, cy: 0.024, rx: 0.122, ry: 0.134 },
    { z: -0.1, cy: 0.016, rx: 0.106, ry: 0.12 },
    { z: -0.24, cy: 0.004, rx: 0.08, ry: 0.096 },
    { z: -0.36, cy: -0.008, rx: 0.052, ry: 0.07 },
    { z: -0.46, cy: -0.016, rx: 0.032, ry: 0.044 },
    { z: -0.54, cy: -0.02, rx: 0.022, ry: 0.026 },
  ];

  const radialSegs = 12;
  const noseTipIdx = pushVert(0, -0.018, 0.685, dorsalDark);
  const ringStarts: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s]!;
    ringStarts.push(positions.length / 3);
    const along = s / (stations.length - 1);
    for (let k = 0; k < radialSegs; k++) {
      const a = (k / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Slight teardrop fullness on upper back, gently flattened lower keel
      const yShape = sa > 0 ? sa * (1 + 0.08 * (1 - along)) : sa * 0.94;
      const x = ca * st.rx;
      const y = st.cy + yShape * st.ry;

      // Painterly harbor-porpoise countershading with subtle curved flank wave
      const flankLine = -0.1 + 0.18 * Math.sin(along * Math.PI * 1.15);
      if (sa >= flankLine) {
        const t = smoothstep(flankLine, 0.85, sa);
        col.copy(flankSlate).lerp(dorsalDark, t);
      } else {
        const t = smoothstep(flankLine, -0.85, sa);
        col.copy(flankSlate).lerp(bellyPearl, t * (1 - along * 0.35));
      }
      pushVert(x, y, st.z, col);
    }
  }

  const tailTipIdx = pushVert(0, -0.022, -0.575, finDark);

  // Nose fan (outward winding around +Z)
  const firstRing = ringStarts[0]!;
  for (let k = 0; k < radialSegs; k++) {
    const kn = (k + 1) % radialSegs;
    indices.push(noseTipIdx, firstRing + k, firstRing + kn);
  }
  // Fusiform loft bands
  for (let s = 0; s < ringStarts.length - 1; s++) {
    const r0 = ringStarts[s]!;
    const r1 = ringStarts[s + 1]!;
    for (let k = 0; k < radialSegs; k++) {
      const kn = (k + 1) % radialSegs;
      indices.push(r0 + k, r1 + k, r1 + kn, r0 + k, r1 + kn, r0 + kn);
    }
  }
  // Tail cap
  const lastRing = ringStarts[ringStarts.length - 1]!;
  for (let k = 0; k < radialSegs; k++) {
    const kn = (k + 1) % radialSegs;
    indices.push(tailTipIdx, lastRing + kn, lastRing + k);
  }

  // Sculpted 3D falcate dorsal fin (4 swept airfoil rings + soft rounded tip)
  const dorsalRings: ReadonlyArray<{ y: number; zLead: number; zTrail: number; thick: number }> = [
    { y: 0.118, zLead: 0.1, zTrail: -0.145, thick: 0.022 },
    { y: 0.172, zLead: 0.015, zTrail: -0.155, thick: 0.017 },
    { y: 0.222, zLead: -0.068, zTrail: -0.168, thick: 0.012 },
    { y: 0.258, zLead: -0.132, zTrail: -0.19, thick: 0.006 },
  ];
  const dRingStarts: number[] = [];
  for (let r = 0; r < dorsalRings.length; r++) {
    const dr = dorsalRings[r]!;
    const zMid = dr.zLead * 0.56 + dr.zTrail * 0.44;
    dRingStarts.push(positions.length / 3);
    // 4-point diamond airfoil around the fin perimeter: lead, right, trail, left
    pushVert(0, dr.y, dr.zLead, finDark);
    pushVert(dr.thick, dr.y, zMid, dorsalDark);
    pushVert(0, dr.y, dr.zTrail, finDark);
    pushVert(-dr.thick, dr.y, zMid, dorsalDark);
  }
  const dorsalTip = pushVert(0, 0.272, -0.188, finDark);
  for (let r = 0; r < dRingStarts.length - 1; r++) {
    const a0 = dRingStarts[r]!;
    const a1 = dRingStarts[r + 1]!;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      indices.push(a0 + k, a0 + kn, a1 + kn, a0 + k, a1 + kn, a1 + k);
    }
  }
  const topD = dRingStarts[dRingStarts.length - 1]!;
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) % 4;
    indices.push(topD + k, topD + kn, dorsalTip);
  }

  // Helper for symmetric swept fins (pectoral flippers & crescent tail flukes)
  const addSweptFoil = (
    slices: ReadonlyArray<{ x: number; y: number; zLead: number; zTrail: number; thickY: number }>,
    tip: { x: number; y: number; z: number },
    mirrorX: 1 | -1,
  ): void => {
    const starts: number[] = [];
    for (let r = 0; r < slices.length; r++) {
      const sl = slices[r]!;
      const zMid = sl.zLead * 0.58 + sl.zTrail * 0.42;
      const sx = sl.x * mirrorX;
      starts.push(positions.length / 3);
      pushVert(sx, sl.y, sl.zLead, finDark);
      pushVert(sx, sl.y + sl.thickY, zMid, dorsalDark);
      pushVert(sx, sl.y, sl.zTrail, finDark);
      pushVert(sx, sl.y - sl.thickY * 0.85, zMid, flankSlate);
    }
    const tipIdx = pushVert(tip.x * mirrorX, tip.y, tip.z, finDark);
    for (let r = 0; r < starts.length - 1; r++) {
      const a0 = starts[r]!;
      const a1 = starts[r + 1]!;
      for (let k = 0; k < 4; k++) {
        const kn = (k + 1) % 4;
        if (mirrorX > 0) {
          indices.push(a0 + k, a1 + kn, a0 + kn, a0 + k, a1 + k, a1 + kn);
        } else {
          indices.push(a0 + k, a0 + kn, a1 + kn, a0 + k, a1 + kn, a1 + k);
        }
      }
    }
    const last = starts[starts.length - 1]!;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      if (mirrorX > 0) {
        indices.push(last + k, tipIdx, last + kn);
      } else {
        indices.push(last + k, last + kn, tipIdx);
      }
    }
  };

  // Swept pectoral flippers (port & starboard)
  const flipperSlices = [
    { x: 0.088, y: -0.058, zLead: 0.24, zTrail: 0.09, thickY: 0.015 },
    { x: 0.168, y: -0.094, zLead: 0.15, zTrail: 0.018, thickY: 0.011 },
    { x: 0.238, y: -0.125, zLead: 0.045, zTrail: -0.042, thickY: 0.006 },
  ];
  const flipperTip = { x: 0.275, y: -0.142, z: -0.055 };
  addSweptFoil(flipperSlices, flipperTip, 1);
  addSweptFoil(flipperSlices, flipperTip, -1);

  // Swept crescent horizontal tail flukes with central caudal notch
  const flukeSlices = [
    { x: 0.012, y: -0.02, zLead: -0.495, zTrail: -0.578, thickY: 0.014 },
    { x: 0.108, y: -0.024, zLead: -0.535, zTrail: -0.642, thickY: 0.011 },
    { x: 0.205, y: -0.028, zLead: -0.602, zTrail: -0.678, thickY: 0.006 },
  ];
  const flukeTip = { x: 0.272, y: -0.032, z: -0.692 };
  addSweptFoil(flukeSlices, flukeTip, 1);
  addSweptFoil(flukeSlices, flukeTip, -1);

  const posArr = new Float32Array(positions);
  const basePositions = new Float32Array(posArr);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, basePositions };
}

/**
 * Dynamically curves a porpoise's spine along its leap arch and adds a subtle tail
 * fluke propulsion beat with zero per-frame heap allocations.
 */
export function flexPorpoiseGeometry(
  geometry: THREE.BufferGeometry,
  basePositions: Float32Array,
  arch: number,
  tailBeat: number,
): void {
  const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const invLen = 1 / 0.685;

  for (let i = 0; i < arr.length; i += 3) {
    const bx = basePositions[i]!;
    const by = basePositions[i + 1]!;
    const bz = basePositions[i + 2]!;
    const nz = bz * invLen; // [-1, 1]
    // Parabolic arch: positive arch bends snout and tail downward over a leap crest
    const archDy = -arch * nz * nz;
    const slope = -2 * arch * nz * invLen;
    // Aft-weighted vertical fluke propulsion beat
    const tailWeight = nz < 0 ? nz * nz : 0;
    const tailDy = tailBeat * tailWeight;

    arr[i] = bx;
    arr[i + 1] = by + archDy + tailDy;
    arr[i + 2] = bz - by * slope * 0.32;
  }
  posAttr.needsUpdate = true;

  // Zero-allocation indexed smooth normal recomputation (reuses existing normal Float32Array)
  const normAttr = geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const indexAttr = geometry.getIndex();
  if (normAttr && indexAttr) {
    const nArr = normAttr.array as Float32Array;
    const idx = indexAttr.array;
    nArr.fill(0);
    for (let i = 0; i < idx.length; i += 3) {
      const a3 = idx[i]! * 3;
      const b3 = idx[i + 1]! * 3;
      const c3 = idx[i + 2]! * 3;
      const ax = arr[a3]!;
      const ay = arr[a3 + 1]!;
      const az = arr[a3 + 2]!;
      const abx = arr[b3]! - ax;
      const aby = arr[b3 + 1]! - ay;
      const abz = arr[b3 + 2]! - az;
      const acx = arr[c3]! - ax;
      const acy = arr[c3 + 1]! - ay;
      const acz = arr[c3 + 2]! - az;
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      nArr[a3] = nArr[a3]! + nx;
      nArr[a3 + 1] = nArr[a3 + 1]! + ny;
      nArr[a3 + 2] = nArr[a3 + 2]! + nz;
      nArr[b3] = nArr[b3]! + nx;
      nArr[b3 + 1] = nArr[b3 + 1]! + ny;
      nArr[b3 + 2] = nArr[b3 + 2]! + nz;
      nArr[c3] = nArr[c3]! + nx;
      nArr[c3 + 1] = nArr[c3 + 1]! + ny;
      nArr[c3 + 2] = nArr[c3 + 2]! + nz;
    }
    for (let i = 0; i < nArr.length; i += 3) {
      const nx = nArr[i]!;
      const ny = nArr[i + 1]!;
      const nz = nArr[i + 2]!;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        const inv = 1 / len;
        nArr[i] = nx * inv;
        nArr[i + 1] = ny * inv;
        nArr[i + 2] = nz * inv;
      }
    }
    normAttr.needsUpdate = true;
  }
}

/** Waterline half-beam of `cog.obj` along local +X (bow at +1.58, stern at -1.52). */
export function cogWaterlineHalfBeam(x: number): number {
  if (x >= 1.58) return 0.03;
  if (x >= 1.25) return 0.03 + ((1.58 - x) / 0.33) * 0.22;
  if (x >= 0.75) return 0.25 + ((1.25 - x) / 0.5) * 0.21;
  if (x >= 0.25) return 0.46 + ((0.75 - x) / 0.5) * 0.115;
  if (x >= -0.5) return 0.575 - ((0.25 - x) / 0.75) * 0.04;
  if (x >= -1.25) return 0.535 - ((-0.5 - x) / 0.75) * 0.29;
  if (x >= -1.52) return Math.max(0.04, 0.245 - ((-1.25 - x) / 0.27) * 0.205);
  return 0.04;
}

/**
 * Builds a hull-hugging V-curved sea-foam bow wave collar aligned directly to `cog.obj`'s
 * waterline (+X bow stem back along both bow cheeks), plus a gentle stern wash apron.
 */
export function createBowFoamGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const stations = 12;
  const xStart = 1.66;
  const xEnd = -0.15;

  for (const side of [-1, 1] as const) {
    const baseVert = positions.length / 3;
    for (let i = 0; i <= stations; i++) {
      const t = i / stations; // 0 = bow tip, 1 = midship shoulder
      const x = xStart + (xEnd - xStart) * t;
      const beam = cogWaterlineHalfBeam(x);
      // Foam cushion hugs tight at the stem and fans gracefully into a curved shoulder wave
      const innerZ = side * Math.max(0.0, beam - 0.035);
      const flare = 0.22 + 0.44 * Math.pow(t, 0.85) + 0.08 * Math.sin(t * Math.PI);
      const outerZ = side * (beam + flare);
      // Slight crest rise right at the stem cutting through water
      const innerY = 0.068 * (1 - t * 0.48) + 0.026;
      const outerY = 0.022 + 0.012 * (1 - t);

      const u = t;
      const endFade = smoothstep(0, 0.1, t) * (1 - smoothstep(0.82, 1.0, t));
      const innerShade = 0.88 + 0.12 * endFade;
      const outerShade = 0.78 + 0.14 * endFade;

      positions.push(x, innerY, innerZ, x - 0.06 * t, outerY, outerZ);
      uvs.push(u, 0.16, u, 0.88);
      colors.push(
        innerShade,
        innerShade,
        innerShade,
        outerShade * 0.92,
        outerShade * 0.98,
        outerShade,
      );
    }
    for (let i = 0; i < stations; i++) {
      const v0 = baseVert + i * 2;
      const v1 = v0 + 1;
      const v2 = v0 + 2;
      const v3 = v0 + 3;
      if (side > 0) {
        indices.push(v0, v1, v2, v2, v1, v3);
      } else {
        indices.push(v0, v2, v1, v2, v3, v1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gently cambered broken froth patch geometry (length along +X, width along Z)
 * for the twin trailing Kelvin wake arms.
 */
export function createWakePlumeGeometry(): THREE.BufferGeometry {
  const segsX = 6;
  const segsZ = 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segsZ; iz++) {
    const v = iz / segsZ;
    const zNorm = v * 2 - 1;
    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const xNorm = u * 2 - 1;
      // Taper width organically toward head and tail of each froth streak
      const widthEnv = Math.sin(u * Math.PI);
      const halfW = 0.3 * (0.38 + 0.62 * widthEnv);
      const x = xNorm * 0.6;
      const z = zNorm * halfW + Math.sin(u * Math.PI) * 0.05;
      const y = (1 - zNorm * zNorm) * widthEnv * 0.018;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }
  const stride = segsX + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted outward-curling foam scroll/tendril geometry (curves cleanly in XZ like a
 * peeling Kelvin-wave crest curl, tapering softly to a feathery tip).
 */
export function createWakeCurlGeometry(): THREE.BufferGeometry {
  const segs = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    // Spiral-arc curl peeling outward (+Z) and aft (-X)
    const theta = t * Math.PI * 0.92;
    const r = 0.42 - t * 0.16;
    const cx = 0.24 - Math.sin(theta) * r;
    const cz = (1 - Math.cos(theta)) * r;
    // Tangent along the curl for perpendicular ribbon width
    const tx = -Math.cos(theta);
    const tz = Math.sin(theta);
    const nx = -tz;
    const nz = tx;
    const halfW = 0.145 * Math.sin(t * Math.PI * 0.92 + 0.12) * (1 - t * 0.42);
    const crestY = 0.016 * Math.sin(t * Math.PI);

    positions.push(
      cx - nx * halfW,
      crestY * 0.4,
      cz - nz * halfW,
      cx + nx * halfW,
      crestY,
      cz + nz * halfW,
    );
    uvs.push(t, 0.08, t, 0.92);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Feathered concentric splash-ring annulus on XZ with a subtly lifted foamy crest rim.
 */
export function createSplashRingGeometry(): THREE.BufferGeometry {
  const segs = 24;
  const innerR = 0.34;
  const midR = 0.68;
  const outerR = 1.0;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const a = u * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    positions.push(
      ca * innerR,
      0.004,
      sa * innerR,
      ca * midR,
      0.024,
      sa * midR,
      ca * outerR,
      0.004,
      sa * outerR,
    );
    uvs.push(u, 0, u, 0.5, u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const b = i * 3;
    const n = (i + 1) * 3;
    indices.push(b, b + 1, n, n, b + 1, n + 1);
    indices.push(b + 1, b + 2, n + 1, n + 1, b + 2, n + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Delicate arched water-spray crown ribbon rising outward along +Z and arcing in +Y
 * for porpoise breach/plunge crowns and subtle underway bow spray.
 */
export function createSprayArcGeometry(): THREE.BufferGeometry {
  const segs = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * 0.44;
    const y = Math.sin(t * Math.PI * 0.88) * 0.28;
    const halfW = 0.065 + 0.095 * Math.sin(t * Math.PI);
    positions.push(-halfW, y, z, halfW, y, z);
    uvs.push(0, t, 1, t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Elongated horizontal water-glint ribbon aligned along local X on the XZ water surface. */
export function createGlimmerRibbonGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.0, 0.28);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Builds a small, tasteful Hanseatic coopered-cask channel buoy (Seezeichen) using the
 * shared PaintedMaterialBank so it harmonizes with the Kontor and merchant ships.
 */
export function createChannelBuoyGroup(
  mats: PaintedMaterialBank,
  accentMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  g.name = "bay-channel-buoy";

  // Coopered oak barrel float resting naturally at waterline
  const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.165, 0.34, 9), mats.woodPlank);
  cask.position.y = 0.06;
  cask.castShadow = true;
  cask.receiveShadow = true;
  g.add(cask);

  // Dark iron/tarred binding hoops
  const hoopGeo = new THREE.CylinderGeometry(0.168, 0.168, 0.036, 9);
  const lowHoop = new THREE.Mesh(hoopGeo, mats.woodDark);
  lowHoop.position.y = 0.02;
  const highHoop = new THREE.Mesh(new THREE.CylinderGeometry(0.154, 0.154, 0.034, 9), mats.woodDark);
  highHoop.position.y = 0.165;
  g.add(lowHoop, highHoop);

  // Slender wooden spar mast
  const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.56, 6), mats.timberLog);
  spar.position.y = 0.44;
  spar.castShadow = true;
  g.add(spar);

  // Painted Hanseatic maritime cone topmark
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.088, 0.16, 7), accentMat);
  cone.position.y = 0.58;
  cone.castShadow = true;
  g.add(cone);

  // Tiny brass lantern cap that softly kindles at dusk & night via shared windowGlow
  const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.09, 6), mats.windowGlow);
  lanternGlass.position.y = 0.72;
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.052, 6), mats.gold);
  lanternCap.position.y = 0.79;
  g.add(lanternGlass, lanternCap);

  return g;
}

/**
 * Synthesizes a soft, lacy sea-foam texture with organic frothy voids and feathered edges
 * (zero DOM dependency, safe in headless tests).
 */
export function createFoamCurlTexture(seed = 71): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / (size - 1);

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    const edgeV = smoothstep(0.0, 0.24, v) * (1 - smoothstep(0.76, 1.0, v));
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const edgeU = smoothstep(0.0, 0.16, u) * (1 - smoothstep(0.84, 1.0, u));
      const envelope = edgeU * edgeV;

      const nLarge = valueNoise(u * 6.5, v * 5.0, seed);
      const nMed = valueNoise(u * 14.0 + nLarge * 1.4, v * 12.0 - nLarge * 1.2, seed + 19);
      const nFine = valueNoise(u * 28.0, v * 26.0, seed + 43);

      // Lacy broken froth: bright webbed ridges with delicate translucent water pockets
      const web = 1 - Math.abs(nMed - 0.5) * 2.0;
      const froth = clamp(nLarge * 0.42 + web * 0.44 + nFine * 0.26 - 0.18, 0, 1);
      const alpha = clamp(Math.pow(froth, 1.15) * envelope * 1.35, 0, 1);
      const luma = 232 + froth * 23;

      const idx = (y * size + x) * 4;
      pixels[idx] = clampByte(luma * 0.96);
      pixels[idx + 1] = clampByte(luma * 0.99);
      pixels[idx + 2] = clampByte(luma);
      pixels[idx + 3] = clampByte(alpha * 255);
    }
  }

  return configureEffectTexture(new THREE.DataTexture(pixels, size, size));
}

/**
 * Synthesizes an organic feathered foam splash-ring texture (u = circumference, v = radius)
 * with double-ripple softness and delicate frothy breakup.
 */
export function createSplashRingTexture(seed = 131): THREE.DataTexture {
  const w = 128;
  const h = 64;
  const pixels = new Uint8Array(w * h * 4);
  const invW = 1 / w;
  const invH = 1 / (h - 1);

  for (let y = 0; y < h; y++) {
    const v = y * invH; // 0 = inner edge, 1 = outer edge
    // Primary crisp foamy crest around v=0.58 + delicate trailing inner ripple at v=0.26
    const outerCrest = Math.exp(-Math.pow((v - 0.58) / 0.17, 2));
    const innerCrest = Math.exp(-Math.pow((v - 0.26) / 0.12, 2)) * 0.48;
    const edgeFade = smoothstep(0.0, 0.12, v) * (1 - smoothstep(0.86, 1.0, v));

    for (let x = 0; x < w; x++) {
      const a = x * invW * Math.PI * 2;
      // Periodic sampling around circumference so u wraps seamlessly
      const nx = Math.cos(a) * 3.2 + 5.0;
      const ny = Math.sin(a) * 3.2 + 5.0;
      const breakup = valueNoise(nx * 1.8, ny * 1.8 + v * 4.5, seed);
      const fine = valueNoise(nx * 4.2, ny * 4.2 + v * 8.0, seed + 29);

      const alpha = clamp((outerCrest * (0.58 + breakup * 0.52) + innerCrest * (0.6 + fine * 0.4)) * edgeFade, 0, 1);
      const idx = (y * w + x) * 4;
      pixels[idx] = 244;
      pixels[idx + 1] = 251;
      pixels[idx + 2] = 255;
      pixels[idx + 3] = clampByte(alpha * 255);
    }
  }

  return configureEffectTexture(new THREE.DataTexture(pixels, w, h), THREE.RepeatWrapping);
}

/**
 * Synthesizes a silky elongated horizontal water-glint streak (bright painterly specular
 * highlight fading smoothly to 0 on all sides — never harsh pixel confetti).
 */
export function createGlimmerTexture(): THREE.DataTexture {
  const w = 128;
  const h = 64;
  const pixels = new Uint8Array(w * h * 4);
  const invW = 1 / (w - 1);
  const invH = 1 / (h - 1);

  for (let y = 0; y < h; y++) {
    const dy = (y * invH - 0.5) * 2; // [-1, 1]
    for (let x = 0; x < w; x++) {
      const dx = (x * invW - 0.5) * 2; // [-1, 1]
      const r2 = dx * dx + dy * dy * 1.25;
      const core = Math.exp(-r2 * 5.2);
      const streak = Math.exp(-(dx * dx * 2.1 + dy * dy * 11.5));
      const halo = Math.exp(-(dx * dx * 1.3 + dy * dy * 3.2)) * 0.34;
      const edgeMask = smoothstep(1.0, 0.72, Math.max(Math.abs(dx), Math.abs(dy)));
      const intensity = clamp((core * 0.75 + streak * 0.65 + halo) * edgeMask, 0, 1);

      const idx = (y * w + x) * 4;
      pixels[idx] = 255;
      pixels[idx + 1] = 252;
      pixels[idx + 2] = 244;
      pixels[idx + 3] = clampByte(intensity * 255);
    }
  }

  return configureEffectTexture(new THREE.DataTexture(pixels, w, h));
}

/**
 * Synthesizes a soft airy sea-spray plume texture for porpoise breach crowns and subtle
 * trader bow-wave mist.
 */
export function createSprayMistTexture(seed = 211): THREE.DataTexture {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  const inv = 1 / (size - 1);

  for (let y = 0; y < size; y++) {
    const v = y * inv; // 0 = base, 1 = arch tip
    const envV = smoothstep(0.0, 0.22, v) * (1 - smoothstep(0.55, 1.0, v));
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const dx = (u - 0.5) * 2;
      const envU = Math.exp(-dx * dx * 3.6) * smoothstep(1.0, 0.78, Math.abs(dx));
      const grain = valueNoise(u * 10.0, v * 12.0, seed);
      const alpha = clamp(envU * envV * (0.45 + grain * 0.72), 0, 1);

      const idx = (y * size + x) * 4;
      pixels[idx] = 242;
      pixels[idx + 1] = 250;
      pixels[idx + 2] = 255;
      pixels[idx + 3] = clampByte(alpha * 255);
    }
  }

  return configureEffectTexture(new THREE.DataTexture(pixels, size, size));
}
