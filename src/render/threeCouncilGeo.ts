import * as THREE from "#island-scene";
import {
  type AddPartOptions,
  createLocalRng,
  StaticMeshBuilder,
} from "./threeIndustryGeo.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * StaticMeshBuilder specialization for council landmarks that assigns one uniform
 * shadow bucket per shared material so every opaque material merges into a single
 * GPU draw call per batch.
 */
export class CouncilBatch extends StaticMeshBuilder {
  private readonly glowMat: THREE.Material;
  private readonly ropeMat: THREE.Material;

  public constructor(mats: PaintedMaterialBank) {
    super();
    this.glowMat = mats.windowGlow;
    this.ropeMat = mats.ropeHemp;
  }

  public override add(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options: AddPartOptions = {},
  ): this {
    const noShadow = material === this.glowMat || material === this.ropeMat;
    return super.add(geometry, material, {
      ...options,
      castShadow: !noShadow,
      receiveShadow: !noShadow,
    });
  }
}

/**
 * Bakes every Mesh inside a temporary THREE.Object3D hierarchy into a StaticMeshBuilder
 * under an optional local transform, then disposes each temporary BufferGeometry once.
 */
export function bakeGroupIntoBuilder(
  builder: StaticMeshBuilder,
  src: THREE.Object3D,
  pos: readonly [number, number, number] = [0, 0, 0],
  rot: readonly [number, number, number] = [0, 0, 0],
  scale: number | readonly [number, number, number] = 1,
): void {
  const wrapper = new THREE.Group();
  wrapper.position.set(pos[0], pos[1], pos[2]);
  wrapper.rotation.set(rot[0], rot[1], rot[2]);
  if (typeof scale === "number") {
    wrapper.scale.setScalar(scale);
  } else {
    wrapper.scale.set(scale[0], scale[1], scale[2]);
  }
  wrapper.add(src);
  wrapper.updateMatrixWorld(true);

  const uniqueGeos = new Set<THREE.BufferGeometry>();
  wrapper.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    uniqueGeos.add(mesh.geometry);
    builder.add(mesh.geometry, mesh.material, {
      matrix: mesh.matrixWorld,
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
      keepGeometry: true,
    });
  });

  for (const geo of uniqueGeos) {
    geo.dispose();
  }
}

/**
 * Watertight chamfered rectangular prism (octagonal plan) spanning y in [yBottom, yTop],
 * centered on X/Z with half-extents rx, rz and corner chamfer c.
 */
export function createChamferedPlinthGeo(
  rx: number,
  rz: number,
  yBottom: number,
  yTop: number,
  chamfer: number,
): THREE.BufferGeometry {
  const c = Math.max(0.02, Math.min(chamfer, rx * 0.45, rz * 0.45));
  // Clockwise in XZ when viewed from +Y so side extrusion produces outward CCW winding
  const ring: Array<readonly [number, number]> = [
    [-rx + c, rz],
    [rx - c, rz],
    [rx, rz - c],
    [rx, -rz + c],
    [rx - c, -rz],
    [-rx + c, -rz],
    [-rx, -rz + c],
    [-rx, rz - c],
  ];

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = ring.length;
  const h = yTop - yBottom;

  // Top face (+Y normal)
  const topCenter = pos.length / 3;
  pos.push(0, yTop, 0);
  uv.push(0.5, 0.5);
  const topStart = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const [x, z] = ring[i]!;
    pos.push(x, yTop, z);
    uv.push(0.5 + x / (rx * 2), 0.5 + z / (rz * 2));
  }
  for (let i = 0; i < n; i++) {
    const a = topStart + i;
    const b = topStart + ((i + 1) % n);
    // Ring goes (-x,+z) -> (+x,+z) -> (+x,-z) which is CCW from +Y!
    idx.push(topCenter, a, b);
  }

  // Bottom face (-Y normal)
  const botCenter = pos.length / 3;
  pos.push(0, yBottom, 0);
  uv.push(0.5, 0.5);
  const botStart = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const [x, z] = ring[i]!;
    pos.push(x, yBottom, z);
    uv.push(0.5 + x / (rx * 2), 0.5 + z / (rz * 2));
  }
  for (let i = 0; i < n; i++) {
    const a = botStart + i;
    const b = botStart + ((i + 1) % n);
    idx.push(botCenter, b, a);
  }

  // Side walls (separate vertices per face for crisp flat normals)
  let perimU = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    const u0 = perimU;
    const u1 = perimU + segLen * 0.75;
    perimU = u1;

    const base = pos.length / 3;
    pos.push(
      x0, yBottom, z0,
      x1, yBottom, z1,
      x1, yTop, z1,
      x0, yTop, z0,
    );
    uv.push(u0, 0, u1, 0, u1, h * 0.85, u0, h * 0.85);
    // Outward winding: (p1-p0) x (p3-p0) points outward when ring is CCW in XZ
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight 3D brass clockwork gear wheel centered on origin, lying in the XY plane
 * (rotation axis = Z). Includes crisp trapezoidal teeth, solid rim, hub collar, and spokes
 * merged into a single low-poly BufferGeometry for 1 draw call per animated gear.
 */
