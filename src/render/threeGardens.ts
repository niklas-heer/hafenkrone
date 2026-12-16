import * as THREE from "#island-scene";
import { createLocalRng, StaticMeshBuilder } from "./threeIndustryGeo.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * Builds original, hand-sculpted miniature park models for Hafenkrone:
 * - "rose_garden" (1x1): lush low rose beds, cobble garden walk with arched flowering trellis & fluttering butterfly
 * - "linden" (1x1): hand-sculpted spreading linden tree on a tiny green, curved wood bench, warm lamppost & swaying leaves
 * - "fountain" (2x2): ornate octagonal carved fountain plaza, leaping gilded dolphin spouting animated water, planters & twin lanterns
 *
 * All models face local +Z, stay strictly inside their tile footprint at every turn and animation phase,
 * use only shared PaintedMaterialBank materials, allocate isolated geometries per call, merge static parts
 * for TownBlocks district batching, and keep dynamic draws to 2-3 per building.
 */
export function buildGarden3D(
  type: string,
  mats: PaintedMaterialBank,
  seedId: number,
): AnimatedModel | null {
  switch (type) {
    case "rose_garden":
      return buildRoseGarden3D(mats, seedId);
    case "linden":
      return buildLinden3D(mats, seedId);
    case "fountain":
      return buildFountain3D(mats, seedId);
    default:
      return null;
  }
}

// ============================================================================
// Pure local procedural geometry helpers (isolated BufferGeometry per call)
// ============================================================================

function safeTime(timeSec: number): number {
  return Number.isFinite(timeSec) ? timeSec : 0;
}

/**
 * Watertight regular polygonal prism (e.g. octagon) resting from yBot to yTop,
 * rotated by half a sector so flat faces align cleanly with cardinal axes.
 */
function createPolygonalPrismGeo(
  rBot: number,
  rTop: number,
  yBot: number,
  yTop: number,
  segs = 8,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const phase = Math.PI / segs;

  const pushTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number,
  ): void => {
    const base = positions.length / 3;
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(au, av, bu, bv, cu, cv);
    indices.push(base, base + 1, base + 2);
  };

  const botPts: Array<[number, number]> = [];
  const topPts: Array<[number, number]> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2 + phase;
    const c = Math.cos(a);
    const s = Math.sin(a);
    botPts.push([c * rBot, s * rBot]);
    topPts.push([c * rTop, s * rTop]);
  }

  // Top & bottom caps
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    const [tx0, tz0] = topPts[i]!;
    const [tx1, tz1] = topPts[next]!;
    pushTri(
      0, yTop, 0, 0.5, 0.5,
      tx1, yTop, tz1, 0.5 + tx1 * 0.5, 0.5 + tz1 * 0.5,
      tx0, yTop, tz0, 0.5 + tx0 * 0.5, 0.5 + tz0 * 0.5,
      0, 1, 0,
    );

    const [bx0, bz0] = botPts[i]!;
    const [bx1, bz1] = botPts[next]!;
    pushTri(
      0, yBot, 0, 0.5, 0.5,
      bx0, yBot, bz0, 0.5 + bx0 * 0.5, 0.5 + bz0 * 0.5,
      bx1, yBot, bz1, 0.5 + bx1 * 0.5, 0.5 + bz1 * 0.5,
      0, -1, 0,
    );

    // Side face (outward winding)
    const midA = ((i + 0.5) / segs) * Math.PI * 2 + phase;
    const slope = rBot - rTop;
    const h = Math.max(1e-4, yTop - yBot);
    const invLen = 1 / Math.hypot(h, slope);
    const ny = slope * invLen;
    const nr = h * invLen;
    const nx = Math.cos(midA) * nr;
    const nz = Math.sin(midA) * nr;
    const u0 = i / segs;
    const u1 = (i + 1) / segs;

    pushTri(
      bx0, yBot, bz0, u0, 0,
      tx0, yTop, tz0, u0, 1,
      tx1, yTop, tz1, u1, 1,
      nx, ny, nz,
    );
    pushTri(
      bx0, yBot, bz0, u0, 0,
      tx1, yTop, tz1, u1, 1,
      bx1, yBot, bz1, u1, 0,
      nx, ny, nz,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Watertight hollow polygonal ring (for carved stone fountain basins, molded rims, and water ripples).
 */
function createPolygonalRingGeo(
  outerR: number,
  innerR: number,
  yBot: number,
  yTop: number,
  segs = 8,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const phase = Math.PI / segs;

  const pushQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    nx: number, ny: number, nz: number,
    uSpan = 1, vSpan = 1,
  ): void => {
    const base = positions.length / 3;
    positions.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2],
    );
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(0, 0, uSpan, 0, uSpan, vSpan, 0, vSpan);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2 + phase;
    const a1 = ((i + 1) / segs) * Math.PI * 2 + phase;
    const midA = (a0 + a1) * 0.5;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const cm = Math.cos(midA);
    const sm = Math.sin(midA);

    const ob0: [number, number, number] = [c0 * outerR, yBot, s0 * outerR];
    const ob1: [number, number, number] = [c1 * outerR, yBot, s1 * outerR];
    const ot0: [number, number, number] = [c0 * outerR, yTop, s0 * outerR];
    const ot1: [number, number, number] = [c1 * outerR, yTop, s1 * outerR];
    const ib0: [number, number, number] = [c0 * innerR, yBot, s0 * innerR];
    const ib1: [number, number, number] = [c1 * innerR, yBot, s1 * innerR];
    const it0: [number, number, number] = [c0 * innerR, yTop, s0 * innerR];
    const it1: [number, number, number] = [c1 * innerR, yTop, s1 * innerR];

    // Outer wall (+radial)
    pushQuad(ob0, ot0, ot1, ob1, cm, 0, sm);
    // Inner wall (-radial)
    pushQuad(ib1, it1, it0, ib0, -cm, 0, -sm);
    // Top cap (+Y)
    pushQuad(ot0, it0, it1, ot1, 0, 1, 0);
    // Bottom cap (-Y)
    pushQuad(ob1, ib1, ib0, ob0, 0, -1, 0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Watertight semicircular/elliptical garden arch rib spanning X in [-span/2, +span/2],
 * rising from y=0 to y=rise with extruded depth along Z.
 */
function createArchRibGeo(
  span: number,
  rise: number,
  depth: number,
  thick: number,
  segs = 10,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rxIn = span * 0.5;
  const ryIn = rise;
  const rxOut = rxIn + thick;
  const ryOut = ryIn + thick;
  const hz = depth * 0.5;

  const pushQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    u0: number, u1: number,
  ): void => {
    const base = positions.length / 3;
    positions.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2],
    );
    uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const a0 = Math.PI * (1 - t0);
    const a1 = Math.PI * (1 - t1);

    const i0x = Math.cos(a0) * rxIn;
    const i0y = Math.sin(a0) * ryIn;
    const i1x = Math.cos(a1) * rxIn;
    const i1y = Math.sin(a1) * ryIn;

    const o0x = Math.cos(a0) * rxOut;
    const o0y = Math.sin(a0) * ryOut;
    const o1x = Math.cos(a1) * rxOut;
    const o1y = Math.sin(a1) * ryOut;

    // Front (+Z) face
    pushQuad([i0x, i0y, hz], [i1x, i1y, hz], [o1x, o1y, hz], [o0x, o0y, hz], t0, t1);
    // Back (-Z) face
    pushQuad([o0x, o0y, -hz], [o1x, o1y, -hz], [i1x, i1y, -hz], [i0x, i0y, -hz], t0, t1);
    // Outer extrados
    pushQuad([o0x, o0y, hz], [o1x, o1y, hz], [o1x, o1y, -hz], [o0x, o0y, -hz], t0, t1);
    // Inner intrados
    pushQuad([i0x, i0y, -hz], [i1x, i1y, -hz], [i1x, i1y, hz], [i0x, i0y, hz], t0, t1);
  }

  // Foot caps at left (-X) and right (+X) ends
  pushQuad([-rxOut, 0, hz], [-rxOut, 0, -hz], [-rxIn, 0, -hz], [-rxIn, 0, hz], 0, 1);
  pushQuad([rxIn, 0, hz], [rxIn, 0, -hz], [rxOut, 0, -hz], [rxOut, 0, hz], 0, 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Hand-sculpted organic foliage pillow with scalloped edges and softly tucked underside
 * so linden crowns and rose beds read as painterly botanical clusters instead of raw spheres.
 */
function createFoliageCushionGeo(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  segs = 7,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const rings = [
    { yFrac: -0.34, rad: 0.92, scallop: 0.14, phase: 0.25 },
    { yFrac: 0.18, rad: 1.0, scallop: 0.16, phase: 0.9 },
    { yFrac: 0.68, rad: 0.64, scallop: 0.1, phase: 1.55 },
  ];

  // Bottom center (tucked slightly upward for soft canopy shade)
  positions.push(0, -ry * 0.56, 0);
  uvs.push(0.5, 0);

  const ringStarts: number[] = [];
  for (let r = 0; r < rings.length; r++) {
    const spec = rings[r]!;
    ringStarts.push(positions.length / 3);
    for (let k = 0; k < segs; k++) {
      const theta = (k / segs) * Math.PI * 2 + spec.phase * 0.35;
      const ux = Math.cos(theta);
      const uz = -Math.sin(theta);
      const lobe =
        1 +
        spec.scallop * Math.sin(theta * 3 + seed + r * 1.1) +
        spec.scallop * 0.45 * Math.cos(theta * 2 - seed * 1.3);
      const yWave = 0.06 * Math.cos(theta * 3 - seed + r);
      positions.push(
        ux * rx * spec.rad * lobe,
        ry * (spec.yFrac + yWave),
        uz * rz * spec.rad * lobe,
      );
      uvs.push(k / segs, (r + 1) / (rings.length + 1));
    }
  }

  // Sunlit crown peak
  const topIdx = positions.length / 3;
  positions.push(rx * 0.04 * Math.cos(seed), ry * 0.96, rz * 0.04 * Math.sin(seed));
  uvs.push(0.5, 1);

  const first = ringStarts[0]!;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    indices.push(0, first + kn, first + k);
  }
  for (let r = 0; r < ringStarts.length - 1; r++) {
    const r0 = ringStarts[r]!;
    const r1 = ringStarts[r + 1]!;
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      indices.push(r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k);
    }
  }
  const last = ringStarts[ringStarts.length - 1]!;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    indices.push(last + k, last + kn, topIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Hand-sculpted linden tree trunk with 4 organic root buttresses gripping the turf
 * and a gentle natural twist up to the main bough fork.
 */
function createGnarledTrunkGeo(
  height: number,
  rBot: number,
  rTop: number,
  seed: number,
  segs = 8,
): THREE.BufferGeometry {
  const levels = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let lv = 0; lv <= levels; lv++) {
    const t = lv / levels;
    const y = t * height;
    // Root flare at bottom, gentle taper in middle, slight flare at bough collar
    const rootFlare = Math.pow(1 - t, 3.2) * 0.58;
    const collarFlare = Math.pow(t, 4) * 0.14;
    const baseR = rBot + (rTop - rBot) * t;
    const swayX = Math.sin(t * Math.PI * 1.1 + seed) * 0.018;
    const swayZ = Math.cos(t * Math.PI * 0.9 + seed) * 0.014;

    for (let k = 0; k < segs; k++) {
      const theta = (k / segs) * Math.PI * 2 + t * 0.25;
      const buttress = 1 + rootFlare * (0.45 + 0.55 * Math.cos(theta * 4 + seed));
      const r = baseR * (buttress + collarFlare);
      positions.push(swayX + Math.cos(theta) * r, y, swayZ - Math.sin(theta) * r);
      uvs.push(k / segs, t * 2);
    }
  }

  for (let lv = 0; lv < levels; lv++) {
    const r0 = lv * segs;
    const r1 = (lv + 1) * segs;
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      indices.push(r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k);
    }
  }

  // Cap top & bottom
  const botCenter = positions.length / 3;
  positions.push(0, 0, 0);
  uvs.push(0.5, 0);
  const topCenter = positions.length / 3;
  positions.push(0, height, 0);
  uvs.push(0.5, 1);

  const topStart = levels * segs;
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    indices.push(botCenter, kn, k);
    indices.push(topStart + k, topStart + kn, topCenter);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Delicate 2-lobe (forewing + hindwing) butterfly wing geometry hinged at x=0.
 * Intended for double-sided pennant materials (positive determinant, zero negative scale).
 */
