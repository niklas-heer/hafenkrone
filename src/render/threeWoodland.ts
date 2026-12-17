import * as THREE from "#island-scene";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { GameState } from "../engine/types.ts";
import {
  SpatialInstancePool,
  type SpatialInstanceCell,
} from "./threeBatch.ts";
import {
  applyCanopyWindShader,
  bindCanopyDepthDisposal,
  createCanopyWindDepthMaterial,
  wrapCanopyWindTime,
  type CanopyWindClock,
} from "./threeCanopyWind.ts";
import { hash2D, LAND_ELEVATION, sculptedSurfaceY, smoothNoise2D } from "./threeTerrain.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import type { InstancedForestLayer } from "./threeNature.ts";

export type WoodlandSpecies = "spruce" | "scotsPine" | "oak" | "beech";

export interface WoodlandPlacement {
  species: WoodlandSpecies;
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  rotY: number;
  leanX: number;
  leanZ: number;
  foliageTint: [number, number, number];
  barkTint: [number, number, number];
  crownRadius: number;
}

export interface TreeArchetypeGeometry {
  species: WoodlandSpecies;
  barkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
  /** Unscaled canopy horizontal radius used for plot/road clearance checks. */
  baseCrownRadius: number;
}

interface FoliagePalette {
  shade: THREE.Color;
  mid: THREE.Color;
  sun: THREE.Color;
}

interface SpinePoint {
  x: number;
  y: number;
  z: number;
  r: number;
}

interface CurvedTubeOptions {
  radialSegs: number;
  rootFlare?: number;
  flareLobes?: number;
  flarePhase?: number;
  capTip?: boolean;
  vScale?: number;
}

interface DroopingBoughOptions {
  origin: readonly [number, number, number];
  azimuth: number;
  length: number;
  width: number;
  thickness: number;
  droop: number;
  tipLift: number;
  tierFrac: number;
  detailed: boolean;
  palette: FoliagePalette;
  crownCenterY: number;
  crownSpanY: number;
  crownRadius: number;
}

interface LeafCushionOptions {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  seed: number;
  rings: 2 | 3;
  segs?: 5 | 6;
  sunBias: number;
  flatBottom?: number;
  palette: FoliagePalette;
  crownCenter: readonly [number, number, number];
  crownRadii: readonly [number, number, number];
  crownMinY: number;
  crownSpanY: number;
}

const TMP_DUMMY = new THREE.Object3D();
const TMP_COLOR = new THREE.Color();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Lightweight indexed geometry accumulator for original procedural bark and
 * vertex-colored painterly foliage parts.
 */
class WoodlandGeoBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  readonly hasColors: boolean;
  readonly hasUvs: boolean;

  constructor(options: { hasColors?: boolean; hasUvs?: boolean }) {
    this.hasColors = Boolean(options.hasColors);
    this.hasUvs = Boolean(options.hasUvs);
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  pushVertex(
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    u = 0,
    v = 0,
    cr = 1,
    cg = 1,
    cb = 1,
  ): number {
    const idx = this.vertexCount;
    const len = Math.hypot(nx, ny, nz);
    const inv = len > 1e-6 ? 1 / len : 0;
    this.positions.push(px, py, pz);
    this.normals.push(inv > 0 ? nx * inv : 0, inv > 0 ? ny * inv : 1, inv > 0 ? nz * inv : 0);
    if (this.hasUvs) this.uvs.push(u, v);
    if (this.hasColors) this.colors.push(cr, cg, cb);
    return idx;
  }

  pushTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  maxHorizontalRadius(): number {
    let maxR2 = 0;
    for (let i = 0; i < this.positions.length; i += 3) {
      const x = this.positions[i]!;
      const z = this.positions[i + 2]!;
      const r2 = x * x + z * z;
      if (r2 > maxR2) maxR2 = r2;
    }
    return Math.sqrt(maxR2);
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    if (this.hasUvs) {
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    }
    if (this.hasColors) {
      geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    }
    geo.setIndex(this.indices);
    return geo;
  }
}

/**
 * Adds a smooth curved, tapered trunk or arching limb using a twist-free
 * parallel-transport frame with optional buttress root flare.
 */