export function createSculptedGearGeo(
  outerRadius: number,
  teeth: number,
  thickness: number,
  spokes = 4,
): THREE.BufferGeometry {
  const safeTeeth = Math.max(6, Math.round(teeth));
  const rootR = outerRadius * 0.82;
  const rimInnerR = outerRadius * 0.62;
  const hubR = outerRadius * 0.24;
  const halfT = thickness * 0.5;

  // Build crisp 2D gear outer silhouette (4 points per tooth)
  const ringPts: Array<readonly [number, number]> = [];
  const step = (Math.PI * 2) / safeTeeth;
  for (let i = 0; i < safeTeeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.16;
    const a2 = a0 + step * 0.38;
    const a3 = a0 + step * 0.54;
    ringPts.push(
      [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
      [Math.cos(a1) * outerRadius, Math.sin(a1) * outerRadius],
      [Math.cos(a2) * outerRadius, Math.sin(a2) * outerRadius],
      [Math.cos(a3) * rootR, Math.sin(a3) * rootR],
    );
  }

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ): void => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    const inv = 1 / (outerRadius * 2);
    uv.push(
      0.5 + ax * inv, 0.5 + ay * inv,
      0.5 + bx * inv, 0.5 + by * inv,
      0.5 + cx * inv, 0.5 + cy * inv,
    );
    idx.push(base, base + 1, base + 2);
  };

  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ): void => {
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  // Extruded outer rim & teeth annulus between rimInnerR and toothed outline
  const n = ringPts.length;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = ringPts[i]!;
    const [x1, y1] = ringPts[(i + 1) % n]!;
    const ang0 = Math.atan2(y0, x0);
    const ang1 = Math.atan2(y1, x1);
    const ix0 = Math.cos(ang0) * rimInnerR;
    const iy0 = Math.sin(ang0) * rimInnerR;
    const ix1 = Math.cos(ang1) * rimInnerR;
    const iy1 = Math.sin(ang1) * rimInnerR;

    // Front (+Z) annulus quad
    pushQuad(ix0, iy0, halfT, x0, y0, halfT, x1, y1, halfT, ix1, iy1, halfT);
    // Back (-Z) annulus quad
    pushQuad(ix0, iy0, -halfT, ix1, iy1, -halfT, x1, y1, -halfT, x0, y0, -halfT);
    // Outer tooth edge wall
    pushQuad(x0, y0, -halfT, x1, y1, -halfT, x1, y1, halfT, x0, y0, halfT);
    // Inner rim wall
    pushQuad(ix0, iy0, halfT, ix1, iy1, halfT, ix1, iy1, -halfT, ix0, iy0, -halfT);
  }

  // Helper to append a closed box in local coordinates
  const addLocalBox = (
    cx: number, cy: number, cz: number,
    w: number, h: number, d: number,
    rotZ: number,
  ): void => {
    const c = Math.cos(rotZ);
    const s = Math.sin(rotZ);
    const hw = w * 0.5;
    const hh = h * 0.5;
    const hd = d * 0.5;
    const xf = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * c - ly * s,
      cy + lx * s + ly * c,
      cz + lz,
    ];
    const p000 = xf(-hw, -hh, -hd);
    const p100 = xf(hw, -hh, -hd);
    const p110 = xf(hw, hh, -hd);
    const p010 = xf(-hw, hh, -hd);
    const p001 = xf(-hw, -hh, hd);
    const p101 = xf(hw, -hh, hd);
    const p111 = xf(hw, hh, hd);
    const p011 = xf(-hw, hh, hd);
    pushQuad(...p001, ...p101, ...p111, ...p011); // +Z
    pushQuad(...p100, ...p000, ...p010, ...p110); // -Z
    pushQuad(...p010, ...p011, ...p111, ...p110); // +Y
    pushQuad(...p000, ...p100, ...p101, ...p001); // -Y
    pushQuad(...p100, ...p110, ...p111, ...p101); // +X
    pushQuad(...p001, ...p011, ...p010, ...p000); // -X
  };

  // Spokes connecting hub to inner rim
  const spokeCount = Math.max(3, Math.round(spokes));
  const spokeLen = rimInnerR - hubR * 0.7;
  const spokeW = Math.max(0.022, outerRadius * 0.13);
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2;
    const midR = hubR * 0.7 + spokeLen * 0.5;
    addLocalBox(
      Math.cos(a) * midR,
      Math.sin(a) * midR,
      0,
      spokeLen + 0.02,
      spokeW,
      thickness * 0.76,
      a,
    );
  }

  // Raised central hub collar (8-sided prism)
  const hubSegs = 8;
  const hubHalfT = thickness * 0.82;
  for (let i = 0; i < hubSegs; i++) {
    const a0 = (i / hubSegs) * Math.PI * 2;
    const a1 = ((i + 1) / hubSegs) * Math.PI * 2;
    const x0 = Math.cos(a0) * hubR;
    const y0 = Math.sin(a0) * hubR;
    const x1 = Math.cos(a1) * hubR;
    const y1 = Math.sin(a1) * hubR;
    pushTri(0, 0, hubHalfT, x0, y0, hubHalfT, x1, y1, hubHalfT);
    pushTri(0, 0, -hubHalfT, x1, y1, -hubHalfT, x0, y0, -hubHalfT);
    pushQuad(x0, y0, -hubHalfT, x1, y1, -hubHalfT, x1, y1, hubHalfT, x0, y0, hubHalfT);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Ornate pointed clock hand anchored at (0,0,0) and extending upward along +Y.
 */
export function createClockHandGeo(
  length: number,
  width: number,
  thickness: number,
): THREE.BufferGeometry {
  const tail = length * 0.22;
  const halfW = width * 0.5;
  const halfT = thickness * 0.5;
  const tipY = length;
  const shoulderY = length * 0.72;

  // 2D diamond/lance polygon in XY
  const poly: Array<readonly [number, number]> = [
    [0, -tail],
    [halfW * 0.7, 0],
    [halfW, shoulderY],
    [0, tipY],
    [-halfW, shoulderY],
    [-halfW * 0.7, 0],
  ];

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = poly.length;

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ): void => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uv.push(0.5, 0.5, 0.8, 0.2, 0.2, 0.8);
    idx.push(base, base + 1, base + 2);
  };

  for (let i = 0; i < n; i++) {
    const [x0, y0] = poly[i]!;
    const [x1, y1] = poly[(i + 1) % n]!;
    pushTri(0, length * 0.2, halfT, x0, y0, halfT, x1, y1, halfT);
    pushTri(0, length * 0.2, -halfT, x1, y1, -halfT, x0, y0, -halfT);
    pushTri(x0, y0, -halfT, x1, y1, -halfT, x1, y1, halfT);
    pushTri(x0, y0, -halfT, x1, y1, halfT, x0, y0, halfT);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Flared bronze belfry bell anchored at its top pivot (y = 0) and hanging down to y = -height.
 */
export function createBronzeBellGeo(radius: number, height: number): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.004, 0),
    new THREE.Vector2(radius * 0.26, -height * 0.08),
    new THREE.Vector2(radius * 0.44, -height * 0.24),
    new THREE.Vector2(radius * 0.56, -height * 0.58),
    new THREE.Vector2(radius * 0.86, -height * 0.86),
    new THREE.Vector2(radius, -height * 0.96),
    new THREE.Vector2(radius * 0.92, -height),
    new THREE.Vector2(radius * 0.68, -height * 0.9),
    new THREE.Vector2(0.004, -height * 0.82),
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted ribbed conservatory / orangery glass dome resting on y = 0, rising to y = height.
 */
