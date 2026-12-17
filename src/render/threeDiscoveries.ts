import * as THREE from "#island-scene";
import {
  createBellCastGableRoofParts,
  createHippedRoofGeo,
  createLocalRng,
  createOnionSpireGeo,
  createStoneArchwayGeo,
  StaticMeshBuilder,
} from "./threeIndustryGeo.ts";
import type { AnimatedModel } from "./threeModels.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * Builds original, sculpted 3D models for the three discovery buildings:
 * - "school" (2x2): Hanseatic coastal village schoolhouse with open bell turret & teaching garden
 * - "library" (3x3): Ornate arcaded reading hall with apse rotunda, skylight dome & courtyard globe
 * - "observatory" (3x3): Dramatic capstone rotunda with opening copper dome, brass telescope & armillary sphere
 *
 * Returns null for unrecognized building types so callers can fall back cleanly.
 * All static geometry is merged per material via StaticMeshBuilder for iPad draw-call efficiency,
 * uses only PaintedMaterialBank materials, and tags every animated subtree root with `userData.animated = true`.
 */
export function buildDiscovery3D(
  type: string,
  mats: PaintedMaterialBank,
  seedId: number,
): AnimatedModel | null {
  switch (type) {
    case "school":
      return buildSchool3D(mats, seedId);
    case "library":
      return buildLibrary3D(mats, seedId);
    case "observatory":
      return buildObservatory3D(mats, seedId);
    default:
      return null;
  }
}

// ============================================================================
// Shared pure procedural geometry helpers (no module-level mutable state)
// ============================================================================

/**
 * Builds a watertight, solid-walled curved spherical dome shell parameterized around the X-axis:
 *   x = r * cos(alpha),  y = r * sin(alpha) * sin(beta),  z = r * sin(alpha) * cos(beta)
 * where alpha in (0, PI) sweeps from +X to -X and beta in [0, PI] sweeps from front (+Z)
 * over the zenith (+Y) to back (-Z).
 *
 * Slices of constant alpha form true vertical semicircular arches, allowing astronomical
 * observatory dome cheeks and curved sliding shutters to part cleanly with zero clipping.
 */
function createArchDomeShellGeo(
  outerR: number,
  innerR: number,
  alphaStart: number,
  alphaEnd: number,
  betaStart: number,
  betaEnd: number,
  alphaSegs: number,
  betaSegs: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const aSteps = Math.max(2, alphaSegs);
  const bSteps = Math.max(2, betaSegs);
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  const evalPt = (r: number, a: number, b: number): [number, number, number] => {
    const sa = Math.sin(a);
    return [r * Math.cos(a), r * sa * Math.sin(b), r * sa * Math.cos(b)];
  };

  const pushTri = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    n0: readonly [number, number, number],
    n1: readonly [number, number, number],
    n2: readonly [number, number, number],
    uv0: readonly [number, number],
    uv1: readonly [number, number],
    uv2: readonly [number, number],
  ): void => {
    vA.set(p0[0], p0[1], p0[2]);
    vB.set(p1[0], p1[1], p1[2]);
    vC.set(p2[0], p2[1], p2[2]);
    ab.subVectors(vB, vA);
    ac.subVectors(vC, vA);
    nrm.crossVectors(ab, ac);
    if (nrm.lengthSq() < 1e-12) return;

    const base = positions.length / 3;
    positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    normals.push(n0[0], n0[1], n0[2], n1[0], n1[1], n1[2], n2[0], n2[1], n2[2]);
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
    indices.push(base, base + 1, base + 2);
  };

  const pushFlatOrientedQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    hintX: number,
    hintY: number,
    hintZ: number,
    uSpan: number,
    vSpan: number,
  ): void => {
    vA.set(p0[0], p0[1], p0[2]);
    vB.set(p1[0], p1[1], p1[2]);
    vC.set(p2[0], p2[1], p2[2]);
    ab.subVectors(vB, vA);
    ac.subVectors(vC, vA);
    nrm.crossVectors(ab, ac);
    if (nrm.lengthSq() < 1e-12) {
      vC.set(p3[0], p3[1], p3[2]);
      ac.subVectors(vC, vA);
      nrm.crossVectors(ab, ac);
      if (nrm.lengthSq() < 1e-12) return;
    }
    nrm.normalize();
    const flip = nrm.x * hintX + nrm.y * hintY + nrm.z * hintZ < 0;
    if (flip) nrm.negate();
    const fn: [number, number, number] = [nrm.x, nrm.y, nrm.z];
    if (flip) {
      pushTri(p0, p2, p1, fn, fn, fn, [0, 0], [uSpan, vSpan], [uSpan, 0]);
      pushTri(p0, p3, p2, fn, fn, fn, [0, 0], [0, vSpan], [uSpan, vSpan]);
    } else {
      pushTri(p0, p1, p2, fn, fn, fn, [0, 0], [uSpan, 0], [uSpan, vSpan]);
      pushTri(p0, p2, p3, fn, fn, fn, [0, 0], [uSpan, vSpan], [0, vSpan]);
    }
  };

  const aSpan = alphaEnd - alphaStart;
  const bSpan = betaEnd - betaStart;

  // Outer & inner smooth spherical skins
  for (let i = 0; i < aSteps; i++) {
    const a0 = alphaStart + (i / aSteps) * aSpan;
    const a1 = alphaStart + ((i + 1) / aSteps) * aSpan;
    const u0 = (a0 / Math.PI) * 2.2;
    const u1 = (a1 / Math.PI) * 2.2;

    for (let j = 0; j < bSteps; j++) {
      const b0 = betaStart + (j / bSteps) * bSpan;
      const b1 = betaStart + ((j + 1) / bSteps) * bSpan;
      const v0 = (b0 / Math.PI) * 1.4;
      const v1 = (b1 / Math.PI) * 1.4;

      const o00 = evalPt(outerR, a0, b0);
      const o10 = evalPt(outerR, a1, b0);
      const o11 = evalPt(outerR, a1, b1);
      const o01 = evalPt(outerR, a0, b1);

      const n00 = evalPt(1, a0, b0);
      const n10 = evalPt(1, a1, b0);
      const n11 = evalPt(1, a1, b1);
      const n01 = evalPt(1, a0, b1);

      // Outward-wound outer dome triangles ((dP/dbeta) x (dP/dalpha) = +P_unit)
      pushTri(o00, o01, o11, n00, n01, n11, [u0, v0], [u0, v1], [u1, v1]);
      pushTri(o00, o11, o10, n00, n11, n10, [u0, v0], [u1, v1], [u1, v0]);

      const i00 = evalPt(innerR, a0, b0);
      const i10 = evalPt(innerR, a1, b0);
      const i11 = evalPt(innerR, a1, b1);
      const i01 = evalPt(innerR, a0, b1);

      const in00: [number, number, number] = [-n00[0], -n00[1], -n00[2]];
      const in10: [number, number, number] = [-n10[0], -n10[1], -n10[2]];
      const in11: [number, number, number] = [-n11[0], -n11[1], -n11[2]];
      const in01: [number, number, number] = [-n01[0], -n01[1], -n01[2]];

      // Inward-wound inner dome triangles
      pushTri(i00, i11, i01, in00, in11, in01, [u0, v0], [u1, v1], [u0, v1]);
      pushTri(i00, i10, i11, in00, in10, in11, [u0, v0], [u1, v0], [u1, v1]);
    }
  }

  // Alpha-start & alpha-end arch thickness rims (these form the gleaming open slit walls!)
  for (let j = 0; j < bSteps; j++) {
    const b0 = betaStart + (j / bSteps) * bSpan;
    const b1 = betaStart + ((j + 1) / bSteps) * bSpan;
    const bm = (b0 + b1) * 0.5;

    // At alphaStart, outward rim points in -dP/dalpha direction
    const hs = [
      Math.sin(alphaStart),
      -Math.cos(alphaStart) * Math.sin(bm),
      -Math.cos(alphaStart) * Math.cos(bm),
    ] as const;
    pushFlatOrientedQuad(
      evalPt(outerR, alphaStart, b0),
      evalPt(innerR, alphaStart, b0),
      evalPt(innerR, alphaStart, b1),
      evalPt(outerR, alphaStart, b1),
      hs[0],
      hs[1],
      hs[2],
      0.15,
      0.25,
    );

    // At alphaEnd, outward rim points in +dP/dalpha direction
    const he = [
      -Math.sin(alphaEnd),
      Math.cos(alphaEnd) * Math.sin(bm),
      Math.cos(alphaEnd) * Math.cos(bm),
    ] as const;
    pushFlatOrientedQuad(
      evalPt(outerR, alphaEnd, b0),
      evalPt(outerR, alphaEnd, b1),
      evalPt(innerR, alphaEnd, b1),
      evalPt(innerR, alphaEnd, b0),
      he[0],
      he[1],
      he[2],
      0.15,
      0.25,
    );
  }

  // Beta-start & beta-end base/horizon thickness rims
  for (let i = 0; i < aSteps; i++) {
    const a0 = alphaStart + (i / aSteps) * aSpan;
    const a1 = alphaStart + ((i + 1) / aSteps) * aSpan;
    const am = (a0 + a1) * 0.5;

    // At betaStart, outward rim points in -dP/dbeta direction
    pushFlatOrientedQuad(
      evalPt(outerR, a0, betaStart),
      evalPt(outerR, a1, betaStart),
      evalPt(innerR, a1, betaStart),
      evalPt(innerR, a0, betaStart),
      0,
      -Math.sin(am) * Math.cos(betaStart),
      Math.sin(am) * Math.sin(betaStart),
      0.2,
      0.15,
    );

    // At betaEnd, outward rim points in +dP/dbeta direction
    pushFlatOrientedQuad(
      evalPt(outerR, a0, betaEnd),
      evalPt(innerR, a0, betaEnd),
      evalPt(innerR, a1, betaEnd),
      evalPt(outerR, a1, betaEnd),
      0,
      Math.sin(am) * Math.cos(betaEnd),
      -Math.sin(am) * Math.sin(betaEnd),
      0.2,
      0.15,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Contoured cast-bronze bell hanging from its crown at y=0 down to y=-height. */
function createBellGeo(rimRadius: number, height: number, segs = 10): THREE.BufferGeometry {
  const r = rimRadius;
  const h = height;
  const pts = [
    new THREE.Vector2(0.0, -h * 0.88),
    new THREE.Vector2(r * 0.82, -h),
    new THREE.Vector2(r, -h),
    new THREE.Vector2(r * 0.72, -h * 0.62),
    new THREE.Vector2(r * 0.52, -h * 0.24),
    new THREE.Vector2(r * 0.34, -h * 0.06),
    new THREE.Vector2(0.0, 0),
  ];
  return new THREE.LatheGeometry(pts, segs);
}

/** Watertight hollow circular band ring (open center, solid thickness) centered at y=0. */
function createBandRingGeo(
  outerR: number,
  innerR: number,
  height: number,
  segs = 20,
): THREE.BufferGeometry {
  const hh = height * 0.5;
  const pts = [
    new THREE.Vector2(innerR, -hh),
    new THREE.Vector2(outerR, -hh),
    new THREE.Vector2(outerR, hh),
    new THREE.Vector2(innerR, hh),
    new THREE.Vector2(innerR, -hh),
  ];
  return new THREE.LatheGeometry(pts, segs);
}

/** Classical triangular pediment block centered on X and Z, base resting on y=0. */
function createPedimentGeo(width: number, height: number, depth: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(0, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/** Sculpted classical stone urn planter resting on y=0. */
function createUrnPlanterGeo(radius: number, height: number, segs = 10): THREE.BufferGeometry {
  const r = radius;
  const h = height;
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(r * 0.76, 0),
    new THREE.Vector2(r * 0.68, h * 0.14),
    new THREE.Vector2(r * 0.42, h * 0.3),
    new THREE.Vector2(r * 0.92, h * 0.62),
    new THREE.Vector2(r * 0.82, h * 0.86),
    new THREE.Vector2(r * 1.04, h * 0.94),
    new THREE.Vector2(r * 0.96, h),
    new THREE.Vector2(r * 0.74, h),
    new THREE.Vector2(r * 0.72, h * 0.82),
    new THREE.Vector2(0, h * 0.82),
  ];
  return new THREE.LatheGeometry(pts, segs);
}

/** Adds an arched recessed glowing window (stone/wood frame + sill + warm glass) to a builder. */
function addArchedWindow(
  sb: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  x: number,
  y: number,
  z: number,
  rotY: number,
  width: number,
  height: number,
  frameMat: THREE.Material = mats.stoneDark,
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const offset = (localX: number, localY: number, localZ: number): [number, number, number] => [
    x + localX * cos + localZ * sin,
    y + localY,
    z - localX * sin + localZ * cos,
  ];

  // Outer carved arch frame
  sb.add(createStoneArchwayGeo(width, height, 0.08, width * 0.19, height * 0.12), frameMat, {
    pos: offset(0, 0, 0.02),
    rot: [0, rotY, 0],
  });
  // Recessed glowing leaded glass (cleanly proud of backing wall by >= 0.025)
  sb.addBox(width * 0.68, height * 0.78, 0.036, mats.windowGlow, {
    pos: offset(0, height * 0.43, 0.012),
    rot: [0, rotY, 0],
    castShadow: false,
  });
  // Projecting sill ledge
  sb.addBox(width * 1.16, 0.048, 0.11, frameMat, {
    pos: offset(0, 0.02, 0.035),
    rot: [0, rotY, 0],
  });
}

/** Adds an open illuminated parchment book resting on a surface at (x, y, z). */
function addOpenBook(
  sb: StaticMeshBuilder,
  mats: PaintedMaterialBank,
  x: number,
  y: number,
  z: number,
  rotY: number,
  tiltX: number,
  coverMat: THREE.Material,
  scale = 1,
): void {
  const m = new THREE.Matrix4();
  const baseQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, rotY, 0, "YXZ"));
  const place = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    lx: number,
    ly: number,
    lz: number,
    rollZ = 0,
  ): void => {
    const q = baseQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rollZ));
    const p = new THREE.Vector3(lx * scale, ly * scale, lz * scale).applyQuaternion(baseQ);
    m.compose(new THREE.Vector3(x + p.x, y + p.y, z + p.z), q, new THREE.Vector3(1, 1, 1));
    sb.addBox(w * scale, h * scale, d * scale, mat, { matrix: m });
  };
  place(0.24, 0.02, 0.18, coverMat, 0, 0.01, 0, 0);
  place(0.11, 0.024, 0.16, mats.pennantCream, -0.056, 0.028, 0, -0.16);
  place(0.11, 0.024, 0.16, mats.pennantCream, 0.056, 0.028, 0, 0.16);
}

