import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PaintedMaterialBank } from "./threeTextures.ts";

/**
 * Helper to create a Mesh with shadow flags configured in one line.
 */
export function makeMesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  return m;
}

export interface CurvedGableRoofOptions {
  /** Extra horizontal eave overhang along Z (default 0.14). */
  eaveOut?: number;
  /** Extra overhang along X past gable walls (default 0.14). */
  gableOut?: number;
  /** Downward drop of bell-cast eaves below y=0 (default 0.06). */
  eaveDrop?: number;
  /** Bell-cast flare exponent (>1 makes steeper top, flaring bottom; default 1.32). */
  curvePower?: number;
  /** Add ornamental vertical king-post finials at gable peaks. */
  finials?: boolean;
  /** Add exposed timber rafter tails under eaves. */
  rafterTails?: boolean;
}

/**
 * Sweeping bell-cast pitched gable roof centered at x=0, z=0 resting on y=0.
 * Width along X, depth along Z, ridge running along X.
 * Built with watertight thick curved slopes, horizontally aligned tile UVs,
 * curved-edge solid gable infill walls, ridge cap beam, and overhanging bargeboards.
 */
export function createCurvedGableRoof(
  width: number,
  depth: number,
  height: number,
  roofMat: THREE.Material,
  gableMat: THREE.Material,
  trimMat: THREE.Material,
  opts: CurvedGableRoofOptions = {},
): THREE.Group {
  const g = new THREE.Group();
  const eaveOut = opts.eaveOut ?? 0.14;
  const gableOut = opts.gableOut ?? 0.14;
  const eaveDrop = opts.eaveDrop ?? 0.06;
  const curvePower = opts.curvePower ?? 1.32;
  const steps = 5;
  const thick = 0.065;

  const halfW = width / 2 + gableOut;
  const halfD = depth / 2;
  const spanZ = halfD + eaveOut;

  // Compute curved profile points from ridge (i=0) to eave (i=steps)
  const profZ: number[] = [];
  const profY: number[] = [];
  const profArc: number[] = [0];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = t * spanZ;
    const y = height * Math.pow(Math.max(0, 1 - t), curvePower) - eaveDrop * Math.pow(t, 1.5);
    profZ.push(z);
    profY.push(y);
    if (i > 0) {
      const dz = z - profZ[i - 1]!;
      const dy = y - profY[i - 1]!;
      profArc.push(profArc[i - 1]! + Math.hypot(dz, dy));
    }
  }
  const totalArc = profArc[steps] ?? 1;

  // Build watertight curved roof slab geometry (both slopes + soffits + fascia + gable end rims)
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuad = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    dx: number, dy: number, dz: number, du: number, dv: number,
  ): void => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    uv.push(au, av, bu, bv, cu, cv, du, dv);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const uTileX = Math.max(1, width * 0.85);
  const vTileSlope = Math.max(0.85, totalArc * 0.9);

  for (let i = 0; i < steps; i++) {
    const z0 = profZ[i]!;
    const y0 = profY[i]!;
    const z1 = profZ[i + 1]!;
    const y1 = profY[i + 1]!;
    const v0 = (profArc[i]! / totalArc) * vTileSlope;
    const v1 = (profArc[i + 1]! / totalArc) * vTileSlope;

    // Outward normal for thickness offset on +Z slope
    const dz = z1 - z0;
    const dy = y1 - y0;
    const segLen = Math.hypot(dz, dy) || 1;
    // Normal pointing (+Y, +Z) is (-dy/len, dz/len) in (y, z) -> ny = dz/len, nz = -dy/len
    const ny = dz / segLen;
    const nz = -dy / segLen;

    const topY0 = y0 + ny * thick;
    const topZ0 = z0 + nz * thick;
    const topY1 = y1 + ny * thick;
    const topZ1 = z1 + nz * thick;

    // +Z top slope (normal points +Y, +Z)
    pushQuad(
      -halfW, topY0, topZ0, 0, v0,
      -halfW, topY1, topZ1, 0, v1,
      halfW, topY1, topZ1, uTileX, v1,
      halfW, topY0, topZ0, uTileX, v0,
    );
    // +Z underside soffit (normal points -Y, -Z)
    pushQuad(
      -halfW, y0, z0, 0, v0,
      halfW, y0, z0, uTileX, v0,
      halfW, y1, z1, uTileX, v1,
      -halfW, y1, z1, 0, v1,
    );

    // -Z top slope (normal points +Y, -Z)
    pushQuad(
      -halfW, topY0, -topZ0, 0, v0,
      halfW, topY0, -topZ0, uTileX, v0,
      halfW, topY1, -topZ1, uTileX, v1,
      -halfW, topY1, -topZ1, 0, v1,
    );
    // -Z underside soffit (normal points -Y, +Z)
    pushQuad(
      -halfW, y0, -z0, 0, v0,
      -halfW, y1, -z1, 0, v1,
      halfW, y1, -z1, uTileX, v1,
      halfW, y0, -z0, uTileX, v0,
    );

    // Close gable end thickness rims (+X and -X)
    // +X rim on +Z slope (normal +X)
    pushQuad(
      halfW, topY0, topZ0, 0, v0,
      halfW, topY1, topZ1, 0, v1,
      halfW, y1, z1, 0.1, v1,
      halfW, y0, z0, 0.1, v0,
    );
    // -X rim on +Z slope (normal -X)
    pushQuad(
      -halfW, topY0, topZ0, 0, v0,
      -halfW, y0, z0, 0.1, v0,
      -halfW, y1, z1, 0.1, v1,
      -halfW, topY1, topZ1, 0, v1,
    );
    // +X rim on -Z slope (normal +X)
    pushQuad(
      halfW, topY0, -topZ0, 0, v0,
      halfW, y0, -z0, 0.1, v0,
      halfW, y1, -z1, 0.1, v1,
      halfW, topY1, -topZ1, 0, v1,
    );
    // -X rim on -Z slope (normal -X)
    pushQuad(
      -halfW, topY0, -topZ0, 0, v0,
      -halfW, topY1, -topZ1, 0, v1,
      -halfW, y1, -z1, 0.1, v1,
      -halfW, y0, -z0, 0.1, v0,
    );
  }

  // Close the two eave fascia edges (at i=steps)
  {
    const z0 = profZ[steps - 1]!;
    const y0 = profY[steps - 1]!;
    const z1 = profZ[steps]!;
    const y1 = profY[steps]!;
    const dz = z1 - z0;
    const dy = y1 - y0;
    const segLen = Math.hypot(dz, dy) || 1;
    const ny = dz / segLen;
    const nz = -dy / segLen;
    const topY1 = y1 + ny * thick;
    const topZ1 = z1 + nz * thick;

    // +Z eave fascia
    pushQuad(
      -halfW, topY1, topZ1, 0, 0,
      -halfW, y1, z1, 0, 0.1,
      halfW, y1, z1, uTileX, 0.1,
      halfW, topY1, topZ1, uTileX, 0,
    );
    // -Z eave fascia
    pushQuad(
      -halfW, topY1, -topZ1, 0, 0,
      halfW, topY1, -topZ1, uTileX, 0,
      halfW, y1, -z1, uTileX, 0.1,
      -halfW, y1, -z1, 0, 0.1,
    );
  }

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  roofGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  roofGeo.setIndex(idx);
  roofGeo.computeVertexNormals();
  g.add(makeMesh(roofGeo, roofMat, true, true));

  // Curved-profile solid gable wall matching the bell-cast roof underside (no gaps!)
  const gableShape = new THREE.Shape();
  const innerZ = Math.max(0.08, halfD - 0.03);
  gableShape.moveTo(-innerZ, 0);
  gableShape.lineTo(innerZ, 0);
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const z = t * innerZ;
    const y = Math.max(0.01, height * Math.pow(Math.max(0, 1 - t), curvePower) + 0.01);
    gableShape.lineTo(z, y);
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const z = -t * innerZ;
    const y = Math.max(0.01, height * Math.pow(Math.max(0, 1 - t), curvePower) + 0.01);
    gableShape.lineTo(z, y);
  }
  gableShape.closePath();

  const gableDepth = Math.max(0.06, width - 0.06);
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
    depth: gableDepth,
    bevelEnabled: false,
  });
  gableGeo.rotateY(Math.PI / 2);
  gableGeo.translate(-gableDepth / 2, 0, 0);
  g.add(makeMesh(gableGeo, gableMat, true, true));

  // Sculpted ridge cap beam along the peak
  const ridgeCap = makeMesh(
    new THREE.CylinderGeometry(0.052, 0.064, width + gableOut * 2 + 0.06, 6),
    trimMat,
    true,
    false,
  );
  ridgeCap.rotation.z = Math.PI / 2;
  ridgeCap.position.set(0, height + thick * 0.85, 0);
  g.add(ridgeCap);

  // Subtle decorative gable collar-beam / bargeboard accents at both ends
  const beamW = Math.min(depth * 0.56, spanZ * 0.85);
  const collarGeo = new THREE.BoxGeometry(0.05, 0.055, beamW);
  for (const sx of [-1, 1]) {
    const collar = makeMesh(collarGeo, trimMat, false, false);
    collar.position.set(sx * (width / 2 - 0.01), height * 0.48, 0);
    g.add(collar);
  }

  // Optional ornamental gable finials (king-post spires)
  if (opts.finials) {
    const finGeo = new THREE.ConeGeometry(0.042, 0.24, 5);
    for (const sx of [-1, 1]) {
      const fin = makeMesh(finGeo, trimMat, true, false);
      fin.position.set(sx * (halfW - 0.03), height + thick + 0.12, 0);
      g.add(fin);
    }
  }

  // Optional rafter tail corbels under both eaves
  if (opts.rafterTails) {
    const count = Math.max(3, Math.round(width * 2.4));
    const tailGeo = new THREE.BoxGeometry(0.045, 0.055, 0.14);
    for (let i = 0; i < count; i++) {
      const rx = -width / 2 + 0.1 + (i / Math.max(1, count - 1)) * (width - 0.2);
      for (const sz of [-1, 1]) {
        const tail = makeMesh(tailGeo, trimMat, false, false);
        tail.position.set(rx, -0.02, sz * (halfD + eaveOut * 0.35));
        g.add(tail);
      }
    }
  }

  return g;
}