function addCurvedTube(
  builder: WoodlandGeoBuilder,
  spine: readonly SpinePoint[],
  opts: CurvedTubeOptions,
): void {
  const count = spine.length;
  if (count < 2) return;

  const segs = opts.radialSegs;
  const rootFlare = opts.rootFlare ?? 0;
  const flareLobes = opts.flareLobes ?? 4;
  const flarePhase = opts.flarePhase ?? 0.4;
  const vScale = opts.vScale ?? 1.45;

  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const prev = spine[Math.max(0, i - 1)]!;
    const next = spine[Math.min(count - 1, i + 1)]!;
    const t = new THREE.Vector3(next.x - prev.x, next.y - prev.y, next.z - prev.z);
    if (t.lengthSq() < 1e-8) t.set(0, 1, 0);
    else t.normalize();
    tangents.push(t);
  }

  // Initial orthonormal frame (N, B) with N x B = T so angle increases CCW looking from +T
  const t0 = tangents[0]!;
  const ref = Math.abs(t0.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const normalVec = ref.clone().addScaledVector(t0, -ref.dot(t0)).normalize();
  const binormalVec = new THREE.Vector3().crossVectors(t0, normalVec).normalize();

  const ringStarts: number[] = [];
  let arcLen = 0;

  for (let i = 0; i < count; i++) {
    const p = spine[i]!;
    const ti = tangents[i]!;
    if (i > 0) {
      const prev = spine[i - 1]!;
      arcLen += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
      // Parallel-transport previous normal onto plane perpendicular to ti
      normalVec.addScaledVector(ti, -normalVec.dot(ti));
      if (normalVec.lengthSq() < 1e-8) {
        const alt = Math.abs(ti.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
        normalVec.copy(alt).addScaledVector(ti, -alt.dot(ti));
      }
      normalVec.normalize();
      binormalVec.crossVectors(ti, normalVec).normalize();
    }

    // Approximate radial taper slope for smooth upward-leaning cylinder normals
    const prevP = spine[Math.max(0, i - 1)]!;
    const nextP = spine[Math.min(count - 1, i + 1)]!;
    const span = Math.max(
      1e-4,
      Math.hypot(nextP.x - prevP.x, nextP.y - prevP.y, nextP.z - prevP.z),
    );
    const drds = (nextP.r - prevP.r) / span;

    const ringStart = builder.vertexCount;
    ringStarts.push(ringStart);

    const flareWeight = i === 0 ? 1 : i === 1 ? 0.25 : 0;
    const vCoord = arcLen * vScale;

    for (let k = 0; k <= segs; k++) {
      const u = k / segs;
      const theta = u * Math.PI * 2;
      const ca = Math.cos(theta);
      const sa = Math.sin(theta);

      const dx = normalVec.x * ca + binormalVec.x * sa;
      const dy = normalVec.y * ca + binormalVec.y * sa;
      const dz = normalVec.z * ca + binormalVec.z * sa;

      let rad = p.r;
      if (rootFlare > 0 && flareWeight > 0) {
        const lobe = 0.5 + 0.5 * Math.cos(theta * flareLobes + flarePhase);
        rad *= 1 + rootFlare * flareWeight * (0.35 + 0.65 * lobe * lobe);
      }

      const nx = dx - ti.x * drds;
      const ny = dy - ti.y * drds;
      const nz = dz - ti.z * drds;

      builder.pushVertex(p.x + dx * rad, p.y + dy * rad, p.z + dz * rad, nx, ny, nz, u, vCoord);
    }
  }

  for (let i = 0; i < count - 1; i++) {
    const r0 = ringStarts[i]!;
    const r1 = ringStarts[i + 1]!;
    for (let k = 0; k < segs; k++) {
      const a = r0 + k;
      const b = r0 + k + 1;
      const c = r1 + k + 1;
      const d = r1 + k;
      builder.pushTri(a, b, c);
      builder.pushTri(a, c, d);
    }
  }

  if (opts.capTip) {
    const last = spine[count - 1]!;
    const tipDir = tangents[count - 1]!;
    const tipExtend = Math.max(0.03, last.r * 1.4);
    const tipIdx = builder.pushVertex(
      last.x + tipDir.x * tipExtend,
      last.y + tipDir.y * tipExtend,
      last.z + tipDir.z * tipExtend,
      tipDir.x,
      tipDir.y,
      tipDir.z,
      0.5,
      (arcLen + tipExtend) * vScale,
    );
    const lastRing = ringStarts[count - 1]!;
    for (let k = 0; k < segs; k++) {
      builder.pushTri(lastRing + k, lastRing + k + 1, tipIdx);
    }
  }
}

/**
 * Evaluates a painterly three-stop tonal color in linear RGB space.
 */
function sampleTonalColor(palette: FoliagePalette, tone: number, out: THREE.Color): THREE.Color {
  const t = clamp(tone, 0, 1);
  if (t < 0.5) {
    out.copy(palette.shade).lerp(palette.mid, t * 2);
  } else {
    out.copy(palette.mid).lerp(palette.sun, (t - 0.5) * 2);
  }
  return out;
}

/**
 * Adds a sculpted, arching and gracefully drooping conifer bough with a tented
 * 3D needle-frond cross-section, upturned feathered tip, and painterly vertex tones.
 */
function addDroopingBough(builder: WoodlandGeoBuilder, opts: DroopingBoughOptions): void {
  const {
    origin,
    azimuth,
    length,
    width,
    thickness,
    droop,
    tipLift,
    tierFrac,
    detailed,
    palette,
    crownCenterY,
    crownSpanY,
    crownRadius,
  } = opts;

  const fx = Math.cos(azimuth);
  const fz = Math.sin(azimuth);
  // R = F x U = (-sin a, 0, cos a)
  const rx = -fz;
  const rz = fx;

  const tSamples = detailed ? [0.0, 0.36, 0.72] : [0.0, 0.52];
  const widthProfile = detailed ? [0.34, 1.0, 0.74] : [0.36, 0.94];
  const thickProfile = detailed ? [0.72, 1.0, 0.68] : [0.74, 0.88];

  const evalY = (t: number): number =>
    origin[1] - droop * Math.sin(t * Math.PI * 0.76) + tipLift * Math.pow(t, 2.5);

  const ringStarts: number[] = [];
  const col = new THREE.Color();

  for (let i = 0; i < tSamples.length; i++) {
    const t = tSamples[i]!;
    const dist = length * t;
    const cx = origin[0] + fx * dist;
    const cy = evalY(t);
    const cz = origin[2] + fz * dist;

    const w = width * widthProfile[i]!;
    const h = thickness * thickProfile[i]!;

    // 4-point tented needle frond: top ridge, right feathered wing, shaded bottom keel, left wing
    const ringPts: Array<{
      x: number;
      y: number;
      z: number;
      gnx: number;
      gny: number;
      gnz: number;
      envBlend: number;
      tone: number;
    }> = [
      {
        x: cx,
        y: cy + h * 0.62,
        z: cz,
        gnx: fx * 0.16,
        gny: 0.98,
        gnz: fz * 0.16,
        envBlend: 0.38,
        tone: 0.44 + 0.34 * tierFrac + 0.2 * t,
      },
      {
        x: cx + rx * w,
        y: cy - h * 0.18,
        z: cz + rz * w,
        gnx: rx * 0.96 + fx * 0.12,
        gny: 0.14,
        gnz: rz * 0.96 + fz * 0.12,
        envBlend: 0.28,
        tone: 0.28 + 0.26 * tierFrac + 0.2 * t,
      },
      {
        x: cx,
        y: cy - h * 0.48,
        z: cz,
        gnx: fx * 0.08,
        gny: -0.99,
        gnz: fz * 0.08,
        envBlend: 0.14,
        tone: 0.06 + 0.14 * tierFrac + 0.08 * t,
      },
      {
        x: cx - rx * w,
        y: cy - h * 0.18,
        z: cz - rz * w,
        gnx: -rx * 0.96 + fx * 0.12,
        gny: 0.14,
        gnz: -rz * 0.96 + fz * 0.12,
        envBlend: 0.28,
        tone: 0.28 + 0.26 * tierFrac + 0.2 * t,
      },
    ];

    ringStarts.push(builder.vertexCount);
    for (const pt of ringPts) {
      // Blend geometric frond normal with soft crown-envelope normal for painterly shading
      const envX = pt.x / Math.max(0.25, crownRadius);
      const envY = (pt.y - crownCenterY) / Math.max(0.4, crownSpanY * 0.55) + 0.22;
      const envZ = pt.z / Math.max(0.25, crownRadius);
      const envLen = Math.hypot(envX, envY, envZ) || 1;

      const wGeo = 1 - pt.envBlend;
      const nx = pt.gnx * wGeo + (envX / envLen) * pt.envBlend;
      const ny = pt.gny * wGeo + (envY / envLen) * pt.envBlend;
      const nz = pt.gnz * wGeo + (envZ / envLen) * pt.envBlend;

      sampleTonalColor(palette, pt.tone, col);
      builder.pushVertex(pt.x, pt.y, pt.z, nx, ny, nz, 0, 0, col.r, col.g, col.b);
    }
  }

  // Feathered upturned outer tip
  const tipX = origin[0] + fx * length;
  const tipY = evalY(1.0);
  const tipZ = origin[2] + fz * length;
  sampleTonalColor(palette, 0.54 + 0.42 * tierFrac, col);
  const tipIdx = builder.pushVertex(
    tipX,
    tipY,
    tipZ,
    fx * 0.92,
    0.38,
    fz * 0.92,
    0,
    0,
    col.r,
    col.g,
    col.b,
  );

  // Side quads between cross-section rings (verified CCW outward winding)
  for (let i = 0; i < ringStarts.length - 1; i++) {
    const r0 = ringStarts[i]!;
    const r1 = ringStarts[i + 1]!;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) & 3;
      const a = r0 + k;
      const b = r0 + kn;
      const c = r1 + kn;
      const d = r1 + k;
      builder.pushTri(a, b, c);
      builder.pushTri(a, c, d);
    }
  }

  // Outer tip pyramid
  const lastRing = ringStarts[ringStarts.length - 1]!;
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) & 3;
    builder.pushTri(lastRing + k, lastRing + kn, tipIdx);
  }
}

/**
 * Adds a sculpted, scalloped 3D painterly leaf cushion (not a sphere) with
 * tucked shaded underside, billowing crown dome, blended canopy normals, and
 * three-stop tonal vertex colors.
 */
