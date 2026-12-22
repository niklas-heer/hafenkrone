import * as THREE from "#island-scene";
import {
  type AddPartOptions,
  createBarrelGeo,
  createHippedRoofGeo,
  createOnionSpireGeo,
  createStoneArchwayGeo,
  createWheatSheafGeo,
  StaticMeshBuilder,
} from "./threeIndustryGeo.ts";
import {
  createArchedPortal,
  createCurvedBoatHull,
  createDrapedAwning,
  createSwallowtailFlag,
} from "./threeModelParts.ts";
import type { AnimatedModel } from "./threeModels.ts";
import { FIGURE } from "./figureRig.ts";
import { applyIdlePose, createVillager3D, type VillagerOptions, type VillagerRig } from "./threeWorkers.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * The 10 themed chapters for Hafenkrone's floating maritime exhibition ("Hafenausstellung").
 * Index 0..9 maps directly to chapter arguments passed to `buildExhibition`.
 */
export const EXHIBITION_CHAPTERS = [
  "carpenters",
  "textile",
  "bakers",
  "smiths",
  "cider",
  "roads",
  "learning",
  "festivals",
  "merchants",
  "city",
] as const;

export type ExhibitionChapterId = (typeof EXHIBITION_CHAPTERS)[number];

type BankKey = keyof PaintedMaterialBank;

interface ChapterTheme {
  readonly id: ExhibitionChapterId;
  /** Primary sea/glazed tile accent pairing with copperPatina. */
  readonly tileAccent: BankKey;
  /** Secondary trim roof/eave material. */
  readonly roofTrim: BankKey;
  /** Striped canvas awning material. */
  readonly awningMat: BankKey;
  /** Primary fluttering guild banner/pennant fabric. */
  readonly bannerPrimary: BankKey;
  /** Secondary contrasting banner/ribbon fabric. */
  readonly bannerSecondary: BankKey;
  /** Accent band on moored guild barge. */
  readonly boatStripe: BankKey;
}

const CHAPTER_THEMES: readonly ChapterTheme[] = [
  {
    id: "carpenters",
    tileAccent: "roofSlate",
    roofTrim: "roofShingle",
    awningMat: "stripeOchre",
    bannerPrimary: "pennantOchre",
    bannerSecondary: "pennantCream",
    boatStripe: "stripeOchre",
  },
  {
    id: "textile",
    tileAccent: "roofSlate",
    roofTrim: "copperPatina",
    awningMat: "stripeBlue",
    bannerPrimary: "pennantBlue",
    bannerSecondary: "pennantRed",
    boatStripe: "stripeBlue",
  },
  {
    id: "bakers",
    tileAccent: "roofGreen",
    roofTrim: "roofTerracotta",
    awningMat: "stripeRed",
    bannerPrimary: "pennantOchre",
    bannerSecondary: "pennantRed",
    boatStripe: "stripeRed",
  },
  {
    id: "smiths",
    tileAccent: "roofSlate",
    roofTrim: "stoneDark",
    awningMat: "stripeRed",
    bannerPrimary: "pennantRed",
    bannerSecondary: "pennantOchre",
    boatStripe: "stripeRed",
  },
  {
    id: "cider",
    tileAccent: "roofGreen",
    roofTrim: "roofGreen",
    awningMat: "stripeOchre",
    bannerPrimary: "pennantOchre",
    bannerSecondary: "pennantCream",
    boatStripe: "stripeOchre",
  },
  {
    id: "roads",
    tileAccent: "roofSlate",
    roofTrim: "stoneMasonry",
    awningMat: "stripeBlue",
    bannerPrimary: "pennantBlue",
    bannerSecondary: "pennantCream",
    boatStripe: "stripeBlue",
  },
  {
    id: "learning",
    tileAccent: "roofSlate",
    roofTrim: "copperPatina",
    awningMat: "stripeBlue",
    bannerPrimary: "pennantBlue",
    bannerSecondary: "pennantOchre",
    boatStripe: "stripeBlue",
  },
  {
    id: "festivals",
    tileAccent: "roofGreen",
    roofTrim: "roofCrimson",
    awningMat: "stripeRed",
    bannerPrimary: "pennantRed",
    bannerSecondary: "pennantOchre",
    boatStripe: "stripeOchre",
  },
  {
    id: "merchants",
    tileAccent: "roofGreen",
    roofTrim: "roofCrimson",
    awningMat: "stripeOchre",
    bannerPrimary: "pennantOchre",
    bannerSecondary: "pennantRed",
    boatStripe: "stripeRed",
  },
  {
    id: "city",
    tileAccent: "copperPatina",
    roofTrim: "roofTerracotta",
    awningMat: "stripeBlue",
    bannerPrimary: "pennantRed",
    bannerSecondary: "pennantBlue",
    boatStripe: "stripeRed",
  },
];

// ============================================================================
// Geometry & batching utilities (pure, zero shared module-level geometry state)
// ============================================================================

/**
 * StaticMeshBuilder specialization that enforces one consistent shadow bucket per shared
 * material so every opaque material merges into a single GPU draw call per batch.
 */
class ExhibitionBatch extends StaticMeshBuilder {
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
 * Bakes every Mesh inside a temporary THREE.Group into a StaticMeshBuilder under an
 * optional parent transform, then disposes each temporary BufferGeometry exactly once.
 */
function bakeGroupIntoBuilder(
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
 * Creates a watertight chamfered rectangular prism (octagonal plan) centered on X/Z,
 * spanning y in [0, height]. Used for the floating timber raft deck and sea-tiled plinth.
 */
function createChamferedSlabGeo(
  width: number,
  depth: number,
  height: number,
  chamfer: number,
): THREE.BufferGeometry {
  const hx = width / 2;
  const hz = depth / 2;
  const c = Math.min(chamfer, hx * 0.45, hz * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hx + c, -hz);
  shape.lineTo(hx - c, -hz);
  shape.lineTo(hx, -hz + c);
  shape.lineTo(hx, hz - c);
  shape.lineTo(hx - c, hz);
  shape.lineTo(-hx + c, hz);
  shape.lineTo(-hx, hz - c);
  shape.lineTo(-hx, -hz + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
  });
  // ExtrudeGeometry builds in XY and extrudes along +Z; rotate so plan is XZ and height is +Y
  geo.rotateX(-Math.PI / 2);
  // Normalize UVs to world-tile scale so planks & tiles align smoothly
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nrm = geo.getAttribute("normal") as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    const nz = Math.abs(nrm.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = pos.getX(i) * 0.85;
      uv[i * 2 + 1] = pos.getZ(i) * 0.85;
    } else if (nx > nz) {
      uv[i * 2] = pos.getZ(i) * 0.85;
      uv[i * 2 + 1] = pos.getY(i) * 0.85;
    } else {
      uv[i * 2] = pos.getX(i) * 0.85;
      uv[i * 2 + 1] = pos.getY(i) * 0.85;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * Evaluates a graceful maritime ogive-vault cross-section profile for t in [0..1]
 * (0 = +Z eave, 0.5 = crown apex, 1 = -Z eave).
 * Features a gentle bell-cast flare at the eaves rising smoothly into a pointed barrel vault.
 */
function evalVaultProfile(
  t: number,
  halfSpan: number,
  height: number,
  eaveFlare: number,
): { z: number; y: number } {
  const s = (t - 0.5) * 2; // -1..+1
  const a = Math.abs(s);
  // Smooth arch with gentle outward eave sweep near a -> 1
  const z = -s * (halfSpan + eaveFlare * Math.pow(a, 3));
  const y = height * Math.pow(Math.max(0, 1 - Math.pow(a, 1.55)), 0.78) - eaveFlare * 0.25 * Math.pow(a, 4);
  return { z, y };
}

/**
 * Builds a watertight, solid-walled curved vaulted roof strip running along X
 * from x0 to x1, covering profile parameter t in [tStart, tEnd].
 * Used for both patinated copper structural ribs and recessed luminous skylight glass bays.
 */
function createVaultStripGeo(
  x0: number,
  x1: number,
  halfSpan: number,
  height: number,
  eaveFlare: number,
  thickness: number,
  tStart: number,
  tEnd: number,
  segs = 10,
  outerOnly = false,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    uv0: readonly [number, number],
    uv1: readonly [number, number],
    uv2: readonly [number, number],
    uv3: readonly [number, number],
  ): void => {
    const base = pos.length / 3;
    pos.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2],
    );
    uv.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1], uv3[0], uv3[1]);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Keep outer + inner + end rims for thick copper ribs; recessed glass/soffit bays stay lean
  const innerPts: Array<{ z: number; y: number }> = [];
  const outerPts: Array<{ z: number; y: number }> = [];
  const arc: number[] = [0];

  for (let i = 0; i <= segs; i++) {
    const t = tStart + (i / segs) * (tEnd - tStart);
    const p = evalVaultProfile(t, halfSpan, height, eaveFlare);
    innerPts.push(p);
    if (i > 0) {
      const prev = innerPts[i - 1]!;
      arc.push(arc[i - 1]! + Math.hypot(p.z - prev.z, p.y - prev.y));
    }
  }

  for (let i = 0; i <= segs; i++) {
    const prev = innerPts[Math.max(0, i - 1)]!;
    const next = innerPts[Math.min(segs, i + 1)]!;
    // As t increases from 0 (+Z) to 1 (-Z), dz < 0.
    // Tangent T = (0, dy, dz). Outward normal in YZ pointing (+Y at crown, +Z at +Z eave) is (-dz, +dy) -> ny = -dz, nz = dy!
    const dz = next.z - prev.z;
    const dy = next.y - prev.y;
    const len = Math.hypot(dz, dy) || 1;
    const ny = -dz / len;
    const nz = dy / len;
    const pt = innerPts[i]!;
    outerPts.push({ z: pt.z + nz * thickness, y: pt.y + ny * thickness });
  }

  const uSpan = Math.max(0.2, (x1 - x0) * 0.9);
  const totalArc = arc[segs] || 1;
  const vScale = Math.max(0.5, totalArc * 0.85);

  for (let i = 0; i < segs; i++) {
    const o0 = outerPts[i]!;
    const o1 = outerPts[i + 1]!;
    const n0 = innerPts[i]!;
    const n1 = innerPts[i + 1]!;
    const v0 = (arc[i]! / totalArc) * vScale;
    const v1 = (arc[i + 1]! / totalArc) * vScale;

    // Outer skin (outward normal): (x0,o0) -> (x1,o0) -> (x1,o1) -> (x0,o1)
    // Check cross product at crown (z decreasing, o0.z > o1.z):
    // v1 = (+X, 0, 0), v2 = (0, 0, -Z) -> v1 x v2 = (0, +Y, 0)! Outward!
    pushQuad(
      [x0, o0.y, o0.z],
      [x1, o0.y, o0.z],
      [x1, o1.y, o1.z],
      [x0, o1.y, o1.z],
      [0, v0],
      [uSpan, v0],
      [uSpan, v1],
      [0, v1],
    );

    if (!outerOnly) {
      // Inner soffit (inward normal)
      pushQuad(
        [x0, n0.y, n0.z],
        [x0, n1.y, n1.z],
        [x1, n1.y, n1.z],
        [x1, n0.y, n0.z],
        [0, v0],
        [0, v1],
        [uSpan, v1],
        [uSpan, v0],
      );

      // +X end rim (normal +X)
      pushQuad(
        [x1, n0.y, n0.z],
        [x1, n1.y, n1.z],
        [x1, o1.y, o1.z],
        [x1, o0.y, o0.z],
        [0, v0],
        [0, v1],
        [0.12, v1],
        [0.12, v0],
      );

      // -X end rim (normal -X)
      pushQuad(
        [x0, o0.y, o0.z],
        [x0, o1.y, o1.z],
        [x0, n1.y, n1.z],
        [x0, n0.y, n0.z],
        [0, v0],
        [0, v1],
        [0.12, v1],
        [0.12, v0],
      );
    }
  }

  // Close tStart and tEnd fascia lips when solid-walled
  if (!outerOnly) {
    const oS = outerPts[0]!;
    const nS = innerPts[0]!;
    pushQuad(
      [x0, nS.y, nS.z],
      [x1, nS.y, nS.z],
      [x1, oS.y, oS.z],
      [x0, oS.y, oS.z],
      [0, 0],
      [uSpan, 0],
      [uSpan, 0.1],
      [0, 0.1],
    );
    const oE = outerPts[segs]!;
    const nE = innerPts[segs]!;
    pushQuad(
      [x0, oE.y, oE.z],
      [x1, oE.y, oE.z],
      [x1, nE.y, nE.z],
      [x0, nE.y, nE.z],
      [0, 0],
      [uSpan, 0],
      [uSpan, 0.1],
      [0, 0.1],
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a vaulted arched gable infill wall (extruded along X) matching `evalVaultProfile`.
 */
function createVaultGableWallGeo(
  halfSpan: number,
  height: number,
  thickness: number,
  segs = 10,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-halfSpan, 0);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = evalVaultProfile(t, halfSpan, height, 0);
    // Shape X maps to Z after rotateY(PI/2)
    shape.lineTo(-p.z, Math.max(0.01, p.y));
  }
  shape.lineTo(halfSpan, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-thickness / 2, 0, 0);
  return geo;
}

/**
 * Builds a low-poly drooping catenary rope tube connecting two 3D points.
 */
function createCatenaryRopeGeo(
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  sag: number,
  radius: number,
  segments = 4,
  radialSegs = 3,
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = start[0] + (end[0] - start[0]) * t;
    const y = start[1] + (end[1] - start[1]) * t - Math.sin(t * Math.PI) * sag;
    const z = start[2] + (end[2] - start[2]) * t;
    pts.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, segments, radius, radialSegs, false);
}

/**
 * Adds a catenary bunting garland (rope + triangular colored pennants) into a StaticMeshBuilder.
 */