export interface HippedRoofOptions {
  eaveOut?: number;
  eaveDrop?: number;
  /** Length of the top ridge along X (0 = pavilion/pyramid hip). */
  ridgeLength?: number;
  finials?: boolean;
}

/**
 * Curved 4-sided bell-cast hipped roof resting at y=0, width along X, depth along Z.
 * Produces rich historic European manor/pavilion silhouettes with aligned tile UVs.
 */
export function createHippedRoof(
  width: number,
  depth: number,
  height: number,
  roofMat: THREE.Material,
  trimMat: THREE.Material,
  opts: HippedRoofOptions = {},
): THREE.Group {
  const g = new THREE.Group();
  const eaveOut = opts.eaveOut ?? 0.15;
  const eaveDrop = opts.eaveDrop ?? 0.05;
  const halfW = width / 2 + eaveOut;
  const halfD = depth / 2 + eaveOut;
  const ridgeHalf = Math.max(0.02, Math.min(halfW - 0.15, (opts.ridgeLength ?? Math.max(0, width - depth * 0.72)) / 2));
  const steps = 4;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuad = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    dx: number, dy: number, dz: number, du: number, dv: number,
  ): void => {
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    uv.push(au, av, bu, bv, cu, cv, du, dv);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Ring corners for parameter t in [0 (ridge)..1 (eave)]
  const ring = (t: number): { x: number; y: number; z: number } => ({
    x: ridgeHalf + (halfW - ridgeHalf) * t,
    y: height * Math.pow(Math.max(0, 1 - t), 1.28) - eaveDrop * Math.pow(t, 1.5),
    z: 0.01 + (halfD - 0.01) * t,
  });

  const uScaleX = Math.max(1, width * 0.85);
  const uScaleZ = Math.max(1, depth * 0.85);
  const vScale = Math.max(0.9, Math.hypot(halfD, height) * 0.9);

  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const r0 = ring(t0);
    const r1 = ring(t1);
    const v0 = t0 * vScale;
    const v1 = t1 * vScale;

    // +Z face (normal +Y, +Z)
    pushQuad(
      -r0.x, r0.y, r0.z, 0, v0,
      -r1.x, r1.y, r1.z, 0, v1,
      r1.x, r1.y, r1.z, uScaleX, v1,
      r0.x, r0.y, r0.z, uScaleX, v0,
    );
    // -Z face (normal +Y, -Z)
    pushQuad(
      r0.x, r0.y, -r0.z, 0, v0,
      r1.x, r1.y, -r1.z, 0, v1,
      -r1.x, r1.y, -r1.z, uScaleX, v1,
      -r0.x, r0.y, -r0.z, uScaleX, v0,
    );
    // +X hip face (normal +X, +Y)
    pushQuad(
      r0.x, r0.y, r0.z, 0, v0,
      r1.x, r1.y, r1.z, 0, v1,
      r1.x, r1.y, -r1.z, uScaleZ, v1,
      r0.x, r0.y, -r0.z, uScaleZ, v0,
    );
    // -X hip face (normal -X, +Y)
    pushQuad(
      -r0.x, r0.y, -r0.z, 0, v0,
      -r1.x, r1.y, -r1.z, 0, v1,
      -r1.x, r1.y, r1.z, uScaleZ, v1,
      -r0.x, r0.y, r0.z, uScaleZ, v0,
    );
  }

  // Bottom soffit cap so looking up from low angles never sees hollow air
  const rb = ring(1);
  pushQuad(
    -rb.x, rb.y, -rb.z, 0, 0,
    rb.x, rb.y, -rb.z, 1, 0,
    rb.x, rb.y, rb.z, 1, 1,
    -rb.x, rb.y, rb.z, 0, 1,
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  g.add(makeMesh(geo, roofMat, true, true));

  // Ridge beam cap
  if (ridgeHalf > 0.05) {
    const cap = makeMesh(
      new THREE.CylinderGeometry(0.048, 0.058, ridgeHalf * 2 + 0.08, 6),
      trimMat,
      true,
      false,
    );
    cap.rotation.z = Math.PI / 2;
    cap.position.set(0, height + 0.025, 0);
    g.add(cap);
  }

  if (opts.finials) {
    const finGeo = new THREE.ConeGeometry(0.04, 0.22, 5);
    if (ridgeHalf <= 0.06) {
      const fin = makeMesh(finGeo, trimMat, true, false);
      fin.position.set(0, height + 0.11, 0);
      g.add(fin);
    } else {
      for (const sx of [-1, 1]) {
        const fin = makeMesh(finGeo, trimMat, true, false);
        fin.position.set(sx * ridgeHalf, height + 0.11, 0);
        g.add(fin);
      }
    }
  }

  return g;
}