export function createRibbedDomeGeo(
  radius: number,
  height: number,
  segments = 8,
  rings = 5,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings; // 0 = base, 1 = apex
    const angle = t * (Math.PI * 0.5);
    const r = Math.max(0.004, Math.cos(angle) * radius);
    // Gentle ogee/conservatory vault curve
    const y = Math.pow(Math.sin(angle), 0.88) * height;
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Graceful curved arch rib spanning x in [-span/2, +span/2], rising from y=0 to y=height.
 */
export function createArchRibGeo(
  span: number,
  height: number,
  thickness: number,
  depth: number,
  steps = 8,
): THREE.BufferGeometry {
  const halfSpan = span * 0.5;
  const halfD = depth * 0.5;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ): void => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const a0 = Math.PI * (1 - t0);
    const a1 = Math.PI * (1 - t1);

    const ix0 = Math.cos(a0) * (halfSpan - thickness * 0.5);
    const iy0 = Math.sin(a0) * (height - thickness * 0.5);
    const ox0 = Math.cos(a0) * (halfSpan + thickness * 0.5);
    const oy0 = Math.sin(a0) * (height + thickness * 0.5);

    const ix1 = Math.cos(a1) * (halfSpan - thickness * 0.5);
    const iy1 = Math.sin(a1) * (height - thickness * 0.5);
    const ox1 = Math.cos(a1) * (halfSpan + thickness * 0.5);
    const oy1 = Math.sin(a1) * (height + thickness * 0.5);

    // Front (+Z)
    pushQuad(ix0, iy0, halfD, ox0, oy0, halfD, ox1, oy1, halfD, ix1, iy1, halfD);
    // Back (-Z)
    pushQuad(ix0, iy0, -halfD, ix1, iy1, -halfD, ox1, oy1, -halfD, ox0, oy0, -halfD);
    // Outer extrados
    pushQuad(ox0, oy0, -halfD, ox1, oy1, -halfD, ox1, oy1, halfD, ox0, oy0, halfD);
    // Inner intrados
    pushQuad(ix0, iy0, halfD, ix1, iy1, halfD, ix1, iy1, -halfD, ix0, iy0, -halfD);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-jet fountain spray bundle merged into ONE BufferGeometry (1 draw call for all jets).
 * Anchored at y=0, arcing outward to `arcRadius` and peaking at `arcHeight`.
 */
export function createFountainJetBundleGeo(
  count: number,
  arcRadius: number,
  arcHeight: number,
  jetRadius: number,
  withCenterPlume: boolean,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const addTube = (points: ReadonlyArray<readonly [number, number, number]>, rBase: number): void => {
    const sides = 5;
    const rings = points.length;
    const startVert = pos.length / 3;

    for (let i = 0; i < rings; i++) {
      const [px, py, pz] = points[i]!;
      const [nx, ny, nz] = points[Math.min(rings - 1, i + 1)]!;
      const [bx, by, bz] = points[Math.max(0, i - 1)]!;
      const tx = nx - bx;
      const ty = ny - by;
      const tz = nz - bz;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      const ux = tx / tLen;
      const uy = ty / tLen;
      const uz = tz / tLen;

      // Construct orthonormal frame around tangent
      const refX = Math.abs(uy) < 0.9 ? 0 : 1;
      const refY = Math.abs(uy) < 0.9 ? 1 : 0;
      const refZ = 0;
      let s1x = uy * refZ - uz * refY;
      let s1y = uz * refX - ux * refZ;
      let s1z = ux * refY - uy * refX;
      const s1Len = Math.hypot(s1x, s1y, s1z) || 1;
      s1x /= s1Len;
      s1y /= s1Len;
      s1z /= s1Len;
      const s2x = uy * s1z - uz * s1y;
      const s2y = uz * s1x - ux * s1z;
      const s2z = ux * s1y - uy * s1x;

      const t = i / (rings - 1);
      const rad = rBase * (0.65 + 0.55 * Math.sin(t * Math.PI));

      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const ca = Math.cos(a) * rad;
        const sa = Math.sin(a) * rad;
        pos.push(
          px + s1x * ca + s2x * sa,
          py + s1y * ca + s2y * sa,
          pz + s1z * ca + s2z * sa,
        );
        uv.push(j / sides, t);
      }
    }

    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < sides; j++) {
        const jn = (j + 1) % sides;
        const a = startVert + i * sides + j;
        const b = startVert + i * sides + jn;
        const c = startVert + (i + 1) * sides + jn;
        const d = startVert + (i + 1) * sides + j;
        idx.push(a, b, c, a, c, d);
      }
    }
  };

  const arcSegs = 6;
  for (let k = 0; k < count; k++) {
    const ang = (k / count) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const pts: Array<readonly [number, number, number]> = [];
    for (let s = 0; s <= arcSegs; s++) {
      const t = s / arcSegs;
      const r = 0.03 + t * arcRadius;
      // Parabolic leaping water arc
      const y = 4 * arcHeight * t * (1 - t * 0.92);
      pts.push([ca * r, Math.max(0, y), sa * r]);
    }
    addTube(pts, jetRadius);
  }

  if (withCenterPlume) {
    const plumePts: Array<readonly [number, number, number]> = [];
    for (let s = 0; s <= 5; s++) {
      const t = s / 5;
      plumePts.push([0, t * arcHeight * 1.25, 0]);
    }
    addTube(plumePts, jetRadius * 1.35);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Painterly sculpted organic tree canopy puff (deterministic faceted multi-lobe silhouette).
 */
export function createSculptedCanopyGeo(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): THREE.BufferGeometry {
  const rng = createLocalRng(seed);
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  // Quantized vertex displacement so coincident vertices stay watertight
  const cache = new Map<string, number>();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 100)}:${Math.round(y * 100)}:${Math.round(z * 100)}`;
    let jitter = cache.get(key);
    if (jitter === undefined) {
      jitter = 0.86 + rng() * 0.28;
      cache.set(key, jitter);
    }
    // Flatten underside slightly like a pruned garden canopy
    const yScale = y < 0 ? ry * 0.72 : ry;
    pos.setXYZ(i, x * rx * jitter, y * yScale * jitter, z * rz * jitter);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sleek triangular wind-cambered Bermuda sailing yacht mainsail or jib.
 * Luff rises vertically along +Y at x = 0; foot extends along -X (for mainsail) or +X (for jib).
 */
export function createBermudaSailGeo(
  footLength: number,
  hoistHeight: number,
  camber: number,
  direction: -1 | 1 = -1,
): THREE.BufferGeometry {
  const uSteps = 5;
  const vSteps = 6;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let iv = 0; iv <= vSteps; iv++) {
    const v = iv / vSteps; // 0 = foot, 1 = head/peak
    // Slight graceful roach curve on leech
    const maxChord = footLength * (1 - v) * (1 + 0.14 * Math.sin(v * Math.PI));
    for (let iu = 0; iu <= uSteps; iu++) {
      const u = iu / uSteps; // 0 = luff (mast), 1 = leech
      const x = direction * u * maxChord;
      const y = v * hoistHeight;
      // Full wind belly peaking near 40% chord, tapering cleanly at mast & head
      const belly =
        Math.sin(Math.pow(u, 0.78) * Math.PI) *
        Math.sin(Math.pow(v, 0.75) * Math.PI) *
        camber;
      pos.push(x, y, belly);
      uv.push(u, v);
    }
  }

  const row = uSteps + 1;
  for (let iv = 0; iv < vSteps; iv++) {
    for (let iu = 0; iu < uSteps; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row + 1;
      const d = a + row;
      if (direction === 1) {
        idx.push(a, b, c, a, c, d);
      } else {
        idx.push(a, c, b, a, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Festive catenary bunting line of triangular maritime/garden pennants merged into one BufferGeometry.
 */
export function createBuntingFlagsGeo(
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  sag: number,
  flagCount: number,
  flagWidth: number,
  flagDrop: number,
  parity: 0 | 1,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const dz = end[2] - start[2];
  const horizLen = Math.hypot(dx, dz) || 1;
  const dirX = dx / horizLen;
  const dirZ = dz / horizLen;
  // Slight perpendicular wind flutter offset
  const perpX = -dirZ;
  const perpZ = dirX;

  for (let i = 0; i < flagCount; i++) {
    if (i % 2 !== parity) continue;
    const t = (i + 0.5) / flagCount;
    const t0 = Math.max(0.03, t - (flagWidth * 0.5) / horizLen);
    const t1 = Math.min(0.97, t + (flagWidth * 0.5) / horizLen);

    const sag0 = 4 * sag * t0 * (1 - t0);
    const sag1 = 4 * sag * t1 * (1 - t1);
    const sagMid = 4 * sag * t * (1 - t);

    const x0 = start[0] + dx * t0;
    const y0 = start[1] + dy * t0 - sag0;
    const z0 = start[2] + dz * t0;

    const x1 = start[0] + dx * t1;
    const y1 = start[1] + dy * t1 - sag1;
    const z1 = start[2] + dz * t1;

    const tipFlutter = ((i % 3) - 1) * 0.025;
    const xm = start[0] + dx * t + perpX * tipFlutter;
    const ym = start[1] + dy * t - sagMid - flagDrop;
    const zm = start[2] + dz * t + perpZ * tipFlutter;

    const base = pos.length / 3;
    pos.push(x0, y0, z0, x1, y1, z1, xm, ym, zm);
    uv.push(0, 1, 1, 1, 0.5, 0);
    idx.push(base, base + 1, base + 2);
  }

  // Fallback degenerate-free tiny triangle guard (only if flagCount=0)
  if (pos.length === 0) {
    pos.push(start[0], start[1], start[2], start[0] + 0.01, start[1], start[2], start[0], start[1] - 0.01, start[2]);
    uv.push(0, 1, 1, 1, 0.5, 0);
    idx.push(0, 1, 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