function addLeafCushion(builder: WoodlandGeoBuilder, opts: LeafCushionOptions): void {
  const {
    cx,
    cy,
    cz,
    rx,
    ry,
    rz,
    seed,
    rings,
    sunBias,
    palette,
    crownCenter,
    crownRadii,
    crownMinY,
    crownSpanY,
  } = opts;
  const flatBottom = opts.flatBottom ?? 0.62;
  const segs = opts.segs ?? 6;
  const col = new THREE.Color();

  const pushShaded = (vx: number, vy: number, vz: number, gnx: number, gny: number, gnz: number): number => {
    const envX = (vx - crownCenter[0]) / Math.max(0.25, crownRadii[0]);
    const envY = (vy - crownCenter[1]) / Math.max(0.25, crownRadii[1]) + 0.3;
    const envZ = (vz - crownCenter[2]) / Math.max(0.25, crownRadii[2]);
    const envLen = Math.hypot(envX, envY, envZ) || 1;
    const gLen = Math.hypot(gnx, gny, gnz) || 1;

    const nx = (gnx / gLen) * 0.56 + (envX / envLen) * 0.44;
    const ny = (gny / gLen) * 0.56 + (envY / envLen) * 0.44;
    const nz = (gnz / gLen) * 0.56 + (envZ / envLen) * 0.44;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const unx = nx / nLen;
    const uny = ny / nLen;
    const unz = nz / nLen;

    const localUp = clamp((vy - (cy - ry * flatBottom)) / Math.max(0.1, ry * (1 + flatBottom)), 0, 1);
    const treeUp = clamp((vy - crownMinY) / Math.max(0.2, crownSpanY), 0, 1);
    const radialOut = clamp(
      Math.hypot(vx - crownCenter[0], vz - crownCenter[2]) / Math.max(0.25, Math.max(crownRadii[0], crownRadii[2])),
      0,
      1,
    );
    const sunDot = clamp(-unx * 0.36 + uny * 0.82 - unz * 0.24, 0, 1);
    const tone =
      0.11 + 0.34 * localUp + 0.23 * treeUp + 0.14 * radialOut + 0.18 * sunDot + sunBias;
    sampleTonalColor(palette, tone, col);

    return builder.pushVertex(vx, vy, vz, unx, uny, unz, 0, 0, col.r, col.g, col.b);
  };

  // Bottom center (tucked shaded underside)
  const botIdx = pushShaded(cx, cy - ry * flatBottom, cz, 0, -1, 0);

  const ringSpecs =
    rings === 3
      ? [
          { yFrac: -0.34, radMult: 0.86, scallop: 0.11, phase: 0.1 },
          { yFrac: 0.1, radMult: 1.04, scallop: 0.16, phase: 0.52 },
          { yFrac: 0.62, radMult: 0.66, scallop: 0.1, phase: 1.05 },
        ]
      : [
          { yFrac: -0.16, radMult: 1.0, scallop: 0.15, phase: 0.25 },
          { yFrac: 0.56, radMult: 0.68, scallop: 0.11, phase: 0.85 },
        ];

  const ringStarts: number[] = [];
  for (let r = 0; r < ringSpecs.length; r++) {
    const spec = ringSpecs[r]!;
    ringStarts.push(builder.vertexCount);
    for (let k = 0; k < segs; k++) {
      const theta = (k / segs) * Math.PI * 2 + spec.phase * 0.35;
      // Use (cos, -sin) so k -> k+1 winds CCW when viewed from +Y
      const ux = Math.cos(theta);
      const uz = -Math.sin(theta);

      const wave =
        1 +
        spec.scallop * Math.sin(theta * 3 + seed + r * 1.1) +
        spec.scallop * 0.55 * Math.cos(theta * 2 - seed * 1.6);
      const yRipple = 0.08 * Math.cos(theta * 3 - seed * 0.9 + r);

      const vx = cx + ux * rx * spec.radMult * wave;
      const vy = cy + ry * (spec.yFrac + yRipple);
      const vz = cz + uz * rz * spec.radMult * wave;

      pushShaded(vx, vy, vz, ux / Math.max(0.15, rx), spec.yFrac / Math.max(0.15, ry), uz / Math.max(0.15, rz));
    }
  }

  // Asymmetric sunlit crown peak
  const topIdx = pushShaded(
    cx + rx * 0.07 * Math.cos(seed),
    cy + ry * 0.96,
    cz + rz * 0.07 * Math.sin(seed),
    0.08 * Math.cos(seed),
    1,
    0.08 * Math.sin(seed),
  );

  // Bottom fan (outward downward winding)
  const firstRing = ringStarts[0]!;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    builder.pushTri(botIdx, firstRing + kn, firstRing + k);
  }

  // Latitude bands
  for (let r = 0; r < ringStarts.length - 1; r++) {
    const r0 = ringStarts[r]!;
    const r1 = ringStarts[r + 1]!;
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      const a = r0 + k;
      const b = r0 + kn;
      const c = r1 + kn;
      const d = r1 + k;
      builder.pushTri(a, b, c);
      builder.pushTri(a, c, d);
    }
  }

  // Top dome fan
  const lastRing = ringStarts[ringStarts.length - 1]!;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    builder.pushTri(lastRing + k, lastRing + kn, topIdx);
  }
}

function makePalette(
  baseDark: THREE.Color,
  baseMid: THREE.Color,
  baseSun: THREE.Color,
  darkScale: number,
  sunLift: number,
): FoliagePalette {
  const shade = baseDark.clone().multiplyScalar(darkScale);
  const mid = baseMid.clone();
  const sun = baseSun.clone().multiplyScalar(sunLift);
  return { shade, mid, sun };
}

/**
 * Archetype 1: Coastal Spruce — flared tapered trunk, lower branch stubs, and
 * 4 staggered tiers of gracefully drooping boughs with upturned needle tips.
 */
function buildSpruceArchetype(mats: PaintedMaterialBank): TreeArchetypeGeometry {
  const bark = new WoodlandGeoBuilder({ hasUvs: true });
  const foliage = new WoodlandGeoBuilder({ hasColors: true });

  // Tapered trunk extending high enough to peek warmly through gaps between tiers
  addCurvedTube(
    bark,
    [
      { x: 0, y: -0.09, z: 0, r: 0.138 },
      { x: 0.015, y: 0.42, z: -0.01, r: 0.094 },
      { x: 0.025, y: 1.05, z: -0.015, r: 0.062 },
      { x: 0.01, y: 1.72, z: 0.005, r: 0.03 },
      { x: 0, y: 2.08, z: 0, r: 0.014 },
    ],
    { radialSegs: 5, rootFlare: 0.34, flareLobes: 4, flarePhase: 0.3, capTip: true, vScale: 1.5 },
  );

  // Visible weathered lower limb stubs supporting the bottom bough skirt
  for (let i = 0; i < 3; i++) {
    const a = i * 2.12 + 0.5;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const y0 = 0.48 + i * 0.05;
    addCurvedTube(
      bark,
      [
        { x: ca * 0.04, y: y0, z: sa * 0.04, r: 0.034 },
        { x: ca * 0.24, y: y0 - 0.06, z: sa * 0.24, r: 0.018 },
      ],
      { radialSegs: 3, capTip: true, vScale: 1.8 },
    );
  }

  const palette = makePalette(
    mats.foliagePineDark.color.clone().offsetHSL(0.02, 0.04, -0.02),
    mats.foliagePineDark.color.clone().lerp(mats.foliagePineLight.color, 0.62),
    mats.foliagePineLight.color.clone().lerp(mats.foliageOakSun.color, 0.48),
    0.58,
    1.12,
  );

  const tiers: Array<{
    count: number;
    yBase: number;
    len: number;
    width: number;
    thick: number;
    droop: number;
    lift: number;
    angleOffset: number;
    tierFrac: number;
    detailed: boolean;
  }> = [
    {
      count: 5,
      yBase: 0.72,
      len: 0.72,
      width: 0.31,
      thick: 0.2,
      droop: 0.27,
      lift: 0.1,
      angleOffset: 0.18,
      tierFrac: 0.1,
      detailed: true,
    },
    {
      count: 4,
      yBase: 1.16,
      len: 0.61,
      width: 0.29,
      thick: 0.18,
      droop: 0.22,
      lift: 0.1,
      angleOffset: 0.82,
      tierFrac: 0.4,
      detailed: false,
    },
    {
      count: 3,
      yBase: 1.56,
      len: 0.45,
      width: 0.23,
      thick: 0.15,
      droop: 0.14,
      lift: 0.09,
      angleOffset: 0.42,
      tierFrac: 0.72,
      detailed: false,
    },
    {
      count: 3,
      yBase: 1.9,
      len: 0.28,
      width: 0.16,
      thick: 0.12,
      droop: 0.06,
      lift: 0.08,
      angleOffset: 1.15,
      tierFrac: 0.92,
      detailed: false,
    },
  ];

  for (let ti = 0; ti < tiers.length; ti++) {
    const tier = tiers[ti]!;
    for (let bi = 0; bi < tier.count; bi++) {
      const h1 = hash2D(ti * 13 + bi, 7, 101);
      const h2 = hash2D(ti * 17 + bi, 19, 103);
      const azimuth = tier.angleOffset + (bi / tier.count) * Math.PI * 2 + (h1 - 0.5) * 0.28;
      const yJitter = (h2 - 0.5) * 0.09;
      const lenVar = 0.88 + h1 * 0.24;

      addDroopingBough(foliage, {
        origin: [Math.cos(azimuth) * 0.02, tier.yBase + yJitter, Math.sin(azimuth) * 0.02],
        azimuth,
        length: tier.len * lenVar,
        width: tier.width * (0.9 + h2 * 0.22),
        thickness: tier.thick,
        droop: tier.droop * (0.86 + h2 * 0.26),
        tipLift: tier.lift * (0.85 + h1 * 0.3),
        tierFrac: tier.tierFrac,
        detailed: tier.detailed,
        palette,
        crownCenterY: 1.38,
        crownSpanY: 1.75,
        crownRadius: 0.74,
      });
    }
  }

  // Sculpted apical leader tuft (feathered spire crest, not a geometric cone)
  addLeafCushion(foliage, {
    cx: 0.01,
    cy: 2.15,
    cz: 0,
    rx: 0.14,
    ry: 0.26,
    rz: 0.14,
    seed: 1.7,
    rings: 2,
    segs: 5,
    sunBias: 0.36,
    flatBottom: 0.45,
    palette,
    crownCenter: [0, 1.4, 0],
    crownRadii: [0.7, 0.95, 0.7],
    crownMinY: 0.45,
    crownSpanY: 1.9,
  });

  return {
    species: "spruce",
    barkGeo: bark.build(),
    foliageGeo: foliage.build(),
    baseCrownRadius: foliage.maxHorizontalRadius(),
  };
}