/**
 * Concave historic bell-cast spire (4-sided pyramidal or 6/8-sided octagonal).
 * Base rests at y=0, tip reaches y=height.
 */
export function createBellSpire(
  baseRadius: number,
  height: number,
  sides: number,
  roofMat: THREE.Material,
  trimMat?: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const pts: THREE.Vector2[] = [];
  const segs = 7;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    // Slight outward bell-flare near the base, tapering gracefully to a needle tip
    const omt = Math.max(0, 1 - t);
    const r = Math.max(0.008, baseRadius * Math.pow(omt, 1.42) * (1 + 0.12 * Math.pow(omt, 3)));
    pts.push(new THREE.Vector2(r, t * height));
  }
  const geo = new THREE.LatheGeometry(pts, sides);
  if (sides === 4) {
    geo.rotateY(Math.PI / 4);
  }
  g.add(makeMesh(geo, roofMat, true, true));

  if (trimMat) {
    const eave = makeMesh(
      new THREE.CylinderGeometry(baseRadius * 0.96, baseRadius * 1.06, 0.07, sides),
      trimMat,
      true,
      false,
    );
    if (sides === 4) eave.rotation.y = Math.PI / 4;
    eave.position.y = 0.02;
    g.add(eave);
  }
  return g;
}

/**
 * Miniature gabled rooftop dormer with recessed sunlit leaded window & timber trim.
 * Faces local +Z, base rests at y=0.
 */
export function createDormer(
  width: number,
  height: number,
  depth: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  trimMat: THREE.Material,
  glassMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const box = makeMesh(new THREE.BoxGeometry(width, height, depth), wallMat, true, true);
  box.position.y = height / 2;
  g.add(box);

  // Dormer roof rotated so gable faces +Z
  const roof = createCurvedGableRoof(depth + 0.08, width + 0.02, height * 0.65, roofMat, wallMat, trimMat, {
    eaveOut: 0.07,
    gableOut: 0.08,
    eaveDrop: 0.025,
  });
  roof.rotation.y = Math.PI / 2;
  roof.position.y = height;
  g.add(roof);

  // Framed sunlit window on the +Z dormer face
  const win = createFramedWindow(width * 0.62, height * 0.62, trimMat, glassMat);
  win.position.set(0, height * 0.52, depth / 2 + 0.005);
  g.add(win);

  return g;
}