function createButterflyWingGeo(side: -1 | 1): THREE.BufferGeometry {
  const s = side;
  // Forewing + hindwing scalloped fan hinged along x=0
  const verts: Array<[number, number, number]> = [
    [0, 0, 0.018],            // 0: thorax front hinge
    [0, 0, -0.024],           // 1: thorax rear hinge
    [s * 0.056, 0.008, 0.044], // 2: forewing leading tip
    [s * 0.068, 0.005, 0.01],  // 3: forewing outer lobe
    [s * 0.036, 0.002, -0.006], // 4: mid-wing notch
    [s * 0.048, -0.002, -0.034], // 5: hindwing outer lobe
    [s * 0.02, -0.003, -0.046],  // 6: hindwing tail
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  for (const [x, y, z] of verts) {
    positions.push(x, y, z);
    uvs.push(0.5 + x * 6, 0.5 + z * 6);
  }

  // Consistent upward (+Y) winding for both left (-1) and right (+1) wings
  const rawTris: Array<[number, number, number]> = [
    [0, 2, 3],
    [0, 3, 4],
    [0, 4, 1],
    [4, 5, 6],
    [4, 6, 1],
  ];
  const indices: number[] = [];
  for (const [a, b, c] of rawTris) {
    if (s > 0) {
      indices.push(a, c, b);
    } else {
      indices.push(a, b, c);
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
 * Hand-sculpted leaping gilded bronze dolphin/graceful fish facing local +Z:
 * sleek lofted S-curved body, tapered snout, arched back, dorsal fin,
 * twin swept pectoral fins, and upturned crescent tail fluke.
 * Origin sits at the belly/wave-scroll mounting point (y=0); leaps up to y~0.50.
 */
function createSculptedDolphinGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Spine rings from snout tip (0) over arched back to tail stem (9), facing +Z
  const spine: ReadonlyArray<{ z: number; y: number; rx: number; ry: number; tilt: number }> = [
    { z: 0.21, y: 0.25, rx: 0.012, ry: 0.012, tilt: 0.45 },  // snout tip (water spout!)
    { z: 0.16, y: 0.29, rx: 0.028, ry: 0.026, tilt: 0.42 },  // beak
    { z: 0.105, y: 0.34, rx: 0.056, ry: 0.062, tilt: 0.25 }, // melon/brow
    { z: 0.03, y: 0.375, rx: 0.068, ry: 0.074, tilt: 0.02 }, // chest apex
    { z: -0.05, y: 0.355, rx: 0.062, ry: 0.068, tilt: -0.32 }, // mid back
    { z: -0.12, y: 0.28, rx: 0.048, ry: 0.052, tilt: -0.78 }, // waist curving down
    { z: -0.16, y: 0.17, rx: 0.034, ry: 0.036, tilt: -1.22 }, // lower body
    { z: -0.15, y: 0.065, rx: 0.024, ry: 0.026, tilt: -1.85 }, // tail base loop
    { z: -0.19, y: 0.12, rx: 0.018, ry: 0.016, tilt: -2.55 }, // upturned peduncle
    { z: -0.22, y: 0.21, rx: 0.014, ry: 0.01, tilt: -2.75 },  // fluke root
  ];

  const radSegs = 8;
  for (let r = 0; r < spine.length; r++) {
    const s = spine[r]!;
    const ct = Math.cos(s.tilt);
    const st = Math.sin(s.tilt);
    for (let k = 0; k < radSegs; k++) {
      const a = (k / radSegs) * Math.PI * 2;
      const lx = Math.cos(a) * s.rx;
      const ly = Math.sin(a) * s.ry;
      // Rotate cross-section normal to spine tangent in YZ plane
      const px = lx;
      const py = s.y + ly * ct;
      const pz = s.z - ly * st;
      positions.push(px, py, pz);
      uvs.push(k / radSegs, r / (spine.length - 1));
    }
  }

  for (let r = 0; r < spine.length - 1; r++) {
    const r0 = r * radSegs;
    const r1 = (r + 1) * radSegs;
    for (let k = 0; k < radSegs; k++) {
      const kn = (k + 1) % radSegs;
      indices.push(r0 + k, r1 + kn, r0 + kn, r0 + k, r1 + k, r1 + kn);
    }
  }

  // Cap snout and tail tip
  const snoutTip = positions.length / 3;
  positions.push(0, 0.242, 0.225);
  uvs.push(0.5, 0);
  const tailTip = positions.length / 3;
  positions.push(0, 0.225, -0.232);
  uvs.push(0.5, 1);
  const lastRing = (spine.length - 1) * radSegs;
  for (let k = 0; k < radSegs; k++) {
    const kn = (k + 1) % radSegs;
    indices.push(snoutTip, k, kn);
    indices.push(lastRing + k, tailTip, lastRing + kn);
  }

  // Helper to append a solid thin triangular/diamond fin prism with guaranteed outward winding
  const addSolidFin = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    halfThick: readonly [number, number, number],
  ): void => {
    const e1x = p1[0] - p0[0];
    const e1y = p1[1] - p0[1];
    const e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0];
    const e2y = p2[1] - p0[1];
    const e2z = p2[2] - p0[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    // Flip halfThick sign if (p1-p0)x(p2-p0) points opposite to halfThick so face f always points outward
    const orient = nx * halfThick[0] + ny * halfThick[1] + nz * halfThick[2] >= 0 ? 1 : -1;

    const addSide = (sign: number): number => {
      const base = positions.length / 3;
      for (const p of [p0, p1, p2, p3]) {
        positions.push(
          p[0] + halfThick[0] * sign * orient,
          p[1] + halfThick[1] * sign * orient,
          p[2] + halfThick[2] * sign * orient,
        );
      }
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      return base;
    };
    const f = addSide(1);
    const b = addSide(-1);
    indices.push(f, f + 1, f + 2, f, f + 2, f + 3);
    indices.push(b, b + 2, b + 1, b, b + 3, b + 2);
    // Stitch perimeter edges with outward winding
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      indices.push(f + i, b + i, b + j, f + i, b + j, f + j);
    }
  };

  // Sculpted swept dorsal fin atop the arched back
  addSolidFin(
    [0, 0.43, 0.04],
    [0, 0.41, -0.075],
    [0, 0.505, -0.11],
    [0, 0.47, -0.02],
    [0.008, 0, 0],
  );

  // Twin swept pectoral fins
  for (const sx of [-1, 1] as const) {
    addSolidFin(
      [sx * 0.052, 0.34, 0.075],
      [sx * 0.052, 0.325, -0.01],
      [sx * 0.135, 0.255, -0.055],
      [sx * 0.12, 0.28, 0.02],
      [0, 0.007, 0],
    );
  }

  // Upturned crescent tail fluke (left & right wing lobes)
  for (const sx of [-1, 1] as const) {
    addSolidFin(
      [0, 0.205, -0.21],
      [sx * 0.015, 0.22, -0.235],
      [sx * 0.115, 0.285, -0.27],
      [sx * 0.088, 0.24, -0.195],
      [0, 0.007, 0.004],
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth tapered parabolic water jet stream tube from (x0,y0,z0) to (x1,y1,z1) arching over peakY.
 */
function createParabolicJetGeo(
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  peakY: number,
  rStart: number,
  rEnd: number,
  steps = 8,
  radialSegs = 5,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const arcPts: THREE.Vector3[] = [];
  const midY = (y0 + y1) * 0.5;
  const archLift = Math.max(0.02, peakY - midY);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    const y = y0 + (y1 - y0) * t + 4 * archLift * t * (1 - t);
    arcPts.push(new THREE.Vector3(x, y, z));
  }

  const tang = new THREE.Vector3();
  const side = new THREE.Vector3();
  const binorm = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = arcPts[i]!;
    if (i === 0) tang.subVectors(arcPts[1]!, p);
    else if (i === steps) tang.subVectors(p, arcPts[steps - 1]!);
    else tang.subVectors(arcPts[i + 1]!, arcPts[i - 1]!);
    if (tang.lengthSq() < 1e-8) tang.set(0, 1, 0);
    else tang.normalize();

    const ref = Math.abs(tang.y) > 0.92 ? altUp : up;
    side.crossVectors(tang, ref).normalize();
    binorm.crossVectors(side, tang).normalize();

    // Gentle swell in the middle of the jet like aerated spray
    const r = (rStart + (rEnd - rStart) * t) * (1 + 0.16 * Math.sin(t * Math.PI));
    for (let k = 0; k < radialSegs; k++) {
      const a = (k / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      positions.push(
        p.x + side.x * ca + binorm.x * sa,
        p.y + side.y * ca + binorm.y * sa,
        p.z + side.z * ca + binorm.z * sa,
      );
      uvs.push(k / radialSegs, t);
    }
  }

  for (let i = 0; i < steps; i++) {
    const r0 = i * radialSegs;
    const r1 = (i + 1) * radialSegs;
    for (let k = 0; k < radialSegs; k++) {
      const kn = (k + 1) % radialSegs;
      indices.push(r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k);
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
 * Builds a traditional Hanseatic park lamppost with turned stone plinth, dark iron/wood shaft,
 * scrolled decorative collar, glowing windowGlow lantern glass, copper patina hood, and gold finial.
 */
function addParkLamppost(
  sb: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  x: number,
  baseY: number,
  z: number,
  scale = 1,
): void {
  const s = scale;
  // Stepped octagonal stone base
  sb.add(createPolygonalPrismGeo(0.068 * s, 0.052 * s, 0, 0.08 * s, 6), mats.stoneDark, {
    pos: [x, baseY, z],
  });
  // Tapered wrought-iron / dark-timber post
  sb.addCylinder(0.02 * s, 0.032 * s, 0.56 * s, 6, mats.woodDark, {
    pos: [x, baseY + 0.36 * s, z],
  });
  // Decorative ladder crossbar & gilded collar ring
  sb.addBox(0.11 * s, 0.018 * s, 0.018 * s, mats.woodDark, {
    pos: [x, baseY + 0.56 * s, z],
  });
  sb.addCylinder(0.034 * s, 0.026 * s, 0.035 * s, 6, mats.gold, {
    pos: [x, baseY + 0.64 * s, z],
  });
  // Lantern glass core (glows warm golden-amber at dusk/night via threeDaylight.ts)
  sb.addCylinder(0.062 * s, 0.044 * s, 0.145 * s, 4, mats.windowGlow, {
    pos: [x, baseY + 0.73 * s, z],
    rot: [0, Math.PI / 4, 0],
  });
  // Four corner mullions framing the glowing glass
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    sb.addBox(0.012 * s, 0.15 * s, 0.012 * s, mats.woodDark, {
      pos: [x + Math.cos(a) * 0.054 * s, baseY + 0.73 * s, z + Math.sin(a) * 0.054 * s],
    });
  }
  // Copper patina flared pagoda hood + gold finial orb
  sb.addCone(0.095 * s, 0.105 * s, 4, mats.copperPatina, {
    pos: [x, baseY + 0.85 * s, z],
    rot: [0, Math.PI / 4, 0],
  });
  sb.add(new THREE.OctahedronGeometry(0.024 * s, 0), mats.gold, {
    pos: [x, baseY + 0.915 * s, z],
  });
}

// ============================================================================
// 1. ROSE GARDEN (1x1)
// ============================================================================

function buildRoseGarden3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const group = new THREE.Group();
  group.name = "garden-rose_garden";
  const rng = createLocalRng(9103 + seedId * 137);
  const sb = new StaticMeshBuilder();

  // Seeded harmonious rose palette so clusters of rose gardens feel hand-tended
  const palettes: ReadonlyArray<readonly [THREE.Material, THREE.Material, THREE.Material]> = [
    [mats.pennantRed, mats.roofTerracotta, mats.pennantCream],
    [mats.pennantRed, mats.pennantCream, mats.pennantOchre],
    [mats.roofCrimson, mats.pennantRed, mats.pennantCream],
  ];
  const pal = palettes[Math.abs(seedId) % palettes.length]!;
  const butterflyMat = Math.abs(seedId) % 2 === 0 ? mats.pennantOchre : mats.pennantCream;

  // 1. Grounded garden apron, low stone outer curb & welcoming +Z cobble path
  // Warm gravel sub-bed (strictly within [-0.46, +0.46])
  sb.addBox(0.92, 0.036, 0.92, mats.roadDirt, { pos: [0, 0.018, 0], castShadow: false });

  // Low dressed-stone garden border curbs framing the perimeter with a welcoming +Z entry gap
  sb.addBox(0.92, 0.065, 0.05, mats.stoneMasonry, { pos: [0, 0.0325, -0.435] });
  sb.addBox(0.05, 0.065, 0.87, mats.stoneMasonry, { pos: [-0.435, 0.0325, 0.015] });
  sb.addBox(0.05, 0.065, 0.87, mats.stoneMasonry, { pos: [0.435, 0.0325, 0.015] });
  // Front (+Z) flanking curbs leaving a central path opening
  sb.addBox(0.3, 0.065, 0.05, mats.stoneMasonry, { pos: [-0.31, 0.0325, 0.435] });
  sb.addBox(0.3, 0.065, 0.05, mats.stoneMasonry, { pos: [0.31, 0.0325, 0.435] });

  // Charming cobble garden path entering from +Z through the rose arch to a tiny rear roundel
  sb.addBox(0.28, 0.044, 0.72, mats.cobble, { pos: [0, 0.022, 0.11], castShadow: false });
  // Stepping stones leading gently forward to +Z edge
  for (const [sx, sz, sw, sd, rot] of [
    [-0.02, 0.38, 0.22, 0.1, 0.05],
    [0.02, 0.22, 0.21, 0.1, -0.06],
    [-0.01, 0.05, 0.23, 0.1, 0.04],
    [0.01, -0.12, 0.21, 0.1, -0.04],
  ] as const) {
    sb.addBox(sw, 0.018, sd, mats.stoneMasonry, {
      pos: [sx, 0.046, sz],
      rot: [0, rot, 0],
      castShadow: false,
    });
  }

  // 2. Flanking low raised rose beds (-X & +X) + rear focal rose bed (-Z)
  for (const sx of [-1, 1] as const) {
    const bx = sx * 0.295;
    // Inner stone edging along path
    sb.addBox(0.036, 0.075, 0.64, mats.stoneMasonry, { pos: [sx * 0.155, 0.038, 0.08] });
    // Rich dark garden loam bed
    sb.addBox(0.23, 0.072, 0.62, mats.bark, { pos: [bx, 0.044, 0.08], castShadow: false });

    // Lush layered rosebush foliage mounds along each bed (dark inner, sunlit crown)
    const bushZs = [-0.14, 0.08, 0.28];
    for (let i = 0; i < bushZs.length; i++) {
      const bz = bushZs[i]! + (rng() - 0.5) * 0.025;
      const jx = bx + (rng() - 0.5) * 0.02;
      const rx = 0.115 + rng() * 0.018;
      const ry = 0.09 + rng() * 0.018;
      const rz = 0.115 + rng() * 0.018;
      const leafMat =
        i === 1 ? mats.foliagePineDark : (i + (sx > 0 ? 1 : 0)) % 2 === 0 ? mats.foliagePineLight : mats.foliageOak;
      sb.add(createFoliageCushionGeo(rx, ry, rz, seedId * 0.7 + i * 2.1 + sx, 6), leafMat, {
        pos: [jx, 0.115, bz],
      });

      // Clustered sculpted rose blooms perched across the bush crown
      const bloomCount = 3;
      for (let b = 0; b < bloomCount; b++) {
        const ang = (b / bloomCount) * Math.PI * 2 + rng() * 1.4;
        const dist = 0.035 + rng() * 0.045;
        const fx = jx + Math.cos(ang) * dist;
        const fz = bz + Math.sin(ang) * dist;
        const fy = 0.175 + (b === 0 ? 0.035 : 0.012) + rng() * 0.018;
        const bMat = pal[(i + b + (sx > 0 ? 1 : 0)) % pal.length]!;
        const br = 0.034 + rng() * 0.012;
        sb.add(new THREE.OctahedronGeometry(br, 0), bMat, {
          pos: [fx, fy, fz],
          rot: [rng() * 0.5, rng() * Math.PI, rng() * 0.5],
          scale: [1.12, 0.85, 1.12],
        });
      }
    }
  }

  // Rear focal rose border & miniature carved stone birdbath/sundial at (0, 0, -0.33)
  sb.addBox(0.82, 0.072, 0.17, mats.bark, { pos: [0, 0.044, -0.33], castShadow: false });
  sb.addBox(0.82, 0.075, 0.036, mats.stoneMasonry, { pos: [0, 0.038, -0.245] });
  for (const rx of [-0.28, -0.14, 0.14, 0.28]) {
    sb.add(createFoliageCushionGeo(0.095, 0.085, 0.085, rx * 11 + seedId, 6), mats.foliagePineLight, {
      pos: [rx, 0.115, -0.33],
    });
    sb.add(new THREE.OctahedronGeometry(0.036, 0), pal[Math.abs(Math.round(rx * 10) + seedId) % pal.length]!, {
      pos: [rx, 0.195, -0.32],
      scale: [1.1, 0.85, 1.1],
    });
  }
  // Tiny carved stone rose-garden birdbath / focal finial seen right through the arch
  sb.add(createPolygonalPrismGeo(0.072, 0.055, 0, 0.06, 6), mats.stoneDark, { pos: [0, 0.04, -0.33] });
  sb.addCylinder(0.028, 0.04, 0.17, 6, mats.stoneMasonry, { pos: [0, 0.18, -0.33] });
  sb.add(createPolygonalPrismGeo(0.045, 0.105, 0, 0.055, 6), mats.stoneMasonry, { pos: [0, 0.26, -0.33] });
  sb.add(createPolygonalPrismGeo(0.075, 0.075, 0, 0.012, 6), mats.copperPatina, { pos: [0, 0.312, -0.33] });
  sb.add(new THREE.OctahedronGeometry(0.024, 0), mats.gold, { pos: [0, 0.34, -0.33] });

  // 3. Arched Flowering Rose Trellis spanning the garden walk at z = 0.05
  const archZ = 0.05;
  const postX = 0.19;
  const postH = 0.56;

  // Twin side lattice trellis frames (two slender uprights + 3 cross rungs per side)
  for (const sx of [-1, 1] as const) {
    for (const dz of [-0.075, 0.075]) {
      sb.addBox(0.028, postH, 0.028, mats.woodDark, {
        pos: [sx * postX, postH * 0.5 + 0.03, archZ + dz],
      });
    }
    for (const ry of [0.18, 0.34, 0.5]) {
      sb.addBox(0.018, 0.02, 0.16, mats.woodPlank, {
        pos: [sx * postX, ry, archZ],
      });
    }
    // Small stone plinth boots anchoring trellis posts
    sb.addBox(0.06, 0.065, 0.2, mats.stoneDark, { pos: [sx * postX, 0.0325, archZ] });
  }

  // Twin sculpted curved arch ribs + overhead pergola purlins
  for (const dz of [-0.075, 0.075]) {
    sb.add(createArchRibGeo(postX * 2 - 0.01, 0.27, 0.028, 0.034, 10), mats.woodDark, {
      pos: [0, postH + 0.02, archZ + dz],
    });
  }
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.14 + (i / 4) * 0.72);
    const rx = Math.cos(a) * (postX + 0.015);
    const ry = postH + 0.02 + Math.sin(a) * 0.29;
    sb.addBox(0.022, 0.02, 0.2, mats.woodPlank, {
      pos: [rx, ry, archZ],
      rot: [0, 0, a - Math.PI * 0.5],
    });
  }

  // Lush climbing rose vines & blossoms blanketing the trellis legs and arch crown
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.04 + (i / 6) * 0.92);
    const vx = Math.cos(a) * (postX + 0.035);
    const vy = postH + 0.02 + Math.sin(a) * 0.305;
    const vz = archZ + (i % 2 === 0 ? 0.02 : -0.02);
    sb.add(
      createFoliageCushionGeo(0.062, 0.052, 0.088, seedId + i * 1.9, 5),
      i % 2 === 0 ? mats.foliagePineLight : mats.foliageOak,
      { pos: [vx, vy, vz] },
    );
    // Vivid climbing roses on front (+Z) and top of the arch so it pops from every view
    const bMat = pal[i % pal.length]!;
    sb.add(new THREE.OctahedronGeometry(0.036, 0), bMat, {
      pos: [vx * 1.03, vy + 0.025, vz + 0.055],
      rot: [0.3, i * 0.8, 0.2],
      scale: [1.1, 0.88, 1.1],
    });
    if (i % 2 === 1) {
      sb.add(new THREE.OctahedronGeometry(0.032, 0), pal[(i + 1) % pal.length]!, {
        pos: [vx * 0.98, vy + 0.03, vz - 0.055],
        rot: [0.2, i * 1.1, 0.3],
      });
    }
  }
  // Climbing vine clusters ascending both trellis posts
  for (const sx of [-1, 1] as const) {
    for (const [py, bIdx] of [
      [0.3, 0],
      [0.47, 1],
    ] as const) {
      sb.add(createFoliageCushionGeo(0.055, 0.06, 0.075, py * 17 + sx + seedId, 5), mats.foliageOak, {
        pos: [sx * (postX + 0.025), py, archZ + 0.02],
      });
      sb.add(new THREE.OctahedronGeometry(0.032, 0), pal[(bIdx + (sx > 0 ? 1 : 0)) % pal.length]!, {
        pos: [sx * (postX + 0.045), py + 0.015, archZ + 0.065],
      });
    }
  }

  sb.buildInto(group, "rose_garden-static");

  // 4. Animated Fluttering Butterfly (2 dynamic draws: left + right sculpted wings)
  const butterflyRoot = new THREE.Group();
  butterflyRoot.name = "rose_garden-butterfly";
  butterflyRoot.userData.animated = true;
  group.add(butterflyRoot);

  const butterflyCarrier = new THREE.Group();
  butterflyRoot.add(butterflyCarrier);

  const leftWing = new THREE.Mesh(createButterflyWingGeo(-1), butterflyMat);
  leftWing.name = "rose_garden-wing-left";
  leftWing.castShadow = false;
  leftWing.receiveShadow = false;
  leftWing.userData.ignorePick = true;

  const rightWing = new THREE.Mesh(createButterflyWingGeo(1), butterflyMat);
  rightWing.name = "rose_garden-wing-right";
  rightWing.castShadow = false;
  rightWing.receiveShadow = false;
  rightWing.userData.ignorePick = true;

  butterflyCarrier.add(leftWing, rightWing);

  const phaseOffset = (seedId * 1.37) % (Math.PI * 2);
  const orbitDir = seedId % 2 === 0 ? 1 : -1;

  const animate = (timeSec: number): void => {
    const t = safeTime(timeSec);
    const u = t * 0.95 * orbitDir + phaseOffset;
    // Graceful figure-8 flight hovering above the rose beds & front arch apron (strictly inside +-0.36)
    const x = Math.sin(u) * 0.25;
    const z = 0.08 + Math.sin(u * 2) * 0.17;
    const y = 0.41 + Math.sin(t * 2.4 + phaseOffset) * 0.065 + Math.cos(u * 2) * 0.03;

    // Velocity tangent for natural flight heading
    const dx = Math.cos(u) * 0.25 * 0.95 * orbitDir;
    const dz = Math.cos(u * 2) * 0.34 * 0.95 * orbitDir;
    butterflyCarrier.position.set(x, y, z);
    butterflyCarrier.rotation.set(
      0.12 + Math.sin(t * 2.4 + phaseOffset) * 0.08,
      Math.atan2(dx, dz),
      Math.sin(u) * 0.14,
    );

    const flap = Math.sin(t * 14.5 + phaseOffset) * 0.72 + 0.18;
    leftWing.rotation.z = -flap;
    rightWing.rotation.z = flap;
  };

  animate(0);
  return { group, animate };
}