/**
 * Archetype 2: Coastal Scots Pine — wind-swept curving reddish trunk, exposed
 * arching upper limbs, and layered wind-sculpted needle pads.
 */
function buildScotsPineArchetype(mats: PaintedMaterialBank): TreeArchetypeGeometry {
  const bark = new WoodlandGeoBuilder({ hasUvs: true });
  const foliage = new WoodlandGeoBuilder({ hasColors: true });

  // Tall, wind-characterful curved trunk with bare lower stem and flared roots
  addCurvedTube(
    bark,
    [
      { x: 0, y: -0.09, z: 0, r: 0.132 },
      { x: 0.045, y: 0.42, z: -0.025, r: 0.095 },
      { x: 0.09, y: 0.96, z: -0.02, r: 0.072 },
      { x: 0.05, y: 1.44, z: 0.02, r: 0.045 },
    ],
    { radialSegs: 5, rootFlare: 0.32, flareLobes: 3, flarePhase: 0.9, capTip: true, vScale: 1.5 },
  );

  // Three gracefully arching upper limbs carrying layered needle clouds
  const limbs: SpinePoint[][] = [
    [
      { x: 0.08, y: 0.98, z: -0.01, r: 0.056 },
      { x: 0.28, y: 1.2, z: 0.1, r: 0.036 },
      { x: 0.46, y: 1.38, z: 0.18, r: 0.018 },
    ],
    [
      { x: 0.07, y: 1.12, z: 0.0, r: 0.052 },
      { x: -0.18, y: 1.36, z: 0.14, r: 0.034 },
      { x: -0.4, y: 1.54, z: 0.24, r: 0.017 },
    ],
    [
      { x: 0.05, y: 1.28, z: 0.01, r: 0.048 },
      { x: -0.04, y: 1.56, z: -0.2, r: 0.03 },
      { x: -0.1, y: 1.76, z: -0.34, r: 0.016 },
    ],
  ];
  for (const limb of limbs) {
    addCurvedTube(bark, limb, { radialSegs: 4, capTip: true, vScale: 1.7 });
  }

  const palette = makePalette(
    mats.foliagePineDark.color.clone().offsetHSL(0.055, 0.04, -0.01),
    mats.foliagePineLight.color.clone().lerp(mats.foliagePineDark.color, 0.26).offsetHSL(0.035, -0.02, 0.0),
    mats.foliagePineLight.color.clone().lerp(mats.foliageOakSun.color, 0.52),
    0.62,
    1.1,
  );

  // Layered flattened pine needle clouds perched on each limb and at the crown apex
  const pads: Array<[number, number, number, number, number, number, number, number, 5 | 6]> = [
    // [cx, cy, cz, rx, ry, rz, seed, sunBias, segs]
    [0.44, 1.42, 0.18, 0.37, 0.16, 0.33, 0.5, 0.04, 6],
    [0.35, 1.56, 0.12, 0.27, 0.14, 0.25, 1.6, 0.24, 5],
    [-0.38, 1.58, 0.24, 0.39, 0.17, 0.35, 2.7, 0.08, 6],
    [-0.29, 1.74, 0.18, 0.28, 0.14, 0.26, 3.8, 0.28, 5],
    [-0.1, 1.78, -0.32, 0.37, 0.16, 0.34, 4.9, 0.14, 5],
    [0.14, 1.68, -0.12, 0.34, 0.16, 0.32, 6.1, 0.16, 5],
    [0.02, 1.92, -0.02, 0.39, 0.18, 0.37, 7.2, 0.3, 6],
  ];

  for (const [cx, cy, cz, rx, ry, rz, seed, sunBias, segs] of pads) {
    addLeafCushion(foliage, {
      cx,
      cy,
      cz,
      rx,
      ry,
      rz,
      seed,
      rings: 2,
      segs,
      sunBias,
      flatBottom: 0.44,
      palette,
      crownCenter: [0.02, 1.68, 0],
      crownRadii: [0.72, 0.46, 0.72],
      crownMinY: 1.24,
      crownSpanY: 0.96,
    });
  }

  return {
    species: "scotsPine",
    barkGeo: bark.build(),
    foliageGeo: foliage.build(),
    baseCrownRadius: foliage.maxHorizontalRadius(),
  };
}

/**
 * Archetype 3: Grand Coastal Oak — buttressed trunk, 4 stout arching tapered
 * primary limbs visibly cradling a clustered multi-tiered oak canopy.
 */