export interface FramedWindowOptions {
  shutterMat?: THREE.Material;
  flowerBox?: {
    boxMat: THREE.Material;
    foliageMat: THREE.Material;
    bloomMat?: THREE.Material;
  };
}

/**
 * Deep sunlit recessed window frame facing +Z, centered at (0, 0, 0).
 * Includes outer timber jambs, overhanging lintel, projecting sill, glowing leaded glass,
 * optional open shutters, and optional miniature flowerbox.
 */
export function createFramedWindow(
  w: number,
  h: number,
  trimMat: THREE.Material,
  glassMat: THREE.Material,
  opts: FramedWindowOptions = {},
): THREE.Group {
  const g = new THREE.Group();
  const frameT = Math.min(0.042, w * 0.14);
  const frameD = 0.055;

  // Recessed glowing leaded-glass pane
  const pane = makeMesh(new THREE.PlaneGeometry(w, h), glassMat, false, false);
  pane.position.z = 0.012;
  g.add(pane);

  // Left & right jambs
  const jambGeo = new THREE.BoxGeometry(frameT, h + frameT, frameD);
  const leftJ = makeMesh(jambGeo, trimMat, false, false);
  leftJ.position.set(-w / 2 - frameT * 0.4, 0, frameD * 0.4);
  const rightJ = makeMesh(jambGeo, trimMat, false, false);
  rightJ.position.set(w / 2 + frameT * 0.4, 0, frameD * 0.4);
  g.add(leftJ, rightJ);

  // Overhanging header lintel & projecting bottom windowsill
  const lintel = makeMesh(
    new THREE.BoxGeometry(w + frameT * 2.5, frameT * 1.15, frameD * 1.25),
    trimMat,
    true,
    false,
  );
  lintel.position.set(0, h / 2 + frameT * 0.45, frameD * 0.5);
  g.add(lintel);

  const sill = makeMesh(
    new THREE.BoxGeometry(w + frameT * 2.8, frameT * 1.2, frameD * 1.55),
    trimMat,
    true,
    false,
  );
  sill.position.set(0, -h / 2 - frameT * 0.45, frameD * 0.65);
  g.add(sill);

  // Open wooden shutters angled charmingly outward
  if (opts.shutterMat) {
    const sw = w * 0.44;
    const shGeo = new THREE.BoxGeometry(sw, h, 0.022);
    for (const sx of [-1, 1]) {
      const sh = makeMesh(shGeo, opts.shutterMat, false, false);
      sh.position.set(sx * (w / 2 + frameT + sw * 0.45), 0, frameD * 0.55);
      sh.rotation.y = -sx * 0.22;
      g.add(sh);
    }
  }

  // Tiny sunlit window flowerbox with foliage & optional blossoms
  if (opts.flowerBox) {
    const fb = opts.flowerBox;
    const box = makeMesh(
      new THREE.BoxGeometry(w + frameT * 1.6, 0.065, 0.085),
      fb.boxMat,
      false,
      false,
    );
    box.position.set(0, -h / 2 - frameT * 1.1, frameD + 0.035);
    g.add(box);

    const greens = makeMesh(
      new THREE.BoxGeometry(w + frameT * 1.2, 0.055, 0.07),
      fb.foliageMat,
      false,
      false,
    );
    greens.position.set(0, -h / 2 - frameT * 0.35, frameD + 0.035);
    g.add(greens);

    if (fb.bloomMat) {
      const bGeo = new THREE.DodecahedronGeometry(0.028, 0);
      for (const bx of [-w * 0.3, 0, w * 0.3]) {
        const bloom = makeMesh(bGeo, fb.bloomMat, false, false);
        bloom.position.set(bx, -h / 2 - frameT * 0.05, frameD + 0.05);
        g.add(bloom);
      }
    }
  }

  return g;
}

/**
 * Recessed medieval arched doorway portal facing +Z, resting on y=0.
 */
export function createArchedPortal(
  w: number,
  h: number,
  archMat: THREE.Material,
  doorMat: THREE.Material,
  stepMat?: THREE.Material,
  hood?: { roofMat: THREE.Material; trimMat: THREE.Material },
): THREE.Group {
  const g = new THREE.Group();
  const radius = w * 0.5;
  const straightH = Math.max(0.08, h - radius);
  const border = Math.min(0.09, w * 0.22);

  // Outer arch ring with inner cutout
  const shape = new THREE.Shape();
  shape.moveTo(-(radius + border), 0);
  shape.lineTo(-(radius + border), straightH);
  shape.absarc(0, straightH, radius + border, Math.PI, 0, true);
  shape.lineTo(radius + border, 0);
  shape.lineTo(radius, 0);
  shape.lineTo(radius, straightH);
  shape.absarc(0, straightH, radius, 0, Math.PI, false);
  shape.lineTo(-radius, 0);
  shape.closePath();

  const surroundGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.09,
    bevelEnabled: false,
    curveSegments: 6,
  });
  g.add(makeMesh(surroundGeo, archMat, true, true));

  // Recessed arched timber door panel
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-radius - 0.01, 0);
  doorShape.lineTo(-radius - 0.01, straightH);
  doorShape.absarc(0, straightH, radius + 0.01, Math.PI, 0, true);
  doorShape.lineTo(radius + 0.01, 0);
  doorShape.closePath();
  const doorGeo = new THREE.ExtrudeGeometry(doorShape, {
    depth: 0.03,
    bevelEnabled: false,
    curveSegments: 6,
  });
  const door = makeMesh(doorGeo, doorMat, false, true);
  door.position.z = 0.015;
  g.add(door);

  // Optional doorstep slab
  if (stepMat) {
    const step = makeMesh(new THREE.BoxGeometry(w + border * 2.4, 0.06, 0.22), stepMat, true, true);
    step.position.set(0, 0.03, 0.11);
    g.add(step);
  }

  // Optional pitched porch hood supported by tiny brackets
  if (hood) {
    const canopy = makeMesh(
      new THREE.BoxGeometry(w + border * 3.2, 0.045, 0.34),
      hood.roofMat,
      true,
      false,
    );
    canopy.position.set(0, h + border + 0.06, 0.16);
    canopy.rotation.x = 0.38;
    g.add(canopy);

    const brGeo = new THREE.BoxGeometry(0.035, 0.16, 0.035);
    for (const sx of [-1, 1]) {
      const br = makeMesh(brGeo, hood.trimMat, false, false);
      br.position.set(sx * (radius + border * 0.8), h - 0.02, 0.14);
      br.rotation.x = 0.55;
      g.add(br);
    }
  }

  return g;
}

