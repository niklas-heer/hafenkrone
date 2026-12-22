import * as THREE from "#island-scene";
import { getTile } from "../engine/pathfinding.ts";
import type { Building, GameState, RoadKind } from "../engine/types.ts";
import { SpatialIndexChunks, type SpatialIndexChunk } from "./threeBatch.ts";
import { hash2D } from "./threeTerrain.ts";
import { READ_BACK } from "./threeTextures.ts";

/** Four cardinal directions in clockwise order starting north (-Z). */
const CARDINAL_DIRS = [
  { dx: 0, dz: -1 }, // 0: North (-Z)
  { dx: 1, dz: 0 }, // 1: East (+X)
  { dx: 0, dz: 1 }, // 2: South (+Z)
  { dx: -1, dz: 0 }, // 3: West (-X)
] as const;

export interface RoadMaterialSet {
  dirtSurface: THREE.MeshStandardMaterial;
  dirtRuts: THREE.MeshStandardMaterial;
  stoneSurface: THREE.MeshStandardMaterial;
  stoneCurb: THREE.MeshStandardMaterial;
}

export interface RoadNetworkMeshes {
  group: THREE.Group;
  retireDistrict?: (key: number) => void;
  dirtCount: number;
  stoneCount: number;
  cullToFrusta?: (camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null) => void;
}

function makeRoadCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  linear = false,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", READ_BACK);
  if (ctx) {
    draw(ctx, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeWarmDirtTexture(): THREE.CanvasTexture | null {
  return makeRoadCanvasTexture(256, (ctx, s) => {
    // Packed gravel and dust, close in tone to the setts beside it
    ctx.fillStyle = "#b3a48e";
    ctx.fillRect(0, 0, s, s);

    // Organic painterly clay & sandy dust mottling
    for (let i = 0; i < 420; i++) {
      const rx = hash2D(i, 11, 103) * s;
      const ry = hash2D(i, 23, 103) * s;
      const w = 6 + hash2D(i, 37, 103) * 18;
      const h = 4 + hash2D(i, 53, 103) * 12;
      const pick = i % 4;
      ctx.fillStyle =
        pick === 0
          ? "rgba(214, 202, 180, 0.34)"
          : pick === 1
            ? "rgba(126, 108, 86, 0.26)"
            : pick === 2
              ? "rgba(158, 138, 110, 0.26)"
              : "rgba(98, 86, 72, 0.22)";
      ctx.beginPath();
      ctx.ellipse(rx, ry, w * 0.5, h * 0.5, hash2D(i, 71, 103) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scattered fine gravel specks & sun-bleached sand grains
    for (let i = 0; i < 260; i++) {
      const x = hash2D(i, 5, 211) * s;
      const y = hash2D(i, 17, 211) * s;
      const r = 1 + hash2D(i, 29, 211) * 2.2;
      ctx.fillStyle = i % 3 === 0 ? "rgba(236, 230, 216, 0.55)" : "rgba(88, 78, 66, 0.42)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function makeWarmDirtBumpTexture(): THREE.CanvasTexture | null {
  return makeRoadCanvasTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 320; i++) {
        const x = hash2D(i, 3, 307) * s;
        const y = hash2D(i, 9, 307) * s;
        const r = 1.2 + hash2D(i, 19, 307) * 3.2;
        const v = i % 2 === 0 ? 175 : 92;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    true,
  );
}

function makeDressedStoneTexture(): THREE.CanvasTexture | null {
  return makeRoadCanvasTexture(512, (ctx, s) => {
    // Clean sunlit mortar joints between dressed granite setts
    ctx.fillStyle = "#88847c";
    ctx.fillRect(0, 0, s, s);

    const rows = 10;
    const rh = s / rows;
    const palette = ["#ddd9ce", "#d1cfc6", "#c6c6c0", "#e4e0d5", "#bec2c0", "#d7d3c7"];

    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const cols = r % 2 === 0 ? 8 : 9;
      const cw = s / cols;
      const offset = (r % 2) * (cw * 0.45);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + offset;
        const h = hash2D(c + 13, r + 29, 419);
        const gap = 3.8;
        const sw = cw - gap * 2;
        const sh = rh - gap * 2;
        const col = palette[Math.floor(h * palette.length)] ?? palette[0]!;

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(x + gap, y + gap, sw, sh, 6);
        ctx.fill();

        // Crisp sunlit top bevel and subtle lower edge on each dressed cobble
        ctx.fillStyle = "rgba(255, 253, 245, 0.36)";
        ctx.fillRect(x + gap + 3, y + gap + 2, sw - 6, 4.5);
        ctx.fillStyle = "rgba(68, 65, 60, 0.18)";
        ctx.fillRect(x + gap + 3, y + gap + sh - 5, sw - 6, 4.5);
      }
    }
  });
}

function makeDressedStoneBumpTexture(): THREE.CanvasTexture | null {
  return makeRoadCanvasTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = "#2e2e2e";
      ctx.fillRect(0, 0, s, s);
      const rows = 10;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const cols = r % 2 === 0 ? 8 : 9;
        const cw = s / cols;
        const offset = (r % 2) * (cw * 0.45);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + offset;
          const h = hash2D(c + 13, r + 29, 419);
          const shade = 185 + Math.floor(h * 52);
          ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
          ctx.beginPath();
          ctx.roundRect(x + 2, y + 2, cw - 4, rh - 4, 3.5);
          ctx.fill();
        }
      }
    },
    true,
  );
}