function buildGrandOakArchetype(mats: PaintedMaterialBank): TreeArchetypeGeometry {
  const bark = new WoodlandGeoBuilder({ hasUvs: true });
  const foliage = new WoodlandGeoBuilder({ hasColors: true });

  // Grounded buttressed oak trunk with gentle organic twist
  addCurvedTube(
    bark,
    [
      { x: 0, y: -0.09, z: 0, r: 0.178 },
      { x: -0.02, y: 0.28, z: 0.015, r: 0.138 },
      { x: -0.01, y: 0.62, z: 0.01, r: 0.118 },
      { x: 0.015, y: 0.88, z: -0.01, r: 0.09 },
    ],
    { radialSegs: 6, rootFlare: 0.4, flareLobes: 4, flarePhase: 0.55, capTip: true, vScale: 1.45 },
  );

  // 4 stout arching tapered primary limbs sweeping outward under the foliage clusters
  const oakLimbs: SpinePoint[][] = [
    // Low sweeping right-front bough
    [
      { x: 0.01, y: 0.68, z: 0.01, r: 0.082 },
      { x: 0.26, y: 0.94, z: 0.14, r: 0.056 },
      { x: 0.48, y: 1.14, z: 0.24, r: 0.026 },
    ],
    // Broad back-left limb
    [
      { x: -0.01, y: 0.72, z: 0.0, r: 0.078 },
      { x: -0.25, y: 1.02, z: -0.14, r: 0.052 },
      { x: -0.46, y: 1.24, z: -0.24, r: 0.025 },
    ],
    // High arching left-front limb
    [
      { x: -0.01, y: 0.78, z: 0.01, r: 0.072 },
      { x: -0.16, y: 1.12, z: 0.22, r: 0.048 },
      { x: -0.28, y: 1.38, z: 0.38, r: 0.024 },
    ],
    // Climbing right-back crown limb
    [
      { x: 0.01, y: 0.82, z: -0.01, r: 0.07 },
      { x: 0.12, y: 1.18, z: -0.2, r: 0.046 },
      { x: 0.22, y: 1.44, z: -0.34, r: 0.022 },
    ],
  ];
  for (const limb of oakLimbs) {
    addCurvedTube(bark, limb, { radialSegs: 4, capTip: true, vScale: 1.65 });
  }

  const palette = makePalette(
    mats.foliagePineDark.color.clone().lerp(mats.foliageOak.color, 0.24),
    mats.foliageOak.color,
    mats.foliageOakSun.color.clone().offsetHSL(-0.015, 0.04, 0.02),
    0.66,
    1.12,
  );

  // Clustered oak canopy: 3 hero 3-ring lobes + 5 secondary/highlight 5-sided scalloped puffs
  const clusters: Array<{
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    ry: number;
    rz: number;
    seed: number;
    rings: 2 | 3;
    segs: 5 | 6;
    sunBias: number;
  }> = [
    // Hero branch-supported sub-crowns
    { cx: 0.44, cy: 1.24, cz: 0.22, rx: 0.43, ry: 0.3, rz: 0.39, seed: 0.9, rings: 3, segs: 6, sunBias: 0.0 },
    { cx: -0.42, cy: 1.34, cz: -0.2, rx: 0.45, ry: 0.31, rz: 0.41, seed: 2.4, rings: 3, segs: 6, sunBias: 0.04 },
    { cx: -0.02, cy: 1.54, cz: 0.02, rx: 0.49, ry: 0.35, rz: 0.46, seed: 4.1, rings: 3, segs: 6, sunBias: 0.16 },
    // Flanking clustered bough masses (creating a craggy multi-lobe silhouette)
    { cx: -0.28, cy: 1.4, cz: 0.36, rx: 0.37, ry: 0.27, rz: 0.35, seed: 5.5, rings: 2, segs: 5, sunBias: 0.08 },
    { cx: 0.22, cy: 1.44, cz: -0.34, rx: 0.37, ry: 0.27, rz: 0.35, seed: 6.8, rings: 2, segs: 5, sunBias: 0.12 },
    { cx: -0.04, cy: 1.14, cz: -0.06, rx: 0.35, ry: 0.22, rz: 0.33, seed: 8.1, rings: 2, segs: 5, sunBias: -0.18 },
    // Sunlit upper highlight puffs perched asymmetrically across the oak crown
    { cx: 0.26, cy: 1.56, cz: 0.15, rx: 0.3, ry: 0.22, rz: 0.28, seed: 10.7, rings: 2, segs: 5, sunBias: 0.26 },
    { cx: -0.14, cy: 1.74, cz: -0.08, rx: 0.31, ry: 0.23, rz: 0.29, seed: 12.1, rings: 2, segs: 5, sunBias: 0.34 },
  ];

  for (const cl of clusters) {
    addLeafCushion(foliage, {
      ...cl,
      flatBottom: 0.56,
      palette,
      crownCenter: [0, 1.38, 0],
      crownRadii: [0.84, 0.58, 0.8],
      crownMinY: 0.94,
      crownSpanY: 1.06,
    });
  }

  return {
    species: "oak",
    barkGeo: bark.build(),
    foliageGeo: foliage.build(),
    baseCrownRadius: foliage.maxHorizontalRadius(),
  };
}

/**
 * Archetype 4: Woodland Beech / Young Deciduous — slender leaning forked stem,
 * delicate upward-arching tapered limbs, and an airy sunlit clustered crown.
 */
function buildWoodlandBeechArchetype(mats: PaintedMaterialBank): TreeArchetypeGeometry {
  const bark = new WoodlandGeoBuilder({ hasUvs: true });
  const foliage = new WoodlandGeoBuilder({ hasColors: true });

  // Graceful slender stem
  addCurvedTube(
    bark,
    [
      { x: 0, y: -0.09, z: 0, r: 0.112 },
      { x: 0.025, y: 0.34, z: -0.015, r: 0.084 },
      { x: 0.04, y: 0.78, z: -0.01, r: 0.064 },
    ],
    { radialSegs: 5, rootFlare: 0.28, flareLobes: 3, flarePhase: 1.2, capTip: true, vScale: 1.6 },
  );

  // Three upward-arching V-forked limbs
  const beechLimbs: SpinePoint[][] = [
    [
      { x: 0.04, y: 0.7, z: -0.01, r: 0.054 },
      { x: 0.2, y: 1.04, z: 0.14, r: 0.036 },
      { x: 0.32, y: 1.34, z: 0.22, r: 0.018 },
    ],
    [
      { x: 0.03, y: 0.74, z: -0.01, r: 0.052 },
      { x: -0.14, y: 1.08, z: 0.1, r: 0.034 },
      { x: -0.28, y: 1.4, z: 0.16, r: 0.017 },
    ],
    [
      { x: 0.04, y: 0.76, z: -0.01, r: 0.05 },
      { x: -0.02, y: 1.14, z: -0.18, r: 0.032 },
      { x: -0.06, y: 1.48, z: -0.28, r: 0.016 },
    ],
  ];
  for (const limb of beechLimbs) {
    addCurvedTube(bark, limb, { radialSegs: 4, capTip: true, vScale: 1.75 });
  }

  const palette = makePalette(
    mats.foliagePineLight.color.clone().lerp(mats.foliagePineDark.color, 0.38),
    mats.foliageOak.color.clone().lerp(mats.foliageOakSun.color, 0.28),
    mats.foliageOakSun.color.clone().offsetHSL(-0.02, 0.06, 0.04),
    0.68,
    1.15,
  );

  const clusters: Array<{
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    ry: number;
    rz: number;
    seed: number;
    rings: 2 | 3;
    segs: 5 | 6;
    sunBias: number;
  }> = [
    { cx: 0.3, cy: 1.38, cz: 0.2, rx: 0.35, ry: 0.27, rz: 0.33, seed: 1.2, rings: 3, segs: 6, sunBias: 0.04 },
    { cx: -0.26, cy: 1.44, cz: 0.14, rx: 0.36, ry: 0.28, rz: 0.33, seed: 3.1, rings: 3, segs: 6, sunBias: 0.08 },
    { cx: -0.06, cy: 1.54, cz: -0.26, rx: 0.35, ry: 0.26, rz: 0.33, seed: 4.9, rings: 2, segs: 5, sunBias: 0.12 },
    { cx: 0.06, cy: 1.24, cz: -0.06, rx: 0.31, ry: 0.22, rz: 0.29, seed: 6.3, rings: 2, segs: 5, sunBias: -0.16 },
    { cx: 0.14, cy: 1.64, cz: 0.03, rx: 0.3, ry: 0.23, rz: 0.28, seed: 7.7, rings: 2, segs: 5, sunBias: 0.22 },
    { cx: -0.06, cy: 1.78, cz: -0.03, rx: 0.28, ry: 0.22, rz: 0.27, seed: 10.4, rings: 2, segs: 5, sunBias: 0.34 },
  ];

  for (const cl of clusters) {
    addLeafCushion(foliage, {
      ...cl,
      flatBottom: 0.58,
      palette,
      crownCenter: [0.02, 1.48, 0],
      crownRadii: [0.64, 0.52, 0.62],
      crownMinY: 1.04,
      crownSpanY: 0.96,
    });
  }

  return {
    species: "beech",
    barkGeo: bark.build(),
    foliageGeo: foliage.build(),
    baseCrownRadius: foliage.maxHorizontalRadius(),
  };
}

export function createWoodlandArchetypes(
  mats: PaintedMaterialBank,
): Record<WoodlandSpecies, TreeArchetypeGeometry> {
  return {
    spruce: buildSpruceArchetype(mats),
    scotsPine: buildScotsPineArchetype(mats),
    oak: buildGrandOakArchetype(mats),
    beech: buildWoodlandBeechArchetype(mats),
  };
}

interface ExclusionBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function distToBox(wx: number, wz: number, box: ExclusionBox): number {
  const dx = wx < box.minX ? box.minX - wx : wx > box.maxX ? wx - box.maxX : 0;
  const dz = wz < box.minZ ? box.minZ - wz : wz > box.maxZ ? wz - box.maxZ : 0;
  return Math.hypot(dx, dz);
}

/**
 * Plans organic, varied, grounded woodland tree groups across all unoccupied
 * forest tiles while avoiding grid rows and strictly clearing plots and roads.
 */