function addBuntingGarland(
  builder: StaticMeshBuilder,
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  sag: number,
  ropeMat: THREE.Material,
  flagMats: readonly THREE.Material[],
  flagCount = 5,
): void {
  builder.add(createCatenaryRopeGeo(start, end, sag, 0.013, 4, 3), ropeMat);

  const dx = end[0] - start[0];
  const dz = end[2] - start[2];
  const yaw = Math.atan2(dx, dz);

  for (let i = 0; i < flagCount; i++) {
    const t = (i + 0.5) / flagCount;
    const x = start[0] + dx * t;
    const y = start[1] + (end[1] - start[1]) * t - Math.sin(t * Math.PI) * sag;
    const z = start[2] + dz * t;
    const mat = flagMats[i % flagMats.length]!;
    const flagGeo = new THREE.BufferGeometry();
    const fw = 0.075;
    const fh = 0.145;
    // Double-sided pennant triangle hanging straight down along local -Y, lying in YZ plane
    const verts = new Float32Array([
      0, 0, -fw,
      0, 0, fw,
      0, -fh, 0,
      0, 0, fw,
      0, 0, -fw,
      0, -fh, 0,
    ]);
    const uvs = new Float32Array([0, 1, 1, 1, 0.5, 0, 1, 1, 0, 1, 0.5, 0]);
    flagGeo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    flagGeo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    flagGeo.computeVertexNormals();
    builder.add(flagGeo, mat, {
      pos: [x, y - 0.005, z],
      rot: [0, yaw, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }
}

/**
 * Adds a single water-level glowing lantern buoy at (ox, 0, oz) into an ExhibitionBatch.
 * Dips slightly below waterline so wave bobbing never exposes an air gap.
 */
function addWaterLanternFloatParts(
  b: ExhibitionBatch,
  mats: PaintedMaterialBank,
  accentMat: THREE.Material,
  ornate: boolean,
  ox = 0,
  oz = 0,
): void {
  // Buoyant timber collar & submerged ballast float
  b.add(new THREE.TorusGeometry(0.11, 0.036, 3, 6), mats.timberLog, {
    pos: [ox, 0.005, oz],
    rot: [Math.PI / 2, 0, 0],
  });
  b.addCylinder(0.085, 0.055, 0.18, 5, mats.timberLog, {
    pos: [ox, -0.06, oz],
  });
  // Painted harbor buoy band
  b.addCylinder(0.088, 0.095, 0.055, 5, accentMat, {
    pos: [ox, 0.045, oz],
  });
  // Gilded lantern pedestal & glowing glass lantern core
  const lanternH = ornate ? 0.16 : 0.12;
  b.addCylinder(0.055, 0.044, lanternH, 4, mats.windowGlow, {
    pos: [ox, 0.095 + lanternH * 0.5, oz],
    rot: [0, Math.PI / 4, 0],
  });
  // Gilded cupola hood + finial
  b.addCone(0.084, 0.085, 4, mats.gold, {
    pos: [ox, 0.095 + lanternH + 0.042, oz],
    rot: [0, Math.PI / 4, 0],
  });
  b.add(new THREE.OctahedronGeometry(0.026, 0), mats.gold, {
    pos: [ox, 0.095 + lanternH + 0.092, oz],
  });
}

/**
 * Builds a pre-batched water-level float group (one or a symmetric pair of buoys).
 */
function buildWaterLanternFloatGroup(
  mats: PaintedMaterialBank,
  buoys: ReadonlyArray<{ x: number; z: number; accent: THREE.Material; ornate: boolean }>,
  name: string,
): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.userData.animated = true;
  const b = new ExhibitionBatch(mats);
  for (const buoy of buoys) {
    addWaterLanternFloatParts(b, mats, buoy.accent, buoy.ornate, buoy.x, buoy.z);
  }
  b.buildInto(g, `${name}-mesh`);
  return g;
}

// The miniature exhibition cargo has a solid lid and a binding strap. Keep
// each parcel at 36 triangles, including those aboard the two model ships.
function addParcel(b: StaticMeshBuilder, mats: PaintedMaterialBank,
  size: number, x: number, y: number, z: number, yaw: number) {
  const rot: [number, number, number] = [0, yaw, 0];
  b.addBox(size, size * .76, size, mats.woodPlank, { pos: [x, y + size * .38, z], rot });
  b.addBox(size * 1.06, size * .1, size * 1.06, mats.woodDark, { pos: [x, y + size * .81, z], rot });
  b.addBox(size * .12, size * .86, size * 1.1, mats.gold, { pos: [x, y + size * .45, z], rot });
}

/**
 * Builds a pre-batched sculpted moored boat/barge resting at waterline y=0,
 * oriented along local Z (bow at +Z, stern at -Z) so it moors parallel to the raft edges.
 */
function buildMooredBoat(
  mats: PaintedMaterialBank,
  opts: {
    name: string;
    length: number;
    beam: number;
    depth: number;
    style: "pointed" | "cog";
    stripeMat: THREE.Material;
    withSail: boolean;
    bannerMat: THREE.Material;
  },
): { group: THREE.Group; pennant?: THREE.Mesh } {
  const g = new THREE.Group();
  g.name = opts.name;
  g.userData.animated = true;

  const b = new ExhibitionBatch(mats);
  const hull = createCurvedBoatHull({
    length: opts.length,
    beam: opts.beam,
    depth: opts.depth,
    style: opts.style,
    hullMat: mats.woodDark,
    deckMat: mats.woodPlank,
    trimMat: mats.woodDark,
    stripeMat: opts.stripeMat,
  });
  // Rotate so bow points along +Z
  bakeGroupIntoBuilder(b, hull, [0, 0.01, 0], [0, -Math.PI / 2, 0], 1);

  // Thwart benches & cargo crates/barrels inside the boat
  b.addBox(opts.beam * 0.72, 0.032, 0.1, mats.woodPlank, {
    pos: [0, opts.depth * 0.42, 0.06],
  });
  b.add(createBarrelGeo(0.072, 0.09, 0.19, 6), mats.woodPlank, {
    pos: [0.04, opts.depth * 0.24, -opts.length * 0.18],
  });

  addParcel(b, mats, .18, -.04, opts.depth * .22, opts.length * .16, .28);

  // Bow lantern perched on stempost
  b.addCylinder(0.032, 0.026, 0.075, 6, mats.windowGlow, {
    pos: [0, opts.depth * 0.72, opts.length * 0.45],
    castShadow: false,
    receiveShadow: false,
  });
  b.addCone(0.048, 0.045, 6, mats.gold, {
    pos: [0, opts.depth * 0.72 + 0.055, opts.length * 0.45],
    castShadow: false,
    receiveShadow: false,
  });

  let pennant: THREE.Mesh | undefined;
  if (opts.withSail) {
    const mastH = 1.12;
    b.addCylinder(0.02, 0.03, mastH, 6, mats.woodDark, {
      pos: [0, opts.depth * 0.35 + mastH * 0.5, 0.02],
    });
    // Yardarm
    b.addCylinder(0.015, 0.015, 0.62, 6, mats.woodDark, {
      pos: [0, opts.depth * 0.35 + mastH * 0.78, 0.04],
      rot: [0, 0, Math.PI / 2],
      castShadow: true,
      receiveShadow: false,
    });
    // Graceful low-poly doubly-curved billowing sail facing +Z
    const sailGeo = new THREE.PlaneGeometry(0.54, 0.56, 4, 4);
    const sPos = sailGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const px = sPos.getX(i);
      const py = sPos.getY(i);
      const u = Math.max(0, Math.min(1, px / 0.54 + 0.5));
      const v = Math.max(0, Math.min(1, py / 0.56 + 0.5));
      const belly = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.13;
      sPos.setXYZ(i, px * (0.94 + (1 - v) * 0.12), py, belly);
    }
    sailGeo.computeVertexNormals();
    b.add(sailGeo, mats.sailCloth, {
      pos: [0, opts.depth * 0.35 + mastH * 0.52, 0.08],
    });

    // Decorative gold masthead finial
    b.add(new THREE.OctahedronGeometry(0.032, 0), mats.gold, {
      pos: [0, opts.depth * 0.35 + mastH + 0.03, 0.02],
      castShadow: false,
      receiveShadow: false,
    });

    // Separate fluttering swallowtail pennant at masthead
    pennant = createSwallowtailFlag(0.32, 0.12, opts.bannerMat);
    pennant.position.set(0, opts.depth * 0.35 + mastH - 0.04, 0.02);
    pennant.rotation.y = -Math.PI * 0.35;
    g.add(pennant);
  } else {
    // Oars resting neatly along gunwale
    b.addCylinder(0.011, 0.011, 0.66, 5, mats.woodPlank, {
      pos: [opts.beam * 0.36, opts.depth * 0.54, -0.02],
      rot: [Math.PI / 2 - 0.08, 0, 0.08],
      castShadow: false,
      receiveShadow: false,
    });
  }

  b.buildInto(g, `${opts.name}-mesh`);
  return { group: g, pennant };
}

type Tool = "hammer" | "cloth" | "loaf" | "mug" | "shovel" | "book" | "lantern" | "scroll";
/** The person who shows each trade to visitors, and what they hold. */
const ARTISANS: Record<ExhibitionChapterId, { tool: Tool; coat: number; look: VillagerOptions }> = {
  carpenters: { tool: "hammer", coat: 0x96693f, look: { garmentStyle: "apron", hatStyle: "flatcap", beard: "moustache" } },
  textile: { tool: "cloth", coat: 0xa05446, look: { garmentStyle: "blouse", hatStyle: "scarf", hairStyle: "tail" } },
  bakers: { tool: "loaf", coat: 0xe6dcc6, look: { garmentStyle: "apron", hatStyle: "none", beard: "moustache", shirtColor: 0x9aa7ab } },
  smiths: { tool: "hammer", coat: 0x6c5947, look: { garmentStyle: "apron", hatStyle: "none", beard: "beard", shirtColor: 0xb0543e } },
  cider: { tool: "mug", coat: 0x7d8768, look: { garmentStyle: "vest", hatStyle: "straw", beard: "whiskers", old: true } },
  roads: { tool: "shovel", coat: 0x7a8890, look: { garmentStyle: "shirt", hatStyle: "flatcap", beard: "beard", shirtColor: 0x8096a8 } },
  learning: { tool: "book", coat: 0x5f7a90, look: { garmentStyle: "gown", hatStyle: "none", hairStyle: "bun" } },
  festivals: { tool: "lantern", coat: 0x8f4746, look: { garmentStyle: "vest", hatStyle: "bowler", beard: "moustache", accentColor: 0xcf9c48 } },
  merchants: { tool: "scroll", coat: 0x4d617c, look: { garmentStyle: "coat", hatStyle: "bowler", beard: "whiskers", old: true, neckwear: "cravat" } },
  city: { tool: "scroll", coat: 0x53766a, look: { garmentStyle: "coat", hatStyle: "bowler", beard: "moustache", neckwear: "cravat" } },
};

/** How far a raised arm leans forward while it carries something that has to stay level. */
const CARRY = 1.02;
/** What someone holds in the right hand. Around it +Y runs up the hanging arm, or straight up if it is carried level. */
function holdTool(mats: PaintedMaterialBank, arm: THREE.Group, tool: Tool, name: string): void {
  const b = new ExhibitionBatch(mats);
  const grip = new THREE.Group();
  grip.position.set(0, FIGURE.hand - 0.004, FIGURE.handForward);
  if (tool === "cloth" || tool === "loaf" || tool === "book" || tool === "lantern") grip.rotation.x = CARRY;
  arm.add(grip);
  switch (tool) {
    case "hammer":
      b.addCylinder(0.011, 0.013, 0.25, 6, mats.woodPlank, { pos: [0, 0, 0.07], rot: [Math.PI / 2, 0, 0] });
      b.addBox(0.042, 0.095, 0.045, mats.ironDark, { pos: [0, 0, 0.18] });
      break;
    case "shovel":
      b.addCylinder(0.011, 0.012, 0.5, 6, mats.woodPlank, { pos: [0, 0, 0.12], rot: [Math.PI / 2, 0, 0] });
      b.addBox(0.11, 0.014, 0.14, mats.ironDark, { pos: [0, 0, 0.42] });
      break;
    case "cloth":
      for (const [i, mat] of [mats.pennantRed, mats.pennantOchre, mats.pennantBlue].entries()) {
        b.addCylinder(0.031, 0.031, 0.25, 10, mat, { pos: [-0.1, i > 1 ? 0.083 : 0.032, i > 1 ? 0.035 : 0.005 + 0.062 * i], rot: [0, 0, Math.PI / 2] });
      }
      break;
    case "loaf":
      b.addBox(0.25, 0.014, 0.15, mats.woodPlank, { pos: [-0.1, 0.012, 0.035] });
      for (const [dx, dz] of [[-0.165, 0.01], [-0.045, 0.015], [-0.1, 0.07]] as const) {
        b.add(new THREE.SphereGeometry(0.044, 10, 7), mats.pennantOchre, { pos: [dx, 0.044, dz], scale: [1.15, 0.72, 0.86] });
      }
      break;
    case "mug":
      b.addCylinder(0.036, 0.032, 0.082, 10, mats.woodPlank, { pos: [0, 0, 0.055], rot: [Math.PI / 2, 0, 0] });
      b.addCylinder(0.0375, 0.0375, 0.01, 10, mats.gold, { pos: [0, 0, 0.07], rot: [Math.PI / 2, 0, 0] });
      b.add(new THREE.SphereGeometry(0.034, 9, 6), mats.pennantCream, { pos: [0, 0, 0.096], scale: [1, 1, 0.6] });
      break;
    case "book":
      for (const side of [-1, 1]) {
        b.addBox(0.088, 0.012, 0.12, mats.pennantRed, { pos: [-0.1 + side * 0.043, 0.02, 0.02], rot: [0.35, 0, side * 0.2] });
        b.addBox(0.08, 0.016, 0.108, mats.pennantCream, { pos: [-0.1 + side * 0.043, 0.032, 0.024], rot: [0.35, 0, side * 0.2] });
      }
      break;
    case "scroll":
      b.addCylinder(0.019, 0.019, 0.25, 9, mats.pennantCream, { pos: [0, 0, 0.02], rot: [Math.PI / 2, 0, 0] });
      b.addCylinder(0.021, 0.021, 0.022, 9, mats.pennantRed, { pos: [0, 0, 0.07], rot: [Math.PI / 2, 0, 0] });
      break;
    case "lantern":
      b.addCylinder(0.005, 0.005, 0.06, 4, mats.ironDark, { pos: [0, -0.02, 0] });
      b.addCone(0.05, 0.036, 6, mats.ironDark, { pos: [0, -0.055, 0] });
      b.addCylinder(0.036, 0.03, 0.078, 6, mats.windowGlow, { pos: [0, -0.112, 0] });
      b.addCylinder(0.04, 0.04, 0.012, 6, mats.ironDark, { pos: [0, -0.156, 0] });
      break;
  }
  b.buildInto(grip, `${name}-tool`);
}

/** How the figure moves while it shows a tool to visitors. */
function animateArtisan({ rig, tool, baseYaw, phase }: Artisan, t: number): void {
  applyIdlePose(rig, t, "survey_harbor", phase * 3);
  rig.group.rotation.y = baseYaw + 0.16 * Math.sin(t * 0.55 + phase);
  const calm = 0.05 * Math.sin(t * 1.3 + phase);
  switch (tool) {
    case "hammer": {
      const beat = (((t * 0.75 + phase) % 1) + 1) % 1;
      const lift = beat < 0.7 ? Math.sin((beat / 0.7) * Math.PI * 0.5) : Math.cos(((beat - 0.7) / 0.3) * Math.PI * 0.5);
      rig.rightArm.rotation.set(-0.62 - 1.25 * lift, 0, 0.05);
      rig.leftArm.rotation.set(-0.72, 0.1, -0.02);
      rig.body.rotation.x = 0.17 - 0.12 * lift;
      break;
    }
    case "shovel":
      // Shouldered while telling about the work
      rig.rightArm.rotation.set(-2.35 + calm * 0.6, 0, 0.12);
      rig.leftArm.rotation.set(-0.7 + 0.35 * Math.sin(t * 1.7 + phase), 0, -0.24);
      break;
    case "mug": {
      const toast = Math.max(0, Math.sin(t * 0.8 + phase)) ** 3;
      rig.rightArm.rotation.set(-1.1 - 0.75 * toast + calm, 0, 0.08);
      rig.head.rotation.x -= 0.14 * toast;
      break;
    }
    case "lantern":
      rig.rightArm.rotation.set(-CARRY + calm, 0, 0.12);
      rig.leftArm.rotation.set(-2.5, 0, -0.32 + 0.3 * Math.sin(t * 4.2 + phase) * Math.max(0, Math.sin(t * 0.7 + phase)));
      break;
    case "scroll":
      rig.rightArm.rotation.set(-1.25 + 0.4 * Math.sin(t * 0.9 + phase), 0, 0.2);
      break;
    default:
      // Both hands carry a tray, a book or bolts of cloth.
      rig.rightArm.rotation.set(-CARRY + calm, 0, -0.12);
      rig.leftArm.rotation.set(-CARRY + calm, 0, 0.12);
      break;
  }
}

interface Artisan {
  rig: VillagerRig;
  tool: Tool;
  baseYaw: number;
  phase: number;
}

function buildArtisan(mats: PaintedMaterialBank, tool: Tool, coat: number, look: VillagerOptions, name: string): VillagerRig {
  const rig = createVillager3D(mats, coat, 0x5a4e42, { scale: 0.86, closeUp: true, ...look });
  rig.group.name = name;
  rig.group.userData.animated = true;
  holdTool(mats, rig.rightArm, tool, name);
  return rig;
}

/**
 * Builds the sculpted gold nautical weather vane (rotating arrow + sailing ship crest)
 * over fixed gold cardinal compass crossbars.
 */
function buildWeatherVane(
  mats: PaintedMaterialBank,
  baseY: number,
): { root: THREE.Group; spinner: THREE.Group } {
  const root = new THREE.Group();
  root.name = "exhibition-vane";
  root.userData.animated = true;
  root.position.set(0, baseY, 0);

  // Fixed gilded spindle & cardinal compass rose arms
  const fixedB = new ExhibitionBatch(mats);
  fixedB.addCylinder(0.016, 0.026, 0.44, 6, mats.gold, {
    pos: [0, 0.22, 0],
    castShadow: true,
    receiveShadow: false,
  });
  fixedB.add(new THREE.SphereGeometry(0.052, 8, 6), mats.gold, {
    pos: [0, 0.06, 0],
    castShadow: false,
    receiveShadow: false,
  });
  // Cardinal crossbars N/S and E/W
  fixedB.addCylinder(0.01, 0.01, 0.44, 5, mats.gold, {
    pos: [0, 0.21, 0],
    rot: [0, 0, Math.PI / 2],
    castShadow: false,
    receiveShadow: false,
  });
  fixedB.addCylinder(0.01, 0.01, 0.44, 5, mats.gold, {
    pos: [0, 0.21, 0],
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });
  for (const [cx, cz] of [
    [0.22, 0],
    [-0.22, 0],
    [0, 0.22],
    [0, -0.22],
  ] as const) {
    fixedB.add(new THREE.OctahedronGeometry(0.024, 0), mats.gold, {
      pos: [cx, 0.21, cz],
      castShadow: false,
      receiveShadow: false,
    });
  }
  fixedB.buildInto(root, "exhibition-vane-fixed");

  // Rotating wind-arrow with miniature gilded ship silhouette & sunburst tail
  const spinner = new THREE.Group();
  spinner.position.set(0, 0.36, 0);
  const spinB = new ExhibitionBatch(mats);
  // Main horizontal arrow shaft along X
  spinB.addCylinder(0.012, 0.012, 0.56, 5, mats.gold, {
    rot: [0, 0, Math.PI / 2],
    castShadow: false,
    receiveShadow: false,
  });
  // Arrowhead at +X
  spinB.addCone(0.048, 0.12, 4, mats.gold, {
    pos: [0.3, 0, 0],
    rot: [0, 0, -Math.PI / 2],
    castShadow: false,
    receiveShadow: false,
  });
  // Swallowtail scroll vane fin at -X
  spinB.addBox(0.16, 0.11, 0.016, mats.gold, {
    pos: [-0.21, 0.02, 0],
    castShadow: false,
    receiveShadow: false,
  });
  // Miniature gilded harbor cog silhouette atop shaft
  spinB.addBox(0.18, 0.055, 0.026, mats.gold, {
    pos: [0.03, 0.045, 0],
    castShadow: false,
    receiveShadow: false,
  });
  spinB.addBox(0.11, 0.12, 0.016, mats.gold, {
    pos: [0.03, 0.13, 0],
    castShadow: false,
    receiveShadow: false,
  });
  spinB.buildInto(spinner, "exhibition-vane-arrow");
  root.add(spinner);

  return { root, spinner };
}

// ============================================================================
// Stage & Chapter Architectural Builders
// ============================================================================

/**
 * Adds Stage 1: Heavy seabed mooring pilings (fixed), timber-log floating pontoon raft,
 * planked deck, sea-colored tiled octagonal exhibition mosaic, front harbor landing jetty,
 * jetty bollard lanterns, and catenary mooring lines.
 */
function buildStage1Foundation(
  pilingsB: StaticMeshBuilder,
  raftB: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  theme: ChapterTheme,
  stage: number,
): void {
  const tileAccentMat = mats[theme.tileAccent];
  const pilingTopY = stage >= 5 ? 1.55 : stage >= 3 ? 1.18 : 0.92;

  // 4 corner seabed mooring dolphin clusters (fixed in open water, anchored below y=0)
  const dolphinCoords: ReadonlyArray<readonly [number, number]> = [
    [-1.78, -1.62],
    [1.78, -1.62],
    [-1.78, 1.62],
    [1.78, 1.62],
  ];
  for (const [dx, dz] of dolphinCoords) {
    const h = pilingTopY + 0.42;
    pilingsB.addCylinder(0.088, 0.11, h, 5, mats.timberLog, {
      pos: [dx, -0.42 + h * 0.5, dz],
    });
    // Twin angled companion pilings lashed to the main dolphin
    const sx = Math.sign(dx);
    const sz = Math.sign(dz);
    const sideH = h * 0.72;
    pilingsB.addCylinder(0.06, 0.072, sideH, 5, mats.timberLog, {
      pos: [dx + sx * 0.1, -0.42 + sideH * 0.5, dz],
      rot: [0, 0, sx * 0.08],
    });
    pilingsB.addCylinder(0.06, 0.072, sideH, 5, mats.timberLog, {
      pos: [dx, -0.42 + sideH * 0.5, dz + sz * 0.1],
      rot: [-sz * 0.08, 0, 0],
    });
    // Hemp lashing coils + patinated copper weather cap + gold mooring ring
    pilingsB.add(new THREE.TorusGeometry(0.115, 0.025, 3, 6), mats.ropeHemp, {
      pos: [dx, 0.46, dz],
      rot: [Math.PI / 2, 0, 0],
    });
    pilingsB.addCone(0.11, 0.11, 5, mats.copperPatina, {
      pos: [dx, pilingTopY + 0.055, dz],
    });
    pilingsB.add(new THREE.OctahedronGeometry(0.032, 0), mats.gold, {
      pos: [dx, pilingTopY + 0.125, dz],
    });
  }

  // Submerged & waterline buoyant timber-log pontoons under the raft (dips down to y=-0.28)
  for (let i = -3; i <= 3; i++) {
    const lx = i * 0.44;
    const len = Math.abs(i) === 3 ? 2.24 : 2.74;
    raftB.addCylinder(0.145, 0.145, len, 5, mats.timberLog, {
      pos: [lx, -0.06, 0],
      rot: [Math.PI / 2, 0, 0],
    });
  }
  // Cross-sleeper oak beams tying pontoons together
  for (const bz of [-1.05, 0, 1.05]) {
    raftB.addBox(3.12, 0.11, 0.14, mats.woodDark, {
      pos: [0, 0.04, bz],
      castShadow: true,
      receiveShadow: true,
    });
  }

  // Main chamfered oak plank raft deck (top sits cleanly at y=0.18)
  raftB.add(createChamferedSlabGeo(3.22, 2.86, 0.13, 0.42), mats.woodPlank, {
    pos: [0, 0.05, 0],
    castShadow: true,
    receiveShadow: true,
  });
  // Perimeter heavy oak fender curb wrapping the raft rim
  for (const sz of [-1, 1]) {
    raftB.addBox(2.44, 0.09, 0.09, mats.woodDark, {
      pos: [0, 0.21, sz * 1.39],
      castShadow: true,
      receiveShadow: true,
    });
  }
  for (const sx of [-1, 1]) {
    raftB.addBox(0.09, 0.09, 2.08, mats.woodDark, {
      pos: [sx * 1.57, 0.21, 0],
      castShadow: true,
      receiveShadow: true,
    });
  }

  // Harbor-facing (+Z) welcoming jetty landing deck + rear (-Z) curved viewing terrace
  raftB.add(createChamferedSlabGeo(1.42, 0.62, 0.12, 0.16), mats.woodPlank, {
    pos: [0, 0.05, 1.62],
    castShadow: true,
    receiveShadow: true,
  });
  // Jetty buoyancy logs underneath the landing tongue
  for (const jx of [-0.46, 0, 0.46]) {
    raftB.addCylinder(0.11, 0.11, 0.66, 6, mats.timberLog, {
      pos: [jx, -0.05, 1.6],
      rot: [Math.PI / 2, 0, 0],
      castShadow: false,
      receiveShadow: true,
    });
  }
  // Rear (-Z) viewing platform
  raftB.add(createChamferedSlabGeo(1.36, 0.42, 0.12, 0.18), mats.woodPlank, {
    pos: [0, 0.05, -1.56],
    castShadow: true,
    receiveShadow: true,
  });

  // Sea-colored glazed tile exhibition plaza mosaic laid into the deck center
  raftB.add(createChamferedSlabGeo(2.58, 2.18, 0.05, 0.34), mats.copperPatina, {
    pos: [0, 0.175, 0],
    castShadow: false,
    receiveShadow: true,
  });
  raftB.add(createChamferedSlabGeo(2.26, 1.88, 0.035, 0.28), tileAccentMat, {
    pos: [0, 0.22, 0],
    castShadow: false,
    receiveShadow: true,
  });
  // Central warm stone/cobble medallion inlay with gilded compass border
  raftB.addCylinder(0.62, 0.66, 0.035, 8, mats.cobble, {
    pos: [0, 0.255, 0],
    castShadow: false,
    receiveShadow: true,
  });
  raftB.add(new THREE.TorusGeometry(0.64, 0.022, 4, 12), mats.gold, {
    pos: [0, 0.272, 0],
    rot: [Math.PI / 2, 0, 0],
  });

  // Sea-colored decorative tile inlays along the landing apron
  for (const tx of [-0.34, 0, 0.34]) {
    raftB.addBox(0.22, 0.024, 0.22, tx === 0 ? mats.copperPatina : tileAccentMat, {
      pos: [tx, 0.18, 1.56],
      rot: [0, Math.PI / 4, 0],
      castShadow: false,
      receiveShadow: true,
    });
  }

  // Harbor landing bollards & glowing gilded entrance post lanterns (+Z jetty corners)
  for (const sx of [-1, 1]) {
    const bx = sx * 0.58;
    const bz = 1.82;
      raftB.addCylinder(0.052, 0.062, 0.58, 5, mats.woodDark, {
        pos: [bx, 0.45, bz],
      });
      raftB.addCylinder(0.048, 0.038, 0.13, 4, mats.windowGlow, {
        pos: [bx, 0.79, bz],
      });
      raftB.addCone(0.075, 0.065, 4, mats.gold, {
        pos: [bx, 0.885, bz],
      });
      // Rope mooring cleats along raft flanks
      raftB.addCylinder(0.04, 0.048, 0.26, 5, mats.woodDark, {
        pos: [sx * 1.46, 0.3, 0.86],
      });
    raftB.add(new THREE.TorusGeometry(0.055, 0.015, 3, 5), mats.ropeHemp, {
      pos: [sx * 1.46, 0.32, 0.86],
      rot: [Math.PI / 2, 0, 0],
    });
  }

  // Low timber balustrade rails along rear and corner deck edges (open on front + side moorings)
  const addDeckRail = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    raftB.addBox(0.045, 0.045, len, mats.woodDark, {
      pos: [mx, 0.52, mz],
      rot: [0, yaw, 0],
      castShadow: true,
      receiveShadow: false,
    });
    raftB.addBox(0.032, 0.032, len, mats.woodPlank, {
      pos: [mx, 0.35, mz],
      rot: [0, yaw, 0],
      castShadow: false,
      receiveShadow: false,
    });
    const posts = Math.max(2, Math.round(len / 0.56) + 1);
    for (let i = 0; i < posts; i++) {
      const t = i / (posts - 1);
      raftB.addBox(0.046, 0.36, 0.046, mats.woodDark, {
        pos: [x0 + (x1 - x0) * t, 0.36, z0 + (z1 - z0) * t],
        castShadow: true,
        receiveShadow: false,
      });
    }
  };
  addDeckRail(-1.18, -1.35, -0.58, -1.35);
  addDeckRail(0.58, -1.35, 1.18, -1.35);
  addDeckRail(-0.56, -1.72, 0.56, -1.72);
  addDeckRail(-1.18, 1.35, -0.72, 1.35);
  addDeckRail(0.72, 1.35, 1.18, 1.35);

  // Stage 1 only: charming timber work framing & starter guild banner post so Stage 1 has rich silhouette
  if (stage === 1) {
    // Low timber exhibition canopy pergola framing over the tiled central mosaic
    for (const sx of [-0.88, 0.88]) {
      for (const sz of [-0.72, 0.72]) {
        raftB.addCylinder(0.045, 0.055, 1.02, 6, mats.woodDark, {
          pos: [sx, 0.76, sz],
          castShadow: true,
          receiveShadow: false,
        });
      }
    }
    // Cross ridge beams & striped canvas shade valance
    for (const sz of [-0.72, 0.72]) {
      raftB.addBox(1.9, 0.065, 0.065, mats.woodDark, {
        pos: [0, 1.24, sz],
        castShadow: true,
        receiveShadow: false,
      });
    }
    for (const sx of [-0.88, 0.88]) {
      raftB.addBox(0.065, 0.065, 1.56, mats.woodDark, {
        pos: [sx, 1.24, 0],
        castShadow: true,
        receiveShadow: false,
      });
    }
    const awning = createDrapedAwning(1.62, 0.72, 0.14, mats[theme.awningMat], mats.woodDark, 0);
    bakeGroupIntoBuilder(raftB, awning, [0, 1.32, -0.02], [0, 0, 0]);
    const awningBack = createDrapedAwning(1.62, 0.72, 0.14, mats[theme.awningMat], mats.woodDark, 0);
    bakeGroupIntoBuilder(raftB, awningBack, [0, 1.32, 0.02], [0, Math.PI, 0]);
  }

  // Harbor mooring ropes linking raft cleats to the four corner dolphins
  for (const [dx, dz] of dolphinCoords) {
    const sx = Math.sign(dx);
    const sz = Math.sign(dz);
    raftB.add(
      createCatenaryRopeGeo([sx * 1.42, 0.34, sz * 1.28], [dx, 0.48, dz], 0.09, 0.016, 4, 3),
      mats.ropeHemp,
    );
  }
}