/**
 * Exposed 3D half-timbered corner posts, horizontal jetty plate, and carved knee-brackets
 * wrapping a rectangular building story (centered at x=0, z=0, resting on y=0).
 */
export function createTimberFrameTrim(
  w: number,
  h: number,
  d: number,
  trimMat: THREE.Material,
  opts: { jettyBrackets?: boolean; cornerQuoins?: boolean } = {},
): THREE.Group {
  const g = new THREE.Group();
  const postSize = 0.065;

  // 4 vertical corner posts
  const postGeo = new THREE.BoxGeometry(postSize, h + 0.02, postSize);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = makeMesh(postGeo, trimMat, true, false);
      p.position.set(sx * (w / 2), h / 2, sz * (d / 2));
      g.add(p);
    }
  }

  // Horizontal base sill beam & eave wall-plate beam
  const barX = new THREE.BoxGeometry(w + postSize, postSize * 0.9, postSize * 0.9);
  const barZ = new THREE.BoxGeometry(postSize * 0.9, postSize * 0.9, d + postSize);
  for (const by of [0.02, h - 0.02]) {
    for (const sz of [-1, 1]) {
      const bx = makeMesh(barX, trimMat, false, false);
      bx.position.set(0, by, sz * (d / 2));
      g.add(bx);
    }
    for (const sx of [-1, 1]) {
      const bz = makeMesh(barZ, trimMat, false, false);
      bz.position.set(sx * (w / 2), by, 0);
      g.add(bz);
    }
  }

  // Carved diagonal jetty corbel brackets (Knaggen) underneath overhanging upper story
  if (opts.jettyBrackets) {
    const brGeo = new THREE.BoxGeometry(0.055, 0.18, 0.075);
    const xPos = [-w * 0.38, 0, w * 0.38];
    for (const bx of xPos) {
      for (const sz of [-1, 1]) {
        const br = makeMesh(brGeo, trimMat, false, false);
        br.position.set(bx, -0.08, sz * (d / 2 - 0.05));
        br.rotation.x = sz * 0.45;
        g.add(br);
      }
    }
    for (const sx of [-1, 1]) {
      const br = makeMesh(new THREE.BoxGeometry(0.075, 0.18, 0.055), trimMat, false, false);
      br.position.set(sx * (w / 2 - 0.05), -0.08, 0);
      br.rotation.z = -sx * 0.45;
      g.add(br);
    }
  }

  return g;
}

/**
 * Stepped masonry chimney with flared cornice crown and terracotta/stone flue pots.
 */
export function createSteppedChimney(
  stoneMat: THREE.Material,
  capMat: THREE.Material,
  potMat: THREE.Material,
  x: number,
  y: number,
  z: number,
  h = 0.58,
  pots = 1,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);

  const shaft = makeMesh(new THREE.BoxGeometry(0.22, h, 0.22), stoneMat, true, true);
  shaft.position.y = h / 2;
  g.add(shaft);

  const crown = makeMesh(new THREE.BoxGeometry(0.28, 0.065, 0.28), capMat, true, false);
  crown.position.y = h + 0.025;
  g.add(crown);

  const potGeo = new THREE.CylinderGeometry(0.042, 0.054, 0.13, 7);
  if (pots === 1) {
    const pot = makeMesh(potGeo, potMat, true, false);
    pot.position.y = h + 0.1;
    g.add(pot);
  } else {
    for (const px of [-0.055, 0.055]) {
      const pot = makeMesh(potGeo, potMat, true, false);
      pot.position.set(px, h + 0.1, 0);
      g.add(pot);
    }
  }
  return g;
}

/**
 * Organic cluster of climbing ivy / flowering vine hugging a building corner or wall.
 */
export function createClimbingVine(
  mats: PaintedMaterialBank,
  height: number,
  spread: number,
  withBlossoms = false,
): THREE.Group {
  const g = new THREE.Group();
  const leafMats = [mats.foliageOak, mats.foliagePineLight, mats.foliageOakSun];
  const puffGeo = new THREE.DodecahedronGeometry(0.085, 0);
  const count = Math.max(4, Math.round(height * 7));

  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const leaf = makeMesh(puffGeo, leafMats[i % leafMats.length]!, false, false);
    const scale = (1 - t * 0.35) * (0.78 + (i % 3) * 0.16);
    leaf.scale.set(scale * 1.1, scale * 0.85, scale * 0.65);
    leaf.position.set(
      Math.sin(t * 5.2) * spread * 0.45,
      0.08 + t * height,
      Math.cos(t * 3.1) * 0.025,
    );
    g.add(leaf);
  }

  if (withBlossoms) {
    const blGeo = new THREE.DodecahedronGeometry(0.032, 0);
    for (let i = 0; i < 3; i++) {
      const bl = makeMesh(blGeo, i % 2 === 0 ? mats.pennantRed : mats.pennantOchre, false, false);
      bl.position.set((i - 1) * spread * 0.25, height * (0.35 + i * 0.22), 0.055);
      g.add(bl);
    }
  }
  return g;
}