export function planWoodlandPlacements(
  state: GameState,
  sampleHeight: (gx: number, gy: number) => number,
  baseCrownRadii: Readonly<Record<WoodlandSpecies, number>>,
): WoodlandPlacement[] {
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const seed = state.seed;
  const mapSpan = Math.max(mw, mh);
  // On large 128x128 / 160x160 maps, gently thin interior copse doubling and boost crown fullness
  // slightly so forests stay visually lush while bounding total tree triangles for iPad/WebGL.
  const largeFactor = mapSpan <= 96 ? 1.0 : Math.max(0.56, 96 / mapSpan);
  const largeScaleBoost = 1 + (1 - largeFactor) * 0.16;
  const copseThreshold = mapSpan <= 96 ? 0.75 : 0.75 + (1 - largeFactor) * 0.36;
  const singleThreshold = mapSpan <= 96 ? 0.46 : 0.46 + (1 - largeFactor) * 0.2;
  const sepScale = 1 + (1 - largeFactor) * 0.42;

  // Spatial bucket index for building & road exclusion footprints (8x8 tile cells)
  const CELL = 8;
  const gridCols = Math.ceil(mw / CELL);
  const gridRows = Math.ceil(mh / CELL);
  const exclCells: ExclusionBox[][] = Array.from({ length: gridCols * gridRows }, () => []);

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    const fp = BUILDING_DEFS[b.type].footprint;
    const box: ExclusionBox = {
      minX: b.x - 0.5,
      maxX: b.x + fp - 0.5,
      minZ: b.y - 0.5,
      maxZ: b.y + fp - 0.5,
    };
    const c0 = clamp(Math.floor((box.minX - 2) / CELL), 0, gridCols - 1);
    const c1 = clamp(Math.floor((box.maxX + 2) / CELL), 0, gridCols - 1);
    const r0 = clamp(Math.floor((box.minZ - 2) / CELL), 0, gridRows - 1);
    const r1 = clamp(Math.floor((box.maxZ + 2) / CELL), 0, gridRows - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        exclCells[r * gridCols + c]!.push(box);
      }
    }
  }

  const nearestBuiltEdge = (wx: number, wz: number): number => {
    const cx = clamp(Math.floor(wx / CELL), 0, gridCols - 1);
    const cz = clamp(Math.floor(wz / CELL), 0, gridRows - 1);
    const list = exclCells[cz * gridCols + cx]!;
    let best = Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = distToBox(wx, wz, list[i]!);
      if (d < best) best = d;
    }
    return best;
  };

  // Spatial hash for placed trees to enforce organic minimum spacing (no stacked trunks)
  const placedCells = new Map<number, Array<{ x: number; z: number; minSep: number }>>();
  const cellKey = (ix: number, iz: number): number => (iz + 16) * 4096 + (ix + 16);

  const hasCloseTree = (wx: number, wz: number, reqSep: number): boolean => {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = placedCells.get(cellKey(ix + dx, iz + dz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i]!;
          const sep = Math.max(reqSep, p.minSep);
          const ddx = wx - p.x;
          const ddz = wz - p.z;
          if (ddx * ddx + ddz * ddz < sep * sep) return true;
        }
      }
    }
    return false;
  };

  const recordTree = (wx: number, wz: number, minSep: number): void => {
    const k = cellKey(Math.floor(wx), Math.floor(wz));
    let bucket = placedCells.get(k);
    if (!bucket) {
      bucket = [];
      placedCells.set(k, bucket);
    }
    bucket.push({ x: wx, z: wz, minSep });
  };

  const isFreeForest = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= mw || ty >= mh) return false;
    const t = state.tiles[ty * mw + tx];
    return Boolean(t && t.terrain === "forest" && t.buildingId === null);
  };

  const buildingById = new Map<number, GameState["buildings"][number]>();
  for (const b of state.buildings) buildingById.set(b.id, b);

  const hasBuiltAt = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= mw || ty >= mh) return false;
    const t = state.tiles[ty * mw + tx];
    return Boolean(t && t.buildingId !== null);
  };

  const hasStructureAt = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= mw || ty >= mh) return false;
    const t = state.tiles[ty * mw + tx];
    if (!t || t.buildingId === null) return false;
    const b = buildingById.get(t.buildingId);
    return Boolean(b && b.type !== "road");
  };

  const placements: WoodlandPlacement[] = [];

  for (let ty = 0; ty < mh; ty++) {
    for (let tx = 0; tx < mw; tx++) {
      const tile = state.tiles[ty * mw + tx];
      if (!tile || tile.terrain !== "forest" || tile.buildingId !== null) continue;

      // Count neighboring unoccupied forest tiles to distinguish deep groves vs edges
      let forestNeighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (isFreeForest(tx + dx, ty + dy)) forestNeighbors++;
        }
      }

      // Suppress woodland trees only on town-enclosed pockets (2+ orthogonal built sides or 2+ non-road buildings)
      // so carts never drive through trunks while straight country roads keep lush roadside trees.
      let builtOrtho = 0;
      if (hasBuiltAt(tx - 1, ty)) builtOrtho++;
      if (hasBuiltAt(tx + 1, ty)) builtOrtho++;
      if (hasBuiltAt(tx, ty - 1)) builtOrtho++;
      if (hasBuiltAt(tx, ty + 1)) builtOrtho++;
      let structureNeighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (hasStructureAt(tx + dx, ty + dy)) structureNeighbors++;
        }
      }
      if (builtOrtho >= 2 || structureNeighbors >= 2) continue;

      // Compute directional safe bounds inside this tile (generous clearance from adjacent roads/plots so trunks stay >=0.42 tiles off streets)
      const leftFree = isFreeForest(tx - 1, ty);
      const rightFree = isFreeForest(tx + 1, ty);
      const upFree = isFreeForest(tx, ty - 1);
      const downFree = isFreeForest(tx, ty + 1);

      const minOx = leftFree ? -0.44 : hasBuiltAt(tx - 1, ty) ? -0.06 : -0.32;
      const maxOx = rightFree ? 0.44 : hasBuiltAt(tx + 1, ty) ? 0.06 : 0.32;
      const minOz = upFree ? -0.44 : hasBuiltAt(tx, ty - 1) ? -0.06 : -0.32;
      const maxOz = downFree ? 0.44 : hasBuiltAt(tx, ty + 1) ? 0.06 : 0.32;

      // Multi-scale continuous noise creates organic copses, clearings, and species stands
      const groveNoise = smoothNoise2D(tx * 0.26, ty * 0.26, seed + 257);
      const speciesNoise = smoothNoise2D(tx * 0.15, ty * 0.15, seed + 113);
      const micro = hash2D(tx, ty, seed + 41);
      const micro2 = hash2D(tx + 37, ty + 19, seed + 89);

      // Isolated single/tiny patches always stay visibly treed; groves alternate lush copses & tiny dappled pockets
      let targetCount = 0;
      if (forestNeighbors <= 2) {
        targetCount = micro < 0.78 * (0.78 + 0.22 * largeFactor) ? 1 : 0;
      } else {
        const densityScore = groveNoise * 0.56 + micro * 0.44;
        if (densityScore > copseThreshold) {
          targetCount = 2; // Tight organic copse (dominant tree + companion)
        } else if (densityScore > singleThreshold) {
          targetCount = 1; // Grounded woodland tree
        } else {
          targetCount = 0; // Small dappled woodland breathing pocket
        }
      }

      if (targetCount === 0) continue;

      // Species stand coherence blended subtly with tile.variant
      const variantBias = (tile.variant % 2 === 0 ? -0.12 : 0.12);
      const standValue = clamp(speciesNoise + variantBias, 0, 1);
      const isEdge = forestNeighbors <= 4;

      for (let k = 0; k < targetCount; k++) {
        const jx = hash2D(tx * 5 + k * 11, ty * 7 + k * 3, seed + 173);
        const jz = hash2D(tx * 7 + k * 5, ty * 5 + k * 13, seed + 211);
        const hScale = hash2D(tx * 3 + k, ty * 11 + k * 7, seed + 307);
        const hRot = hash2D(tx * 13 + k * 7, ty * 3 + k * 5, seed + 353);
        const hTint = hash2D(tx * 19 + k * 3, ty * 17 + k * 11, seed + 409);
        const hLean = hash2D(tx * 23 + k, ty * 29 + k * 3, seed + 443);

        // Spread copse pairs onto opposite sides of the tile so they nestle organically
        let fx = jx;
        let fz = jz;
        if (targetCount === 2) {
          const pairAngle = micro2 * Math.PI * 2 + k * Math.PI + (jx - 0.5) * 0.65;
          const pairDist = 0.24 + jz * 0.16;
          fx = clamp(0.5 + Math.cos(pairAngle) * pairDist, 0.05, 0.95);
          fz = clamp(0.5 + Math.sin(pairAngle) * pairDist, 0.05, 0.95);
        }

        const ox = minOx + (maxOx - minOx) * fx;
        const oz = minOz + (maxOz - minOz) * fz;
        const wx = tx + ox;
        const wz = ty + oz;

        // Ground height check at exact jittered position
        const rawH = sampleHeight(wx, wz);
        if (rawH < 0.34) continue;

        // Strictly clear building & road footprints
        const builtDist = nearestBuiltEdge(wx, wz);
        if (builtDist < 0.3) continue;

        // Pick species from coherent stand biome with natural mixed-woodland variety
        let species: WoodlandSpecies;
        const mixRoll = hash2D(tx * 11 + k * 17, ty * 13 + k * 7, seed + 503);
        if (standValue < 0.45) {
          // Conifer stand: tall spruces accented by arching Scots pines (and occasional edge beech)
          if (k === 1 && mixRoll > 0.66) species = "scotsPine";
          else if (isEdge && mixRoll > 0.72) species = "scotsPine";
          else species = mixRoll < 0.62 ? "spruce" : "scotsPine";
        } else if (standValue > 0.58) {
          // Broadleaf oak glade: grand oaks paired with slender woodland beeches
          if (k === 1) species = mixRoll < 0.68 ? "beech" : "oak";
          else species = mixRoll < 0.64 ? "oak" : "beech";
        } else {
          // Mixed coastal transition woodland
          if (mixRoll < 0.3) species = "spruce";
          else if (mixRoll < 0.54) species = "scotsPine";
          else if (mixRoll < 0.78) species = "oak";
          else species = "beech";
        }

        // Age & height stratification: dominant interior trees vs tucked companions & edge saplings
        const isCompanion = k === 1;
        let baseScale =
          (isCompanion
            ? 0.64 + hScale * 0.28
            : isEdge
              ? 0.74 + hScale * 0.32
              : 0.86 + hScale * 0.38) * largeScaleBoost;

        // Dampen scale near buildings/roads so overhanging canopies never clip plots or streets
        const baseCrown = baseCrownRadii[species];
        const maxScaleForClearance = (builtDist - 0.04) / baseCrown;
        if (maxScaleForClearance < 0.5) continue;
        baseScale = Math.min(baseScale, maxScaleForClearance);

        const aspectVar = (hash2D(tx + k * 7, ty + k * 19, seed + 563) - 0.5) * 0.18;
        const scaleXZ = Math.min(baseScale * (1 - aspectVar * 0.45), maxScaleForClearance);
        const scaleY = baseScale * (1 + aspectVar * 0.65);

        const reqSep = (species === "oak" ? 0.54 : 0.44) * Math.min(1.15, scaleXZ) * sepScale;
        if (hasCloseTree(wx, wz, reqSep)) continue;

        recordTree(wx, wz, reqSep * 0.85);

        const baseY = Math.max(LAND_ELEVATION, sculptedSurfaceY(rawH));
        const rotY = hRot * Math.PI * 2;
        const leanMag = (0.015 + hLean * 0.04) * (species === "scotsPine" ? 1.35 : 1);
        const leanDir = hash2D(tx * 7 + k, ty * 19, seed + 613) * Math.PI * 2;

        // Subtle painterly per-tree linear tint variation (including warm sunlit beech accents)
        const warmth = (hTint - 0.5) * 2; // [-1, 1]
        const luma = 0.94 + (hash2D(tx + 3, ty + k * 13, seed + 647) - 0.5) * 0.16;
        const goldenBeech = species === "beech" && hTint > 0.82 ? 0.12 : 0;
        const foliageTint: [number, number, number] =
          species === "spruce" || species === "scotsPine"
            ? [
                clamp(luma * (0.95 + warmth * 0.1), 0.76, 1.16),
                clamp(luma * (1.0 + warmth * 0.05), 0.84, 1.16),
                clamp(luma * (0.98 - warmth * 0.1), 0.78, 1.16),
              ]
            : [
                clamp(luma * (1.0 + warmth * 0.13 + goldenBeech), 0.82, 1.24),
                clamp(luma * (0.99 + warmth * 0.06 + goldenBeech * 0.35), 0.84, 1.18),
                clamp(luma * (0.93 - warmth * 0.13 - goldenBeech * 0.4), 0.7, 1.12),
              ];

        const barkWarm = (hash2D(tx + k * 5, ty + 23, seed + 701) - 0.5) * 0.16;
        const barkTint: [number, number, number] =
          species === "scotsPine"
            ? [1.06 + barkWarm, 0.92 + barkWarm * 0.6, 0.84 + barkWarm * 0.4]
            : species === "beech"
              ? [1.02 + barkWarm, 1.0 + barkWarm * 0.7, 0.98 + barkWarm * 0.5]
              : [0.95 + barkWarm, 0.92 + barkWarm * 0.6, 0.88 + barkWarm * 0.5];

        placements.push({
          species,
          x: wx,
          y: baseY,
          z: wz,
          scaleXZ,
          scaleY,
          rotY,
          leanX: Math.cos(leanDir) * leanMag,
          leanZ: Math.sin(leanDir) * leanMag,
          foliageTint,
          barkTint,
          crownRadius: baseCrown * scaleXZ,
        });
      }
    }
  }

  return placements;
}