/**
 * Adds Stage 2: Sculpted arcaded exhibition hall with sea-colored glazed tile plinth,
 * Romanesque stone arches, half-timbered upper bays, glowing arched gallery windows,
 * draped maritime awnings, and temporary pitched pavilion roof (replaced by vaulted roof in Stage 4).
 */
function buildStage2Pavilion(
  raftB: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  theme: ChapterTheme,
  stage: number,
): void {
  const tileAccentMat = mats[theme.tileAccent];
  const deckY = 0.25;
  const hallW = 2.08;
  const hallD = 1.66;
  const wallH = 1.24;

  // Sea-colored glazed tile wainscot skirt wrapping the hall base
  raftB.add(createChamferedSlabGeo(hallW + 0.16, hallD + 0.16, 0.32, 0.18), tileAccentMat, {
    pos: [0, deckY, 0],
    castShadow: true,
    receiveShadow: true,
  });
  raftB.add(createChamferedSlabGeo(hallW + 0.22, hallD + 0.22, 0.06, 0.2), mats.copperPatina, {
    pos: [0, deckY + 0.3, 0],
    castShadow: true,
    receiveShadow: true,
  });

  // Main half-timbered exhibition hall core
  raftB.addBox(hallW, wallH - 0.22, hallD, mats.plasterFachwerk, {
    pos: [0, deckY + 0.22 + (wallH - 0.22) * 0.5, 0],
    castShadow: true,
    receiveShadow: true,
  });

  // Sculpted stone corner pilasters with gilded capitals
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      raftB.addBox(0.22, wallH + 0.02, 0.22, mats.stoneMasonry, {
        pos: [sx * (hallW * 0.5), deckY + wallH * 0.5, sz * (hallD * 0.5)],
        castShadow: true,
        receiveShadow: true,
      });
      raftB.addBox(0.27, 0.08, 0.27, mats.gold, {
        pos: [sx * (hallW * 0.5), deckY + wallH - 0.02, sz * (hallD * 0.5)],
        castShadow: false,
        receiveShadow: false,
      });
    }
  }

  // Grand arched harbor portal facing +Z
  const portal = createArchedPortal(0.56, 0.88, mats.stoneMasonry, mats.woodDark, mats.cobble, {
    roofMat: mats.copperPatina,
    trimMat: mats.gold,
  });
  bakeGroupIntoBuilder(raftB, portal, [0, deckY + 0.02, hallD * 0.5 + 0.01]);

  // Luminous arched gallery windows flanking the portal (+Z) and across the rear (-Z)
  for (const sx of [-0.66, 0.66]) {
    const wz = hallD * 0.5 + 0.015;
    raftB.addBox(0.32, 0.52, 0.03, mats.windowGlow, { pos: [sx, deckY + 0.76, wz] });
    raftB.addBox(0.4, 0.048, 0.075, mats.woodDark, { pos: [sx, deckY + 1.04, wz + 0.02] });
    raftB.addBox(0.42, 0.048, 0.085, mats.woodDark, { pos: [sx, deckY + 0.48, wz + 0.025] });
    raftB.addBox(0.085, 0.5, 0.025, mats.copperPatina, { pos: [sx - 0.21, deckY + 0.76, wz + 0.02] });
    raftB.addBox(0.085, 0.5, 0.025, mats.copperPatina, { pos: [sx + 0.21, deckY + 0.76, wz + 0.02] });
  }
  for (const sx of [-0.64, 0, 0.64]) {
    const wz = -hallD * 0.5 - 0.015;
    raftB.addBox(0.34, 0.54, 0.03, mats.windowGlow, { pos: [sx, deckY + 0.76, wz] });
    raftB.addBox(0.42, 0.048, 0.075, mats.woodDark, { pos: [sx, deckY + 1.05, wz - 0.02] });
    raftB.addBox(0.44, 0.048, 0.085, mats.woodDark, { pos: [sx, deckY + 0.47, wz - 0.025] });
  }

  // Side Romanesque stone colonnade arches + glowing gallery bays along +X and -X
  for (const sx of [-1, 1]) {
    const archGeo = createStoneArchwayGeo(1.18, 0.96, 0.16, 0.18, 0.12);
    raftB.add(archGeo, mats.stoneMasonry, {
      pos: [sx * (hallW * 0.5 + 0.06), deckY + 0.24, 0],
      rot: [0, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0],
      castShadow: true,
      receiveShadow: true,
    });
    // Recessed glowing exhibition showcase window inside each side archway
    raftB.addBox(0.03, 0.62, 0.72, mats.windowGlow, {
      pos: [sx * (hallW * 0.5 + 0.015), deckY + 0.68, 0],
      castShadow: false,
      receiveShadow: false,
    });
    // Draped striped maritime awning projecting over side display alcove
    const sideAwning = createDrapedAwning(1.24, 0.34, 0.15, mats[theme.awningMat], mats.woodDark, 0);
    bakeGroupIntoBuilder(
      raftB,
      sideAwning,
      [sx * (hallW * 0.5 + 0.05), deckY + 1.18, 0],
      [0, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0],
    );
    // Scrolled gold & copper wall lanterns flanking each side arcade
    for (const lz of [-0.56, 0.56]) {
      const lx = sx * (hallW * 0.5 + 0.14);
      raftB.addBox(0.14, 0.025, 0.025, mats.gold, { pos: [sx * (hallW * 0.5 + 0.08), deckY + 1.02, lz] });
      raftB.addCylinder(0.048, 0.036, 0.11, 4, mats.windowGlow, { pos: [lx, deckY + 0.94, lz] });
      raftB.addCone(0.068, 0.055, 4, mats.copperPatina, { pos: [lx, deckY + 1.02, lz] });
    }
  }

  // Stage 2 & 3 interim roof (Stage 4 crowns the building with the grand vaulted copper-glass roof)
  if (stage === 2) {
    const roofGeo = createHippedRoofGeo(hallW + 0.42, hallD + 0.42, 0.68, 0.58, 0.66, 0.09);
    raftB.add(roofGeo, mats.copperPatina, {
      pos: [0, deckY + wallH, 0],
      castShadow: true,
      receiveShadow: true,
    });
    // Ridge crest beam + gilded finial
    raftB.addBox(0.96, 0.07, 0.07, mats.gold, {
      pos: [0, deckY + wallH + 0.69, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }
}

/**
 * Adds Stage 3: Cantilevered ornate timber balconies wrapping all four facades,
 * carved diagonal corbel brackets, turned balustrades, overhanging upper promenade
 * gallery with glowing clerestory windows, corner bay oriels, flowerboxes, and hanging gold lanterns.
 */
function buildStage3Balconies(
  raftB: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  theme: ChapterTheme,
  stage: number,
): void {
  const balcY = 1.49;
  const balcW = 2.94;
  const balcD = 2.52;
  const upperW = 2.16;
  const upperD = 1.74;
  const upperH = 0.78;
  const tileAccentMat = mats[theme.tileAccent];

  // Cantilevered timber promenade floor slab with sea-tile accent fascia band
  raftB.add(createChamferedSlabGeo(balcW, balcD, 0.1, 0.3), mats.woodPlank, {
    pos: [0, balcY, 0],
    castShadow: true,
    receiveShadow: true,
  });
  raftB.add(createChamferedSlabGeo(balcW + 0.06, balcD + 0.06, 0.06, 0.32), mats.woodDark, {
    pos: [0, balcY - 0.04, 0],
    castShadow: true,
    receiveShadow: true,
  });

  // Carved diagonal timber knee-brackets (Knaggen) supporting the balcony overhang all around
  for (const bx of [-0.96, -0.48, 0, 0.48, 0.96]) {
    for (const sz of [-1, 1]) {
      raftB.addBox(0.065, 0.28, 0.1, mats.woodDark, {
        pos: [bx, balcY - 0.14, sz * 1.0],
        rot: [sz * 0.62, 0, 0],
        castShadow: true,
        receiveShadow: false,
      });
    }
  }
  for (const bz of [-0.72, 0, 0.72]) {
    for (const sx of [-1, 1]) {
      raftB.addBox(0.1, 0.28, 0.065, mats.woodDark, {
        pos: [sx * 1.2, balcY - 0.14, bz],
        rot: [0, 0, -sx * 0.62],
        castShadow: true,
        receiveShadow: false,
      });
    }
  }

  // Ornate carved timber balcony balustrades with turned balusters & top handrail
  const railY = balcY + 0.1;
  const railH = 0.34;
  const addBalconySpan = (x0: number, z0: number, x1: number, z1: number, includeEnds = true): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    // Top molded handrail & lower gilded rail
    raftB.addBox(0.065, 0.05, len + 0.04, mats.woodDark, {
      pos: [mx, railY + railH, mz],
      rot: [0, yaw, 0],
    });
    raftB.addBox(0.045, 0.04, len, mats.gold, {
      pos: [mx, railY + railH * 0.52, mz],
      rot: [0, yaw, 0],
    });
    const balusters = Math.max(2, Math.round(len / 0.42));
    const iStart = includeEnds ? 0 : 1;
    const iEnd = includeEnds ? balusters : balusters - 1;
    for (let i = iStart; i <= iEnd; i++) {
      const t = i / balusters;
      const isCorner = i === 0 || i === balusters;
      const bw = isCorner ? 0.064 : 0.036;
      raftB.addBox(bw, railH + (isCorner ? 0.08 : 0), bw, mats.woodDark, {
        pos: [x0 + (x1 - x0) * t, railY + railH * 0.5, z0 + (z1 - z0) * t],
      });
      if (isCorner) {
        raftB.add(new THREE.OctahedronGeometry(0.042, 0), mats.gold, {
          pos: [x0 + (x1 - x0) * t, railY + railH + 0.075, z0 + (z1 - z0) * t],
        });
      }
    }
  };
  const hx = balcW * 0.5 - 0.07;
  const hz = balcD * 0.5 - 0.07;
  const ch = 0.28;
  addBalconySpan(-hx + ch, hz, hx - ch, hz, true);
  addBalconySpan(-hx + ch, -hz, hx - ch, -hz, true);
  addBalconySpan(hx, -hz + ch, hx, hz - ch, true);
  addBalconySpan(-hx, -hz + ch, -hx, hz - ch, true);
  // Chamfer corner balustrade links (reuse corner posts from main spans)
  addBalconySpan(-hx, hz - ch, -hx + ch, hz, false);
  addBalconySpan(hx - ch, hz, hx, hz - ch, false);
  addBalconySpan(hx, -hz + ch, hx - ch, -hz, false);
  addBalconySpan(-hx + ch, -hz, -hx, -hz + ch, false);

  // Corner timber balcony posts rising to upper eave + hanging gilded lanterns
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (hx - 0.14);
      const pz = sz * (hz - 0.14);
      raftB.addCylinder(0.042, 0.048, upperH + 0.08, 5, mats.woodDark, {
        pos: [px, balcY + 0.1 + upperH * 0.5, pz],
      });
      // Decorative gilded corner cap & glowing hanging harbor lantern
      raftB.addCone(0.085, 0.11, 4, mats.copperPatina, {
        pos: [px, balcY + 0.16 + upperH, pz],
      });
      raftB.addCylinder(0.045, 0.036, 0.12, 4, mats.windowGlow, {
        pos: [px + sx * 0.11, balcY + 0.04 + upperH - 0.12, pz + sz * 0.11],
      });
      raftB.addCone(0.068, 0.055, 4, mats.gold, {
        pos: [px + sx * 0.11, balcY + 0.04 + upperH - 0.035, pz + sz * 0.11],
      });
    }
  }

  // Lush balcony planter boxes with greenery & blossoms on front & back rails
  for (const sz of [-1, 1]) {
    for (const fx of [-0.62, 0.62]) {
      raftB.addBox(0.36, 0.08, 0.12, mats.woodDark, {
        pos: [fx, railY + railH + 0.02, sz * (hz + 0.04)],
        castShadow: false,
        receiveShadow: false,
      });
      raftB.addBox(0.32, 0.08, 0.1, mats.foliageOak, {
        pos: [fx, railY + railH + 0.08, sz * (hz + 0.04)],
        castShadow: false,
        receiveShadow: false,
      });
      for (const ox of [-0.1, 0, 0.1]) {
        raftB.add(new THREE.OctahedronGeometry(0.034, 0), mats[theme.bannerPrimary], {
          pos: [fx + ox, railY + railH + 0.13, sz * (hz + 0.05)],
        });
      }
    }
  }

  // Upper gallery clerestory walls with glowing arched panorama windows
  const upBaseY = balcY + 0.1;
  raftB.addBox(upperW, upperH, upperD, mats.plasterPlain, {
    pos: [0, upBaseY + upperH * 0.5, 0],
    castShadow: true,
    receiveShadow: true,
  });
  // Timber cornice frieze around upper gallery
  raftB.addBox(upperW + 0.14, 0.08, upperD + 0.14, mats.woodDark, {
    pos: [0, upBaseY + upperH, 0],
    castShadow: true,
    receiveShadow: true,
  });
  // Glowing clerestory windows on all four sides (lean recessed glass + sill + lintel + shutters)
  for (const sz of [-1, 1]) {
    for (const wx of [-0.62, 0, 0.62]) {
      const wz = sz * (upperD * 0.5 + 0.015);
      raftB.addBox(0.32, 0.42, 0.03, mats.windowGlow, { pos: [wx, upBaseY + upperH * 0.52, wz] });
      raftB.addBox(0.4, 0.045, 0.07, mats.woodDark, { pos: [wx, upBaseY + upperH * 0.52 + 0.23, wz + sz * 0.02] });
      raftB.addBox(0.42, 0.045, 0.08, mats.woodDark, { pos: [wx, upBaseY + upperH * 0.52 - 0.23, wz + sz * 0.025] });
      raftB.addBox(0.08, 0.42, 0.025, tileAccentMat, { pos: [wx - 0.21, upBaseY + upperH * 0.52, wz + sz * 0.02] });
      raftB.addBox(0.08, 0.42, 0.025, tileAccentMat, { pos: [wx + 0.21, upBaseY + upperH * 0.52, wz + sz * 0.02] });
    }
  }
  for (const sx of [-1, 1]) {
    for (const wz of [-0.4, 0.4]) {
      const wx = sx * (upperW * 0.5 + 0.015);
      raftB.addBox(0.03, 0.42, 0.34, mats.windowGlow, { pos: [wx, upBaseY + upperH * 0.52, wz] });
      raftB.addBox(0.07, 0.045, 0.42, mats.woodDark, { pos: [wx + sx * 0.02, upBaseY + upperH * 0.52 + 0.23, wz] });
      raftB.addBox(0.08, 0.045, 0.44, mats.woodDark, { pos: [wx + sx * 0.025, upBaseY + upperH * 0.52 - 0.23, wz] });
    }
  }

  // Stage 3 interim roof (Stage 4 replaces with the grand vaulted copper-and-glass conservatory roof)
  if (stage === 3) {
    const roofGeo = createHippedRoofGeo(upperW + 0.52, upperD + 0.52, 0.58, 0.62, 0.62, 0.09);
    raftB.add(roofGeo, mats.copperPatina, {
      pos: [0, upBaseY + upperH, 0],
      castShadow: true,
      receiveShadow: true,
    });
    raftB.addBox(1.06, 0.075, 0.075, mats.gold, {
      pos: [0, upBaseY + upperH + 0.59, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }
}

/**
 * Adds Stage 4: The signature gracefully vaulted patinated copper & glowing glass roof,
 * sculpted arched copper ribs, recessed luminous glass skylight bays (`mats.windowGlow`),
 * sea-colored tiled bell-cast eave skirts, cross-transept glazed gable dormers, and gold ridge cresting.
 */
function buildStage4VaultedRoof(
  raftB: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  theme: ChapterTheme,
  stage: number,
): void {
  const roofBaseY = 2.37;
  const vaultLen = 2.48; // along X (-1.24..+1.24)
  const halfSpan = 1.02; // along Z
  const vaultH = 1.24;
  const eaveFlare = 0.22;
  const tileAccentMat = mats[theme.tileAccent];

  // Lower flared sea-colored tile eave skirt (t in [0..0.2] and [0.8..1.0])
  raftB.add(
    createVaultStripGeo(-vaultLen * 0.5, vaultLen * 0.5, halfSpan, vaultH, eaveFlare, 0.075, 0, 0.2, 3),
    tileAccentMat,
    { pos: [0, roofBaseY, 0] },
  );
  raftB.add(
    createVaultStripGeo(-vaultLen * 0.5, vaultLen * 0.5, halfSpan, vaultH, eaveFlare, 0.075, 0.8, 1.0, 3),
    tileAccentMat,
    { pos: [0, roofBaseY, 0] },
  );

  // Recessed glowing glass skylight vault bays between sculpted copper ribs!
  // 4 luminous bays along X so the entire curved conservatory roof glows warmly at night
  const bayEdges = [-1.14, -0.57, 0.0, 0.57, 1.14];
  for (let i = 0; i < bayEdges.length - 1; i++) {
    const bx0 = bayEdges[i]! + 0.055;
    const bx1 = bayEdges[i + 1]! - 0.055;
    // Slightly inset glass shell (t in [0.19..0.81], outer skin only since edges nest inside copper ribs)
    raftB.add(
      createVaultStripGeo(bx0, bx1, halfSpan - 0.03, vaultH - 0.025, eaveFlare * 0.75, 0.045, 0.19, 0.81, 4, true),
      mats.windowGlow,
      { pos: [0, roofBaseY, 0] },
    );
  }

  // Sculpted proud patinated copper arch ribs framing every glass bay
  for (const rx of bayEdges) {
    raftB.add(
      createVaultStripGeo(rx - 0.068, rx + 0.068, halfSpan + 0.025, vaultH + 0.035, eaveFlare, 0.082, 0.0, 1.0, 5),
      mats.copperPatina,
      { pos: [0, roofBaseY, 0] },
    );
  }

  // Horizontal copper purlin bands & gilded mid-vault molding stripes
  for (const t of [0.22, 0.37, 0.63, 0.78]) {
    const pt = evalVaultProfile(t, halfSpan + 0.035, vaultH + 0.04, eaveFlare);
    raftB.addBox(vaultLen + 0.08, 0.045, 0.045, t === 0.37 || t === 0.63 ? mats.gold : mats.copperPatina, {
      pos: [0, roofBaseY + pt.y, pt.z],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Sculpted copper ridge spine & ornamental gilded cresting finials along the vault apex
  raftB.addCylinder(0.058, 0.068, vaultLen + 0.24, 7, mats.copperPatina, {
    pos: [0, roofBaseY + vaultH + 0.055, 0],
    rot: [0, 0, Math.PI / 2],
    castShadow: true,
    receiveShadow: false,
  });
  for (const cx of [-1.18, -0.57, 0.57, 1.18]) {
    raftB.addCone(0.038, 0.16, 5, mats.gold, {
      pos: [cx, roofBaseY + vaultH + 0.16, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Gable ends (+X and -X): solid timber-framed infill + luminous arched rose/fanlight windows
  for (const sx of [-1, 1]) {
    const gx = sx * (vaultLen * 0.5 - 0.08);
    raftB.add(createVaultGableWallGeo(halfSpan - 0.04, vaultH - 0.04, 0.1, 6), mats.plasterFachwerk, {
      pos: [gx, roofBaseY, 0],
    });
    // Glowing arched rose/fanlight glazing on each vaulted gable
    raftB.addCylinder(0.38, 0.38, 0.04, 8, mats.windowGlow, {
      pos: [gx + sx * 0.05, roofBaseY + 0.54, 0],
      rot: [0, 0, Math.PI / 2],
    });
    raftB.add(new THREE.TorusGeometry(0.39, 0.032, 4, 8), mats.gold, {
      pos: [gx + sx * 0.068, roofBaseY + 0.54, 0],
      rot: [0, Math.PI / 2, 0],
    });
    // Cross mullions inside the gable rose window
    raftB.addBox(0.025, 0.76, 0.032, mats.woodDark, {
      pos: [gx + sx * 0.072, roofBaseY + 0.54, 0],
      castShadow: false,
      receiveShadow: false,
    });
    raftB.addBox(0.025, 0.032, 0.76, mats.woodDark, {
      pos: [gx + sx * 0.072, roofBaseY + 0.54, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Cross-transept arched harbor gable projecting toward +Z and -Z (distinctive cruciform silhouette!)
  const crossHalf = 0.56;
  const crossH = 0.92;
  const crossLen = 2.18;
  // Cross vault copper arch ribs on +Z and -Z ends
  for (const sz of [-1, 1]) {
    const cz = sz * (crossLen * 0.5 - 0.05);
    raftB.add(
      createVaultStripGeo(-0.1, 0.1, crossHalf + 0.03, crossH + 0.04, 0.14, 0.07, 0, 1, 6),
      mats.copperPatina,
      {
        pos: [0, roofBaseY + 0.1, cz],
        rot: [0, Math.PI / 2, 0],
      },
    );
    // Luminous vaulted glass cross-gable bay
    raftB.add(
      createVaultStripGeo(-0.42, 0.42, crossHalf - 0.01, crossH, 0.08, 0.045, 0.15, 0.85, 4, true),
      mats.windowGlow,
      {
        pos: [0, roofBaseY + 0.1, sz * 0.58],
        rot: [0, Math.PI / 2, 0],
      },
    );
    // Glowing glazed gable lunette facing the harbor (+Z) and open sea (-Z)
    raftB.add(createVaultGableWallGeo(crossHalf - 0.04, crossH - 0.04, 0.06, 6), mats.windowGlow, {
      pos: [0, roofBaseY + 0.1, cz - sz * 0.02],
      rot: [0, Math.PI / 2, 0],
    });
    // Gilded gable crown finial
    raftB.addCone(0.045, 0.22, 5, mats.gold, {
      pos: [0, roofBaseY + 0.1 + crossH + 0.14, cz],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Stage 4 crest spire (Stage 5 replaces apex with the grand octagonal lantern cupola + weather vane)
  if (stage === 4) {
    raftB.add(createOnionSpireGeo(0.24, 0.52, 8), mats.copperPatina, {
      pos: [0, roofBaseY + vaultH + 0.02, 0],
      castShadow: true,
      receiveShadow: false,
    });
    raftB.add(new THREE.OctahedronGeometry(0.055, 0), mats.gold, {
      pos: [0, roofBaseY + vaultH + 0.56, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }
}

/**
 * Adds Stage 5: The celebratory crowning octagonal glass-and-copper lantern cupola,
 * grand harbor entrance triumphal archway, festive catenary bunting garlands & suspended
 * golden festival lanterns strung across the entire exhibition!
 */
function buildStage5CelebratoryCrown(
  raftB: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  theme: ChapterTheme,
): void {
  const crownBaseY = 3.56;

  // Sculpted octagonal copper & gold drum plinth sitting atop the vaulted roof crossing
  raftB.addCylinder(0.46, 0.52, 0.18, 8, mats.copperPatina, {
    pos: [0, crownBaseY + 0.09, 0],
    castShadow: true,
    receiveShadow: true,
  });
  raftB.addCylinder(0.49, 0.49, 0.05, 8, mats.gold, {
    pos: [0, crownBaseY + 0.19, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Tall glowing octagonal glass lantern cupola (`mats.windowGlow`) framed by 8 slender gilded columns
  const drumY = crownBaseY + 0.21;
  const drumH = 0.52;
  raftB.addCylinder(0.36, 0.38, drumH, 8, mats.windowGlow, {
    pos: [0, drumY + drumH * 0.5, 0],
    castShadow: false,
    receiveShadow: false,
  });
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    raftB.addBox(0.044, drumH + 0.06, 0.044, mats.gold, {
      pos: [Math.cos(ang) * 0.41, drumY + drumH * 0.5, Math.sin(ang) * 0.41],
    });
  }
  // Upper gilded cornice ring
  raftB.addCylinder(0.45, 0.42, 0.075, 8, mats.gold, {
    pos: [0, drumY + drumH + 0.035, 0],
    castShadow: true,
    receiveShadow: false,
  });

  // Sweeping patinated copper ogee bell cupola dome crowning the lantern
  const domeBaseY = drumY + drumH + 0.065;
  raftB.add(createOnionSpireGeo(0.42, 0.56, 8), mats.copperPatina, {
    pos: [0, domeBaseY, 0],
  });
  // Gilded ribs accenting the cupola dome
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI;
    raftB.add(new THREE.TorusGeometry(0.24, 0.018, 3, 6, Math.PI), mats.gold, {
      pos: [0, domeBaseY + 0.14, 0],
      rot: [0, ang, 0],
    });
  }

  // Grand gilded harbor landing archway welcoming visitors on the +Z jetty
  raftB.add(createStoneArchwayGeo(1.16, 1.12, 0.16, 0.14, 0.12), mats.woodDark, {
    pos: [0, 0.17, 1.72],
  });
  raftB.add(new THREE.TorusGeometry(0.44, 0.032, 3, 8, Math.PI), mats.gold, {
    pos: [0, 0.72, 1.72],
  });
  // Glowing crown lantern suspended beneath the harbor welcome arch
  raftB.addCylinder(0.055, 0.044, 0.13, 6, mats.windowGlow, {
    pos: [0, 1.0, 1.72],
    castShadow: false,
    receiveShadow: false,
  });
  raftB.addCone(0.08, 0.06, 6, mats.gold, {
    pos: [0, 1.09, 1.72],
    castShadow: false,
    receiveShadow: false,
  });

  // Festive catenary bunting garlands radiating from the cupola cornice to balcony corner pinnacles
  const buntingPalette: THREE.Material[] = [
    mats[theme.bannerPrimary],
    mats[theme.bannerSecondary],
    mats.pennantCream,
    mats.pennantOchre,
  ];
  const cornerBalcTop: ReadonlyArray<readonly [number, number, number]> = [
    [-1.26, 2.42, -1.05],
    [1.26, 2.42, -1.05],
    [-1.26, 2.42, 1.05],
    [1.26, 2.42, 1.05],
  ];
  for (const pt of cornerBalcTop) {
    const sx = Math.sign(pt[0]);
    const sz = Math.sign(pt[2]);
    addBuntingGarland(
      raftB,
      [sx * 0.36, drumY + drumH, sz * 0.36],
      pt,
      0.24,
      mats.ropeHemp,
      buntingPalette,
      4,
    );
    // Glowing hanging festival globe lantern mid-garland
    const mx = (sx * 0.36 + pt[0]) * 0.5;
    const my = (drumY + drumH + pt[1]) * 0.5 - 0.25;
    const mz = (sz * 0.36 + pt[2]) * 0.5;
    raftB.add(new THREE.OctahedronGeometry(0.058, 0), mats.windowGlow, {
      pos: [mx, my, mz],
    });
  }

  // Sweeping lower bunting lines linking balcony corners to harbor welcome arch & rear terrace
  addBuntingGarland(raftB, [-1.26, 2.32, 1.05], [-0.56, 1.24, 1.72], 0.14, mats.ropeHemp, buntingPalette, 3);
  addBuntingGarland(raftB, [1.26, 2.32, 1.05], [0.56, 1.24, 1.72], 0.14, mats.ropeHemp, buntingPalette, 3);
  addBuntingGarland(raftB, [-1.26, 2.32, -1.05], [1.26, 2.32, -1.05], 0.18, mats.ropeHemp, buntingPalette, 4);
}

/**
 * Adds distinct sculpted chapter-themed architecture, craft displays, and a signature
 * kinetic centerpiece (`featureRoot`) for all 10 Hafenkrone chapters.
 */
function buildChapterThemeDetails(
  raftB: StaticMeshBuilder,
  raftRoot: THREE.Group,
  mats: PaintedMaterialBank,
  theme: ChapterTheme,
  stage: number,
): { featureRoot: THREE.Group; animateFeature: (t: number) => void } {
  const featureRoot = new THREE.Group();
  featureRoot.name = `exhibition-feature-${theme.id}`;
  featureRoot.userData.animated = true;
  raftRoot.add(featureRoot);

  // Focal exhibit showcase sits on the central mosaic in Stage 1, and steps proudly onto
  // the front (+Z) harbor terrace or rear promenade in Stages 2..5 so it's never hidden indoors!
  const exhibitX = stage === 1 ? 0 : 0.72;
  const exhibitZ = stage === 1 ? 0.05 : 1.16;
  const exhibitY = stage === 1 ? 0.27 : 0.22;

  // Secondary counter-balanced craft vignette on the opposite (-X) side of the deck
  const sideX = stage === 1 ? -0.95 : -0.82;
  const sideZ = stage === 1 ? 0.45 : 1.14;
  const sideY = 0.21;

  let animateFeature: (t: number) => void = () => {};

  switch (theme.id) {
    case "carpenters": {
      // Sculpted miniature ship-rib frame on oak trestle stocks + lumber stack
      raftB.addBox(0.56, 0.06, 0.26, mats.woodDark, { pos: [exhibitX, exhibitY + 0.06, exhibitZ] });
      for (let i = -2; i <= 2; i++) {
        raftB.add(new THREE.TorusGeometry(0.14, 0.022, 3, 6, Math.PI), mats.woodPlank, {
          pos: [exhibitX + i * 0.1, exhibitY + 0.22, exhibitZ],
          rot: [0, Math.PI / 2, Math.PI],
        });
      }
      // Stacked sawn timber logs on side deck
      for (let r = 0; r < 3; r++) {
        raftB.addCylinder(0.055, 0.055, 0.52, 6, mats.timberLog, {
          pos: [sideX, sideY + 0.06 + r * 0.085, sideZ + (r % 2) * 0.06],
          rot: [0, 0.35, Math.PI / 2],
        });
      }
      // Stage 3+: carved dragon-prow roof finials along upper gables
      if (stage >= 3) {
        for (const sx of [-1, 1]) {
          raftB.addBox(0.24, 0.08, 0.06, mats.woodDark, {
            pos: [sx * 1.48, 2.38, 0],
            rot: [0, 0, sx * 0.45],
          });
        }
      }
      // Animated timber shipwright hoist davit arm gently swinging a slung oak beam
      featureRoot.position.set(exhibitX, exhibitY + 0.56, exhibitZ - 0.12);
      const fb = new ExhibitionBatch(mats);
      fb.addCylinder(0.028, 0.036, 0.58, 6, mats.woodDark, { pos: [0, -0.25, 0] });
      fb.addBox(0.42, 0.045, 0.045, mats.woodDark, { pos: [0.18, 0.04, 0], rot: [0, 0, 0.2] });
      fb.addCylinder(0.01, 0.01, 0.28, 4, mats.ropeHemp, { pos: [0.34, -0.08, 0] });
      fb.addBox(0.16, 0.07, 0.07, mats.timberLog, { pos: [0.34, -0.24, 0] });
      fb.buildInto(featureRoot, "carpenters-crane");
      animateFeature = (t) => {
        featureRoot.rotation.y = Math.sin(t * 0.85) * 0.38;
      };
      break;
    }

    case "textile": {
      // Sculpted wooden loom & vibrant stacked wool bales + dyed cloth bolts
      raftB.addBox(0.46, 0.05, 0.24, mats.woodDark, { pos: [exhibitX, exhibitY + 0.03, exhibitZ] });
      for (const lx of [-0.2, 0.2]) {
        raftB.addBox(0.045, 0.58, 0.045, mats.woodDark, { pos: [exhibitX + lx, exhibitY + 0.32, exhibitZ] });
      }
      raftB.addBox(0.46, 0.045, 0.05, mats.woodDark, { pos: [exhibitX, exhibitY + 0.6, exhibitZ] });
      raftB.addBox(0.34, 0.42, 0.03, mats.stripeBlue, { pos: [exhibitX, exhibitY + 0.34, exhibitZ] });
      // Fluffy white wool bales & colorful rolled fabric bolts on opposite deck
      for (let i = 0; i < 3; i++) {
        raftB.add(new THREE.DodecahedronGeometry(0.11, 0), mats.woolWhite, {
          pos: [sideX + (i - 1) * 0.14, sideY + 0.11 + (i === 1 ? 0.1 : 0), sideZ],
        });
      }
      if (stage >= 3) {
        // Billowing decorative fabric canopies along upper balcony sides
        for (const sx of [-1, 1]) {
          const can = createDrapedAwning(0.92, 0.28, 0.14, mats.stripeBlue, mats.gold, 0);
          bakeGroupIntoBuilder(raftB, can, [sx * 1.44, 2.28, 0], [0, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0]);
        }
      }
      // Animated hanging dyed silk bolts swaying smoothly from a guild drying crossbar
      featureRoot.position.set(exhibitX, exhibitY + 0.64, exhibitZ + 0.14);
      const fb = new ExhibitionBatch(mats);
      fb.addBox(0.11, 0.36, 0.018, mats.pennantRed, { pos: [-0.14, -0.18, 0] });
      fb.addBox(0.11, 0.34, 0.018, mats.pennantBlue, { pos: [0, -0.17, 0] });
      fb.addBox(0.11, 0.36, 0.018, mats.pennantOchre, { pos: [0.14, -0.18, 0] });
      fb.buildInto(featureRoot, "textile-bolts");
      animateFeature = (t) => {
        featureRoot.rotation.x = Math.sin(t * 2.1) * 0.16;
        featureRoot.rotation.z = Math.cos(t * 1.4) * 0.06;
      };
      break;
    }

    case "bakers": {
      // Domed masonry exhibition oven with warm glowing hearth & golden wheat sheaves
      raftB.addCylinder(0.24, 0.28, 0.36, 6, mats.stoneMasonry, { pos: [exhibitX, exhibitY + 0.18, exhibitZ] });
      raftB.add(new THREE.SphereGeometry(0.24, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.roofTerracotta, {
        pos: [exhibitX, exhibitY + 0.35, exhibitZ],
      });
      // Glowing oven mouth (`mats.windowGlow`)
      raftB.addBox(0.16, 0.14, 0.05, mats.windowGlow, { pos: [exhibitX, exhibitY + 0.24, exhibitZ + 0.25] });
      raftB.addCylinder(0.055, 0.068, 0.42, 5, mats.stoneMasonry, {
        pos: [exhibitX, exhibitY + 0.66, exhibitZ - 0.06],
      });
      // Golden wheat sheaves & flour barrel on side deck
      raftB.add(createWheatSheafGeo(0.12, 0.38), mats.pennantOchre, { pos: [sideX - 0.08, sideY, sideZ] });
      raftB.add(createWheatSheafGeo(0.11, 0.35), mats.pennantOchre, { pos: [sideX + 0.12, sideY, sideZ + 0.08] });
      raftB.add(createBarrelGeo(0.09, 0.115, 0.24, 6), mats.woodPlank, { pos: [sideX + 0.04, sideY, sideZ - 0.14] });

      // Animated miniature gilded windmill display sails turning proudly!
      const millY = stage >= 4 ? 3.22 : exhibitY + 0.72;
      const millX = stage >= 4 ? 0 : exhibitX;
      const millZ = stage >= 4 ? 1.18 : exhibitZ + 0.16;
      featureRoot.position.set(millX, millY, millZ);
      const fb = new ExhibitionBatch(mats);
      fb.add(new THREE.SphereGeometry(0.048, 6, 5), mats.gold);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        fb.addBox(0.032, 0.34, 0.018, mats.woodDark, {
          pos: [Math.cos(ang) * 0.17, Math.sin(ang) * 0.17, 0],
          rot: [0, 0, ang - Math.PI / 2],
        });
        fb.addBox(0.095, 0.26, 0.012, mats.sailCloth, {
          pos: [Math.cos(ang) * 0.19 - Math.sin(ang) * 0.04, Math.sin(ang) * 0.19 + Math.cos(ang) * 0.04, 0.01],
          rot: [0, 0, ang - Math.PI / 2],
        });
      }
      fb.buildInto(featureRoot, "bakers-millwheel");
      animateFeature = (t) => {
        featureRoot.rotation.z = -t * 1.15;
      };
      break;
    }

    case "smiths": {
      // Forged iron harbor anchor monument, oak anvil block & glowing forge braziers
      raftB.addCylinder(0.13, 0.15, 0.24, 7, mats.timberLog, { pos: [sideX, sideY + 0.12, sideZ] });
      raftB.addBox(0.24, 0.1, 0.12, mats.stoneDark, { pos: [sideX, sideY + 0.29, sideZ] });
      // Glowing forge brazier urns on jetty corners
      for (const sx of [-1, 1]) {
        raftB.addCylinder(0.11, 0.075, 0.22, 6, mats.stoneDark, { pos: [sx * 0.42, 0.28, 1.48] });
        raftB.add(new THREE.OctahedronGeometry(0.075, 0), mats.windowGlow, { pos: [sx * 0.42, 0.42, 1.48] });
      }
      // Sculpted belfry timber arch holding a swinging cast-gold harbor bell
      raftB.addBox(0.055, 0.66, 0.055, mats.stoneDark, { pos: [exhibitX - 0.2, exhibitY + 0.33, exhibitZ] });
      raftB.addBox(0.055, 0.66, 0.055, mats.stoneDark, { pos: [exhibitX + 0.2, exhibitY + 0.33, exhibitZ] });
      raftB.addBox(0.48, 0.06, 0.08, mats.stoneDark, { pos: [exhibitX, exhibitY + 0.66, exhibitZ] });
      featureRoot.position.set(exhibitX, exhibitY + 0.63, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.addCone(0.12, 0.22, 8, mats.gold, { pos: [0, -0.14, 0] });
      fb.addCylinder(0.13, 0.14, 0.05, 8, mats.gold, { pos: [0, -0.25, 0] });
      fb.add(new THREE.SphereGeometry(0.032, 6, 5), mats.stoneDark, { pos: [0, -0.27, 0] });
      fb.buildInto(featureRoot, "smiths-bell");
      animateFeature = (t) => {
        featureRoot.rotation.z = Math.sin(t * 2.3) * 0.24;
      };
      break;
    }

    case "cider": {
      // Sculpted wooden cider press frame, staved cider casks, & lush fruiting apple trellises
      raftB.addCylinder(0.22, 0.24, 0.22, 8, mats.woodPlank, { pos: [exhibitX, exhibitY + 0.11, exhibitZ] });
      for (const sx of [-0.22, 0.22]) {
        raftB.addBox(0.055, 0.56, 0.055, mats.woodDark, { pos: [exhibitX + sx, exhibitY + 0.28, exhibitZ] });
      }
      raftB.addBox(0.52, 0.065, 0.08, mats.woodDark, { pos: [exhibitX, exhibitY + 0.56, exhibitZ] });
      // Stacked oak cider barrels + climbing orchard vines with red apples
      raftB.add(createBarrelGeo(0.1, 0.13, 0.26, 6), mats.timberLog, { pos: [sideX - 0.1, sideY, sideZ] });
      raftB.add(createBarrelGeo(0.1, 0.13, 0.26, 6), mats.timberLog, { pos: [sideX + 0.14, sideY, sideZ + 0.05] });
      // Sculpted climbing orchard vine with foliage puffs & red cider apples
      const vineX = stage >= 2 ? -1.04 : sideX;
      const vineZ = stage >= 2 ? 0.86 : sideZ - 0.18;
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        raftB.add(new THREE.OctahedronGeometry(0.095 - t * 0.015, 0), i % 2 === 0 ? mats.foliageOak : mats.foliageOakSun, {
          pos: [vineX + Math.sin(t * 4.5) * 0.12, 0.34 + t * (stage >= 3 ? 0.95 : 0.65), vineZ],
        });
      }
      for (let i = 0; i < 3; i++) {
        raftB.add(new THREE.OctahedronGeometry(0.032, 0), mats.pennantRed, {
          pos: [vineX + (i - 1) * 0.08, 0.55 + i * 0.22, vineZ + 0.06],
        });
      }
      if (stage >= 3) {
        // Potted miniature apple trees on front balcony corners
        for (const sx of [-1, 1]) {
          raftB.addCylinder(0.05, 0.06, 0.26, 5, mats.bark, { pos: [sx * 1.18, 1.72, 1.02] });
          raftB.add(new THREE.DodecahedronGeometry(0.17, 0), mats.foliageOakSun, { pos: [sx * 1.18, 1.94, 1.02] });
          raftB.add(new THREE.OctahedronGeometry(0.036, 0), mats.pennantRed, { pos: [sx * 1.1, 1.92, 1.15] });
        }
      }
      // Animated turning cider press screw & crossbar lever
      featureRoot.position.set(exhibitX, exhibitY + 0.62, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.addCylinder(0.032, 0.032, 0.44, 6, mats.gold, { pos: [0, -0.14, 0] });
      fb.addCylinder(0.018, 0.018, 0.48, 6, mats.woodDark, { rot: [0, 0, Math.PI / 2] });
      fb.buildInto(featureRoot, "cider-press-screw");
      animateFeature = (t) => {
        featureRoot.rotation.y = t * 0.95;
        featureRoot.position.y = exhibitY + 0.6 + Math.sin(t * 0.95) * 0.04;
      };
      break;
    }

    case "roads": {
      // Miniature sculpted stone bridge diorama, dressed ashlar blocks & surveyor's milestone obelisk
      raftB.add(createStoneArchwayGeo(0.56, 0.36, 0.24, 0.1, 0.06), mats.stoneMasonry, {
        pos: [exhibitX, exhibitY + 0.02, exhibitZ],
      });
      raftB.addBox(0.62, 0.045, 0.28, mats.cobble, { pos: [exhibitX, exhibitY + 0.4, exhibitZ] });
      // Carved stone milestone obelisk & dressed stone blocks on opposite deck
      raftB.addCylinder(0.05, 0.11, 0.54, 4, mats.stoneMasonry, {
        pos: [sideX, sideY + 0.27, sideZ],
        rot: [0, Math.PI / 4, 0],
      });
      raftB.add(new THREE.OctahedronGeometry(0.055, 0), mats.gold, { pos: [sideX, sideY + 0.58, sideZ] });
      if (stage >= 2) {
        // Extra stone arch colonnade accent along front jetty approach
        for (const sx of [-1, 1]) {
          raftB.addBox(0.14, 0.48, 0.14, mats.stoneMasonry, { pos: [sx * 0.58, 0.42, 1.38] });
          raftB.add(new THREE.SphereGeometry(0.065, 6, 5), mats.gold, { pos: [sx * 0.58, 0.7, 1.38] });
        }
      }
      // Animated brass surveyor's sighting wheel / compass dial rotating gently above bridge model
      featureRoot.position.set(exhibitX, exhibitY + 0.62, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.addCylinder(0.018, 0.024, 0.2, 6, mats.gold, { pos: [0, -0.1, 0] });
      fb.add(new THREE.TorusGeometry(0.13, 0.018, 5, 12), mats.gold);
      fb.addBox(0.28, 0.022, 0.022, mats.copperPatina);
      fb.buildInto(featureRoot, "roads-sightwheel");
      animateFeature = (t) => {
        featureRoot.rotation.y = Math.sin(t * 0.9) * 0.65;
      };
      break;
    }

    case "learning": {
      // Classical scholar's lectern plinth, stacked folio chests & rotating gilded armillary sphere!
      raftB.addCylinder(0.18, 0.22, 0.34, 8, mats.stoneMasonry, { pos: [exhibitX, exhibitY + 0.17, exhibitZ] });
      raftB.addBox(0.28, 0.18, 0.22, mats.woodDark, { pos: [sideX, sideY + 0.09, sideZ] });
      raftB.addBox(0.22, 0.05, 0.16, mats.pennantCream, {
        pos: [sideX, sideY + 0.21, sideZ],
        rot: [0.22, 0.15, 0],
      });
      if (stage >= 3) {
        // Twin copper scholar cupolas flanking the upper balcony corners
        for (const sx of [-1, 1]) {
          raftB.add(createOnionSpireGeo(0.18, 0.44, 6), mats.copperPatina, {
            pos: [sx * 1.18, 2.38, 0.98],
          });
          raftB.add(new THREE.OctahedronGeometry(0.036, 0), mats.gold, { pos: [sx * 1.18, 2.84, 0.98] });
        }
      }
      // Animated spinning gilded brass armillary sphere on pedestal
      featureRoot.position.set(exhibitX, exhibitY + 0.56, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.add(new THREE.TorusGeometry(0.19, 0.018, 4, 10), mats.gold);
      fb.add(new THREE.TorusGeometry(0.17, 0.016, 4, 10), mats.gold, { rot: [Math.PI / 2, 0.35, 0] });
      fb.add(new THREE.TorusGeometry(0.15, 0.015, 4, 10), mats.copperPatina, { rot: [0.4, Math.PI / 2, 0] });
      fb.add(new THREE.OctahedronGeometry(0.055, 0), mats.windowGlow);
      fb.buildInto(featureRoot, "learning-armillary");
      animateFeature = (t) => {
        featureRoot.rotation.y = t * 0.85;
        featureRoot.rotation.x = Math.sin(t * 0.6) * 0.22;
      };
      break;
    }

    case "festivals": {
      // Festival bandstand drum, extra lantern posts & spinning ribboned harbor maypole crown!
      raftB.addCylinder(0.16, 0.16, 0.22, 8, mats.stripeRed, { pos: [sideX, sideY + 0.11, sideZ] });
      raftB.addCylinder(0.17, 0.17, 0.03, 8, mats.pennantCream, { pos: [sideX, sideY + 0.22, sideZ] });
      // Maypole mast resting on octagonal base
      raftB.addCylinder(0.18, 0.22, 0.12, 8, mats.woodDark, { pos: [exhibitX, exhibitY + 0.06, exhibitZ] });
      raftB.addCylinder(0.032, 0.04, 0.86, 6, mats.lighthouseBand, {
        pos: [exhibitX, exhibitY + 0.48, exhibitZ],
      });
      if (stage >= 2) {
        // Extra warm string of glowing festival lanterns across the front facade
        for (const lx of [-0.55, 0, 0.55]) {
          raftB.add(new THREE.OctahedronGeometry(0.055, 1), mats.windowGlow, {
            pos: [lx, 1.4, 1.06],
          });
        }
      }
      // Animated spinning gilded floral wreath & multicolored festival streamers
      featureRoot.position.set(exhibitX, exhibitY + 0.86, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.add(new THREE.TorusGeometry(0.22, 0.026, 5, 10), mats.foliageOakSun, { rot: [Math.PI / 2, 0, 0] });
      const ribbonMats = [mats.pennantRed, mats.pennantOchre, mats.pennantRed, mats.pennantOchre];
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        fb.addBox(0.055, 0.42, 0.015, ribbonMats[i]!, {
          pos: [Math.cos(ang) * 0.22, -0.21, Math.sin(ang) * 0.22],
          rot: [0, -ang, 0.14],
        });
      }
      fb.add(new THREE.OctahedronGeometry(0.055, 0), mats.gold, { pos: [0, 0.08, 0] });
      fb.buildInto(featureRoot, "festivals-crown");
      animateFeature = (t) => {
        featureRoot.rotation.y = t * 1.1;
      };
      break;
    }

    case "merchants": {
      // Hanseatic spice & silk trade crates, gold merchant counter & gently rocking brass balance scales
      addParcel(raftB, mats, .26, sideX - .06, sideY, sideZ, .24);
      raftB.add(createBarrelGeo(0.095, 0.125, 0.26, 6), mats.timberLog, { pos: [sideX + 0.16, sideY, sideZ + 0.08] });
      // Stone trade pedestal + vertical brass standard
      raftB.addBox(0.32, 0.34, 0.26, mats.stoneMasonry, { pos: [exhibitX, exhibitY + 0.17, exhibitZ] });
      raftB.addCylinder(0.022, 0.03, 0.44, 6, mats.gold, { pos: [exhibitX, exhibitY + 0.56, exhibitZ] });
      if (stage >= 3) {
        // Stepped Hanseatic merchant gable parapet crowning the front balcony
        for (let step = 0; step < 3; step++) {
          raftB.addBox(0.76 - step * 0.22, 0.13, 0.12, mats.roofCrimson, {
            pos: [0, 2.34 + step * 0.12, 1.16],
          });
        }
      }
      // Animated gently rocking gold merchant balance beam & twin hanging pans
      featureRoot.position.set(exhibitX, exhibitY + 0.76, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.addCylinder(0.015, 0.015, 0.46, 5, mats.gold, { rot: [0, 0, Math.PI / 2] });
      for (const sx of [-0.21, 0.21]) {
        fb.addCylinder(0.008, 0.008, 0.18, 4, mats.ropeHemp, { pos: [sx, -0.09, 0] });
        fb.addCylinder(0.075, 0.048, 0.036, 7, mats.gold, { pos: [sx, -0.19, 0] });
      }
      fb.buildInto(featureRoot, "merchants-scales");
      animateFeature = (t) => {
        featureRoot.rotation.z = Math.sin(t * 1.45) * 0.18;
      };
      break;
    }

    case "city": {
      // Sculpted miniature Hafenkrone city & lighthouse table model + twin banded corner beacons
      raftB.addBox(0.48, 0.26, 0.38, mats.stoneMasonry, { pos: [exhibitX, exhibitY + 0.13, exhibitZ] });
      // Miniature town houses around miniature harbor lighthouse
      raftB.addBox(0.11, 0.11, 0.1, mats.plasterFachwerk, { pos: [exhibitX - 0.12, exhibitY + 0.31, exhibitZ + 0.06] });
      raftB.addCone(0.085, 0.09, 4, mats.roofTerracotta, {
        pos: [exhibitX - 0.12, exhibitY + 0.41, exhibitZ + 0.06],
        rot: [0, Math.PI / 4, 0],
      });
      raftB.addBox(0.1, 0.1, 0.1, mats.plasterFachwerk, { pos: [exhibitX + 0.13, exhibitY + 0.3, exhibitZ - 0.05] });
      raftB.addCone(0.08, 0.085, 4, mats.roofCrimson, {
        pos: [exhibitX + 0.13, exhibitY + 0.39, exhibitZ - 0.05],
        rot: [0, Math.PI / 4, 0],
      });
      raftB.addCylinder(0.045, 0.068, 0.34, 8, mats.lighthouseBand, {
        pos: [exhibitX, exhibitY + 0.43, exhibitZ],
      });
      // Lush coastal oak planter on side deck
      raftB.addCylinder(0.13, 0.15, 0.16, 6, mats.stoneMasonry, { pos: [sideX, sideY + 0.08, sideZ] });
      raftB.add(new THREE.DodecahedronGeometry(0.18, 0), mats.foliageOak, { pos: [sideX, sideY + 0.3, sideZ] });
      if (stage >= 3) {
        // Twin Hafenkrone banded beacon corner turrets on front balcony
        for (const sx of [-1, 1]) {
          raftB.addCylinder(0.09, 0.11, 0.46, 8, mats.lighthouseBand, { pos: [sx * 1.18, 2.52, 0.98] });
          raftB.addCylinder(0.075, 0.075, 0.12, 8, mats.windowGlow, { pos: [sx * 1.18, 2.81, 0.98] });
          raftB.addCone(0.11, 0.16, 8, mats.copperPatina, { pos: [sx * 1.18, 2.95, 0.98] });
        }
      }
      // Animated revolving golden harbor crown beacon atop the miniature lighthouse
      featureRoot.position.set(exhibitX, exhibitY + 0.65, exhibitZ);
      const fb = new ExhibitionBatch(mats);
      fb.addCylinder(0.052, 0.052, 0.1, 6, mats.windowGlow);
      fb.addCone(0.075, 0.085, 6, mats.gold, { pos: [0, 0.09, 0] });
      fb.add(new THREE.TorusGeometry(0.095, 0.015, 4, 8), mats.gold, { rot: [Math.PI / 2, 0, 0] });
      fb.buildInto(featureRoot, "city-beacon");
      animateFeature = (t) => {
        featureRoot.rotation.y = t * 1.65;
      };
      break;
    }
  }

  return { featureRoot, animateFeature };
}

// ============================================================================
// Public Entry Point
// ============================================================================

/**
 * Builds Hafenkrone's original floating maritime exhibition ("Hafenausstellung"),
 * centered at local (0, 0, 0) with waterline at y=0 and strictly bounded within x,z ±2.6.
 *
 * - `stage`: 1..5 (clamped safely), adding progressive architectural & celebratory layers
 * - `chapter`: 0..9 (carpenters, textile, bakers, smiths, cider, roads, learning,
 *   festivals, merchants, city; wraps modulo 10)
 *
 * Uses exclusively shared materials from `PaintedMaterialBank`, merges static geometry
 * into minimal draw calls via `StaticMeshBuilder`, and animates deterministically from
 * supplied `timeSec` alone without mutating shared materials.
 */
export function buildExhibition(
  mats: PaintedMaterialBank,
  stage: number,
  chapter: number,
): AnimatedModel {
  const safeStage = Number.isFinite(stage) ? Math.max(1, Math.min(5, Math.round(stage))) : 1;
  const chapterIndex = Number.isFinite(chapter) ? ((Math.floor(chapter) % 10) + 10) % 10 : 0;
  const theme = CHAPTER_THEMES[chapterIndex]!;

  const group = new THREE.Group();
  group.name = `exhibition-s${safeStage}-c${chapterIndex}-${theme.id}`;

  // 1. Fixed seabed mooring pilings (stay firmly anchored while the raft bobs)
  const pilingsB = new ExhibitionBatch(mats);

  // 2. Floating raft & exhibition superstructure (bobs & pitches gently on swells)
  const raftRoot = new THREE.Group();
  raftRoot.name = "exhibition-raft";
  raftRoot.userData.animated = true;
  group.add(raftRoot);

  const raftB = new ExhibitionBatch(mats);

  // Progressive 5-stage construction
  buildStage1Foundation(pilingsB, raftB, mats, theme, safeStage);
  if (safeStage >= 2) {
    buildStage2Pavilion(raftB, mats, theme, safeStage);
  }
  if (safeStage >= 3) {
    buildStage3Balconies(raftB, mats, theme, safeStage);
  }
  if (safeStage >= 4) {
    buildStage4VaultedRoof(raftB, mats, theme, safeStage);
  }
  if (safeStage >= 5) {
    buildStage5CelebratoryCrown(raftB, mats, theme);
  }

  // Primary guild banner mast (fixed into the static raft batch; only the flag cloth animates)
  const mastHeight = safeStage === 1 ? 1.72 : safeStage === 2 ? 2.24 : safeStage === 3 ? 2.74 : 2.95;
  const mastX = safeStage === 1 ? 0.92 : -1.26;
  const mastZ = safeStage === 1 ? -0.78 : 1.06;
  raftB.addCylinder(0.022, 0.032, mastHeight - 0.18, 6, mats.woodDark, {
    pos: [mastX, 0.18 + (mastHeight - 0.18) * 0.5, mastZ],
  });

  // Chapter-specific architecture, craft vignette, and animated focal showcase
  const { animateFeature } = buildChapterThemeDetails(raftB, raftRoot, mats, theme, safeStage);

  // Flush batched static seabed pilings & batched floating pavilion architecture
  pilingsB.buildInto(group, "exhibition-pilings-static");
  raftB.buildInto(raftRoot, "exhibition-raft-static");

  // 3. Animated fluttering fabric banners & pennants on the raft
  const flagsGroup = new THREE.Group();
  flagsGroup.name = "exhibition-flags";
  flagsGroup.userData.animated = true;
  raftRoot.add(flagsGroup);

  const flutteringFlags: Array<{ mesh: THREE.Object3D; baseYaw: number; phase: number; amp: number }> = [];

  const mainFlag = createSwallowtailFlag(0.52, 0.22, mats[theme.bannerPrimary]);
  mainFlag.position.set(mastX, mastHeight - 0.12, mastZ);
  flagsGroup.add(mainFlag);
  flutteringFlags.push({ mesh: mainFlag, baseYaw: 0.25, phase: 0.3, amp: 0.22 });

  if (safeStage >= 3) {
    // Draped vertical heraldic balcony banners hanging along +Z and -Z timber balustrades
    const bannerMat1 = mats[theme.bannerPrimary];
    const bannerMat2 = mats[theme.bannerSecondary];
    const bannerSpecs: ReadonlyArray<readonly [number, number, number, THREE.Material, number]> = [
      [-0.86, 1.56, 1.24, bannerMat1, 0.9],
      [0.86, 1.56, 1.24, bannerMat2, 2.1],
      [0, 1.56, -1.24, bannerMat1, 3.4],
    ];
    for (const [bx, by, bz, bMat, ph] of bannerSpecs) {
      const geo = new THREE.PlaneGeometry(0.24, 0.54, 2, 4);
      geo.translate(0, -0.27, 0);
      const mesh = new THREE.Mesh(geo, bMat);
      mesh.position.set(bx, by, bz);
      flagsGroup.add(mesh);
      flutteringFlags.push({ mesh, baseYaw: 0, phase: ph, amp: 0.14 });
    }
  }

  if (safeStage >= 5) {
    // Twin celebratory high corner pennants flying beside the vaulted gables
    for (const sx of [-1, 1]) {
      const f = createSwallowtailFlag(0.42, 0.17, sx > 0 ? mats[theme.bannerSecondary] : mats[theme.bannerPrimary]);
      f.position.set(sx * 1.18, 3.74, 0);
      flagsGroup.add(f);
      flutteringFlags.push({ mesh: f, baseYaw: sx > 0 ? 0.15 : -0.15, phase: sx > 0 ? 1.5 : 4.2, amp: 0.25 });
    }
  }

  // 4. Sculpted Gold Weather Vane (Stage 5 crown apex at y ≈ 4.66..5.10)
  let vaneSpinner: THREE.Group | null = null;
  if (safeStage >= 5) {
    const vane = buildWeatherVane(mats, 4.66);
    raftRoot.add(vane.root);
    vaneSpinner = vane.spinner;
  }

  // 5. Nautical Artisans working on deck & upper balconies
  const artisansGroup = new THREE.Group();
  artisansGroup.name = "exhibition-artisans";
  artisansGroup.userData.animated = true;
  raftRoot.add(artisansGroup);

  const artisans: Artisan[] = [];
  const { tool, coat, look } = ARTISANS[theme.id];
  const lead = buildArtisan(mats, tool, coat, { seed: 900 + EXHIBITION_CHAPTERS.indexOf(theme.id), ...look }, "exhibition-artisan-lead");
  const leadPos: readonly [number, number, number] =
    safeStage === 1 ? [-0.52, 0.23, 0.72] : [-0.16, 0.18, 1.48];
  lead.group.position.set(leadPos[0], leadPos[1], leadPos[2]);
  artisansGroup.add(lead.group);
  artisans.push({ rig: lead, tool, baseYaw: 0.45, phase: 0.4 });

  if (safeStage >= 2) {
    // A host with a lantern greets visitors from the landing jetty or the upper balcony.
    const helper = buildArtisan(mats, "lantern", 0x866a7c, { seed: 950, garmentStyle: "gown", hatStyle: "coif", hairStyle: "bun", scale: 0.82 }, "exhibition-artisan-helper");
    const hPos: readonly [number, number, number] =
      safeStage >= 3 ? [0.88, 1.59, 1.06] : [0.56, 0.21, 1.24];
    helper.group.position.set(hPos[0], hPos[1], hPos[2]);
    artisansGroup.add(helper.group);
    artisans.push({ rig: helper, tool: "lantern", baseYaw: -0.35, phase: 2.3 });
  }

  // 6. Moored boats resting at waterline y=0 alongside the floating raft
  const boatsGroup = new THREE.Group();
  boatsGroup.name = "exhibition-boats";
  boatsGroup.userData.animated = true;
  group.add(boatsGroup);

  const mooredBoats: Array<{
    group: THREE.Group;
    pennant?: THREE.Mesh;
    baseY: number;
    baseYaw: number;
    phase: number;
  }> = [];

  // Stage 1+: Moored clinker work skiff on the -X side (stays cleanly inside x >= -2.38)
  const skiff = buildMooredBoat(mats, {
    name: "exhibition-skiff",
    length: 1.14,
    beam: 0.46,
    depth: 0.26,
    style: "pointed",
    stripeMat: mats[theme.boatStripe],
    withSail: false,
    bannerMat: mats[theme.bannerPrimary],
  });
  skiff.group.position.set(-2.06, 0, 0.14);
  skiff.group.rotation.y = 0.06;
  boatsGroup.add(skiff.group);
  mooredBoats.push({ group: skiff.group, baseY: 0, baseYaw: 0.06, phase: 0.7 });

  // Stage 3+: Ceremonial guild barge with billowing sail on the +X side (stays inside x <= +2.38)
  if (safeStage >= 3) {
    const barge = buildMooredBoat(mats, {
      name: "exhibition-barge",
      length: 1.32,
      beam: 0.52,
      depth: 0.3,
      style: "cog",
      stripeMat: mats[theme.boatStripe],
      withSail: true,
      bannerMat: mats[theme.bannerSecondary],
    });
    barge.group.position.set(2.06, 0, -0.06);
    barge.group.rotation.y = -0.08;
    boatsGroup.add(barge.group);
    mooredBoats.push({
      group: barge.group,
      pennant: barge.pennant,
      baseY: 0,
      baseYaw: -0.08,
      phase: 2.6,
    });
  }

  // 7. Water-level glowing lantern floats bobbing softly at y=0 around the exhibition
  // Batched in compact wave-synced pairs for minimal draw calls on mobile/iPad
  const floatsGroup = new THREE.Group();
  floatsGroup.name = "exhibition-floats";
  floatsGroup.userData.animated = true;
  group.add(floatsGroup);

  const waterFloats: Array<{ group: THREE.Group; phase: number; tiltAmp: number }> = [];
  const float0 = buildWaterLanternFloatGroup(
    mats,
    [{ x: 0, z: 0, accent: mats[theme.bannerPrimary], ornate: false }],
    "exhibition-float-0",
  );
  float0.position.set(-1.66, 0, 2.08);
  floatsGroup.add(float0);
  waterFloats.push({ group: float0, phase: 0.3 + chapterIndex * 0.31, tiltAmp: 0.08 });

  const float1 = buildWaterLanternFloatGroup(
    mats,
    [{ x: 0, z: 0, accent: mats[theme.bannerSecondary], ornate: false }],
    "exhibition-float-1",
  );
  float1.position.set(1.66, 0, 2.08);
  floatsGroup.add(float1);
  waterFloats.push({ group: float1, phase: 1.5 + chapterIndex * 0.31, tiltAmp: 0.08 });

  if (safeStage >= 4) {
    const rearFloats = buildWaterLanternFloatGroup(
      mats,
      [
        { x: -1.7, z: -2.02, accent: mats[theme.bannerPrimary], ornate: true },
        { x: 1.7, z: -2.02, accent: mats[theme.bannerPrimary], ornate: true },
      ],
      "exhibition-floats-rear",
    );
    floatsGroup.add(rearFloats);
    waterFloats.push({ group: rearFloats, phase: 2.7 + chapterIndex * 0.31, tiltAmp: 0 });
  }
  if (safeStage >= 5) {
    const channelFloats = buildWaterLanternFloatGroup(
      mats,
      [
        { x: -0.86, z: 2.26, accent: mats[theme.bannerSecondary], ornate: true },
        { x: 0.86, z: 2.26, accent: mats[theme.bannerSecondary], ornate: true },
      ],
      "exhibition-floats-channel",
    );
    floatsGroup.add(channelFloats);
    waterFloats.push({ group: channelFloats, phase: 4.1 + chapterIndex * 0.31, tiltAmp: 0 });
  }

  // Deterministic, zero-allocation animation solely from supplied timeSec
  const phaseOffset = chapterIndex * 0.41;
  const animate = (timeSec: number, _islandHour?: number): void => {
    const t = Number.isFinite(timeSec) ? timeSec : 0;

    // Gentle buoyant heave, roll & pitch of the main floating raft
    raftRoot.position.y = Math.sin(t * 1.15 + phaseOffset) * 0.036;
    raftRoot.rotation.z = Math.sin(t * 0.85 + phaseOffset + 0.6) * 0.016;
    raftRoot.rotation.x = Math.cos(t * 0.72 + phaseOffset) * 0.013;

    // Fluttering guild flags & hanging balcony banners
    for (let i = 0; i < flutteringFlags.length; i++) {
      const f = flutteringFlags[i]!;
      const wave = Math.sin(t * 3.1 + f.phase) * f.amp + Math.sin(t * 5.2 + f.phase * 1.7) * (f.amp * 0.35);
      if (f.baseYaw !== 0) {
        f.mesh.rotation.y = f.baseYaw + wave;
      } else {
        // Vertical hanging balcony tapestry sways gracefully outward in the breeze
        f.mesh.rotation.x = wave * 0.85;
      }
    }

    // Gold nautical weather vane turning smoothly in harbor gusts
    if (vaneSpinner) {
      vaneSpinner.rotation.y =
        Math.sin(t * 0.55 + phaseOffset) * 0.85 + Math.cos(t * 1.25 + phaseOffset) * 0.25;
    }

    for (const artisan of artisans) animateArtisan(artisan, t);

    // Independent wave bob & roll for moored skiff & ceremonial guild barge
    for (let i = 0; i < mooredBoats.length; i++) {
      const boat = mooredBoats[i]!;
      boat.group.position.y = boat.baseY + Math.sin(t * 1.65 + boat.phase) * 0.042;
      boat.group.rotation.z = Math.sin(t * 1.35 + boat.phase + 0.8) * 0.055;
      boat.group.rotation.x = Math.cos(t * 1.15 + boat.phase) * 0.032;
      boat.group.rotation.y = boat.baseYaw + Math.sin(t * 0.6 + boat.phase) * 0.035;
      if (boat.pennant) {
        boat.pennant.rotation.y = -Math.PI * 0.35 + Math.sin(t * 3.6 + boat.phase) * 0.26;
      }
    }

    // Water-level glowing lantern floats bobbing merrily on wavelets
    for (let i = 0; i < waterFloats.length; i++) {
      const wf = waterFloats[i]!;
      wf.group.position.y = Math.sin(t * 1.9 + wf.phase) * 0.038;
      if (wf.tiltAmp > 0) {
        wf.group.rotation.z = Math.sin(t * 1.55 + wf.phase) * wf.tiltAmp;
        wf.group.rotation.x = Math.cos(t * 1.35 + wf.phase) * (wf.tiltAmp * 0.9);
      }
    }

    // Chapter-specific kinetic showcase centerpiece
    animateFeature(t);
  };

  // Initialize deterministic pose at t=0
  animate(0);

  return { group, animate };
}