/**
 * Curved staved wooden barrel with banded hoops (replaces flat cylinders).
 */
export function createStavedBarrel(
  woodMat: THREE.Material,
  hoopMat: THREE.Material,
  radius = 0.135,
  height = 0.3,
): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(radius * 0.84, 0),
    new THREE.Vector2(radius * 1.0, height * 0.32),
    new THREE.Vector2(radius * 1.02, height * 0.5),
    new THREE.Vector2(radius * 1.0, height * 0.68),
    new THREE.Vector2(radius * 0.84, height),
    new THREE.Vector2(0.001, height),
  ];
  g.add(makeMesh(new THREE.LatheGeometry(pts, 9), woodMat, true, true));

  // Flat iron hoops follow the same nine staves as the barrel. Open bands
  // avoid hundreds of hidden torus faces on a stack of small casks.
  for (const hy of [height * 0.26, height * 0.74]) {
    const taper = hy < height / 2 ? .018 : -.018;
    const hoopGeo = new THREE.CylinderGeometry(radius * (1.01 + taper), radius * (1.01 - taper), .025, 9, 1, true);
    const hoop = makeMesh(hoopGeo, hoopMat, false, false);
    hoop.position.y = hy;
    g.add(hoop);
  }
  return g;
}

/**
 * Wooden cargo crate with framed corner battens.
 */
export function createBracedCrate(
  woodMat: THREE.Material,
  trimMat: THREE.Material,
  size = 0.34,
): THREE.Group {
  const g = new THREE.Group();
  // The old solid top band ended at the same height as the lid. At quay
  // coordinates the depth test alternated between their two colours.
  const core = makeMesh(new THREE.BoxGeometry(size, size * 0.81, size), woodMat, true, true);
  core.position.y = size * 0.405;
  g.add(core);

  const span = size + 0.025;
  const rail = size * 0.11;
  const edge = (span - rail) / 2;
  const trim = [new THREE.BoxGeometry(span, rail, span).translate(0, size * 0.08, 0)];
  for (const sign of [-1, 1]) {
    const y = size * 0.88 - rail / 2;
    trim.push(
      new THREE.BoxGeometry(span, rail, rail).translate(0, y, sign * edge),
      new THREE.BoxGeometry(rail, rail, span - 2 * rail).translate(sign * edge, y, 0),
    );
    // Both ends tuck inside the rails. Only the broad outer face and the
    // two long edges are visible. BoxGeometry groups run +X, -X, +Y, -Y, +Z, -Z.
    for (const yaw of [0, Math.PI / 2]) {
      const brace = new THREE.BoxGeometry(size * 1.125, size * 0.09, 0.018);
      const indices = Array.from(brace.index!.array);
      const front = sign > 0 ? 24 : 30;
      brace.setIndex(indices.slice(12, 24).concat(indices.slice(front, front + 6)));
      brace.clearGroups();
      trim.push(brace.rotateZ(sign * 0.68).translate(0, size * 0.4525, sign * size / 2).rotateY(yaw));
    }
  }
  g.add(makeMesh(mergeGeometries(trim), trimMat, false, true));
  for (const part of trim) part.dispose();
  return g;
}

/**
 * Draped market or loading-bay canvas awning with curved sag, scalloped valance lip,
 * and angled timber support struts. Faces +Z, anchored around y=0 at its back wall mount.
 */
export function createDrapedAwning(
  width: number,
  depth: number,
  drop: number,
  stripeMat: THREE.Material,
  trimMat: THREE.Material,
  postHeight = 0,
): THREE.Group {
  const g = new THREE.Group();
  const segZ = 4;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= segZ; i++) {
    const t = i / segZ;
    const z = t * depth;
    // Gentle sunlit concave fabric drape
    const y = -t * drop - Math.sin(t * Math.PI) * 0.035;
    pos.push(-width / 2, y, z, width / 2, y, z);
    uv.push(0, t, Math.max(1, width * 1.4), t);
  }
  // Scalloped hanging valance flap at front edge
  const vy = -drop - 0.1;
  pos.push(-width / 2, vy, depth, width / 2, vy, depth);
  uv.push(0, 1.25, Math.max(1, width * 1.4), 1.25);

  for (let i = 0; i <= segZ; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    idx.push(a, c, d, a, d, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  g.add(makeMesh(geo, stripeMat, true, false));

  // Front crossbar
  const bar = makeMesh(new THREE.CylinderGeometry(0.02, 0.02, width + 0.04, 6), trimMat, false, false);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, -drop, depth);
  g.add(bar);

  if (postHeight > 0) {
    const postGeo = new THREE.CylinderGeometry(0.028, 0.032, postHeight, 6);
    for (const sx of [-1, 1]) {
      const p = makeMesh(postGeo, trimMat, true, false);
      p.position.set(sx * (width / 2 - 0.06), -drop - postHeight / 2, depth - 0.03);
      g.add(p);
    }
  }
  return g;
}

/**
 * Scrolled hanging wall lantern with glowing glass body and patinated copper hood.
 * Faces +Z from wall mount at (0,0,0).
 */