/**
 * Builds the complete instanced woodland layer using at most 8 InstancedMeshes
 * (4 bark + 4 painterly vertex-colored foliage archetypes) with full shadow
 * support, gentle canopy wind sway, and survey/planning mode miniaturization.
 */
export function buildWoodlandForest(
  state: GameState,
  mats: PaintedMaterialBank,
  sampleHeight: (gx: number, gy: number) => number,
): InstancedForestLayer {
  const group = new THREE.Group();
  const canopyGroup = new THREE.Group();
  group.add(canopyGroup);

  const archetypes = createWoodlandArchetypes(mats);
  const baseCrownRadii: Record<WoodlandSpecies, number> = {
    spruce: archetypes.spruce.baseCrownRadius,
    scotsPine: archetypes.scotsPine.baseCrownRadius,
    oak: archetypes.oak.baseCrownRadius,
    beech: archetypes.beech.baseCrownRadius,
  };

  const placements = planWoodlandPlacements(state, sampleHeight, baseCrownRadii);

  const bySpecies: Record<WoodlandSpecies, WoodlandPlacement[]> = {
    spruce: [],
    scotsPine: [],
    oak: [],
    beech: [],
  };
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i]!;
    bySpecies[p.species].push(p);
  }

  // Texture-free vertex-colored foliage materials derived from bank roughness
  // (safely disposed by disposeObject3D without touching any PaintedMaterialBank textures)
  const coniferFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: mats.foliagePineDark.roughness,
    metalness: 0,
  });
  const deciduousFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: mats.foliageOak.roughness,
    metalness: 0,
  });

  const speciesOrder: readonly WoodlandSpecies[] = ["spruce", "scotsPine", "oak", "beech"];
  let usedConiferMat = false;
  let usedDeciduousMat = false;
  const windClock: CanopyWindClock = { value: 0 };
  const canopyMeshes: THREE.InstancedMesh[] = [];

  const CELL_SIZE = 12;
  const cellOf = (p: WoodlandPlacement) => Math.floor(p.z / CELL_SIZE) * 1024 + Math.floor(p.x / CELL_SIZE);

  interface SpeciesPoolEntry {
    barkMesh: THREE.InstancedMesh;
    foliageMesh: THREE.InstancedMesh;
    orig: Float32Array;
    mini: Float32Array | null;
    pool: SpatialInstancePool;
  }
  const speciesPools: SpeciesPoolEntry[] = [];

  for (const species of speciesOrder) {
    const list = bySpecies[species];
    const arch = archetypes[species];
    if (list.length === 0) {
      arch.barkGeo.dispose();
      arch.foliageGeo.dispose();
      continue;
    }

    // Sort placements into contiguous 12x12 world cells with tight Box3 bounds for exact frustum/shadow compaction
    list.sort((a, b) => cellOf(a) - cellOf(b));
    const cells: SpatialInstanceCell[] = [];
    let ci = 0;
    while (ci < list.length) {
      const key = cellOf(list[ci]!);
      const start = ci;
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      while (ci < list.length && cellOf(list[ci]!) === key) {
        const p = list[ci]!;
        const r = p.crownRadius + 0.25;
        const h = p.scaleY * 2.45;
        if (p.x - r < minX) minX = p.x - r;
        if (p.x + r > maxX) maxX = p.x + r;
        if (p.y < minY) minY = p.y;
        if (p.y + h > maxY) maxY = p.y + h;
        if (p.z - r < minZ) minZ = p.z - r;
        if (p.z + r > maxZ) maxZ = p.z + r;
        ci++;
      }
      const box = new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
      cells.push({ box, start, count: ci - start });
    }

    const isConifer = species === "spruce" || species === "scotsPine";
    const foliageMat = isConifer ? coniferFoliageMat : deciduousFoliageMat;
    if (isConifer) usedConiferMat = true;
    else usedDeciduousMat = true;

    const barkMesh = new THREE.InstancedMesh(arch.barkGeo, mats.bark, list.length);
    const foliageMesh = new THREE.InstancedMesh(arch.foliageGeo, foliageMat, list.length);

    barkMesh.name = `woodland-${species}-bark`;
    foliageMesh.name = `woodland-${species}-foliage`;
    barkMesh.castShadow = true;
    barkMesh.receiveShadow = true;
    foliageMesh.castShadow = true;
    foliageMesh.receiveShadow = true;
    barkMesh.frustumCulled = false;
    foliageMesh.frustumCulled = false;
    barkMesh.matrixAutoUpdate = false;
    barkMesh.updateMatrix();
    foliageMesh.matrixAutoUpdate = false;
    foliageMesh.updateMatrix();

    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      TMP_DUMMY.position.set(p.x, p.y, p.z);
      TMP_DUMMY.rotation.set(p.leanX, p.rotY, p.leanZ, "YXZ");
      TMP_DUMMY.scale.set(p.scaleXZ, p.scaleY, p.scaleXZ);
      TMP_DUMMY.updateMatrix();

      barkMesh.setMatrixAt(i, TMP_DUMMY.matrix);
      foliageMesh.setMatrixAt(i, TMP_DUMMY.matrix);

      TMP_COLOR.setRGB(p.barkTint[0], p.barkTint[1], p.barkTint[2]);
      barkMesh.setColorAt(i, TMP_COLOR);

      TMP_COLOR.setRGB(p.foliageTint[0], p.foliageTint[1], p.foliageTint[2]);
      foliageMesh.setColorAt(i, TMP_COLOR);
    }

    barkMesh.instanceMatrix.needsUpdate = true;
    foliageMesh.instanceMatrix.needsUpdate = true;
    if (barkMesh.instanceColor) barkMesh.instanceColor.needsUpdate = true;
    if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
    barkMesh.computeBoundingSphere();
    foliageMesh.computeBoundingSphere();

    const orig = new Float32Array(barkMesh.instanceMatrix.array);
    const pool = new SpatialInstancePool(
      [barkMesh, foliageMesh],
      cells,
      [orig, orig],
      [
        barkMesh.instanceColor ? new Float32Array(barkMesh.instanceColor.array) : null,
        foliageMesh.instanceColor ? new Float32Array(foliageMesh.instanceColor.array) : null,
      ],
      true,
    );
    speciesPools.push({ barkMesh, foliageMesh, orig, mini: null, pool });

    group.add(barkMesh);
    canopyGroup.add(foliageMesh);
    canopyMeshes.push(foliageMesh);
  }

  if (usedConiferMat) applyCanopyWindShader(coniferFoliageMat, windClock);
  else coniferFoliageMat.dispose();
  if (usedDeciduousMat) applyCanopyWindShader(deciduousFoliageMat, windClock);
  else deciduousFoliageMat.dispose();

  if (canopyMeshes.length > 0) {
    const canopyDepthMat = createCanopyWindDepthMaterial(windClock);
    bindCanopyDepthDisposal(canopyMeshes, canopyDepthMat);
  }

  // Miniaturize trees in place on the survey/planning map while keeping exact root anchors.
  // Lazily cache pre-scaled Float32Array buffers so toggling planning mode is a single
  // zero-allocation memcpy with no Matrix4 math or bounding-sphere stalls on large islands.
  const PLAN_SCALE = 0.43;
  let planning = false;
  let lastCamFrustum: THREE.Frustum | null = null;
  let lastShadowFrustum: THREE.Frustum | null = null;

  function ensureMini(entry: SpeciesPoolEntry): Float32Array {
    if (entry.mini) return entry.mini;
    const src = entry.orig;
    const mini = new Float32Array(src.length);
    const count = src.length / 16;
    for (let i = 0; i < count; i++) {
      const o = i * 16;
      // Scale basis columns (0, 1, 2) by PLAN_SCALE while preserving translation (column 3)
      mini[o] = src[o]! * PLAN_SCALE;
      mini[o + 1] = src[o + 1]! * PLAN_SCALE;
      mini[o + 2] = src[o + 2]! * PLAN_SCALE;
      mini[o + 3] = src[o + 3]!;
      mini[o + 4] = src[o + 4]! * PLAN_SCALE;
      mini[o + 5] = src[o + 5]! * PLAN_SCALE;
      mini[o + 6] = src[o + 6]! * PLAN_SCALE;
      mini[o + 7] = src[o + 7]!;
      mini[o + 8] = src[o + 8]! * PLAN_SCALE;
      mini[o + 9] = src[o + 9]! * PLAN_SCALE;
      mini[o + 10] = src[o + 10]! * PLAN_SCALE;
      mini[o + 11] = src[o + 11]!;
      mini[o + 12] = src[o + 12]!;
      mini[o + 13] = src[o + 13]!;
      mini[o + 14] = src[o + 14]!;
      mini[o + 15] = src[o + 15]!;
    }
    entry.mini = mini;
    entry.pool.setAltMatrices([mini, mini]);
    return mini;
  }

  function setPlanningMode(active: boolean): boolean {
    if (planning === active) return false;
    planning = active;
    for (let m = 0; m < speciesPools.length; m++) {
      const entry = speciesPools[m]!;
      if (active) ensureMini(entry);
      if (lastCamFrustum) {
        entry.pool.cull(lastCamFrustum, lastShadowFrustum, active);
      } else {
        const src = active ? entry.mini! : entry.orig;
        (entry.barkMesh.instanceMatrix.array as Float32Array).set(src);
        (entry.foliageMesh.instanceMatrix.array as Float32Array).set(src);
        entry.barkMesh.instanceMatrix.needsUpdate = true;
        entry.foliageMesh.instanceMatrix.needsUpdate = true;
      }
    }
    return true;
  }

  function cullToFrusta(camFrustum: THREE.Frustum, shadowFrustum: THREE.Frustum | null): void {
    lastCamFrustum = camFrustum;
    lastShadowFrustum = shadowFrustum;
    for (let m = 0; m < speciesPools.length; m++) {
      const entry = speciesPools[m]!;
      if (planning) ensureMini(entry);
      entry.pool.cull(camFrustum, shadowFrustum, planning);
    }
  }

  function setWindTime(timeSec: number): void {
    windClock.value = wrapCanopyWindTime(timeSec);
  }

  return {
    group,
    canopyGroup,
    treeCount: placements.length,
    get windTime() {
      return windClock.value;
    },
    setWindTime,
    setPlanningMode,
    cullToFrusta,
  };
}