// ============================================================================
// 1. SCHOOL (2x2) — Hanseatic village schoolhouse, open bell turret & garden
// ============================================================================
function buildSchool3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "discovery-school";
  const rng = createLocalRng(seedId * 131 + 19);
  const sb = new StaticMeshBuilder();

  // Warm cobblestone courtyard terrace grounding the 2x2 parcel
  sb.addBox(1.88, 0.06, 1.88, mats.cobble, {
    pos: [0, 0.03, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Main half-timbered schoolroom wing (back-left)
  const hx = -0.18;
  const hz = -0.26;
  sb.addBox(1.36, 0.2, 0.98, mats.stoneMasonry, { pos: [hx, 0.16, hz] });
  sb.addBox(1.4, 0.045, 1.02, mats.stoneDark, { pos: [hx, 0.275, hz] });
  sb.addBox(1.3, 0.72, 0.92, mats.plasterFachwerk, { pos: [hx, 0.65, hz] });

  // Sculpted semicircular bookcase/reading alcove bay on the east gable end (+X)
  const bayX = hx + 0.66;
  sb.addCylinder(0.28, 0.3, 0.22, 10, mats.stoneMasonry, { pos: [bayX, 0.17, hz] });
  sb.addCylinder(0.26, 0.26, 0.68, 10, mats.plasterPlain, { pos: [bayX, 0.62, hz] });
  sb.addCone(0.32, 0.32, 10, mats.roofGreen, { pos: [bayX, 1.12, hz] });
  // Glowing bay casement window facing east (clean separation from frame)
  sb.addBox(0.06, 0.3, 0.2, mats.woodDark, { pos: [bayX + 0.23, 0.66, hz] });
  sb.addBox(0.04, 0.24, 0.14, mats.windowGlow, { pos: [bayX + 0.268, 0.66, hz], castShadow: false });

  // Sweeping bell-cast forest-green tiled main roof + oak ridge beam
  const mainRoof = createBellCastGableRoofParts(1.32, 0.94, 0.74, 0.11, 0.08);
  sb.add(mainRoof.shell, mats.roofGreen, { pos: [hx, 1.01, hz] });
  sb.add(mainRoof.gable, mats.plasterPlain, { pos: [hx, 1.01, hz] });
  sb.addBox(1.52, 0.055, 0.065, mats.woodDark, { pos: [hx, 1.79, hz] });

  // Projecting cross-gabled entrance vestibule & stone archway on front-left (+Z)
  const px = -0.44;
  const pz = 0.34;
  sb.addBox(0.62, 0.18, 0.46, mats.stoneMasonry, { pos: [px, 0.15, pz] });
  sb.addBox(0.56, 0.66, 0.4, mats.plasterPlain, { pos: [px, 0.56, pz] });
  // Open Romanesque stone doorway arch with oak school door cleanly proud of the vestibule wall (pz + 0.20)
  sb.add(createStoneArchwayGeo(0.42, 0.54, 0.12, 0.085, 0.07), mats.stoneDark, {
    pos: [px, 0.22, pz + 0.2],
  });
  sb.addBox(0.27, 0.48, 0.06, mats.woodDark, { pos: [px, 0.46, pz + 0.195] });
  sb.addBox(0.14, 0.1, 0.04, mats.windowGlow, { pos: [px, 0.56, pz + 0.222], castShadow: false });
  sb.addBox(0.56, 0.08, 0.2, mats.stoneMasonry, { pos: [px, 0.1, pz + 0.31] });
  sb.addBox(0.66, 0.05, 0.16, mats.stoneDark, { pos: [px, 0.065, pz + 0.44] });

  // Cross-gabled vestibule roof intersecting the main roof
  const porchRoof = createBellCastGableRoofParts(0.52, 0.58, 0.38, 0.08, 0.065);
  sb.add(porchRoof.shell, mats.roofGreen, { pos: [px, 0.89, pz - 0.04], rot: [0, Math.PI / 2, 0] });
  sb.add(porchRoof.gable, mats.plasterPlain, { pos: [px, 0.89, pz - 0.04], rot: [0, Math.PI / 2, 0] });

  // Bright front & flank classroom windows with blue wooden shutters and flowerboxes
  addArchedWindow(sb, mats, hx + 0.32, 0.42, hz + 0.46, 0, 0.34, 0.42, mats.woodDark);
  // Blue shutters flanking the main classroom window
  sb.addBox(0.085, 0.34, 0.035, mats.pennantBlue, { pos: [hx + 0.1, 0.62, hz + 0.49] });
  sb.addBox(0.085, 0.34, 0.035, mats.pennantBlue, { pos: [hx + 0.54, 0.62, hz + 0.49] });
  // Charming wooden window flowerbox with red & ochre blooms
  sb.addBox(0.38, 0.075, 0.11, mats.woodPlank, { pos: [hx + 0.32, 0.39, hz + 0.51] });
  sb.add(new THREE.SphereGeometry(0.055, 6, 5), mats.foliageOak, {
    pos: [hx + 0.24, 0.45, hz + 0.52],
    scale: [1.3, 0.75, 0.9],
  });
  sb.add(new THREE.SphereGeometry(0.055, 6, 5), mats.foliageOak, {
    pos: [hx + 0.4, 0.45, hz + 0.52],
    scale: [1.3, 0.75, 0.9],
  });
  sb.add(new THREE.SphereGeometry(0.028, 5, 4), mats.pennantRed, { pos: [hx + 0.22, 0.49, hz + 0.54] });
  sb.add(new THREE.SphereGeometry(0.028, 5, 4), mats.pennantCream, { pos: [hx + 0.33, 0.5, hz + 0.54] });
  sb.add(new THREE.SphereGeometry(0.028, 5, 4), mats.pennantRed, { pos: [hx + 0.43, 0.49, hz + 0.54] });

  // Rear & west classroom windows
  addArchedWindow(sb, mats, hx - 0.28, 0.44, hz - 0.46, Math.PI, 0.3, 0.38, mats.woodDark);
  addArchedWindow(sb, mats, hx + 0.28, 0.44, hz - 0.46, Math.PI, 0.3, 0.38, mats.woodDark);
  addArchedWindow(sb, mats, hx - 0.65, 0.44, hz, -Math.PI / 2, 0.3, 0.38, mats.woodDark);

  // Tapered dressed-stone chimney on the rear-left roof slope
  sb.addCylinder(0.1, 0.135, 0.68, 4, mats.stoneMasonry, {
    pos: [hx - 0.48, 1.62, hz - 0.22],
    rot: [0, Math.PI / 4, 0],
  });
  sb.addBox(0.22, 0.06, 0.22, mats.stoneDark, { pos: [hx - 0.48, 1.98, hz - 0.22] });

  // Signature Open Timber & Patinated Copper School Bell Turret (Dachreiter) atop the ridge
  const bellX = hx + 0.08;
  const bellZ = hz;
  const turretBaseY = 1.62;
  // Octagonal timber saddle skirt straddling the ridge
  sb.addCylinder(0.25, 0.29, 0.26, 8, mats.woodPlank, { pos: [bellX, turretBaseY + 0.1, bellZ] });
  sb.addCylinder(0.28, 0.27, 0.05, 8, mats.woodDark, { pos: [bellX, turretBaseY + 0.24, bellZ] });
  // Four open oak belfry corner posts so the swinging golden school bell reads clearly from 360 deg
  const belfryTopY = turretBaseY + 0.66;
  for (const [ox, oz] of [
    [-0.17, -0.17],
    [0.17, -0.17],
    [-0.17, 0.17],
    [0.17, 0.17],
  ] as const) {
    sb.addBox(0.055, 0.42, 0.055, mats.woodDark, { pos: [bellX + ox, turretBaseY + 0.46, bellZ + oz] });
  }
  // Miniature oak arch headers around the belfry top
  sb.addBox(0.42, 0.055, 0.42, mats.woodDark, { pos: [bellX, belfryTopY, bellZ] });
  // Sculpted verdigris copper ogee bell cupola spire + golden finial orb
  sb.add(createOnionSpireGeo(0.24, 0.62, 12), mats.copperPatina, { pos: [bellX, belfryTopY + 0.02, bellZ] });
  sb.add(new THREE.SphereGeometry(0.048, 8, 6), mats.gold, { pos: [bellX, belfryTopY + 0.65, bellZ] });

  // ---- Sunlit Schoolhouse Teaching Garden (front-right +X, +Z quadrant) ----
  // Low stone dwarf garden walls & entry archway framing the garden nook
  sb.addBox(0.86, 0.16, 0.09, mats.stoneMasonry, { pos: [0.46, 0.14, 0.87] });
  sb.addBox(0.9, 0.04, 0.11, mats.stoneDark, { pos: [0.46, 0.23, 0.87] });
  sb.addBox(0.09, 0.16, 0.96, mats.stoneMasonry, { pos: [0.87, 0.14, 0.4] });
  sb.addBox(0.11, 0.04, 1.0, mats.stoneDark, { pos: [0.87, 0.23, 0.4] });

  // Raised botanical herb & flower planter bed with rich earth
  sb.addBox(0.68, 0.1, 0.44, mats.stoneMasonry, { pos: [0.44, 0.11, 0.56] });
  sb.addBox(0.58, 0.06, 0.34, mats.bark, {
    pos: [0.44, 0.16, 0.56],
    receiveShadow: true,
  });

  // Outdoor wooden teaching easel & slate chalkboard in the sunlit courtyard
  const easelX = 0.08;
  const easelZ = 0.48;
  sb.addBox(0.036, 0.56, 0.036, mats.woodDark, { pos: [easelX - 0.11, 0.32, easelZ], rot: [-0.14, 0, -0.06] });
  sb.addBox(0.036, 0.56, 0.036, mats.woodDark, { pos: [easelX + 0.11, 0.32, easelZ], rot: [-0.14, 0, 0.06] });
  sb.addBox(0.032, 0.54, 0.032, mats.woodDark, { pos: [easelX, 0.31, easelZ - 0.12], rot: [0.28, 0, 0] });
  // Oak-framed slate board angled slightly up with clean layer separation along the board normal
  sb.addBox(0.34, 0.26, 0.028, mats.woodPlank, { pos: [easelX, 0.46, easelZ + 0.015], rot: [-0.22, 0, 0] });
  sb.addBox(0.28, 0.2, 0.018, mats.roofSlate, { pos: [easelX, 0.463, easelZ + 0.032], rot: [-0.22, 0, 0] });
  // Chalk geometry lines cleanly proud of the slate surface
  sb.addBox(0.18, 0.016, 0.014, mats.pennantCream, { pos: [easelX - 0.02, 0.506, easelZ + 0.034], rot: [-0.22, 0, 0] });
  sb.addBox(0.13, 0.016, 0.014, mats.pennantCream, { pos: [easelX - 0.04, 0.446, easelZ + 0.047], rot: [-0.22, 0, 0] });

  // Cozy wooden reading bench & open storybook beside the garden wall
  sb.addBox(0.42, 0.045, 0.16, mats.woodPlank, { pos: [-0.04, 0.22, 0.78] });
  sb.addBox(0.05, 0.16, 0.13, mats.woodDark, { pos: [-0.19, 0.14, 0.78] });
  sb.addBox(0.05, 0.16, 0.13, mats.woodDark, { pos: [0.11, 0.14, 0.78] });
  addOpenBook(sb, mats, -0.06, 0.245, 0.78, 0.25, 0, mats.pennantRed, 0.75);

  // Gnarled linden tree trunk & angled boughs rooted in the garden corner
  const treeX = 0.68;
  const treeZ = 0.36;
  sb.addCylinder(0.048, 0.085, 0.62, 7, mats.bark, { pos: [treeX, 0.36, treeZ], rot: [0.06, 0, -0.08] });
  sb.addCylinder(0.028, 0.044, 0.28, 6, mats.bark, { pos: [treeX - 0.08, 0.66, treeZ + 0.05], rot: [0.22, 0, 0.48] });
  sb.addCylinder(0.026, 0.042, 0.26, 6, mats.bark, { pos: [treeX + 0.07, 0.65, treeZ - 0.05], rot: [-0.24, 0, -0.44] });

  // Stone planter urn beside the schoolhouse steps
  sb.add(createUrnPlanterGeo(0.11, 0.22, 8), mats.stoneMasonry, { pos: [-0.82, 0.06, 0.64] });
  sb.add(new THREE.IcosahedronGeometry(0.1, 1), mats.foliageOak, { pos: [-0.82, 0.32, 0.64] });
  sb.add(new THREE.SphereGeometry(0.03, 5, 4), mats.pennantRed, { pos: [-0.82, 0.41, 0.67] });

  sb.buildInto(g, "school-static");

  // Animated 1: Swinging brass school bell suspended inside the open timber belfry
  const bellPivot = new THREE.Group();
  bellPivot.name = "school-bell";
  bellPivot.userData.animated = true;
  bellPivot.position.set(bellX, belfryTopY - 0.03, bellZ);
  const bellB = new StaticMeshBuilder();
  bellB.addBox(0.18, 0.045, 0.05, mats.woodDark, { pos: [0, -0.015, 0] });
  bellB.add(createBellGeo(0.115, 0.22, 10), mats.gold, { pos: [0, -0.02, 0] });
  bellB.add(new THREE.SphereGeometry(0.028, 6, 5), mats.gold, { pos: [0, -0.245, 0] });
  bellB.buildInto(bellPivot, "school-bell-rig");
  g.add(bellPivot);

  // Animated 2: Rotating gilded weathervane & small blue school pennant atop the copper spire
  const vanePivot = new THREE.Group();
  vanePivot.name = "school-vane";
  vanePivot.userData.animated = true;
  vanePivot.position.set(bellX, belfryTopY + 0.68, bellZ);
  const vaneB = new StaticMeshBuilder();
  vaneB.addCylinder(0.012, 0.016, 0.24, 6, mats.gold, { pos: [0, 0.11, 0] });
  vaneB.addBox(0.22, 0.024, 0.02, mats.gold, { pos: [0.02, 0.18, 0] });
  vaneB.addBox(0.16, 0.075, 0.016, mats.pennantBlue, { pos: [0.09, 0.175, 0] });
  vaneB.buildInto(vanePivot, "school-vane-rig");
  g.add(vanePivot);

  // Animated 3: Swaying linden tree foliage canopy & sunlit herb bed blooms
  const canopyGroup = new THREE.Group();
  canopyGroup.name = "school-garden-canopy";
  canopyGroup.userData.animated = true;
  canopyGroup.position.set(treeX, 0.64, treeZ);

  const treeCrownPivot = new THREE.Group();
  const crownB = new StaticMeshBuilder();
  const puffGeo = new THREE.IcosahedronGeometry(0.2, 1);
  crownB.add(puffGeo, mats.foliageOak, { pos: [0, 0.18, 0], scale: [1.18, 0.92, 1.12], keepGeometry: true });
  crownB.add(puffGeo, mats.foliageOakSun, { pos: [0.14, 0.26, 0.08], scale: [0.92, 0.82, 0.88], keepGeometry: true });
  crownB.add(puffGeo, mats.foliageOak, { pos: [-0.15, 0.14, 0.1], scale: [0.88, 0.78, 0.86], keepGeometry: true });
  crownB.add(puffGeo, mats.foliageOak, { pos: [-0.08, 0.24, -0.12], scale: [0.86, 0.82, 0.88], keepGeometry: true });
  crownB.add(puffGeo, mats.foliageOakSun, { pos: [0.02, 0.36, -0.02], scale: [0.76, 0.72, 0.78] });
  crownB.buildInto(treeCrownPivot, "school-linden-crown");
  canopyGroup.add(treeCrownPivot);

  // Swaying botanical herb tufts & colorful flower blossoms in the planter bed
  const herbPivot = new THREE.Group();
  herbPivot.position.set(0.44 - treeX, 0.18 - 0.64, 0.56 - treeZ);
  const herbB = new StaticMeshBuilder();
  const shrubGeo = new THREE.DodecahedronGeometry(0.085, 0);
  const flowerGeo = new THREE.SphereGeometry(0.032, 5, 4);
  const flowerMats = [mats.pennantRed, mats.pennantOchre];
  for (let i = 0; i < 6; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const fx = -0.19 + col * 0.19 + (rng() - 0.5) * 0.03;
    const fz = -0.08 + row * 0.16 + (rng() - 0.5) * 0.03;
    herbB.add(shrubGeo, i % 2 === 0 ? mats.foliageOakSun : mats.foliageOak, {
      pos: [fx, 0.04, fz],
      scale: [1.1, 0.85, 1.05],
      keepGeometry: true,
    });
    herbB.add(flowerGeo, flowerMats[i % flowerMats.length]!, {
      pos: [fx, 0.11, fz],
      keepGeometry: true,
    });
  }
  shrubGeo.dispose();
  flowerGeo.dispose();
  herbB.buildInto(herbPivot, "school-garden-herbs");
  canopyGroup.add(herbPivot);
  g.add(canopyGroup);

  // Animated 4: Pair of sunlit garden butterflies dancing gently above the herb bed
  const butterfliesRoot = new THREE.Group();
  butterfliesRoot.name = "school-butterflies";
  butterfliesRoot.userData.animated = true;
  butterfliesRoot.position.set(0.44, 0.44, 0.56);

  const butterflyRigs: Array<{
    carrier: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    orbitR: number;
    speed: number;
    phase: number;
  }> = [];

  for (let i = 0; i < 2; i++) {
    const carrier = new THREE.Group();
    const wingMat = i === 0 ? mats.pennantOchre : mats.pennantCream;
    const lwGeo = new THREE.BoxGeometry(0.045, 0.008, 0.036);
    lwGeo.translate(-0.022, 0, 0);
    const rwGeo = new THREE.BoxGeometry(0.045, 0.008, 0.036);
    rwGeo.translate(0.022, 0, 0);

    const leftWing = new THREE.Mesh(lwGeo, wingMat);
    const rightWing = new THREE.Mesh(rwGeo, wingMat);
    leftWing.castShadow = false;
    rightWing.castShadow = false;
    leftWing.userData.ignorePick = true;
    rightWing.userData.ignorePick = true;

    carrier.add(leftWing, rightWing);
    butterfliesRoot.add(carrier);
    butterflyRigs.push({
      carrier,
      leftWing,
      rightWing,
      orbitR: i === 0 ? 0.18 : 0.13,
      speed: i === 0 ? 1.35 : -1.75,
      phase: i * 2.4 + seedId * 0.6,
    });
  }
  g.add(butterfliesRoot);

  const applyPose = (timeSec: number): void => {
    // Joyful school bell ringing cadence (gentle continuous swing with harmonic swell)
    const bellAmp = 0.24 + 0.1 * Math.sin(timeSec * 0.55 + seedId);
    bellPivot.rotation.z = Math.sin(timeSec * 2.6 + seedId * 0.7) * bellAmp;

    // Weathervane gently shifts in coastal breeze
    vanePivot.rotation.y = Math.sin(timeSec * 0.95 + seedId * 1.3) * 0.48;

    // Linden canopy & garden blooms sway softly
    treeCrownPivot.rotation.z = Math.sin(timeSec * 1.45 + seedId) * 0.055;
    treeCrownPivot.rotation.x = Math.cos(timeSec * 1.15 + seedId * 0.5) * 0.038;
    herbPivot.rotation.z = Math.sin(timeSec * 2.1 + seedId) * 0.04;

    // Garden butterflies orbit and flutter wings
    for (let i = 0; i < butterflyRigs.length; i++) {
      const b = butterflyRigs[i]!;
      const a = timeSec * b.speed + b.phase;
      b.carrier.position.set(
        Math.cos(a) * b.orbitR,
        Math.sin(timeSec * 2.8 + b.phase) * 0.06 + i * 0.07,
        Math.sin(a * 1.2) * b.orbitR * 0.75,
      );
      b.carrier.rotation.y = -a;
      const flap = 0.25 + Math.abs(Math.sin(timeSec * 12.5 + b.phase)) * 0.72;
      b.leftWing.rotation.z = -flap;
      b.rightWing.rotation.z = flap;
    }
  };
  applyPose(0);

  return {
    group: g,
    animate: applyPose,
  };
}

// ============================================================================
// 2. LIBRARY (3x3) — Ornate arcaded reading hall, reading apse & skylight dome
// ============================================================================
function buildLibrary3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "discovery-library";
  const sb = new StaticMeshBuilder();

  // Grand limestone-bordered cobblestone plaza (3x3 parcel)
  sb.addBox(2.86, 0.1, 2.86, mats.cobble, {
    pos: [0, 0.05, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Elevated classical stone stylobate platform supporting the arcaded reading hall
  const hallZ = -0.06;
  sb.addBox(2.5, 0.16, 2.02, mats.stoneMasonry, { pos: [0, 0.18, hallZ] });
  sb.addBox(2.58, 0.05, 2.1, mats.stoneDark, { pos: [0, 0.275, hallZ] });

  // Ceremonial front limestone staircase along +Z
  sb.addBox(1.38, 0.1, 0.24, mats.stoneMasonry, { pos: [0, 0.18, 1.07] });
  sb.addBox(1.52, 0.07, 0.22, mats.stoneDark, { pos: [0, 0.11, 1.24] });

  const groundY = 0.28;
  const arcadeH = 0.76;

  // ---- Ground-floor wrap-around Renaissance stone arcades (colonnade loggia) ----
  // Front 3-bay grand stone arcade (flanking the central portico)
  const frontArcadeZ = hallZ + 0.86;
  for (const ax of [-0.74, 0, 0.74]) {
    sb.add(createStoneArchwayGeo(0.74, arcadeH, 0.2, 0.125, 0.1), mats.stoneMasonry, {
      pos: [ax, groundY, frontArcadeZ],
    });
  }
  // Slender turned stone arcade columns marking the bay joints
  const colGeo = new THREE.CylinderGeometry(0.068, 0.08, arcadeH - 0.06, 8);
  const colCapGeo = new THREE.BoxGeometry(0.18, 0.07, 0.18);
  for (const cx of [-1.11, -0.37, 0.37, 1.11]) {
    sb.add(colGeo, mats.plasterPlain, { pos: [cx, groundY + arcadeH * 0.48, frontArcadeZ + 0.04], keepGeometry: true });
    sb.add(colCapGeo, mats.stoneDark, { pos: [cx, groundY + arcadeH - 0.02, frontArcadeZ + 0.04], keepGeometry: true });
  }

  // Left & right flanking 3-bay open stone arcades
  for (const sideX of [-1.12, 1.12]) {
    for (const sz of [-0.56, 0, 0.56]) {
      sb.add(createStoneArchwayGeo(0.56, arcadeH, 0.18, 0.1, 0.09), mats.stoneMasonry, {
        pos: [sideX, groundY, hallZ + sz],
        rot: [0, Math.PI / 2, 0],
      });
    }
    for (const cz of [-0.84, -0.28, 0.28, 0.84]) {
      sb.add(colGeo, mats.plasterPlain, {
        pos: [sideX + (sideX > 0 ? 0.04 : -0.04), groundY + arcadeH * 0.48, hallZ + cz],
        keepGeometry: true,
      });
    }
  }
  colGeo.dispose();
  colCapGeo.dispose();

  // Recessed inner reading hall cloister walls with deep warm glowing lancet windows & double oak portal
  sb.addBox(1.94, arcadeH, 1.44, mats.stoneDark, { pos: [0, groundY + arcadeH * 0.5, hallZ - 0.02] });
  // Carved oak double library doors + golden transom fanlight (clean Z layering)
  sb.addBox(0.42, 0.58, 0.06, mats.woodDark, { pos: [0, groundY + 0.29, hallZ + 0.72] });
  sb.addBox(0.34, 0.5, 0.04, mats.woodPlank, { pos: [0, groundY + 0.29, hallZ + 0.755] });
  sb.addBox(0.035, 0.52, 0.03, mats.gold, { pos: [0, groundY + 0.29, hallZ + 0.778] });
  sb.addBox(0.32, 0.16, 0.05, mats.windowGlow, { pos: [0, groundY + 0.64, hallZ + 0.74], castShadow: false });
  for (const wx of [-0.74, 0.74]) {
    sb.addBox(0.32, 0.48, 0.08, mats.windowGlow, { pos: [wx, groundY + 0.42, hallZ + 0.71], castShadow: false });
  }
  for (const sideX of [-0.98, 0.98]) {
    for (const wz of [-0.54, 0, 0.54]) {
      sb.addBox(0.08, 0.44, 0.26, mats.windowGlow, {
        pos: [sideX, groundY + 0.42, hallZ + wz],
        castShadow: false,
      });
    }
  }

  // ---- Projecting Classical Front Portico with Paired Columns & Triangular Pediment ----
  const porticoZ = hallZ + 1.06;
  sb.addBox(1.06, 0.08, 0.36, mats.stoneMasonry, { pos: [0, groundY + 0.02, porticoZ - 0.06] });
  for (const px of [-0.42, -0.28, 0.28, 0.42]) {
    sb.addCylinder(0.056, 0.068, arcadeH + 0.04, 8, mats.plasterPlain, {
      pos: [px, groundY + arcadeH * 0.52, porticoZ],
    });
    sb.addBox(0.14, 0.06, 0.14, mats.stoneDark, { pos: [px, groundY + 0.06, porticoZ] });
    sb.addBox(0.14, 0.06, 0.14, mats.gold, { pos: [px, groundY + arcadeH + 0.03, porticoZ] });
  }
  // Portico entablature frieze & carved triangular pediment with golden laurel medallion
  sb.addBox(1.12, 0.11, 0.44, mats.stoneMasonry, { pos: [0, groundY + arcadeH + 0.1, porticoZ - 0.08] });
  sb.add(createPedimentGeo(1.18, 0.42, 0.42), mats.stoneMasonry, {
    pos: [0, groundY + arcadeH + 0.15, porticoZ - 0.08],
  });
  sb.add(createPedimentGeo(0.92, 0.3, 0.45), mats.plasterPlain, {
    pos: [0, groundY + arcadeH + 0.18, porticoZ - 0.08],
  });
  // Gilded circular book-seal medallion in the pediment tympanum
  sb.addCylinder(0.095, 0.095, 0.05, 10, mats.gold, {
    pos: [0, groundY + arcadeH + 0.29, porticoZ + 0.14],
    rot: [Math.PI / 2, 0, 0],
  });
  // Compact slate saddle roof behind the portico pediment (ridge sits cleanly below the upper rose oculus)
  const porticoRoof = createBellCastGableRoofParts(0.38, 1.06, 0.24, 0.05, 0.055);
  sb.add(porticoRoof.shell, mats.roofSlate, {
    pos: [0, groundY + arcadeH + 0.14, porticoZ - 0.12],
    rot: [0, Math.PI / 2, 0],
  });
  porticoRoof.gable.dispose();

  // ---- Semicircular Rear Reading Apse / Rotunda (breaks rectangular silhouette cleanly!) ----
  const apseZ = hallZ - 0.84;
  sb.addCylinder(0.56, 0.58, arcadeH + 0.12, 12, mats.stoneMasonry, {
    pos: [0, groundY + (arcadeH + 0.12) * 0.5, apseZ],
  });
  sb.addCylinder(0.6, 0.59, 0.07, 12, mats.stoneDark, {
    pos: [0, groundY + arcadeH + 0.12, apseZ],
  });
  // Upper apse drum with radial glowing arched reading windows
  const apseUpperY = groundY + arcadeH + 0.12;
  sb.addCylinder(0.52, 0.53, 0.64, 12, mats.plasterPlain, {
    pos: [0, apseUpperY + 0.32, apseZ],
  });
  for (const ang of [-Math.PI * 0.72, Math.PI, Math.PI * 0.72]) {
    const r = 0.52;
    addArchedWindow(
      sb,
      mats,
      Math.sin(ang) * r,
      apseUpperY + 0.12,
      apseZ + Math.cos(ang) * r,
      ang,
      0.26,
      0.4,
      mats.stoneDark,
    );
  }
  // Curved patinated copper apse half-dome cap
  sb.add(
    createArchDomeShellGeo(0.55, 0.48, 0.02, Math.PI - 0.02, Math.PI * 0.48, Math.PI, 10, 6),
    mats.copperPatina,
    { pos: [0, apseUpperY + 0.64, apseZ] },
  );

  // ---- Piano Nobile: Ornate Upper Reading Hall & Clerestory Gallery ----
  const beltY = groundY + arcadeH;
  sb.addBox(2.46, 0.09, 1.9, mats.stoneDark, { pos: [0, beltY + 0.04, hallZ] });
  const upperY = beltY + 0.08;
  const upperH = 0.72;

  sb.addBox(2.2, upperH, 1.62, mats.plasterPlain, { pos: [0, upperY + upperH * 0.5, hallZ] });

  // Dressed stone pilasters & golden scroll capitals along front and back
  for (const px of [-1.06, -0.44, 0.44, 1.06]) {
    sb.addBox(0.14, upperH + 0.02, 0.14, mats.stoneMasonry, { pos: [px, upperY + upperH * 0.5, hallZ + 0.78] });
    sb.addBox(0.14, upperH + 0.02, 0.14, mats.stoneMasonry, { pos: [px, upperY + upperH * 0.5, hallZ - 0.78] });
    sb.addBox(0.17, 0.05, 0.17, mats.gold, { pos: [px, upperY + upperH - 0.02, hallZ + 0.78] });
  }

  // Tall arched luminous reading-room windows on front & flanks
  for (const wx of [-0.75, 0.75]) {
    addArchedWindow(sb, mats, wx, upperY + 0.12, hallZ + 0.81, 0, 0.34, 0.48, mats.stoneDark);
  }
  // Grand circular rose-oculus window centered cleanly above the front portico ridge
  const roseY = upperY + 0.46;
  const roseRim = new THREE.TorusGeometry(0.14, 0.028, 6, 12);
  sb.add(roseRim, mats.stoneDark, { pos: [0, roseY, hallZ + 0.82] });
  sb.addCylinder(0.128, 0.128, 0.036, 12, mats.windowGlow, {
    pos: [0, roseY, hallZ + 0.81],
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
  });
  // Flanking tall arched side windows
  for (const sideX of [-1.1, 1.1]) {
    const rotY = sideX > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (const wz of [-0.42, 0.42]) {
      addArchedWindow(sb, mats, sideX, upperY + 0.12, hallZ + wz, rotY, 0.32, 0.46, mats.stoneDark);
    }
  }

  // Upper dentil cornice + low gilded roofline parapet accents
  const roofY = upperY + upperH;
  sb.addBox(2.38, 0.09, 1.8, mats.stoneDark, { pos: [0, roofY + 0.04, hallZ] });

  // ---- Sweeping Bell-Cast Slate-Blue Mansard/Hipped Roof & Central Octagonal Skylight Dome ----
  sb.add(createHippedRoofGeo(2.46, 1.88, 0.62, 0.42, 0.42, 0.1), mats.roofSlate, {
    pos: [0, roofY + 0.08, hallZ],
  });
  // Gilded crest rail crowning the flat mansard deck
  sb.addBox(1.56, 0.055, 0.055, mats.gold, { pos: [0, roofY + 0.72, hallZ + 0.48] });
  sb.addBox(1.56, 0.055, 0.055, mats.gold, { pos: [0, roofY + 0.72, hallZ - 0.48] });
  sb.addBox(0.055, 0.055, 0.98, mats.gold, { pos: [-0.78, roofY + 0.72, hallZ] });
  sb.addBox(0.055, 0.055, 0.98, mats.gold, { pos: [0.78, roofY + 0.72, hallZ] });

  // Twin side gable dormers illuminating the upper manuscript shelves
  for (const dx of [-0.74, 0.74]) {
    sb.addBox(0.32, 0.28, 0.34, mats.plasterPlain, { pos: [dx, roofY + 0.26, hallZ + 0.62] });
    sb.addBox(0.16, 0.18, 0.05, mats.windowGlow, { pos: [dx, roofY + 0.26, hallZ + 0.8], castShadow: false });
    sb.add(createPedimentGeo(0.4, 0.2, 0.4), mats.copperPatina, { pos: [dx, roofY + 0.39, hallZ + 0.62] });
  }

  // Luminous Central Octagonal Reading-Hall Skylight Lantern & Ribbed Patinated Copper Dome
  const lanternY = roofY + 0.58;
  sb.addCylinder(0.56, 0.6, 0.12, 8, mats.stoneMasonry, { pos: [0, lanternY + 0.06, hallZ] });
  sb.addCylinder(0.5, 0.52, 0.34, 8, mats.plasterPlain, { pos: [0, lanternY + 0.28, hallZ] });
  // Eight glowing clerestory skylight windows + corner pilasters around the octagonal drum
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    sb.addBox(0.18, 0.22, 0.06, mats.windowGlow, {
      pos: [sa * 0.48, lanternY + 0.28, hallZ + ca * 0.48],
      rot: [0, a, 0],
      castShadow: false,
    });
    const pa = a + Math.PI / 8;
    sb.addBox(0.075, 0.36, 0.075, mats.stoneDark, {
      pos: [Math.sin(pa) * 0.5, lanternY + 0.28, hallZ + Math.cos(pa) * 0.5],
      rot: [0, pa, 0],
    });
  }
  sb.addCylinder(0.56, 0.54, 0.07, 8, mats.stoneDark, { pos: [0, lanternY + 0.47, hallZ] });

  // Sculpted ribbed patinated copper dome crowning the reading hall skylight
  const domeBaseY = lanternY + 0.49;
  const domePts = [
    new THREE.Vector2(0.54, 0),
    new THREE.Vector2(0.52, 0.12),
    new THREE.Vector2(0.44, 0.25),
    new THREE.Vector2(0.3, 0.37),
    new THREE.Vector2(0.14, 0.44),
    new THREE.Vector2(0.06, 0.49),
    new THREE.Vector2(0, 0.51),
  ];
  sb.add(new THREE.LatheGeometry(domePts, 12), mats.copperPatina, { pos: [0, domeBaseY, hallZ] });
  // Gilded dome ribs & crown collar
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    const ribGeo = new THREE.TorusGeometry(0.51, 0.017, 5, 12, Math.PI);
    sb.add(ribGeo, mats.gold, { pos: [0, domeBaseY + 0.01, hallZ], rot: [0, a, 0], scale: [1, 0.88, 1] });
  }
  sb.addCylinder(0.095, 0.125, 0.07, 8, mats.gold, { pos: [0, domeBaseY + 0.51, hallZ] });

  // ---- Forecourt Scholarly Furnishings (Urns, Globe Pedestal & Open Book Lectern) ----
  const urnGeo = createUrnPlanterGeo(0.13, 0.28, 10);
  const urnPositions: ReadonlyArray<readonly [number, number]> = [
    [-0.68, 1.24],
    [0.68, 1.24],
  ];
  for (const [ux, uz] of urnPositions) {
    sb.add(urnGeo, mats.stoneMasonry, { pos: [ux, 0.1, uz], keepGeometry: true });
  }
  urnGeo.dispose();

  // Right forecourt sculpted limestone pedestal for the rotating scholar's globe
  const globeX = 1.08;
  const globeZ = 1.08;
  sb.addCylinder(0.16, 0.2, 0.08, 8, mats.stoneDark, { pos: [globeX, 0.14, globeZ] });
  sb.addCylinder(0.11, 0.13, 0.36, 8, mats.stoneMasonry, { pos: [globeX, 0.36, globeZ] });
  sb.addCylinder(0.16, 0.12, 0.07, 8, mats.stoneDark, { pos: [globeX, 0.56, globeZ] });
  // Brass meridian cradle around the globe (aligned with 20-deg globe axial tilt)
  const cradleGeo = new THREE.TorusGeometry(0.175, 0.016, 5, 14, Math.PI);
  sb.add(cradleGeo, mats.gold, { pos: [globeX, 0.77, globeZ], rot: [0, 0, -Math.PI / 2 + 0.34] });
  sb.addCylinder(0.012, 0.012, 0.36, 6, mats.gold, {
    pos: [globeX, 0.77, globeZ],
    rot: [0, 0, 0.34],
  });

  // Left forecourt carved oak scholar's reading lectern with open illuminated tome & stacked books
  const lecX = -1.08;
  const lecZ = 1.08;
  sb.addCylinder(0.15, 0.18, 0.08, 8, mats.stoneDark, { pos: [lecX, 0.14, lecZ] });
  sb.addBox(0.12, 0.38, 0.12, mats.woodDark, { pos: [lecX, 0.35, lecZ] });
  sb.addBox(0.36, 0.04, 0.26, mats.woodPlank, { pos: [lecX, 0.56, lecZ], rot: [0.32, 0.28, 0] });
  addOpenBook(sb, mats, lecX, 0.585, lecZ, 0.28, 0.32, mats.pennantBlue, 1.05);
  // Neat stack of bound volumes beside the lectern base
  sb.addBox(0.18, 0.045, 0.14, mats.pennantRed, { pos: [lecX + 0.18, 0.125, lecZ + 0.12], rot: [0, 0.2, 0] });
  sb.addBox(0.17, 0.042, 0.13, mats.pennantBlue, { pos: [lecX + 0.18, 0.168, lecZ + 0.12], rot: [0, -0.1, 0] });
  sb.addBox(0.16, 0.04, 0.12, mats.pennantOchre, { pos: [lecX + 0.18, 0.208, lecZ + 0.12], rot: [0, 0.35, 0] });

  // Gilded wall banner brackets aligned cleanly to the dressed stone pilasters (±1.06, ±0.44), clear of arched windows (±0.75)
  const bannerAnchors: ReadonlyArray<readonly [number, number, number, THREE.Material]> = [
    [-1.06, upperY + 0.56, hallZ + 0.94, mats.pennantBlue],
    [-0.44, upperY + 0.56, hallZ + 0.94, mats.pennantRed],
    [0.44, upperY + 0.56, hallZ + 0.94, mats.pennantRed],
    [1.06, upperY + 0.56, hallZ + 0.94, mats.pennantBlue],
  ];
  for (const [bx, by, bz] of bannerAnchors) {
    sb.addBox(0.24, 0.03, 0.03, mats.gold, { pos: [bx, by, bz] });
    sb.addBox(0.025, 0.025, 0.16, mats.gold, { pos: [bx, by, bz - 0.08] });
  }

  sb.buildInto(g, "library-static");

  // Animated 1: Rotating gilded solar-compass / armillary finial atop the reading hall dome
  const finialPivot = new THREE.Group();
  finialPivot.name = "library-lantern-finial";
  finialPivot.userData.animated = true;
  finialPivot.position.set(0, domeBaseY + 0.54, hallZ);
  const finB = new StaticMeshBuilder();
  finB.addCylinder(0.016, 0.022, 0.36, 6, mats.gold, { pos: [0, 0.18, 0] });
  finB.add(new THREE.TorusGeometry(0.13, 0.015, 5, 14), mats.gold, { pos: [0, 0.2, 0] });
  finB.add(new THREE.TorusGeometry(0.13, 0.015, 5, 14), mats.gold, { pos: [0, 0.2, 0], rot: [0, Math.PI / 2, 0] });
  finB.add(new THREE.SphereGeometry(0.045, 8, 6), mats.gold, { pos: [0, 0.2, 0] });
  finB.add(new THREE.OctahedronGeometry(0.048, 0), mats.gold, { pos: [0, 0.38, 0] });
  finB.buildInto(finialPivot, "library-finial-rig");
  g.add(finialPivot);

  // Animated 2: Four scholarly academy banners gently fluttering on the upper facade
  const bannersRoot = new THREE.Group();
  bannersRoot.name = "library-banners";
  bannersRoot.userData.animated = true;
  const bannerPivots: THREE.Group[] = [];

  for (let i = 0; i < bannerAnchors.length; i++) {
    const [bx, by, bz, bmat] = bannerAnchors[i]!;
    const pivot = new THREE.Group();
    pivot.position.set(bx, by - 0.01, bz);
    const bnb = new StaticMeshBuilder();
    const bannerShape = new THREE.Shape();
    bannerShape.moveTo(-0.09, 0);
    bannerShape.lineTo(0.09, 0);
    bannerShape.lineTo(0.09, -0.46);
    bannerShape.lineTo(0, -0.59);
    bannerShape.lineTo(-0.09, -0.46);
    bannerShape.closePath();
    const clothGeo = new THREE.ExtrudeGeometry(bannerShape, { depth: 0.016, bevelEnabled: false });
    clothGeo.translate(0, 0, -0.008);
    bnb.add(clothGeo, bmat);
    bnb.addBox(0.19, 0.055, 0.026, mats.gold, { pos: [0, -0.22, 0] });
    bnb.buildInto(pivot, `library-banner-${i}`);
    bannersRoot.add(pivot);
    bannerPivots.push(pivot);
  }
  g.add(bannersRoot);

  // Animated 3: Serenely spinning tilted scholar's terrestrial/celestial globe in the forecourt
  const globeRoot = new THREE.Group();
  globeRoot.name = "library-globe";
  globeRoot.userData.animated = true;
  globeRoot.position.set(globeX, 0.77, globeZ);
  globeRoot.rotation.z = 0.34; // Classic 20-degree axial tilt
  const globeSpin = new THREE.Group();
  const gb = new StaticMeshBuilder();
  gb.add(new THREE.SphereGeometry(0.145, 12, 9), mats.copperPatina);
  // Gilded brass equator & prime meridian bands so spin reads clearly at all zoom levels
  gb.add(new THREE.TorusGeometry(0.148, 0.012, 5, 14), mats.gold, { rot: [Math.PI / 2, 0, 0] });
  gb.add(new THREE.TorusGeometry(0.148, 0.011, 5, 14), mats.gold);
  // Stylized golden landmass/constellation medallions on the globe surface
  gb.add(new THREE.SphereGeometry(0.042, 6, 5), mats.pennantOchre, { pos: [0.12, 0.05, 0.04], scale: [0.6, 1.1, 1.2] });
  gb.add(new THREE.SphereGeometry(0.038, 6, 5), mats.pennantOchre, { pos: [-0.11, -0.04, -0.06], scale: [0.7, 1.0, 1.1] });
  gb.add(new THREE.SphereGeometry(0.034, 6, 5), mats.pennantCream, { pos: [0.02, 0.08, -0.11], scale: [1.1, 0.8, 0.6] });
  gb.buildInto(globeSpin, "library-globe-rig");
  globeRoot.add(globeSpin);
  g.add(globeRoot);

  // Animated 4: Flanking classical courtyard laurel topiaries gently swaying in the breeze
  const foliageRoot = new THREE.Group();
  foliageRoot.name = "library-courtyard-foliage";
  foliageRoot.userData.animated = true;
  const topiaryPivots: THREE.Group[] = [];

  for (let i = 0; i < urnPositions.length; i++) {
    const [ux, uz] = urnPositions[i]!;
    const pivot = new THREE.Group();
    pivot.position.set(ux, 0.36, uz);
    const tb = new StaticMeshBuilder();
    tb.addCylinder(0.025, 0.032, 0.14, 6, mats.bark, { pos: [0, 0.07, 0] });
    tb.add(new THREE.IcosahedronGeometry(0.14, 1), mats.foliagePineDark, { pos: [0, 0.22, 0], scale: [1, 1.15, 1] });
    tb.add(new THREE.IcosahedronGeometry(0.095, 1), mats.foliagePineLight, { pos: [0, 0.42, 0], scale: [1, 1.2, 1] });
    tb.buildInto(pivot, `library-topiary-${i}`);
    foliageRoot.add(pivot);
    topiaryPivots.push(pivot);
  }
  g.add(foliageRoot);

  const applyPose = (timeSec: number): void => {
    finialPivot.rotation.y = timeSec * 0.42 + seedId * 0.5;
    globeSpin.rotation.y = timeSec * 0.65 + seedId * 0.9;

    for (let i = 0; i < bannerPivots.length; i++) {
      const bp = bannerPivots[i]!;
      // Gentle plumb-hanging outward flutter (-1°..-4°) clear of masonry
      bp.rotation.x = -0.02 - (0.5 + 0.5 * Math.sin(timeSec * 2.9 + seedId + i * 0.85)) * 0.05;
      bp.rotation.z = Math.cos(timeSec * 1.9 + i * 1.1) * 0.035;
    }
    for (let i = 0; i < topiaryPivots.length; i++) {
      const tp = topiaryPivots[i]!;
      tp.rotation.z = Math.sin(timeSec * 1.6 + seedId + i * 1.4) * 0.045;
      tp.rotation.x = Math.cos(timeSec * 1.2 + i) * 0.03;
    }
  };
  applyPose(0);

  return {
    group: g,
    animate: applyPose,
  };
}

// ============================================================================
// 3. OBSERVATORY (3x3) — Dramatic capstone monument: opening copper dome,
//    gleaming brass telescope pointed at sky, & grand brass armillary sphere
// ============================================================================
function buildObservatory3D(mats: PaintedMaterialBank, seedId: number): AnimatedModel {
  const g = new THREE.Group();
  g.name = "discovery-observatory";
  const sb = new StaticMeshBuilder();

  // ---- Octagonal Dressed-Stone Bastion Plaza with Inlaid Golden Meridian Compass ----
  sb.addCylinder(1.44, 1.48, 0.14, 8, mats.stoneDark, {
    pos: [0, 0.07, 0],
    rot: [0, Math.PI / 8, 0],
    castShadow: false,
    receiveShadow: true,
  });
  sb.addCylinder(1.36, 1.38, 0.04, 8, mats.cobble, {
    pos: [0, 0.14, 0],
    rot: [0, Math.PI / 8, 0],
    castShadow: false,
    receiveShadow: true,
  });

  // Inlaid flush golden compass-rose meridian ring & cardinal rays on the plaza deck
  const compassRingGeo = new THREE.TorusGeometry(1.16, 0.022, 4, 16);
  compassRingGeo.rotateX(Math.PI / 2);
  sb.add(compassRingGeo, mats.gold, { pos: [0, 0.162, 0], castShadow: false });
  for (let i = 0; i < 4; i++) {
    sb.addBox(0.032, 0.015, 2.34, mats.gold, {
      pos: [0, 0.16, 0],
      rot: [0, (i * Math.PI) / 4, 0],
      castShadow: false,
    });
  }

  // Ceremonial front limestone steps descending along +Z
  sb.addBox(0.92, 0.1, 0.24, mats.stoneMasonry, { pos: [-0.14, 0.1, 1.24] });
  sb.addBox(1.06, 0.07, 0.18, mats.stoneDark, { pos: [-0.14, 0.045, 1.36] });

  // ---- Monumental Two-Stage Circular Stone Observatory Rotunda ----
  const rx = -0.14;
  const rz = -0.16;

  // Stepped circular ashlar plinth
  sb.addCylinder(0.94, 1.0, 0.24, 14, mats.stoneDark, { pos: [rx, 0.26, rz] });
  sb.addCylinder(0.89, 0.92, 0.06, 14, mats.stoneMasonry, { pos: [rx, 0.4, rz] });

  // Gracefully battered circular lower rotunda shaft (LatheGeometry with cornice bands)
  const rotundaPts = [
    new THREE.Vector2(0.88, 0.42),
    new THREE.Vector2(0.85, 0.96),
    new THREE.Vector2(0.88, 1.02),
    new THREE.Vector2(0.84, 1.08),
    new THREE.Vector2(0.8, 1.66),
    new THREE.Vector2(0.84, 1.72),
    new THREE.Vector2(0.8, 1.78),
    new THREE.Vector2(0.78, 2.12),
    new THREE.Vector2(0.83, 2.16),
  ];
  sb.add(new THREE.LatheGeometry(rotundaPts, 14), mats.stoneMasonry, { pos: [rx, 0, rz] });

  // Eight sculpted vertical stone buttress pilasters gripping the lower rotunda drum
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pr = 0.84;
    sb.addBox(0.13, 1.64, 0.15, mats.stoneDark, {
      pos: [rx + Math.sin(a) * pr, 1.24, rz + Math.cos(a) * pr],
      rot: [0, a, 0],
    });
  }

  // Grand arched stone observatory entrance portal projecting cleanly outside the battered drum (r=0.88)
  sb.add(createStoneArchwayGeo(0.58, 0.72, 0.24, 0.11, 0.1), mats.stoneDark, {
    pos: [rx, 0.36, rz + 0.90],
  });
  sb.addBox(0.36, 0.56, 0.08, mats.woodDark, { pos: [rx, 0.64, rz + 0.88] });
  sb.addBox(0.24, 0.18, 0.06, mats.windowGlow, { pos: [rx, 0.84, rz + 0.91], castShadow: false });
  // Flanking brass-capped stone entrance lanterns
  for (const lx of [-0.36, 0.36]) {
    sb.addBox(0.12, 0.34, 0.12, mats.stoneMasonry, { pos: [rx + lx, 0.32, rz + 1.04] });
    sb.addCylinder(0.048, 0.042, 0.12, 6, mats.windowGlow, {
      pos: [rx + lx, 0.54, rz + 1.04],
      castShadow: false,
    });
    sb.addCone(0.068, 0.07, 6, mats.copperPatina, { pos: [rx + lx, 0.63, rz + 1.04] });
  }

  // Tall glowing arched observatory windows around the mid-tower stage
  for (const ang of [-0.65, 0.65, 2.05, Math.PI, -2.05]) {
    addArchedWindow(
      sb,
      mats,
      rx + Math.sin(ang) * 0.8,
      1.18,
      rz + Math.cos(ang) * 0.8,
      ang,
      0.26,
      0.46,
      mats.stoneDark,
    );
  }

  // ---- Corbelled Circular Upper Observation Gallery Deck & Ornate Balustrade ----
  const galleryY = 2.16;
  sb.addCylinder(1.03, 0.96, 0.09, 14, mats.stoneDark, { pos: [rx, galleryY, rz] });
  sb.addCylinder(0.99, 0.99, 0.04, 14, mats.woodPlank, { pos: [rx, galleryY + 0.05, rz] });

  // 12 carved stone corbel brackets underneath + 12 balustrade stanchions above
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    // Angled corbel bracket supporting the overhanging deck
    sb.addBox(0.075, 0.24, 0.14, mats.stoneDark, {
      pos: [rx + sa * 0.88, galleryY - 0.13, rz + ca * 0.88],
      rot: [0, a, 0],
    });
    // Balustrade post
    sb.addCylinder(0.026, 0.032, 0.26, 5, mats.stoneMasonry, {
      pos: [rx + sa * 0.97, galleryY + 0.19, rz + ca * 0.97],
    });
  }
  const galleryRail = new THREE.TorusGeometry(0.97, 0.028, 5, 16);
  galleryRail.rotateX(Math.PI / 2);
  sb.add(galleryRail, mats.gold, { pos: [rx, galleryY + 0.32, rz] });

  // ---- Upper Rotunda Drum with Brass-Rimmed Oculus Windows & Azimuth Gear Track ----
  const upperDrumY = galleryY + 0.07;
  sb.addCylinder(0.76, 0.78, 0.68, 14, mats.plasterPlain, { pos: [rx, upperDrumY + 0.34, rz] });
  // Six circular brass-rimmed porthole/oculus windows around the upper drum
  const oculusRimGeo = new THREE.TorusGeometry(0.115, 0.022, 4, 10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    sb.add(oculusRimGeo, mats.gold, {
      pos: [rx + sa * 0.765, upperDrumY + 0.36, rz + ca * 0.765],
      rot: [0, a, 0],
      keepGeometry: true,
    });
    sb.addCylinder(0.1, 0.1, 0.04, 8, mats.windowGlow, {
      pos: [rx + sa * 0.77, upperDrumY + 0.36, rz + ca * 0.77],
      rot: [Math.PI / 2, 0, -a],
      castShadow: false,
    });
  }
  oculusRimGeo.dispose();

  // Heavy molded stone cornice + gleaming brass azimuth dome track ring
  const domePivotY = upperDrumY + 0.72;
  sb.addCylinder(0.86, 0.8, 0.1, 14, mats.stoneDark, { pos: [rx, domePivotY - 0.04, rz] });
  const azimuthRing = new THREE.TorusGeometry(0.84, 0.032, 5, 16);
  azimuthRing.rotateX(Math.PI / 2);
  sb.add(azimuthRing, mats.gold, { pos: [rx, domePivotY + 0.015, rz] });
  // Dark interior observatory chamber floor seated cleanly beneath cornice top
  sb.addCylinder(0.72, 0.72, 0.05, 12, mats.woodDark, {
    pos: [rx, domePivotY - 0.045, rz],
    castShadow: false,
  });

  // ---- Curved West Scholar's Chart-Room Annex (adds rich asymmetric silhouette!) ----
  const ax = -0.96;
  const az = -0.26;
  sb.addBox(0.62, 0.24, 0.78, mats.stoneDark, { pos: [ax, 0.26, az] });
  sb.addBox(0.56, 0.88, 0.72, mats.plasterFachwerk, { pos: [ax, 0.82, az] });
  addArchedWindow(sb, mats, ax, 0.62, az + 0.36, 0, 0.28, 0.4, mats.stoneDark);
  addArchedWindow(sb, mats, ax - 0.28, 0.62, az, -Math.PI / 2, 0.28, 0.4, mats.stoneDark);
  // Steep hipped slate roof over chart room + stone chimney
  sb.add(createHippedRoofGeo(0.68, 0.84, 0.48, 0.16, 0.24, 0.08), mats.roofSlate, {
    pos: [ax, 1.26, az],
  });
  sb.addBox(0.18, 0.48, 0.18, mats.stoneMasonry, { pos: [ax - 0.12, 1.62, az - 0.16] });
  sb.addBox(0.22, 0.05, 0.22, mats.stoneDark, { pos: [ax - 0.12, 1.88, az - 0.16] });

  // ---- East Celestial Instrument Bastion Platform & Sculpted Armillary Pedestal ----
  const bx = 0.86;
  const bz = 0.62;
  sb.addCylinder(0.46, 0.5, 0.38, 12, mats.stoneMasonry, { pos: [bx, 0.33, bz] });
  sb.addCylinder(0.49, 0.47, 0.06, 12, mats.stoneDark, { pos: [bx, 0.54, bz] });
  // Low circular stone bastion rim & connecting stone steps from main plaza
  const bastionRim = new THREE.TorusGeometry(0.44, 0.032, 5, 16);
  bastionRim.rotateX(Math.PI / 2);
  sb.add(bastionRim, mats.stoneMasonry, { pos: [bx, 0.6, bz] });
  sb.addBox(0.32, 0.22, 0.28, mats.stoneMasonry, { pos: [0.46, 0.24, 0.54], rot: [0, 0.45, 0] });

  // Sculpted octagonal limestone pedestal supporting the grand brass armillary sphere
  sb.addCylinder(0.2, 0.24, 0.1, 8, mats.stoneDark, { pos: [bx, 0.61, bz] });
  sb.addCylinder(0.14, 0.17, 0.38, 8, mats.stoneMasonry, { pos: [bx, 0.85, bz] });
  sb.addCylinder(0.22, 0.16, 0.08, 8, mats.stoneDark, { pos: [bx, 1.07, bz] });
  // Fixed outer bronze horizon ring & lower meridian support cradle for the armillary sphere
  const armCenterY = 1.48;
  const horRing = new THREE.TorusGeometry(0.37, 0.02, 5, 16);
  horRing.rotateX(Math.PI / 2);
  sb.add(horRing, mats.gold, { pos: [bx, armCenterY, bz] });
  // Four curved/angled brass support arms holding the horizon ring from the pedestal capital
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    sb.addBox(0.028, 0.44, 0.028, mats.gold, {
      pos: [bx + Math.sin(a) * 0.24, 1.28, bz + Math.cos(a) * 0.24],
      rot: [0, a, 0.48],
    });
  }

  sb.buildInto(g, "observatory-static");

  // ============================================================================
  // Animated 1: Rotating Opening Patinated Copper Dome + Skyward Brass Telescope
  // ============================================================================
  const domeTurret = new THREE.Group();
  domeTurret.name = "observatory-dome";
  domeTurret.userData.animated = true;
  domeTurret.position.set(rx, domePivotY, rz);

  // Slit geometry parameters (wide front-to-zenith observing slot along alpha = PI/2)
  const domeR = 0.84;
  const domeInnerR = 0.77;
  const slitHalfAlpha = 0.3; // ~0.50-unit-wide open skyward observing slit!

  const domeShellBuilder = new StaticMeshBuilder();
  // Base rotating brass-and-copper azimuth collar
  domeShellBuilder.addCylinder(0.845, 0.855, 0.09, 14, mats.copperPatina, { pos: [0, 0.04, 0] });
  // Right copper dome cheek (alpha: 0.03 .. PI/2 - slitHalfAlpha)
  domeShellBuilder.add(
    createArchDomeShellGeo(domeR, domeInnerR, 0.03, Math.PI * 0.5 - slitHalfAlpha, 0, Math.PI, 6, 8),
    mats.copperPatina,
  );
  // Left copper dome cheek (alpha: PI/2 + slitHalfAlpha .. PI - 0.03)
  domeShellBuilder.add(
    createArchDomeShellGeo(domeR, domeInnerR, Math.PI * 0.5 + slitHalfAlpha, Math.PI - 0.03, 0, Math.PI, 6, 8),
    mats.copperPatina,
  );
  // Rear copper bridge closing the back third of the slit (beta: 0.64*PI .. PI)
  domeShellBuilder.add(
    createArchDomeShellGeo(
      domeR,
      domeInnerR,
      Math.PI * 0.5 - slitHalfAlpha - 0.02,
      Math.PI * 0.5 + slitHalfAlpha + 0.02,
      Math.PI * 0.64,
      Math.PI,
      3,
      4,
    ),
    mats.copperPatina,
  );
  // Sculpted brass slit edge guide rails & decorative copper dome seam ribs
  for (const sgn of [-1, 1] as const) {
    const railX = sgn * domeR * Math.sin(slitHalfAlpha);
    const railR = domeR * Math.cos(slitHalfAlpha) + 0.015;
    const archRail = new THREE.TorusGeometry(railR, 0.022, 4, 14, Math.PI);
    archRail.rotateY(Math.PI / 2);
    domeShellBuilder.add(archRail, mats.gold, { pos: [railX, 0, 0] });
  }
  // Curved brass crown meridian spire & celestial star finial perched on the rear dome crest
  domeShellBuilder.addCylinder(0.024, 0.04, 0.72, 6, mats.gold, {
    pos: [0, domeR + 0.24, -0.34],
    rot: [-0.28, 0, 0],
  });
  domeShellBuilder.add(new THREE.OctahedronGeometry(0.085, 0), mats.gold, {
    pos: [0, domeR + 0.62, -0.45],
  });
  domeShellBuilder.add(new THREE.TorusGeometry(0.11, 0.014, 4, 12), mats.gold, {
    pos: [0, domeR + 0.62, -0.45],
    rot: [0.4, 0.4, 0],
  });

  // Interior wooden & brass telescope fork pier rising inside the dome center
  domeShellBuilder.addCylinder(0.14, 0.2, 0.42, 8, mats.stoneDark, { pos: [0, 0.21, 0] });
  domeShellBuilder.addBox(0.32, 0.07, 0.16, mats.gold, { pos: [0, 0.44, 0] });
  domeShellBuilder.addBox(0.06, 0.36, 0.12, mats.gold, { pos: [-0.14, 0.6, 0] });
  domeShellBuilder.addBox(0.06, 0.36, 0.12, mats.gold, { pos: [0.14, 0.6, 0] });
  domeShellBuilder.buildInto(domeTurret, "observatory-dome-shell");

  // Curved Twin Patinated Copper Dome Shutters (glide apart smoothly over the dome cheeks!)
  const shutterR = domeR + 0.036;
  const shutterInnerR = domeR + 0.008;

  const shutterRight = new THREE.Group();
  shutterRight.name = "observatory-shutter-right";
  shutterRight.userData.animated = true;
  const srB = new StaticMeshBuilder();
  srB.add(
    createArchDomeShellGeo(
      shutterR,
      shutterInnerR,
      Math.PI * 0.5 - slitHalfAlpha - 0.03,
      Math.PI * 0.5,
      0.08,
      Math.PI * 0.66,
      3,
      6,
    ),
    mats.copperPatina,
  );
  // Gilded brass lip trim along the right shutter seam (aligned with front beta = 0.08..0.66*PI)
  const lipR = new THREE.TorusGeometry(shutterR + 0.01, 0.016, 4, 12, Math.PI * 0.58);
  lipR.rotateY(-Math.PI / 2);
  srB.add(lipR, mats.gold, { pos: [0.012, 0, 0], rot: [-0.08, 0, 0] });
  srB.buildInto(shutterRight, "observatory-shutter-r");
  domeTurret.add(shutterRight);

  const shutterLeft = new THREE.Group();
  shutterLeft.name = "observatory-shutter-left";
  shutterLeft.userData.animated = true;
  const slB = new StaticMeshBuilder();
  slB.add(
    createArchDomeShellGeo(
      shutterR,
      shutterInnerR,
      Math.PI * 0.5,
      Math.PI * 0.5 + slitHalfAlpha + 0.03,
      0.08,
      Math.PI * 0.66,
      3,
      6,
    ),
    mats.copperPatina,
  );
  const lipL = new THREE.TorusGeometry(shutterR + 0.01, 0.016, 4, 12, Math.PI * 0.58);
  lipL.rotateY(-Math.PI / 2);
  slB.add(lipL, mats.gold, { pos: [-0.012, 0, 0], rot: [-0.08, 0, 0] });
  slB.buildInto(shutterLeft, "observatory-shutter-l");
  domeTurret.add(shutterLeft);

  // Gleaming Multi-Stage Brass Refractor Telescope pointed proudly at the sky!
  const telescopePivot = new THREE.Group();
  telescopePivot.name = "observatory-telescope";
  telescopePivot.userData.animated = true;
  telescopePivot.position.set(0, 0.66, 0.02);

  const tb = new StaticMeshBuilder();
  // Optical tube built pointing along local +Z, so negative rotation.x elevates it boldly skyward!
  // Eyepiece drawtube & brass focuser wheel (rear, -Z)
  tb.addCylinder(0.042, 0.052, 0.24, 8, mats.gold, { pos: [0, 0, -0.44], rot: [Math.PI / 2, 0, 0] });
  tb.addCylinder(0.068, 0.068, 0.03, 8, mats.woodDark, { pos: [0, 0, -0.56], rot: [Math.PI / 2, 0, 0] });
  // Mahogany balance sleeve & brass cradle trunnion
  tb.addCylinder(0.092, 0.082, 0.42, 10, mats.woodDark, { pos: [0, 0, -0.14], rot: [Math.PI / 2, 0, 0] });
  tb.addCylinder(0.105, 0.105, 0.06, 10, mats.gold, { pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0] });
  // Long gleaming tapered brass main optical barrel extending cleanly out of the open dome slit!
  tb.addCylinder(0.118, 0.095, 1.08, 10, mats.gold, { pos: [0, 0, 0.6], rot: [Math.PI / 2, 0, 0] });
  // Sculpted brass stiffening rings along the optical barrel
  for (const rzOff of [0.24, 0.62, 1.0]) {
    tb.addCylinder(0.125, 0.125, 0.035, 10, mats.gold, {
      pos: [0, 0, rzOff],
      rot: [Math.PI / 2, 0, 0],
    });
  }
  // Flared patinated copper dew shield & deep sapphire-slate objective lens at the skyward snout
  tb.addCylinder(0.146, 0.124, 0.26, 10, mats.copperPatina, {
    pos: [0, 0, 1.24],
    rot: [Math.PI / 2, 0, 0],
  });
  tb.addCylinder(0.152, 0.152, 0.032, 10, mats.gold, { pos: [0, 0, 1.37], rot: [Math.PI / 2, 0, 0] });
  tb.addCylinder(0.126, 0.126, 0.025, 10, mats.roofSlate, {
    pos: [0, 0, 1.34],
    rot: [Math.PI / 2, 0, 0],
    castShadow: false,
  });
  // Parallel miniature brass finder scope mounted atop the main barrel on twin struts
  tb.addBox(0.022, 0.09, 0.022, mats.gold, { pos: [0, 0.14, 0.22] });
  tb.addBox(0.022, 0.09, 0.022, mats.gold, { pos: [0, 0.14, 0.62] });
  tb.addCylinder(0.034, 0.028, 0.58, 8, mats.gold, {
    pos: [0, 0.185, 0.44],
    rot: [Math.PI / 2, 0, 0],
  });
  // Equatorial counterweight rod & brass counterweight sphere beneath
  tb.addCylinder(0.018, 0.018, 0.28, 6, mats.gold, { pos: [0, -0.18, -0.06] });
  tb.add(new THREE.SphereGeometry(0.072, 8, 6), mats.gold, { pos: [0, -0.32, -0.06] });

  tb.buildInto(telescopePivot, "observatory-telescope-rig");
  domeTurret.add(telescopePivot);
  g.add(domeTurret);

  // ============================================================================
  // Animated 2: Grand Multi-Ring Brass Celestial Armillary Sphere (East Bastion)
  // ============================================================================
  const armillaryRoot = new THREE.Group();
  armillaryRoot.name = "observatory-armillary";
  armillaryRoot.userData.animated = true;
  armillaryRoot.position.set(bx, armCenterY, bz);

  // Outer rotating ecliptic gimbal ring (tilted 23.5 deg)
  const eclipticGroup = new THREE.Group();
  eclipticGroup.rotation.z = 0.41;
  const ecB = new StaticMeshBuilder();
  ecB.add(new THREE.TorusGeometry(0.32, 0.02, 5, 16), mats.gold);
  // Broad hollow zodiac band ring angled across the ecliptic (open center so inner rings shine!)
  ecB.add(createBandRingGeo(0.312, 0.282, 0.072, 16), mats.copperPatina, { rot: [Math.PI / 2, 0, 0] });
  ecB.add(new THREE.TorusGeometry(0.31, 0.012, 4, 16), mats.gold, { pos: [0, 0, 0.035] });
  ecB.add(new THREE.TorusGeometry(0.31, 0.012, 4, 16), mats.gold, { pos: [0, 0, -0.035] });
  // Celestial polar axis rod piercing the sphere with golden arrow tip
  ecB.addCylinder(0.014, 0.014, 0.78, 6, mats.gold);
  ecB.addCone(0.036, 0.09, 6, mats.gold, { pos: [0, 0.42, 0] });
  ecB.buildInto(eclipticGroup, "armillary-ecliptic");
  armillaryRoot.add(eclipticGroup);

  // Inner counter-rotating meridian ring + orbiting brass planetoid
  const innerRingGroup = new THREE.Group();
  const inB = new StaticMeshBuilder();
  inB.add(new THREE.TorusGeometry(0.22, 0.016, 4, 14), mats.gold, { rot: [0, Math.PI / 2, 0] });
  inB.add(new THREE.TorusGeometry(0.15, 0.012, 4, 14), mats.copperPatina, { rot: [Math.PI / 2, 0, 0] });
  // Glowing sun orb at center & two tiny orbiting celestial spheres
  inB.add(new THREE.SphereGeometry(0.068, 8, 6), mats.windowGlow);
  inB.add(new THREE.SphereGeometry(0.034, 6, 5), mats.gold, { pos: [0.22, 0.03, 0] });
  inB.add(new THREE.SphereGeometry(0.028, 6, 5), mats.copperPatina, { pos: [-0.15, -0.02, 0.08] });
  inB.buildInto(innerRingGroup, "armillary-inner");
  eclipticGroup.add(innerRingGroup);

  g.add(armillaryRoot);

  // ============================================================================
  // Animated 3: Spinning 3-Cup Brass Wind-Speed Anemometer on Chart-Room Roof
  // ============================================================================
  const anemoPivot = new THREE.Group();
  anemoPivot.name = "observatory-anemometer";
  anemoPivot.userData.animated = true;
  anemoPivot.position.set(ax - 0.12, 1.72, az + 0.12);
  const anB = new StaticMeshBuilder();
  anB.addCylinder(0.012, 0.018, 0.34, 6, mats.gold, { pos: [0, 0.12, 0] });
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    anB.addBox(0.14, 0.014, 0.014, mats.gold, {
      pos: [Math.cos(a) * 0.07, 0.27, Math.sin(a) * 0.07],
      rot: [0, -a, 0],
    });
    anB.add(new THREE.SphereGeometry(0.032, 6, 5), mats.copperPatina, {
      pos: [Math.cos(a) * 0.14, 0.27, Math.sin(a) * 0.14],
    });
  }
  anB.buildInto(anemoPivot, "observatory-anemometer-rig");
  g.add(anemoPivot);

  // Set clean dramatic hero pose immediately (open copper dome, telescope aimed boldly skyward!)
  const applyPose = (timeSec: number): void => {
    // Slow majestic observatory dome slewing around the heavens (starts facing front-right hero angle at t=0)
    const phase = seedId * 0.55;
    domeTurret.rotation.y = 0.28 + Math.sin(timeSec * 0.22 + phase) * 0.42;

    // Curved copper shutters stay generously open (breathe smoothly between ~0.26 and ~0.44 rad; wide open at t=0!)
    const shutterOpen = 0.35 + Math.cos(timeSec * 0.38 + phase) * 0.09;
    shutterRight.rotation.z = -shutterOpen;
    shutterLeft.rotation.z = shutterOpen;

    // Brass refractor telescope points boldly upward at the sky (~42 deg..56 deg elevation)
    telescopePivot.rotation.x = -(0.84 + Math.sin(timeSec * 0.31 + phase) * 0.14);

    // Grand brass celestial armillary sphere turns gracefully with counter-rotating inner rings
    eclipticGroup.rotation.y = timeSec * 0.48 + phase;
    innerRingGroup.rotation.x = timeSec * 0.72 + phase * 0.7;
    innerRingGroup.rotation.z = Math.sin(timeSec * 0.5 + phase) * 0.22;

    // Coastal wind anemometer spins steadily
    anemoPivot.rotation.y = timeSec * 3.1 + phase;
  };
  applyPose(0);

  return {
    group: g,
    animate: applyPose,
  };
}