export function createWallLantern(
  bracketMat: THREE.Material,
  glassMat: THREE.Material,
  capMat: THREE.Material,
  scale = 1,
): THREE.Group {
  const g = new THREE.Group();
  const arm = makeMesh(new THREE.BoxGeometry(0.025, 0.025, 0.14), bracketMat, false, false);
  arm.position.set(0, 0.06, 0.07);
  const strut = makeMesh(new THREE.BoxGeometry(0.022, 0.11, 0.022), bracketMat, false, false);
  strut.position.set(0, 0.02, 0.045);
  strut.rotation.x = 0.72;
  const glass = makeMesh(new THREE.CylinderGeometry(0.048, 0.036, 0.1, 6), glassMat, false, false);
  glass.position.set(0, -0.015, 0.12);
  const cap = makeMesh(new THREE.ConeGeometry(0.068, 0.055, 6), capMat, false, false);
  cap.position.set(0, 0.055, 0.12);
  g.add(arm, strut, glass, cap);
  g.scale.setScalar(scale);
  return g;
}

export interface BoatHullOptions {
  length: number;
  beam: number;
  depth: number;
  /** "pointed" for double-ended skiffs/rowboats, "cog" for rounded high-stern Hanseatic cogs. */
  style: "pointed" | "cog";
  hullMat: THREE.Material;
  deckMat: THREE.Material;
  trimMat: THREE.Material;
  stripeMat?: THREE.Material;
}

/**
 * True sculpted lofted clinker boat/ship hull oriented with BOW along +X and STERN along -X.
 * Centered at x=0, z=0, waterline roughly at y=0, sheer curving gracefully up at bow & stern.
 * Produces clean outward normals and aligned planking UVs with low triangle count for iPad.
 */