// ============================================================================
// 2. LINDEN TREE POCKET PARK (1x1)
// ============================================================================

function buildLinden3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const group = new THREE.Group();
  group.name = "garden-linden";
  const rng = createLocalRng(5321 + seedId * 191);
  const sb = new StaticMeshBuilder();

  // Mirror subtle park layout slightly by seed while keeping +Z front unmistakably consistent
  const sideFlip = Math.abs(seedId) % 2 === 0 ? 1 : -1;
  const treeX = -0.05 * sideFlip;
  const treeZ = -0.1;

  // 1. Tiny pocket green: low chamfered stone curb, manicured green turf mound & +Z cobble apron
  // Warm cobble ground apron along +Z front entrance (strictly within [-0.46, +0.46])
  sb.addBox(0.9, 0.036, 0.36, mats.cobble, { pos: [0, 0.018, 0.28], castShadow: false });
  // Octagonal stone curb enclosing the tiny green behind and beneath the tree
  sb.add(createPolygonalPrismGeo(0.45, 0.435, 0, 0.07, 8), mats.stoneMasonry, {
    pos: [0, 0, -0.02],
  });
  // Lush green lawn mound filling the pocket green
  sb.add(createPolygonalPrismGeo(0.395, 0.34, 0.055, 0.105, 8), mats.foliageOak, {
    pos: [0, 0, -0.02],
    castShadow: false,
  });
  sb.add(createPolygonalPrismGeo(0.28, 0.18, 0.095, 0.125, 8), mats.foliagePineLight, {
    pos: [treeX, 0, treeZ],
    castShadow: false,
  });

  // Tiny wildflower & clover tufts dotting the green curb edge
  const tuftPalette = [mats.pennantCream, mats.pennantOchre, mats.pennantRed];
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI * 0.18 - i * 0.72 + (rng() - 0.5) * 0.2;
    const tx = Math.cos(a) * 0.31;
    const tz = -0.02 + Math.sin(a) * 0.29;
    sb.add(new THREE.OctahedronGeometry(0.03, 0), mats.foliagePineDark, {
      pos: [tx, 0.11, tz],
      scale: [1.3, 0.75, 1.3],
    });
    sb.add(new THREE.OctahedronGeometry(0.02, 0), tuftPalette[(i + Math.abs(seedId)) % tuftPalette.length]!, {
      pos: [tx, 0.135, tz],
    });
  }

  // 2. Sculpted gnarled linden trunk & spreading main boughs (static architecture)
  const trunkH = 0.64;
  sb.add(createGnarledTrunkGeo(trunkH, 0.095, 0.06, seedId * 0.9 + 1.2, 8), mats.bark, {
    pos: [treeX, 0.08, treeZ],
  });
  // Three spreading primary limbs reaching cleanly into the canopy
  const boughs: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [0.11, 0.28, 0.06, 0.22, -0.52],
    [-0.12, 0.26, 0.04, 0.18, 0.56],
    [0.01, 0.27, -0.11, -0.48, 0.06],
  ];
  for (const [bx, bh, bz, rx, rz] of boughs) {
    sb.addCylinder(0.024, 0.044, bh, 6, mats.bark, {
      pos: [treeX + bx * 0.55, 0.08 + trunkH - 0.04 + bh * 0.36, treeZ + bz * 0.55],
      rot: [rx, 0, rz],
    });
  }

  // 3. Inviting Curved Wood Park Bench facing +Z (embracing the front curve of the tiny green)
  const benchCenterZ = -0.02;
  const benchRadius = 0.31;
  const segCount = 4;
  const totalArc = 1.06; // ~61 degrees welcoming curve
  const seatY = 0.2;
  const benchShiftX = -0.04 * sideFlip;

  for (let i = 0; i < segCount; i++) {
    const t = (i + 0.5) / segCount - 0.5;
    const ang = t * totalArc; // 0 = straight +Z
    const sx = benchShiftX + Math.sin(ang) * benchRadius;
    const sz = benchCenterZ + Math.cos(ang) * benchRadius;
    const segW = (benchRadius * totalArc) / segCount + 0.018;

    // Two warm oak seat planks per curved segment
    sb.addBox(segW, 0.028, 0.056, mats.woodPlank, {
      pos: [sx + Math.sin(ang) * 0.032, seatY, sz + Math.cos(ang) * 0.032],
      rot: [0, ang, 0],
    });
    sb.addBox(segW, 0.028, 0.056, mats.woodPlank, {
      pos: [sx - Math.sin(ang) * 0.028, seatY, sz - Math.cos(ang) * 0.028],
      rot: [0, ang, 0],
    });
    // Slightly reclined curved backrest slats
    const backX = sx - Math.sin(ang) * 0.062;
    const backZ = sz - Math.cos(ang) * 0.062;
    sb.addBox(segW, 0.042, 0.022, mats.woodPlank, {
      pos: [backX, seatY + 0.1, backZ],
      rot: [-0.18, ang, 0],
    });
    sb.addBox(segW, 0.042, 0.022, mats.woodPlank, {
      pos: [backX - Math.sin(ang) * 0.012, seatY + 0.16, backZ - Math.cos(ang) * 0.012],
      rot: [-0.18, ang, 0],
    });
  }
  // Curved dark-wood bench legs & scrolled armrests at ends and center
  for (const frac of [-0.46, 0, 0.46]) {
    const ang = frac * totalArc;
    const lx = benchShiftX + Math.sin(ang) * benchRadius;
    const lz = benchCenterZ + Math.cos(ang) * benchRadius;
    sb.addBox(0.032, seatY, 0.125, mats.woodDark, {
      pos: [lx, seatY * 0.5, lz],
      rot: [0, ang, 0],
    });
    // Backrest support stanchion
    sb.addBox(0.028, 0.19, 0.028, mats.woodDark, {
      pos: [lx - Math.sin(ang) * 0.062, seatY + 0.09, lz - Math.cos(ang) * 0.062],
      rot: [-0.18, ang, 0],
    });
    // End armrests
    if (frac !== 0) {
      sb.addBox(0.03, 0.026, 0.12, mats.woodDark, {
        pos: [lx, seatY + 0.095, lz + Math.cos(ang) * 0.005],
        rot: [0, ang, 0],
      });
    }
  }

  // 4. Pretty Lamppost with warm windowGlow at night on the front corner
  const lampX = 0.34 * sideFlip;
  const lampZ = 0.3;
  addParkLamppost(sb, mats, lampX, 0.032, lampZ, 0.92);

  // Balancing miniature stone flower planter on the opposite front corner
  const potX = -0.34 * sideFlip;
  const potZ = 0.31;
  sb.add(createPolygonalPrismGeo(0.055, 0.075, 0, 0.11, 6), mats.stoneMasonry, {
    pos: [potX, 0.032, potZ],
  });
  sb.add(createFoliageCushionGeo(0.078, 0.06, 0.078, seedId * 3.1, 5), mats.foliagePineLight, {
    pos: [potX, 0.165, potZ],
  });
  sb.add(new THREE.OctahedronGeometry(0.028, 0), mats.pennantRed, {
    pos: [potX + 0.015, 0.22, potZ + 0.015],
  });
  sb.add(new THREE.OctahedronGeometry(0.024, 0), mats.pennantCream, {
    pos: [potX - 0.025, 0.21, potZ - 0.01],
  });

  sb.buildInto(group, "linden-static");

  // 5. Animated Hand-Sculpted Spreading Linden Canopy (3 dynamic draws: mid-green, sunlit crown, golden blossoms)
  const canopyGroup = new THREE.Group();
  canopyGroup.name = "linden-canopy";
  canopyGroup.userData.animated = true;
  canopyGroup.position.set(treeX, 0.66, treeZ);
  group.add(canopyGroup);

  const canopyB = new StaticMeshBuilder();
  const crownYaw = (seedId * 0.85) % (Math.PI * 2);
  const cosY = Math.cos(crownYaw);
  const sinY = Math.sin(crownYaw);
  const rotXZ = (lx: number, lz: number): [number, number] => [
    lx * cosY - lz * sinY,
    lx * sinY + lz * cosY,
  ];

  // Layered spreading heart-shaped linden bough cushions (kept tightly within radius <= 0.38 around trunk
  // so world X,Z stay strictly inside [-0.48, +0.48] even at peak wind sway!)
  const midLobes: ReadonlyArray<{
    lx: number; ly: number; lz: number; rx: number; ry: number; rz: number; seed: number;
  }> = [
    { lx: 0.0, ly: 0.34, lz: 0.0, rx: 0.29, ry: 0.24, rz: 0.27, seed: 1.1 },
    { lx: 0.17, ly: 0.24, lz: 0.1, rx: 0.21, ry: 0.17, rz: 0.19, seed: 2.4 },
    { lx: -0.18, ly: 0.22, lz: 0.08, rx: 0.2, ry: 0.16, rz: 0.19, seed: 3.7 },
    { lx: 0.04, ly: 0.25, lz: -0.17, rx: 0.21, ry: 0.17, rz: 0.18, seed: 5.1 },
    { lx: -0.12, ly: 0.32, lz: -0.12, rx: 0.18, ry: 0.16, rz: 0.18, seed: 6.3 },
  ];

  for (const lobe of midLobes) {
    const [wx, wz] = rotXZ(lobe.lx, lobe.lz);
    // Clamp offset so even with trunk offset (-0.05, -0.10), canopy stays inside [-0.45, +0.45]
    const cx = Math.max(-0.34 - treeX, Math.min(0.34 - treeX, wx));
    const cz = Math.max(-0.34 - treeZ, Math.min(0.34 - treeZ, wz));
    canopyB.add(createFoliageCushionGeo(lobe.rx, lobe.ry, lobe.rz, lobe.seed + seedId, 7), mats.foliageOak, {
      pos: [cx, lobe.ly, cz],
    });
  }

  // Sunlit upper billowing crown domes (foliageOakSun)
  const sunLobes: ReadonlyArray<{
    lx: number; ly: number; lz: number; rx: number; ry: number; rz: number; seed: number;
  }> = [
    { lx: 0.02, ly: 0.61, lz: 0.01, rx: 0.24, ry: 0.21, rz: 0.22, seed: 7.4 },
    { lx: 0.14, ly: 0.45, lz: 0.09, rx: 0.18, ry: 0.15, rz: 0.17, seed: 8.8 },
    { lx: -0.13, ly: 0.47, lz: 0.05, rx: 0.17, ry: 0.15, rz: 0.16, seed: 10.2 },
    { lx: -0.02, ly: 0.48, lz: -0.12, rx: 0.17, ry: 0.14, rz: 0.16, seed: 11.6 },
  ];

  for (const lobe of sunLobes) {
    const [wx, wz] = rotXZ(lobe.lx, lobe.lz);
    const cx = Math.max(-0.3 - treeX, Math.min(0.3 - treeX, wx));
    const cz = Math.max(-0.3 - treeZ, Math.min(0.3 - treeZ, wz));
    canopyB.add(createFoliageCushionGeo(lobe.rx, lobe.ry, lobe.rz, lobe.seed + seedId, 6), mats.foliageOakSun, {
      pos: [cx, lobe.ly, cz],
    });
  }

  // Sweet summer golden linden blossom clusters nestled in the sunlit outer crown
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + crownYaw * 0.5;
    const rad = 0.18 + (i % 2) * 0.08;
    const by = 0.34 + (i % 3) * 0.14;
    const bx = Math.cos(a) * rad;
    const bz = Math.sin(a) * rad;
    canopyB.add(new THREE.OctahedronGeometry(0.032, 0), mats.pennantOchre, {
      pos: [bx, by, bz],
      scale: [1.15, 0.85, 1.15],
    });
  }

  canopyB.buildInto(canopyGroup, "linden-canopy-mesh");

  const swayPhase = (seedId * 1.71) % (Math.PI * 2);

  const animate = (timeSec: number): void => {
    const t = safeTime(timeSec);
    // Gentle organic breeze rustling the spreading linden crown
    canopyGroup.rotation.z =
      Math.sin(t * 1.35 + swayPhase) * 0.024 + Math.sin(t * 2.9 + swayPhase * 1.7) * 0.008;
    canopyGroup.rotation.x =
      Math.cos(t * 1.15 + swayPhase * 0.8) * 0.02 + Math.sin(t * 2.4 + swayPhase) * 0.006;
    canopyGroup.rotation.y = Math.sin(t * 0.85 + swayPhase * 1.3) * 0.022;
  };

  animate(0);
  return { group, animate, lanterns: [new THREE.Vector3(lampX, 0.075, lampZ)] };
}