/** Creates the shared procedural material set for worn dirt roads and dressed stone streets. */
export function createRoadMaterials(): RoadMaterialSet {
  const dirtMap = makeWarmDirtTexture();
  const dirtBump = makeWarmDirtBumpTexture();
  const stoneMap = makeDressedStoneTexture();
  const stoneBump = makeDressedStoneBumpTexture();

  return {
    dirtSurface: new THREE.MeshStandardMaterial({
      map: dirtMap,
      color: dirtMap ? 0xd6cdc0 : 0xa08f78,
      bumpMap: dirtBump,
      bumpScale: 0.014,
      vertexColors: true,
      roughness: 0.98,
      metalness: 0.0,
    }),
    dirtRuts: new THREE.MeshStandardMaterial({
      map: dirtMap,
      color: dirtMap ? 0xc2b6a6 : 0x7a6a56,
      bumpMap: dirtBump,
      bumpScale: 0.02,
      vertexColors: true,
      roughness: 0.99,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    stoneSurface: new THREE.MeshStandardMaterial({
      map: stoneMap,
      color: stoneMap ? 0xd8d1c4 : 0xc6c3b8,
      bumpMap: stoneBump,
      bumpScale: 0.032,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.04,
    }),
    stoneCurb: new THREE.MeshStandardMaterial({
      color: 0xbcb7aa,
      bumpMap: stoneBump,
      bumpScale: 0.022,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.03,
    }),
  };
}

/** Disposes materials and procedural textures created by `createRoadMaterials`. */
export function disposeRoadMaterials(mats: RoadMaterialSet): void {
  const seenTex = new Set<THREE.Texture>();
  const dropTex = (tex: THREE.Texture | null | undefined): void => {
    if (tex && !seenTex.has(tex)) {
      seenTex.add(tex);
      tex.dispose();
    }
  };
  for (const mat of [mats.dirtSurface, mats.dirtRuts, mats.stoneSurface, mats.stoneCurb]) {
    dropTex(mat.map);
    dropTex(mat.bumpMap);
    mat.dispose();
  }
}

export function normalizeRoadKind(road: Pick<Building, "roadKind">): RoadKind {
  return road.roadKind === "stone" ? "stone" : "dirt";
}

interface GeomAccumulator {
  vertices: number[];
  colors: number[];
  uvs: number[];
  indices: number[];
}

function createAccumulator(): GeomAccumulator {
  return { vertices: [], colors: [], uvs: [], indices: [] };
}

function finalizeGeometry(acc: GeomAccumulator): THREE.BufferGeometry | null {
  if (acc.vertices.length === 0 || acc.indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(acc.vertices, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(acc.colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(acc.uvs, 2));
  geo.setIndex(acc.indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Emits a continuous ribbon strip with a dark inner groove and warm-dust shoulders,
 * following terrain height cleanly with zero twisting.
 */
function pushRutRibbon(
  acc: GeomAccumulator,
  pts: ReadonlyArray<readonly [number, number]>,
  halfWidth: number,
  height: (x: number, z: number, lift: number) => number,
  lift: number,
  taperEnds = false,
): void {
  if (pts.length < 2) return;
  const n = pts.length;
  const base = acc.vertices.length / 3;
  // Cross-section profile: [outerL, innerL, innerR, outerR]
  for (let i = 0; i < n; i++) {
    const [px, pz] = pts[i]!;
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(n - 1, i + 1)]!;
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    // Right-hand perpendicular in XZ plane
    const nx = -tz;
    const nz = tx;

    let endScale = 1;
    if (taperEnds && (i === 0 || i === n - 1)) {
      endScale = 0.42;
    }
    const w = halfWidth * endScale;
    const offsets: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [-w, 1.12, 1.07, 0.99, lift - 0.002],
      [-w * 0.42, 0.78, 0.72, 0.65, lift + 0.002],
      [w * 0.42, 0.78, 0.72, 0.65, lift + 0.002],
      [w, 1.12, 1.07, 0.99, lift - 0.002],
    ];
    for (const [off, cr, cg, cb, l] of offsets) {
      const vx = px + nx * off;
      const vz = pz + nz * off;
      acc.vertices.push(vx, height(vx, vz, l), vz);
      acc.uvs.push(vx * 0.85, vz * 0.85);
      acc.colors.push(cr, cg, cb);
    }
    if (i > 0) {
      const r0 = base + (i - 1) * 4;
      const r1 = base + i * 4;
      for (let s = 0; s < 3; s++) {
        // Counter-clockwise when viewed from +Y so normals point upward
        acc.indices.push(r0 + s, r0 + s + 1, r1 + s + 1, r0 + s, r1 + s + 1, r1 + s);
      }
    }
  }
}

/**
 * Emits a beveled dressed stone curbstone block along the segment (ax, az) -> (bx, bz)
 * with outward normal (nx, nz), resting on the terrain and rising proud of the gutter.
 */
function pushCurbBlock(
  acc: GeomAccumulator,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  nx: number,
  nz: number,
  innerOff: number,
  outerOff: number,
  topLift: number,
  baseLift: number,
  shade: number,
  height: (x: number, z: number, lift: number) => number,
): void {
  const base = acc.vertices.length / 3;
  // 4-point cross-section per end:
  // 0: inner bottom (at gutter), 1: inner top (bevel), 2: outer top, 3: outer bottom (in earth)
  const profile: ReadonlyArray<readonly [number, number, number]> = [
    [innerOff - 0.015, topLift - 0.02, shade * 0.82],
    [innerOff + 0.008, topLift, shade * 1.06],
    [outerOff - 0.01, topLift - 0.004, shade * 0.98],
    [outerOff + 0.012, baseLift, shade * 0.56],
  ];

  const emitEnd = (px: number, pz: number, uCoord: number): void => {
    for (let k = 0; k < profile.length; k++) {
      const [off, lift, s] = profile[k]!;
      const vx = px + nx * off;
      const vz = pz + nz * off;
      acc.vertices.push(vx, height(vx, vz, lift), vz);
      acc.uvs.push(uCoord, k / 3);
      acc.colors.push(s, s * 0.98, s * 0.93);
    }
  };

  const segLen = Math.hypot(bx - ax, bz - az);
  emitEnd(ax, az, 0);
  emitEnd(bx, bz, segLen * 2.2);

  // Determine winding so top face normal points +Y
  const tx = bx - ax;
  const tz = bz - az;
  // Cross(T, N) y-component is tz * nx - tx * nz
  const flip = tz * nx - tx * nz < 0;

  for (let k = 0; k < 3; k++) {
    const a0 = base + k;
    const a1 = base + k + 1;
    const b0 = base + 4 + k;
    const b1 = base + 4 + k + 1;
    if (flip) {
      acc.indices.push(a0, b0, b1, a0, b1, a1);
    } else {
      acc.indices.push(a0, b1, b0, a0, a1, b1);
    }
  }
  // End caps so segmented curbstones show crisp dressed joints
  if (flip) {
    acc.indices.push(base + 0, base + 1, base + 2, base + 0, base + 2, base + 3);
    acc.indices.push(base + 4, base + 6, base + 5, base + 4, base + 7, base + 6);
  } else {
    acc.indices.push(base + 0, base + 2, base + 1, base + 0, base + 3, base + 2);
    acc.indices.push(base + 4, base + 5, base + 6, base + 4, base + 6, base + 7);
  }
}

/**
 * Adds a smooth radial-fan road tile surface into `acc`.
 * Dirt tiles have organic wavy shoulders, warm golden-earth tones, and soft feathered verges.
 * Stone tiles have wider cambered granite decks, crisp shoulders, and brightened intersection crowns.
 */
function appendTileSurface(
  acc: GeomAccumulator,
  x: number,
  y: number,
  sides: readonly [boolean, boolean, boolean, boolean],
  kind: RoadKind,
  seed: number,
  height: (x: number, z: number, lift: number) => number,
): void {
  const isStone = kind === "stone";
  const base = acc.vertices.length / 3;
  const connCount = Number(sides[0]) + Number(sides[1]) + Number(sides[2]) + Number(sides[3]);

  const point = (px: number, pz: number, r: number, g: number, b: number, lift: number) => {
    acc.vertices.push(px, height(px, pz, lift), pz);
    acc.uvs.push(px * (isStone ? 0.92 : 0.72), pz * (isStone ? 0.92 : 0.72));
    acc.colors.push(r, g, b);
  };

  if (isStone) {
    // Cambered dressed stone center crown; slightly brighter medallion at 3/4-way junctions
    const crownBoost = connCount >= 3 ? 1.14 : 1.07;
    point(x, y, crownBoost, crownBoost * 0.99, crownBoost * 0.95, 0.06);
  } else {
    // Warm sunlit worn earth center crown
    const centerVar = 1.0 + (hash2D(x * 7, y * 11, seed) - 0.5) * 0.08;
    point(x, y, 1.06 * centerVar, 1.01 * centerVar, 0.93 * centerVar, 0.047);
  }

  const pieces = 8;
  const total = pieces * 4;
  for (let i = 0; i < total; i++) {
    const side = Math.floor(i / pieces);
    const turn = (side * Math.PI) / 2;
    const t = ((i % pieces) / pieces) * 2 - 1;
    const other = sides[(side + (t < 0 ? 3 : 1)) % 4]!;
    const edge = sides[side]!;
    const noise = hash2D(x * 23 + i, y * 19 + (isStone ? 7 : 0), seed);

    let offset: number;
    let span: number;
    if (isStone) {
      // Crisp, wider stone street with smooth natural intersection fillets
      const w = 0.405 + (noise - 0.5) * 0.008;
      offset = edge ? 0.5 : other ? 0.395 : w * (1 - 0.16 * Math.pow(t, 4));
      span = other ? 0.5 : edge ? 0.395 : 0.335;
    } else {
      // Narrower, organically worn country dirt lane
      const w = 0.315 + noise * 0.042;
      offset = edge ? 0.5 : other ? 0.305 : w * (1 - 0.3 * Math.pow(t, 4));
      span = other ? 0.5 : edge ? 0.305 : 0.24;
    }

    const dx = Math.cos(turn) * span * t + Math.sin(turn) * offset;
    const dz = Math.sin(turn) * span * t - Math.cos(turn) * offset;
    const verge = !edge || (!other && Math.abs(t) === 1);

    if (isStone) {
      const settVar = 0.96 + 0.08 * noise;
      const gutterShade = verge ? 0.8 : settVar;
      const edgeShade = verge ? 0.58 : settVar;
      // Subtle intersection flare shading
      const midShade = connCount >= 3 && !verge ? settVar * 1.04 : settVar;
      for (const [scale, shade, lift] of [
        [0.54, midShade, 0.058],
        [0.9, gutterShade, 0.051],
        [1.0, edgeShade, verge ? 0.022 : 0.05],
      ] as const) {
        point(x + dx * scale, y + dz * scale, shade, shade * 0.985, shade * 0.945, lift);
      }
    } else {
      const lane = 0.96 + 0.12 * noise;
      for (const [scale, rMul, gMul, bMul, lift] of [
        [0.54, lane * 1.02, lane * 0.97, lane * 0.89, 0.045],
        [0.88, verge ? 0.82 : lane * 0.97, verge ? 0.77 : lane * 0.91, verge ? 0.69 : lane * 0.82, 0.039],
        [1.0, verge ? 0.56 : lane * 0.96, verge ? 0.54 : lane * 0.90, verge ? 0.48 : lane * 0.81, verge ? 0.012 : 0.039],
      ] as const) {
        point(x + dx * scale, y + dz * scale, rMul, gMul, bMul, lift);
      }
    }

    const a = base + 1 + i * 3;
    const b = base + 1 + ((i + 1) % total) * 3;
    acc.indices.push(base, b, a, a, b, b + 1, a, b + 1, a + 1, a + 1, b + 1, b + 2, a + 1, b + 2, a + 2);
  }
}

/**
 * Emits natural twin wagon wheel ruts on a dirt road tile:
 * - Straight runs get twin parallel ruts with gentle organic wander.
 * - 90° bends get sweeping curved inner/outer wheel arcs.
 * - T-junctions & 4-way crossings blend sweeping curves cleanly across the intersection.
 * - Dead-ends and lone tiles get soft tapered turnaround tracks.
 */
function appendDirtWheelRuts(
  acc: GeomAccumulator,
  x: number,
  y: number,
  roadSides: readonly [boolean, boolean, boolean, boolean],
  seed: number,
  height: (x: number, z: number, lift: number) => number,
  footways: boolean,
): void {
  const gauge = footways ? .22*.78 : .135; // half-spacing between wheels
  const rutHalfW = footways ? .032 : .046;
  const lift = 0.048;

  const connected: number[] = [];
  for (let d = 0; d < 4; d++) {
    if (roadSides[d]) connected.push(d);
  }

  const jitter = (idx: number) => (hash2D(x * 31 + idx, y * 17 + idx, seed + 59) - 0.5) * 0.018;

  const addStraight = (axis: "ns" | "ew"): void => {
    for (const sideSign of [-1, 1] as const) {
      const off = sideSign * gauge;
      const pts: Array<readonly [number, number]> = [];
      for (let s = 0; s <= 4; s++) {
        const u = -0.5 + s * 0.25;
        const w = s === 0 || s === 4 ? 0 : jitter(s * 3 + (sideSign > 0 ? 1 : 0));
        if (axis === "ns") {
          pts.push([x + off + w, y + u]);
        } else {
          pts.push([x + u, y + off + w]);
        }
      }
      pushRutRibbon(acc, pts, rutHalfW, height, lift, false);
    }
  };

  const addBend = (dA: number, dB: number): void => {
    // Corner pivot sits at the shared corner of the two connected sides (+-0.5, +-0.5)
    const dirA = CARDINAL_DIRS[dA]!;
    const dirB = CARDINAL_DIRS[dB]!;
    const cornerX = x + (dirA.dx + dirB.dx) * 0.5;
    const cornerZ = y + (dirA.dz + dirB.dz) * 0.5;
    const startAngle = Math.atan2(y + dirA.dz * 0.5 - cornerZ, x + dirA.dx * 0.5 - cornerX);
    const endAngle = Math.atan2(y + dirB.dz * 0.5 - cornerZ, x + dirB.dx * 0.5 - cornerX);
    let delta = endAngle - startAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;

    for (const r of [0.5 - gauge, 0.5 + gauge]) {
      const pts: Array<readonly [number, number]> = [];
      const steps = 6;
      for (let s = 0; s <= steps; s++) {
        const a = startAngle + (delta * s) / steps;
        pts.push([cornerX + Math.cos(a) * r, cornerZ + Math.sin(a) * r]);
      }
      pushRutRibbon(acc, pts, rutHalfW, height, lift, false);
    }
  };

  const addStub = (d: number): void => {
    const dir = CARDINAL_DIRS[d]!;
    const perpX = -dir.dz;
    const perpZ = dir.dx;
    for (const sideSign of [-1, 1] as const) {
      const off = sideSign * gauge;
      const pts: Array<readonly [number, number]> = [
        [x + dir.dx * 0.5 + perpX * off, y + dir.dz * 0.5 + perpZ * off],
        [x + dir.dx * 0.24 + perpX * off, y + dir.dz * 0.24 + perpZ * off],
        [x + dir.dx * 0.02 + perpX * (off * 0.85), y + dir.dz * 0.02 + perpZ * (off * 0.85)],
      ];
      pushRutRibbon(acc, pts, rutHalfW, height, lift, true);
    }
  };

  if (connected.length === 0) {
    // Isolated dirt patch: gentle subtle crescent wear track
    const pts: Array<readonly [number, number]> = [];
    for (let s = 0; s <= 5; s++) {
      const a = -0.9 + (s / 5) * 1.8;
      pts.push([x + Math.cos(a) * 0.14, y + Math.sin(a) * 0.14]);
    }
    pushRutRibbon(acc, pts, rutHalfW * 0.85, height, lift, true);
    return;
  }

  if (connected.length === 1) {
    addStub(connected[0]!);
    return;
  }
  if (footways && connected.length >= 3) {
    // At crossings the tracks taper towards the inlaid central stone.
    for (const edge of connected) addStub(edge);
    return;
  }

  // Straight pairs (N+S or E+W)
  const hasNS = roadSides[0] && roadSides[2];
  const hasEW = roadSides[1] && roadSides[3];
  if (hasNS) addStraight("ns");
  if (hasEW) addStraight("ew");

  // Sweeping bends for orthogonal connections
  if (connected.length === 2 && !hasNS && !hasEW) {
    addBend(connected[0]!, connected[1]!);
  } else if (connected.length === 3) {
    // T-junction: straight through-ruts + graceful curved branch ruts into the side road
    const stem = !roadSides[0] ? 2 : !roadSides[1] ? 3 : !roadSides[2] ? 0 : 1;
    addBend(stem, (stem + 1) % 4);
    addBend(stem, (stem + 3) % 4);
  } else if (connected.length === 4) {
    // 4-way crossroads: both straight through-tracks + symmetric corner turning sweeps
    addBend(0, 1);
    addBend(1, 2);
    addBend(2, 3);
    addBend(3, 0);
  }
}

/**
 * Emits dressed stone curbstones (Bordsteine) along exposed stone street shoulders,
 * chamfered intersection corner curbs, and flush granite threshold strips where stone meets dirt.
 */
function appendStoneCurbs(
  acc: GeomAccumulator,
  x: number,
  y: number,
  sides: readonly [boolean, boolean, boolean, boolean],
  diagJoined: readonly [boolean, boolean, boolean, boolean],
  neighborKind: readonly [RoadKind | null, RoadKind | null, RoadKind | null, RoadKind | null],
  seed: number,
  height: (x: number, z: number, lift: number) => number,
): void {
  const innerOff = 0.378;
  const outerOff = 0.458;
  const topLift = 0.072;
  const baseLift = 0.012;

  for (let side = 0; side < 4; side++) {
    const dir = CARDINAL_DIRS[side]!;
    // Tangent running clockwise around the tile edge
    const tx = -dir.dz;
    const tz = dir.dx;
    const leftOpen = !sides[(side + 3) % 4]!;
    const rightOpen = !sides[(side + 1) % 4]!;

    if (!sides[side]) {
      // Exposed shoulder: emit 3 segmented dressed granite curbstones with subtle shade variety
      const startT = leftOpen ? -0.37 : -0.5;
      const endT = rightOpen ? 0.37 : 0.5;
      const segs = 3;
      for (let k = 0; k < segs; k++) {
        const t0 = startT + ((endT - startT) * k) / segs + 0.008;
        const t1 = startT + ((endT - startT) * (k + 1)) / segs - 0.008;
        const shade = 0.94 + hash2D(x * 13 + side * 5 + k, y * 17 + k, seed + 83) * 0.14;
        pushCurbBlock(
          acc,
          x + tx * t0,
          y + tz * t0,
          x + tx * t1,
          y + tz * t1,
          dir.dx,
          dir.dz,
          innerOff,
          outerOff,
          topLift,
          baseLift,
          shade,
          height,
        );
      }

      // Convex outer corner bevel cap joining two adjacent open-shoulder curbstones cleanly
      if (rightOpen) {
        const nextDir = CARDINAL_DIRS[(side + 1) % 4]!;
        const cNx = (dir.dx + nextDir.dx) * Math.SQRT1_2;
        const cNz = (dir.dz + nextDir.dz) * Math.SQRT1_2;
        const tanX = -cNz;
        const tanZ = cNx;
        const shade = 0.98 + hash2D(x * 7 + side, y * 11, seed + 97) * 0.1;
        pushCurbBlock(
          acc,
          x - tanX * 0.062,
          y - tanZ * 0.062,
          x + tanX * 0.062,
          y + tanZ * 0.062,
          cNx,
          cNz,
          0.525,
          0.585,
          topLift,
          baseLift,
          shade,
          height,
        );
      }
    } else if (neighborKind[side] === "dirt") {
      // Crafted transverse stone threshold header where a stone street meets a worn dirt road
      const halfSpan = 0.34;
      const shade = 1.02 + hash2D(x * 19 + side, y * 23, seed + 131) * 0.08;
      pushCurbBlock(
        acc,
        x - tx * halfSpan,
        y - tz * halfSpan,
        x + tx * halfSpan,
        y + tz * halfSpan,
        dir.dx,
        dir.dz,
        0.445,
        0.505,
        0.056,
        0.036,
        shade,
        height,
      );
    }

    // Concave intersection corner stone when two orthogonal sides connect around an open grassy corner
    const nextSide = (side + 1) % 4;
    if (sides[side] && sides[nextSide] && !diagJoined[side]) {
      const nextDir = CARDINAL_DIRS[nextSide]!;
      const cNx = (dir.dx + nextDir.dx) * Math.SQRT1_2;
      const cNz = (dir.dz + nextDir.dz) * Math.SQRT1_2;
      const tanX = -cNz;
      const tanZ = cNx;
      pushCurbBlock(
        acc,
        x - tanX * 0.082,
        y - tanZ * 0.082,
        x + tanX * 0.082,
        y + tanZ * 0.082,
        cNx,
        cNz,
        0.56,
        0.642,
        topLift - 0.004,
        baseLift,
        1.04,
        height,
      );
    }
  }
}

export const FOOTWAY_SIDEWALK_PROFILE = [0.272, 0.286, 0.448, 0.46] as const;
export const FOOTWAY_STEP_PROFILE = [0.316, 0.325, 0.425, 0.433] as const;
export const FOOTWAY_SIDEWALK_LIFT = 0.072;
export const FOOTWAY_STEP_LIFT = 0.061;

function evalFlagProfile(off: number, profile: readonly [number, number, number, number], lift: number): number {
  const [p0, p1, p2, p3] = profile;
  if (off < p0 || off > p3) return -1;
  if (off <= p1) {
    const t = (off - p0) / (p1 - p0);
    return (lift - 0.024) * (1 - t) + lift * t;
  }
  if (off <= p2) return lift;
  const t = (off - p2) / (p3 - p2);
  return lift * (1 - t) + 0.012 * t;
}

/** Exact physical road/footway lift above sculpted terrain within a single road tile (dx, dz in [-0.5, 0.5]).
 * Shared between road mesh generation (`appendFootways` / `appendTileSurface`) and walker/cart grounding. */
export function roadSurfaceLift(
  dx: number,
  dz: number,
  kind: RoadKind,
  hasN: boolean,
  hasE: boolean,
  hasS: boolean,
  hasW: boolean,
  footways: boolean,
): number {
  const adx = Math.abs(dx);
  const adz = Math.abs(dz);
  let flagY = -1;
  if (footways) {
    const conn = [hasN, hasE, hasS, hasW] as const;
    const joins = Number(hasN) + Number(hasE) + Number(hasS) + Number(hasW);
    for (let side = 0; side < 4; side++) {
      const crossing = conn[side]!;
      const corner = crossing && conn[(side + 1) % 4]!;
      if (crossing && joins < 3 && !corner) continue;
      const { dx: sdx, dz: sdz } = CARDINAL_DIRS[side]!;
      const off = dx * sdx + dz * sdz;
      const along = -dx * sdz + dz * sdx;
      if (crossing) {
        if (joins >= 3 && along >= -0.278 && along <= 0.278) {
          flagY = Math.max(flagY, evalFlagProfile(off, FOOTWAY_STEP_PROFILE, FOOTWAY_STEP_LIFT));
        }
        if (corner && along >= 0.278 && along <= 0.46) {
          flagY = Math.max(flagY, evalFlagProfile(off, FOOTWAY_SIDEWALK_PROFILE, FOOTWAY_SIDEWALK_LIFT));
        }
      } else {
        const start = conn[(side + 3) % 4] ? -0.5 : -0.275;
        const end = conn[(side + 1) % 4] ? 0.5 : 0.46;
        if (along >= start && along <= end) {
          flagY = Math.max(flagY, evalFlagProfile(off, FOOTWAY_SIDEWALK_PROFILE, FOOTWAY_SIDEWALK_LIFT));
        }
      }
    }
  }

  const unconnectedEdge =
    (!hasN && dz < 0 && adz >= 0.36) ||
    (!hasS && dz > 0 && adz >= 0.36) ||
    (!hasW && dx < 0 && adx >= 0.36) ||
    (!hasE && dx > 0 && adx >= 0.36);

  let bedY: number;
  if (kind === "stone") {
    if (unconnectedEdge) {
      const t = Math.min(1, (Math.max(adx, adz) - 0.36) / 0.14);
      bedY = 0.051 * (1 - t) + 0.022 * t;
    } else {
      bedY = Math.max(adx, adz) <= 0.27 ? 0.058 : 0.051;
    }
  } else if (unconnectedEdge) {
    const t = Math.min(1, (Math.max(adx, adz) - 0.32) / 0.16);
    bedY = 0.039 * (1 - t) + 0.012 * t;
  } else {
    bedY = Math.max(adx, adz) <= 0.22 ? 0.045 : 0.039;
  }
  return Math.max(bedY, flagY);
}

/** Wide limestone flags on occupied streets. Keep the centre of a junction
 * level for the wheels, with flat stepping stones at each crossing. */
function appendFootways(
  acc: GeomAccumulator,
  x: number, z: number,
  roads: readonly (RoadKind | null)[],
  kind: RoadKind, seed: number,
  height: (x: number,z: number,lift: number) => number,
) {
  const joins = roads.filter(Boolean).length;
  const granite = kind === "stone";
  for (let side=0; side<4; side++) {
    const crossing = roads[side] !== null;
    const corner = crossing && roads[(side+1)%4] !== null;
    if (crossing && joins < 3 && !corner) continue;
    const {dx,dz} = CARDINAL_DIRS[side]!;
    // At a convex corner the clockwise flag extends to meet the next one.
    const start = crossing ? -.278 : roads[(side+3)%4] ? -.50 : -.275;
    const end = crossing ? .278 : roads[(side+1)%4] ? .50 : .46;
    const n = crossing ? (joins < 3 ? 0 : 3) : 4;
    for (let k=0; k<n+Number(corner); k++) {
      const step = crossing && k<n;
      const profile = step ? FOOTWAY_STEP_PROFILE : FOOTWAY_SIDEWALK_PROFILE;
      const base = acc.vertices.length/3;
      const noise = hash2D(x*23 + k,z*37 + side,seed);
      const lift = step ? FOOTWAY_STEP_LIFT : FOOTWAY_SIDEWALK_LIFT + noise*.004;
      const light = (.9 + noise*.18) * (step ? .88 : 1);
      for (let j=0; j<2; j++) {
        const t = (k===n ? .278+j*.182 : start+(k+j)*(end-start)/n) + (j ? -.004 : .004);
        for (let b=0; b<4; b++) {
          const off = profile[b]!;
          const y = b===0 ? lift-.024 : b===3 ? .012 : lift;
          const shade = light * (b===0 ? .50 : b===1 ? 1.15 : b===2 ? .99 : .48);
          const px = x + dx*off - dz*t, pz = z + dz*off + dx*t;
          acc.vertices.push(px, height(px,pz,y), pz);
          acc.colors.push(shade*(granite ? .83 : 1.02), shade*(granite ? .91 : .82), shade*(granite ? 1 : .63));
          acc.uvs.push(px*.45,pz*.45);
        }
      }
      for (let i=base; i<base+3; i++) acc.indices.push(i,i+4,i+5, i,i+5,i+1);
    }
  }
  if (joins < 3) return;
  // Slate and brass compass inlay. Each of the four points catches the light
  // on one edge. The stone and the inlay share the curb draw and its culling.
  const center=acc.vertices.length/3;
  acc.vertices.push(x,height(x,z,.061),z);
  acc.colors.push(.27,.35,.4);
  acc.uvs.push(x,z);
  for (let i=0; i<16; i++) {
    const theta=i*Math.PI/8;
    const px=x+Math.sin(theta)*.17, pz=z+Math.cos(theta)*.17;
    acc.vertices.push(px,height(px,pz,.062),pz);
    acc.colors.push(.97,.84,.64);
    acc.uvs.push(px,pz);
    acc.indices.push(center,center+1+i,center+1+(i+1)%16);
  }
  for (let i=0; i<8; i++) {
    const base=acc.vertices.length/3;
    for (let j=0; j<3; j++) {
      const theta = (i+j)*Math.PI/4;
      const radius = j===2 ? 0 : (i+j)%2 ? .042 : .135;
      const px=x+Math.sin(theta)*radius, pz=z+Math.cos(theta)*radius;
      acc.vertices.push(px,height(px,pz,j===2 ? .077 : .065),pz);
      if (i%2) acc.colors.push(.15,.26,.34);
      else acc.colors.push(1.38,.83,.33);
      acc.uvs.push(px,pz);
    }
    acc.indices.push(base,base+1,base+2);
  }
}

function roadDistrict(r: Building) {
  return Math.floor(r.y / 16) * 1024 + Math.floor(r.x / 16);
}

export function roadDistricts(state: GameState) {
  const roads = new Map<number, RoadKind>();
  const districts = new Map<number, { members: Building[]; signature: string }>();
  for (const road of state.buildings) {
    if (road.type !== "road") continue;
    roads.set(road.y * state.mapWidth + road.x, normalizeRoadKind(road));
    const key = roadDistrict(road);
    let district = districts.get(key);
    if (!district) districts.set(key, district = { members: [], signature: "" });
    district.members.push(road);
  }
  // An apron also depends on entrances and curb joins across district borders.
  for (const district of districts.values()) {
    for (const road of district.members) {
      let neighbours = 0;
      for (let y = road.y - 1; y <= road.y + 1; y++) {
        for (let x = road.x - 1; x <= road.x + 1; x++) {
          const tile = getTile(state, x, y);
          const kind = tile && roads.get(y * state.mapWidth + x);
          neighbours = neighbours * 4 + (kind === "stone" ? 3 : kind === "dirt" ? 2 : tile?.buildingId != null ? 1 : 0);
        }
      }
      district.signature += road.y * state.mapWidth + road.x + "/" + neighbours + ",";
    }
  }
  return { districts, roads };
}

/**
 * Builds a road network in at most 4 batched draw calls:
 * - Warm worn dirt road bed (`dirt-roads`)
 * - Sculpted wagon wheel ruts (`dirt-road-ruts`)
 * - Cambered dressed stone streets (`stone-streets`)
 * - Beveled granite curbstones & transitions (`stone-street-curbs`)
 */
export function buildRoadNetwork(
  state: GameState,
  roads: Building[],
  height: (x: number, z: number, lift: number) => number,
  mats: RoadMaterialSet,
  roadKindByCell: ReadonlyMap<number, RoadKind> = new Map(roads.map(r => [r.y * state.mapWidth + r.x, normalizeRoadKind(r)])),
  footways = false,
): RoadNetworkMeshes {
  const group = new THREE.Group();
  group.name = "road-network";

  if (roads.length === 0) {
    return { group, dirtCount: 0, stoneCount: 0 };
  }

  const mw = state.mapWidth;
  const dirtBed = createAccumulator();
  const dirtRuts = createAccumulator();
  const stoneBed = createAccumulator();
  const stoneCurbs = createAccumulator();

  let dirtCount = 0;
  let stoneCount = 0;

  const isJoined = (tx: number, ty: number): boolean => getTile(state, tx, ty)?.buildingId != null;
  const getNeighborRoadKind = (tx: number, ty: number): RoadKind | null => {
    if (tx < 0 || ty < 0 || tx >= mw || ty >= state.mapHeight) return null;
    return roadKindByCell.get(ty * mw + tx) ?? null;
  };

  const byDistrict = new Map<number, SpatialIndexChunk[]>();
  const cellOf = roadDistrict;
  const sortedRoads = roads.slice().sort((a, b) => cellOf(a) - cellOf(b));

  const dirtChunks: SpatialIndexChunk[] = [];
  const rutChunks: SpatialIndexChunk[] = [];
  const stoneChunks: SpatialIndexChunk[] = [];
  const curbChunks: SpatialIndexChunk[] = [];

  let idx = 0;
  while (idx < sortedRoads.length) {
    const key = cellOf(sortedRoads[idx]!);
    const dirtStart = dirtBed.indices.length;
    const rutStart = dirtRuts.indices.length;
    const stoneStart = stoneBed.indices.length;
    const curbStart = stoneCurbs.indices.length;

    let minX = Infinity, maxX = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    while (idx < sortedRoads.length && cellOf(sortedRoads[idx]!) === key) {
      const r = sortedRoads[idx]!;
      idx++;
      const { x, y } = r;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minZ) minZ = y;
      if (y > maxZ) maxZ = y;
      const kind = normalizeRoadKind(r);

      // Neighbor checks for road apron include adjacent roads & building entrances
      const sides: [boolean, boolean, boolean, boolean] = [
        isJoined(x, y - 1),
        isJoined(x + 1, y),
        isJoined(x, y + 1),
        isJoined(x - 1, y),
      ];

      const neighborRoadKinds: [RoadKind | null, RoadKind | null, RoadKind | null, RoadKind | null] = [
        getNeighborRoadKind(x, y - 1),
        getNeighborRoadKind(x + 1, y),
        getNeighborRoadKind(x, y + 1),
        getNeighborRoadKind(x - 1, y),
      ];

      if (footways) appendFootways(stoneCurbs, x, y, neighborRoadKinds, kind, state.seed, height);
      if (kind === "stone") {
        stoneCount++;
        appendTileSurface(stoneBed, x, y, sides, "stone", state.seed, height);
        const diagJoined: [boolean, boolean, boolean, boolean] = [
          isJoined(x + 1, y - 1), // NE (between N and E)
          isJoined(x + 1, y + 1), // SE (between E and S)
          isJoined(x - 1, y + 1), // SW (between S and W)
          isJoined(x - 1, y - 1), // NW (between W and N)
        ];
        if (!footways) appendStoneCurbs(stoneCurbs, x, y, sides, diagJoined, neighborRoadKinds, state.seed, height);
      } else {
        dirtCount++;
        appendTileSurface(dirtBed, x, y, sides, "dirt", state.seed, height);
        // Wheel ruts follow road-to-road connections (or fall back to building-joined sides when isolated)
        const roadOnlySides: [boolean, boolean, boolean, boolean] = [
          neighborRoadKinds[0] !== null,
          neighborRoadKinds[1] !== null,
          neighborRoadKinds[2] !== null,
          neighborRoadKinds[3] !== null,
        ];
        const hasRoadNeighbor = roadOnlySides[0] || roadOnlySides[1] || roadOnlySides[2] || roadOnlySides[3];
        appendDirtWheelRuts(dirtRuts, x, y, hasRoadNeighbor ? roadOnlySides : sides, state.seed, height, footways);
      }
    }

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const cy = height(cx, cz, 0.05);
    const box = new THREE.Box3(
      new THREE.Vector3(minX - 0.65, cy - 0.4, minZ - 0.65),
      new THREE.Vector3(maxX + 0.65, cy + 0.5, maxZ + 0.65),
    );

    const district: SpatialIndexChunk[] = [];
    byDistrict.set(key, district);
    const attach = (chunks: SpatialIndexChunk[], chunk: SpatialIndexChunk) => {
      district.push(chunk);
      chunks.push(chunk);
    };
    if (dirtBed.indices.length > dirtStart) {
      attach(dirtChunks, { box, start: dirtStart, count: dirtBed.indices.length - dirtStart });
    }
    if (dirtRuts.indices.length > rutStart) {
      attach(rutChunks, { box, start: rutStart, count: dirtRuts.indices.length - rutStart });
    }
    if (stoneBed.indices.length > stoneStart) {
      attach(stoneChunks, { box, start: stoneStart, count: stoneBed.indices.length - stoneStart });
    }
    if (stoneCurbs.indices.length > curbStart) {
      attach(curbChunks, { box, start: curbStart, count: stoneCurbs.indices.length - curbStart });
    }
  }

  const chunkers: SpatialIndexChunks[] = [];
  const attachChunkedRoad = (
    geo: THREE.BufferGeometry | null,
    mat: THREE.Material,
    name: string,
    castShadow: boolean,
    chunks: SpatialIndexChunk[],
  ): void => {
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    const idxAttr = geo.getIndex();
    if (idxAttr && chunks.length > 0) {
      const src = idxAttr.array as Uint16Array | Uint32Array;
      const fullCopy = src instanceof Uint32Array ? new Uint32Array(src) : new Uint16Array(src);
      chunkers.push(new SpatialIndexChunks(mesh, chunks, fullCopy, castShadow));
    }
  };

  attachChunkedRoad(finalizeGeometry(dirtBed), mats.dirtSurface, "dirt-roads", false, dirtChunks);
  attachChunkedRoad(finalizeGeometry(dirtRuts), mats.dirtRuts, "dirt-road-ruts", false, rutChunks);
  attachChunkedRoad(finalizeGeometry(stoneBed), mats.stoneSurface, "stone-streets", false, stoneChunks);
  attachChunkedRoad(finalizeGeometry(stoneCurbs), mats.stoneCurb, "stone-street-curbs", true, curbChunks);

  return {
    group,
    dirtCount,
    stoneCount,
    retireDistrict(key) {
      for (const chunk of byDistrict.get(key) ?? []) chunk.retired = true;
      byDistrict.delete(key);
    },
    cullToFrusta(camFrustum, shadowFrustum) {
      for (let i = 0; i < chunkers.length; i++) {
        const ch = chunkers[i]!;
        ch.cull(camFrustum, ch.castShadow ? shadowFrustum : null);
      }
    },
  };
}

/**
 * Legacy single-geometry road surface builder (returns a combined surface for callers
 * that only request one BufferGeometry, e.g. dirt or stone tiles).
 */
export function roadSurface(
  state: GameState,
  roads: Building[],
  height: (x: number, z: number, lift: number) => number,
): THREE.BufferGeometry {
  const acc = createAccumulator();
  const isJoined = (tx: number, ty: number) => getTile(state, tx, ty)?.buildingId != null;
  for (const r of roads) {
    const sides: [boolean, boolean, boolean, boolean] = [
      isJoined(r.x, r.y - 1),
      isJoined(r.x + 1, r.y),
      isJoined(r.x, r.y + 1),
      isJoined(r.x - 1, r.y),
    ];
    appendTileSurface(acc, r.x, r.y, sides, normalizeRoadKind(r), state.seed, height);
  }
  return finalizeGeometry(acc) ?? new THREE.BufferGeometry();
}