export function createCurvedBoatHull(opts: BoatHullOptions): THREE.Group {
  const { length, beam, depth, style, hullMat, deckMat, trimMat, stripeMat } = opts;
  const g = new THREE.Group();
  const halfL = length / 2;
  const halfB = beam / 2;
  const stations = style === "cog" ? 10 : 8;

  // Longitudinal station shapes: u=0 is stern (-X), u=1 is bow (+X)
  const getStation = (u: number): { x: number; w: number; yKeel: number; yGunwale: number } => {
    const x = -halfL + u * length;
    let wFrac: number;
    if (style === "pointed") {
      wFrac = Math.sin(u * Math.PI);
      wFrac = Math.pow(Math.max(0, wFrac), 0.72);
    } else {
      // Hanseatic cog: fuller stern, broad midships, graceful pointed bow
      const bow =
        u > 0.5
          ? Math.pow(Math.max(0, Math.cos(((u - 0.5) / 0.5) * (Math.PI / 2))), 0.75)
          : 1;
      const stern = u < 0.35 ? 0.34 + 0.66 * Math.sin((u / 0.35) * (Math.PI / 2)) : 1;
      wFrac = Math.min(bow, stern);
    }
    // Sheer curve dips low amidships, rises proudly at bow and stern
    const sheerBoost = style === "cog"
      ? depth * (0.48 * Math.pow(Math.max(0, 0.5 - u) * 2, 1.9) + 0.42 * Math.pow(Math.max(0, u - 0.5) * 2, 1.8))
      : depth * 0.32 * Math.pow(Math.abs((u - 0.5) * 2), 2);
    const keelLift = depth * 0.42 * Math.pow(Math.abs((u - 0.5) * 2), 3.2);
    return {
      x,
      w: Math.max(0.006, halfB * wFrac),
      yKeel: -depth * 0.45 + keelLift,
      yGunwale: depth * 0.55 + sheerBoost,
    };
  };

  // Cross-section profile points from starboard gunwale down to keel and up to port gunwale
  // Profile indices: 0 (+Z gunwale), 1 (+Z mid-hull), 2 (+Z bilge), 3 (keel), 4 (-Z bilge), 5 (-Z mid-hull), 6 (-Z gunwale)
  const profileOffsets: Array<[number, number]> = [
    [1.0, 1.0],
    [1.04, 0.58],
    [0.68, 0.16],
    [0.0, 0.0],
    [-0.68, 0.16],
    [-1.04, 0.58],
    [-1.0, 1.0],
  ];
  const profN = profileOffsets.length;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= stations; i++) {
    const u = i / stations;
    const st = getStation(u);
    for (let j = 0; j < profN; j++) {
      const [zMul, yFrac] = profileOffsets[j]!;
      const y = st.yKeel + (st.yGunwale - st.yKeel) * yFrac;
      const z = st.w * zMul;
      pos.push(st.x, y, z);
      uv.push(u * 2.2, j / (profN - 1));
    }
  }

  // Outer hull triangles: check winding!
  // As i increases, x increases (+X). As j increases from 0 (+Z top) to 3 (bottom keel), y decreases, z decreases.
  // On +Z side: dP/di = (+1, 0, 0), dP/dj = (0, -1, -0.3) -> dP/di x dP/dj = (0, +0.3, -1) INWARD!
  // So dP/dj x dP/di points OUTWARD (+Z, -Y)! Thus triangle (a, c, b) where b=i+1, c=j+1.
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < profN - 1; j++) {
      const a = i * profN + j;
      const b = (i + 1) * profN + j;
      const c = i * profN + (j + 1);
      const d = (i + 1) * profN + (j + 1);
      idx.push(a, c, d, a, d, b);
    }
  }

  // Close flat stern transom for cog style (normal -X)
  if (style === "cog") {
    const st0 = getStation(0);
    const centerIdx = pos.length / 3;
    pos.push(st0.x, (st0.yKeel + st0.yGunwale) * 0.55, 0);
    uv.push(0.5, 0.5);
    for (let j = 0; j < profN - 1; j++) {
      idx.push(centerIdx, j + 1, j);
    }
  }

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  hullGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  hullGeo.setIndex(idx);
  hullGeo.computeVertexNormals();
  g.add(makeMesh(hullGeo, hullMat, true, true));

  // Inner planked deck / floorboard inset sitting slightly below gunwale
  const deckPos: number[] = [];
  const deckUv: number[] = [];
  const deckIdx: number[] = [];
  const deckInset = style === "cog" ? 0.92 : 0.84;
  const deckDrop = style === "cog" ? depth * 0.14 : depth * 0.34;
  for (let i = 0; i <= stations; i++) {
    const u = i / stations;
    const st = getStation(u);
    const y = st.yGunwale - deckDrop;
    const w = st.w * deckInset;
    deckPos.push(st.x, y, -w, st.x, y, w);
    deckUv.push(u * 2, 0, u * 2, 1);
  }
  for (let i = 0; i < stations; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // Normal +Y: (-Z to +Z is +Z; i to i+1 is +X; +Z x +X = +Y -> a, b, d, a, d, c)
    deckIdx.push(a, b, d, a, d, c);
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute("position", new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setAttribute("uv", new THREE.Float32BufferAttribute(deckUv, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();
  g.add(makeMesh(deckGeo, deckMat, false, true));

  // Sculpted gunwale rail + optional painted heraldic sheer band along both sides
  const railMat = stripeMat ?? trimMat;
  const railPos: number[] = [];
  const railUv: number[] = [];
  const railIdx: number[] = [];
  const railH = style === "cog" ? 0.085 : 0.048;
  const railThick = style === "cog" ? 0.045 : 0.028;

  for (const side of [1, -1] as const) {
    const base = railPos.length / 3;
    for (let i = 0; i <= stations; i++) {
      const u = i / stations;
      const st = getStation(u);
      const zOut = side * (st.w + railThick);
      const zIn = side * Math.max(0.004, st.w - railThick);
      const yTop = st.yGunwale + railH * 0.4;
      const yBot = st.yGunwale - railH * 0.6;
      railPos.push(st.x, yTop, zOut, st.x, yBot, zOut, st.x, yTop, zIn);
      railUv.push(u * 2, 0, u * 2, 1, u * 2, 0.5);
    }
    for (let i = 0; i < stations; i++) {
      const a = base + i * 3;
      const b = base + (i + 1) * 3;
      if (side === 1) {
        // Outer +Z strip
        railIdx.push(a, a + 1, b + 1, a, b + 1, b);
        // Top cap (+Y)
        railIdx.push(a + 2, a, b, a + 2, b, b + 2);
      } else {
        // Outer -Z strip
        railIdx.push(a, b + 1, a + 1, a, b, b + 1);
        // Top cap (+Y)
        railIdx.push(a, a + 2, b + 2, a, b + 2, b);
      }
    }
  }
  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute("position", new THREE.Float32BufferAttribute(railPos, 3));
  railGeo.setAttribute("uv", new THREE.Float32BufferAttribute(railUv, 2));
  railGeo.setIndex(railIdx);
  railGeo.computeVertexNormals();
  g.add(makeMesh(railGeo, railMat, true, false));

  // Proud curved stempost at bow (+X)
  const bowSt = getStation(1);
  const stem = makeMesh(
    new THREE.BoxGeometry(length * 0.045, depth * 0.82, Math.max(0.035, beam * 0.075)),
    trimMat,
    true,
    false,
  );
  stem.position.set(halfL + length * 0.01, bowSt.yGunwale - depth * 0.25, 0);
  stem.rotation.z = -0.32;
  g.add(stem);

  return g;
}

/**
 * Doubly-curved wind-billowed square sail facing +X (matching trader ship's bow).
 */
export function createBillowingSail(
  width: number,
  height: number,
  bulge: number,
  clothMat: THREE.Material,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, height, 10, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i); // -w/2..+w/2
    const py = pos.getY(i); // -h/2..+h/2
    const u = Math.max(0, Math.min(1, px / width + 0.5)); // 0..1 across yardarm
    const v = Math.max(0, Math.min(1, py / height + 0.5)); // 0 (foot) .. 1 (head/yardarm)

    // Graceful trapezoidal flare (slightly wider at foot than yardarm) + gentle roach curve
    const widthScale = 0.94 + (1 - v) * 0.14;
    const footArch = (1 - v) * Math.sin(u * Math.PI) * 0.08 * height;
    // Doubly-curved wind belly: peaks around v=0.45, u=0.5
    const belly = Math.sin(u * Math.PI) * Math.sin(Math.pow(v, 0.85) * Math.PI) * bulge;

    pos.setXYZ(i, px * widthScale, py + footArch, belly);
  }
  geo.computeVertexNormals();
  const sail = makeMesh(geo, clothMat, true, true);
  sail.rotation.y = Math.PI / 2;
  return sail;
}

/**
 * Graceful tapered swallowtail flag / pennant geometry anchored at x=0 extending along +X.
 */
export function createSwallowtailFlag(
  length: number,
  height: number,
  mat: THREE.Material,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(length, height, 6, 2);
  geo.translate(length / 2, 0, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, x / length));
    // Taper gently toward tip with a gentle cloth wave
    const taper = 1 - t * 0.42;
    const waveZ = Math.sin(t * Math.PI * 1.6) * length * 0.08;
    // Swallowtail notch at the center trailing edge
    const notchX = t > 0.92 && Math.abs(y) < height * 0.15 ? -length * 0.14 : 0;
    pos.setXYZ(i, x + notchX, y * taper, waveZ);
  }
  geo.computeVertexNormals();
  return makeMesh(geo, mat, false, false);
}

/**
 * Helper to create a tight rope/cord cylinder connecting two 3D points.
 */
export function createRopeLine(
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.01, dir.length());
  const mesh = makeMesh(new THREE.CylinderGeometry(radius, radius, len, 4), mat, false, false);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}