// ============================================================================
// 3. ORNATE OCTAGONAL FOUNTAIN PLAZA (2x2)
// ============================================================================

function buildFountain3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const group = new THREE.Group();
  group.name = "garden-fountain";
  const sb = new StaticMeshBuilder();

  // Seeded floral accent palette for the 4 plaza planters
  const planterPalettes: ReadonlyArray<readonly [THREE.Material, THREE.Material]> = [
    [mats.pennantRed, mats.pennantOchre],
    [mats.pennantBlue, mats.pennantCream],
    [mats.roofTerracotta, mats.pennantCream],
  ];
  const [bloomA, bloomB] = planterPalettes[Math.abs(seedId) % planterPalettes.length]!;
  const centerZ = -0.02;

  // 1. Stepped Ornate Octagonal Stone & Cobble Plaza (strictly inside [-0.96, +0.96])
  sb.add(createPolygonalPrismGeo(0.95, 0.93, 0, 0.045, 8), mats.stoneDark, { pos: [0, 0, 0] });
  sb.add(createPolygonalPrismGeo(0.9, 0.89, 0.045, 0.075, 8), mats.stoneMasonry, { pos: [0, 0, 0] });
  sb.add(createPolygonalPrismGeo(0.83, 0.83, 0.075, 0.09, 8), mats.cobble, {
    pos: [0, 0, 0],
    castShadow: false,
  });

  // Welcoming +Z entrance threshold step & stone promenade bands
  sb.addBox(0.68, 0.068, 0.22, mats.stoneMasonry, { pos: [0, 0.034, 0.84] });
  sb.addBox(0.56, 0.018, 0.24, mats.cobble, { pos: [0, 0.076, 0.82], castShadow: false });
  // Radial dressed-stone compass inlays across the cobble plaza
  sb.addBox(0.18, 0.012, 1.54, mats.stoneMasonry, { pos: [0, 0.09, 0], castShadow: false });
  sb.addBox(1.54, 0.012, 0.18, mats.stoneMasonry, { pos: [0, 0.09, 0], castShadow: false });

  // 2. Carved Octagonal Fountain Basin & Shimmering Pool
  const deckY = 0.09;
  // Molded octagonal base plinth
  sb.add(createPolygonalPrismGeo(0.56, 0.54, 0, 0.065, 8), mats.stoneDark, {
    pos: [0, deckY, centerZ],
  });
  // Recessed basin pool floor (deep azure water) + aqua-verdigris sunlit water surface
  sb.add(createPolygonalPrismGeo(0.45, 0.45, 0.06, 0.15, 8), mats.pennantBlue, {
    pos: [0, deckY, centerZ],
    castShadow: false,
  });
  sb.add(createPolygonalPrismGeo(0.36, 0.36, 0.15, 0.162, 8), mats.copperPatina, {
    pos: [0, deckY, centerZ],
    castShadow: false,
  });
  // Hollow octagonal carved stone basin wall + wide molded sitting coping rim
  sb.add(createPolygonalRingGeo(0.51, 0.43, 0.06, 0.27, 8), mats.stoneMasonry, {
    pos: [0, deckY, centerZ],
  });
  sb.add(createPolygonalRingGeo(0.545, 0.415, 0.265, 0.315, 8), mats.stoneMasonry, {
    pos: [0, deckY, centerZ],
  });
  // 8 carved corner pilasters & brass medallions around the octagonal basin
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(a) * 0.515;
    const pz = centerZ + Math.sin(a) * 0.515;
    sb.addBox(0.055, 0.23, 0.055, mats.stoneDark, {
      pos: [px, deckY + 0.17, pz],
      rot: [0, -a, 0],
    });
    // Tiny carved stone rosette/boss on every second panel face
    if (i % 2 === 0) {
      const fa = (i / 8) * Math.PI * 2;
      sb.add(new THREE.OctahedronGeometry(0.026, 0), mats.gold, {
        pos: [Math.cos(fa) * 0.485, deckY + 0.18, centerZ + Math.sin(fa) * 0.485],
      });
    }
  }

  // 3. Tiered Carved Center Pedestal, Middle Catch-Bowl & Leaping Gilded Bronze Dolphin
  // Lower stepped octagonal plinth rising out of the water
  sb.add(createPolygonalPrismGeo(0.2, 0.15, 0.15, 0.26, 8), mats.stoneDark, {
    pos: [0, deckY, centerZ],
  });
  // Fluted central pedestal column
  sb.addCylinder(0.09, 0.125, 0.29, 8, mats.stoneMasonry, {
    pos: [0, deckY + 0.39, centerZ],
  });
  // Carved middle scalloped stone catch-bowl + pooled water + 4 gilded spouts
  sb.add(createPolygonalPrismGeo(0.11, 0.245, 0.52, 0.61, 8), mats.stoneMasonry, {
    pos: [0, deckY, centerZ],
  });
  sb.add(createPolygonalRingGeo(0.255, 0.205, 0.605, 0.645, 8), mats.stoneMasonry, {
    pos: [0, deckY, centerZ],
  });
  sb.add(createPolygonalPrismGeo(0.21, 0.21, 0.59, 0.62, 8), mats.copperPatina, {
    pos: [0, deckY, centerZ],
    castShadow: false,
  });

  // Four diagonal gilded shell spouts beneath the middle bowl rim
  const spoutDirs: ReadonlyArray<readonly [number, number]> = [
    [Math.SQRT1_2, Math.SQRT1_2],
    [-Math.SQRT1_2, Math.SQRT1_2],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [-Math.SQRT1_2, -Math.SQRT1_2],
  ];
  for (const [dx, dz] of spoutDirs) {
    sb.add(new THREE.OctahedronGeometry(0.032, 0), mats.gold, {
      pos: [dx * 0.245, deckY + 0.615, centerZ + dz * 0.245],
      scale: [1.1, 0.85, 1.1],
    });
  }

  // Verdigris bronze sculpted wave-scroll base supporting the leaping gilded dolphin
  sb.add(createPolygonalPrismGeo(0.11, 0.085, 0.61, 0.71, 8), mats.copperPatina, {
    pos: [0, deckY, centerZ],
  });
  sb.add(new THREE.OctahedronGeometry(0.085, 0), mats.copperPatina, {
    pos: [0, deckY + 0.73, centerZ - 0.04],
    scale: [1.15, 0.72, 1.45],
  });

  // Hero Leaping Gilded Bronze Dolphin facing +Z (spouting animated water arc forward!)
  const dolphinBaseY = deckY + 0.7;
  sb.add(createSculptedDolphinGeo(), mats.gold, {
    pos: [0, dolphinBaseY, centerZ + 0.03],
    scale: 1.08,
  });

  // 4. Four Corner Carved Stone Planters with Sculpted Topiary & Blossoms
  const planterCoords: ReadonlyArray<readonly [number, number]> = [
    [-0.69, 0.69],
    [0.69, 0.69],
    [-0.69, -0.69],
    [0.69, -0.69],
  ];
  for (let i = 0; i < planterCoords.length; i++) {
    const [px, pz] = planterCoords[i]!;
    // Pedestal base + flared urn planter
    sb.add(createPolygonalPrismGeo(0.14, 0.12, 0, 0.07, 6), mats.stoneDark, { pos: [px, 0.04, pz] });
    sb.add(createPolygonalPrismGeo(0.11, 0.155, 0.07, 0.24, 6), mats.stoneMasonry, {
      pos: [px, 0.04, pz],
    });
    sb.add(createPolygonalRingGeo(0.165, 0.125, 0.23, 0.27, 6), mats.stoneDark, {
      pos: [px, 0.04, pz],
    });
    // Sculpted botanical foliage dome + coordinated blossom accents
    sb.add(
      createFoliageCushionGeo(0.145, 0.125, 0.145, seedId + i * 2.3, 6),
      i % 2 === 0 ? mats.foliageOak : mats.foliagePineLight,
      { pos: [px, 0.36, pz] },
    );
    sb.add(createFoliageCushionGeo(0.088, 0.082, 0.088, seedId + i * 3.7, 5), mats.foliageOakSun, {
      pos: [px, 0.48, pz],
    });
    for (let b = 0; b < 3; b++) {
      const ba = (b / 3) * Math.PI * 2 + i * 0.9 + seedId * 0.4;
      sb.add(new THREE.OctahedronGeometry(0.032, 0), (i + b) % 2 === 0 ? bloomA : bloomB, {
        pos: [px + Math.cos(ba) * 0.105, 0.41 + (b % 2) * 0.05, pz + Math.sin(ba) * 0.105],
      });
    }
  }

  // 5. Twin Pretty Park Lanterns flanking the +Z front plaza entrance (warm windowGlow at night!)
  const lanterns = [-0.44, 0.44].map(x => new THREE.Vector3(x, deckY + 0.025, 0.77));
  for (const { x, z } of lanterns) {
    addParkLamppost(sb, mats, x, deckY - 0.015, z, 1.0);
  }

  // 6. Two Inviting Carved Plaza Benches on the -X and +X flanks facing the fountain
  for (const sx of [-1, 1] as const) {
    const bx = sx * 0.74;
    sb.addBox(0.16, 0.036, 0.44, mats.woodPlank, { pos: [bx, deckY + 0.18, centerZ] });
    sb.addBox(0.14, 0.16, 0.055, mats.stoneDark, { pos: [bx, deckY + 0.08, centerZ - 0.15] });
    sb.addBox(0.14, 0.16, 0.055, mats.stoneDark, { pos: [bx, deckY + 0.08, centerZ + 0.15] });
  }

  sb.buildInto(group, "fountain-static");

  // ==========================================================================
  // Animated Water System (exactly 3 dynamic draws: jets, droplets, ripples)
  // ==========================================================================
  const waterY = deckY + 0.165;
  const snoutY = dolphinBaseY + 0.25 * 1.08;
  const snoutZ = centerZ + 0.03 + 0.22 * 1.08;

  // Dynamic Draw 1: Animated Water Jets (dolphin hero arc + 4 radial upper bowl jets)
  const jetsGroup = new THREE.Group();
  jetsGroup.name = "fountain-jets";
  jetsGroup.userData.animated = true;
  jetsGroup.position.set(0, waterY, centerZ);
  group.add(jetsGroup);

  const jetsB = new StaticMeshBuilder();
  const relSnoutY = snoutY - waterY;
  const relSnoutZ = snoutZ - centerZ;

  // Hero arching stream spouting proudly forward (+Z) from the gilded dolphin's mouth into the front pool
  jetsB.add(
    createParabolicJetGeo(0, relSnoutY, relSnoutZ, 0, 0.01, 0.36, relSnoutY + 0.28, 0.018, 0.032, 10, 6),
    mats.woolWhite,
    { castShadow: false, receiveShadow: false },
  );
  // Subtle aerated crest spray above the dolphin spout
  jetsB.add(
    createParabolicJetGeo(0, relSnoutY, relSnoutZ, 0, 0.01, 0.29, relSnoutY + 0.18, 0.012, 0.022, 8, 5),
    mats.woolWhite,
    { castShadow: false, receiveShadow: false },
  );

  // Four graceful diagonal arcing jets cascading from the middle scalloped bowl into the basin
  const spoutRelY = deckY + 0.615 - waterY;
  for (const [dx, dz] of spoutDirs) {
    jetsB.add(
      createParabolicJetGeo(
        dx * 0.24,
        spoutRelY,
        dz * 0.24,
        dx * 0.37,
        0.01,
        dz * 0.37,
        spoutRelY + 0.14,
        0.013,
        0.024,
        8,
        5,
      ),
      mats.woolWhite,
      { castShadow: false, receiveShadow: false },
    );
  }
  const jetMeshes = jetsB.buildInto(jetsGroup, "fountain-jets-mesh");
  for (const m of jetMeshes) m.userData.ignorePick = true;

  // Dynamic Draw 2: Glinting Bouncing Water Droplets & Spray Sparkles
  const dropletsGroup = new THREE.Group();
  dropletsGroup.name = "fountain-droplets";
  dropletsGroup.userData.animated = true;
  dropletsGroup.position.set(0, waterY, centerZ);
  group.add(dropletsGroup);

  const dropB = new StaticMeshBuilder();
  // Sparkling beads along the hero front arc crest + splash crown
  for (let i = 0; i < 6; i++) {
    const t = 0.2 + (i / 5) * 0.72;
    const dz = relSnoutZ + (0.36 - relSnoutZ) * t;
    const dy = relSnoutY * (1 - t) + 0.04 + 4 * 0.28 * t * (1 - t) + (i % 2 === 0 ? 0.035 : -0.01);
    const dx = ((i % 3) - 1) * 0.024;
    dropB.add(new THREE.OctahedronGeometry(0.018 + (i % 2) * 0.006, 0), mats.pennantCream, {
      pos: [dx, dy, dz],
      castShadow: false,
      receiveShadow: false,
    });
  }
  // Leaping glint droplets around the 4 radial splash landings + center plume crest
  for (let i = 0; i < spoutDirs.length; i++) {
    const [dx, dz] = spoutDirs[i]!;
    dropB.add(new THREE.OctahedronGeometry(0.02, 0), mats.pennantCream, {
      pos: [dx * 0.36, 0.075 + (i % 2) * 0.03, dz * 0.36],
      castShadow: false,
      receiveShadow: false,
    });
    dropB.add(new THREE.OctahedronGeometry(0.016, 0), mats.pennantCream, {
      pos: [dx * 0.31, spoutRelY + 0.13, dz * 0.31],
      castShadow: false,
      receiveShadow: false,
    });
  }
  const dropMeshes = dropB.buildInto(dropletsGroup, "fountain-droplets-mesh");
  for (const m of dropMeshes) m.userData.ignorePick = true;

  // Dynamic Draw 3: Expanding Little Water Ripples on the Basin Pool
  const ripplesGroup = new THREE.Group();
  ripplesGroup.name = "fountain-ripples";
  ripplesGroup.userData.animated = true;
  ripplesGroup.position.set(0, waterY + 0.004, centerZ);
  group.add(ripplesGroup);

  const rippleB = new StaticMeshBuilder();
  // Main concentric octagonal ripple around the central pedestal
  rippleB.add(createPolygonalRingGeo(0.28, 0.255, 0, 0.01, 8), mats.woolWhite, {
    castShadow: false,
    receiveShadow: false,
  });
  // Splash ripple ring where the dolphin jet strikes the front pool
  rippleB.add(createPolygonalRingGeo(0.095, 0.072, 0, 0.012, 8), mats.woolWhite, {
    pos: [0, 0.002, 0.34],
    castShadow: false,
    receiveShadow: false,
  });
  // Little splash rings under the 4 diagonal bowl jets
  for (const [dx, dz] of spoutDirs) {
    rippleB.add(createPolygonalRingGeo(0.068, 0.048, 0, 0.01, 6), mats.woolWhite, {
      pos: [dx * 0.35, 0.001, dz * 0.35],
      castShadow: false,
      receiveShadow: false,
    });
  }
  const rippleMeshes = rippleB.buildInto(ripplesGroup, "fountain-ripples-mesh");
  for (const m of rippleMeshes) m.userData.ignorePick = true;

  const waterPhase = (seedId * 1.13) % (Math.PI * 2);

  const animate = (timeSec: number): void => {
    const t = safeTime(timeSec);
    // Energetic pulsing water jets (lively harmonic flow, strictly bounded inside basin)
    const jetPulseY = 1 + Math.sin(t * 4.2 + waterPhase) * 0.055 + Math.sin(t * 8.7) * 0.02;
    const jetPulseXZ = 1 + Math.cos(t * 3.8 + waterPhase) * 0.025;
    jetsGroup.scale.set(jetPulseXZ, jetPulseY, jetPulseXZ);

    // Glinting droplets dance and shimmer upward & radially
    const dropBounce = Math.abs(Math.sin(t * 4.8 + waterPhase)) * 0.065;
    const dropSpread = 0.96 + Math.sin(t * 3.2 + waterPhase) * 0.045;
    dropletsGroup.position.set(0, waterY + dropBounce, centerZ);
    dropletsGroup.scale.set(dropSpread, 1 + Math.sin(t * 6.1 + waterPhase) * 0.06, dropSpread);

    // Gentle expanding ripples breathing across the basin surface
    const ripScale = 0.94 + Math.sin(t * 2.6 + waterPhase) * 0.055;
    ripplesGroup.scale.set(ripScale, 1, ripScale);
    ripplesGroup.position.set(0, waterY + 0.004 + Math.sin(t * 3.4 + waterPhase) * 0.004, centerZ);
  };

  animate(0);
  return { group, animate, lanterns };
}
