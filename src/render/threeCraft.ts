import * as THREE from "#island-scene";
import { makeMesh } from "./threeModelParts.ts";
import type { PaintedMaterialBank } from "./threeTextures.ts";

// Close-range joinery for the Kontor and the houses. Every relief is an open shell
// that stands proud of its wall, so it costs a handful of triangles and never shares
// a plane with the surface behind it. All parts use bank materials and stay static,
// so they merge into the town batch.

type Point = readonly [x: number, y: number, z: number];
type Face = readonly [Point, Point, Point];

/** Flat-shaded shell whose faces all point away from `inside`. */
function shell(faces: readonly Face[], inside: Point): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const [a, b, c, n, out] = Array.from({ length: 5 }, () => new THREE.Vector3()) as [
    THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3,
  ];
  for (const [p, q, r] of faces) {
    a.set(...p);
    b.set(...q);
    c.set(...r);
    n.copy(b).sub(a).cross(out.copy(c).sub(a));
    out.set(...inside).sub(a).negate();
    for (const [x, y, z] of n.dot(out) < 0 ? [p, r, q] : [p, q, r]) {
      pos.push(x, y, z);
      uv.push(x + z, y);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

const quad = (a: Point, b: Point, c: Point, d: Point): Face[] => [[a, b, c], [a, c, d]];

/** Chamfered batten on the z=0 plane: six triangles, or four for a square stud. */
function batten(w: number, h: number, d: number): THREE.BufferGeometry {
  const x = w / 2;
  const y = h / 2;
  const rx = Math.max(0, x - y);
  const ry = Math.max(0, y - x);
  const a: Point = [-x, -y, 0];
  const b: Point = [x, -y, 0];
  const c: Point = [x, y, 0];
  const e: Point = [-x, y, 0];
  const p: Point = [-rx, -ry, d];
  const q: Point = [rx, ry, d];
  const faces: Face[] =
    w === h
      ? [[a, b, p], [b, c, p], [c, e, p], [e, a, p]]
      : w > h
        ? [...quad(a, b, q, p), [b, c, q], ...quad(c, e, p, q), [e, a, p]]
        : [[a, b, p], ...quad(b, c, q, p), [c, e, q], ...quad(e, a, p, q)];
  return shell(faces, [0, 0, -0.01]);
}

function place(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = makeMesh(geo, mat, false, false);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Ledges and a small diamond on one open shutter. Faces +Z, centred on the leaf. */
export function createShutterTrim(w: number, h: number, mat: THREE.Material, diamond = true): THREE.Group {
  const g = new THREE.Group();
  for (const y of [-0.36, 0.36]) place(g, batten(w * 0.84, 0.026, 0.011), mat, 0, y * h, 0);
  if (diamond) place(g, batten(w * 0.34, w * 0.34, 0.014), mat, 0, 0, 0).rotation.z = Math.PI / 4;
  return g;
}

/** Add the trim to both leaves of a `createFramedWindow` that has shutters. */
export function trimShutters(win: THREE.Group, w: number, h: number, mat: THREE.Material, diamond = true): void {
  const frame = Math.min(0.042, w * 0.14);
  const leaf = w * 0.44;
  for (const side of [-1, 1]) {
    const trim = createShutterTrim(leaf, h, mat, diamond);
    trim.rotation.y = -side * 0.22;
    // Half the leaf thickness along its own normal puts the trim on the painted face.
    trim.position.set(
      side * (w / 2 + frame + leaf * 0.45) + Math.sin(trim.rotation.y) * 0.0115,
      0,
      0.03025 + Math.cos(trim.rotation.y) * 0.0115,
    );
    win.add(trim);
  }
}

/** Window box with an uneven hedge, trailing leaves and five blossoms. The back sits at z=0. */
export function createFlowerBox(width: number, mats: PaintedMaterialBank, bloomMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const x = width / 2;
  const [h, d] = [0.07, 0.085];
  place(
    g,
    shell(
      [
        ...quad([-x, 0, d], [x, 0, d], [x, h, d], [-x, h, d]),
        ...quad([-x, 0, 0], [x, 0, 0], [x, 0, d], [-x, 0, d]),
        ...quad([-x, 0, 0], [-x, 0, d], [-x, h, d], [-x, h, 0]),
        ...quad([x, 0, 0], [x, 0, d], [x, h, d], [x, h, 0]),
      ],
      [0, h / 2, d / 2],
    ),
    mats.woodDark,
    0, 0, 0,
  );

  const green: Face[] = [];
  const hx = x + 0.008;
  const [back, front] = [0.004, d + 0.01];
  const crest = [0.04, 0.062, 0.044, 0.066, 0.038].map(
    (y, i): Point => [-hx + (i * hx) / 2, h + y, d * 0.5],
  );
  const base = h - 0.008;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [crest[i]!, crest[i + 1]!];
    green.push(...quad([a[0], base, front], [b[0], base, front], b, a));
    green.push(...quad([a[0], base, back], [b[0], base, back], b, a));
  }
  for (const [i, side] of [[0, -hx], [4, hx]] as const) green.push([[side, base, back], [side, base, front], crest[i]!]);
  for (const [lx, drop] of [[-0.56, 0.05], [0.08, 0.036], [0.62, 0.056]] as const) {
    const cx = lx * x;
    const tip: Point = [cx, base - drop, d + 0.006];
    const rib: Point = [cx, base, d + 0.018];
    green.push([[cx - 0.022, base, d + 0.004], tip, rib], [rib, tip, [cx + 0.022, base, d + 0.004]]);
  }
  place(g, shell(green, [0, h - 0.02, d * 0.5]), mats.foliageOak, 0, 0, 0);

  const petals: Face[] = [];
  for (const [i, t] of [-0.8, -0.42, 0.02, 0.4, 0.8].entries()) {
    const s = 0.021;
    const by = h + (i % 2 ? 0.044 : 0.022);
    const bz = d * (i % 2 ? 0.7 : 0.95);
    // Four petals tilted up toward the player, peaked at the centre.
    const peak: Point = [t * x, by + 0.02, bz + 0.02];
    const rim: Point[] = [
      [t * x - s, by, bz], [t * x, by - s * 0.8, bz + s * 0.6],
      [t * x + s, by, bz], [t * x, by + s * 0.8, bz - s * 0.6],
    ];
    for (let k = 0; k < 4; k++) petals.push([rim[k]!, rim[(k + 1) % 4]!, peak]);
  }
  place(g, shell(petals, [0, -1, -1]), bloomMat, 0, 0, 0);
  return g;
}

/** Carved half-timber fan, the rosette of North German house fronts. Its flat edge rests on a beam. */
export function createFanRosette(radius: number, mat: THREE.Material): THREE.Mesh {
  const ribs = 8;
  const faces: Face[] = [];
  const hub: Point = [0, 0, 0.036];
  const rim = (i: number, z: number): Point => [
    Math.cos((i * Math.PI) / ribs) * radius,
    Math.sin((i * Math.PI) / ribs) * radius,
    z,
  ];
  for (let i = 0; i < ribs; i++) {
    const [low, high] = i % 2 ? [i + 1, i] : [i, i + 1];
    faces.push([hub, rim(low, 0), rim(high, 0.024)], [rim(low, 0), rim(high, 0), rim(high, 0.024)]);
  }
  return makeMesh(shell(faces, [0, radius * 0.3, -0.05]), mat, false, false);
}

/** Plank ribs, strap hinges and a brass knob for a `createArchedPortal` of the same size. */
export function createDoorFittings(w: number, h: number, mats: PaintedMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const face = 0.0455;
  for (const x of [-0.17, 0.17]) place(g, batten(0.014, h * 0.78, 0.007), mats.woodDark, x * w, h * 0.5, face);
  for (const y of [0.3, 0.66]) place(g, batten(w * 0.74, 0.028, 0.014), mats.woodDark, -w * 0.12, h * y, face);
  place(g, batten(0.036, 0.036, 0.026), mats.gold, w * 0.34, h * 0.47, face);
  return g;
}

// Outlines in units of the board radius, turned to face sideways under the bracket.
const EMBLEMS = {
  crown: [[-0.46, -0.36], [0.46, -0.36], [0.58, 0.3], [0.24, -0.02], [0, 0.5], [-0.24, -0.02], [-0.58, 0.3]],
  fish: [[-0.64, 0], [-0.2, -0.3], [0.26, -0.08], [0.6, -0.3], [0.48, 0], [0.6, 0.3], [0.26, 0.08], [-0.2, 0.3]],
} as const;

/** Painted guild board under an iron bracket. Mounted at z=0, readable from both sides. */
export function createGuildSign(
  emblem: keyof typeof EMBLEMS,
  radius: number,
  boardMat: THREE.Material,
  mats: PaintedMaterialBank,
): THREE.Group {
  const g = new THREE.Group();
  const reach = radius * 2 + 0.05;
  const hang = reach - radius - 0.012;
  const drop = -radius - 0.045;
  place(g, new THREE.BoxGeometry(0.024, 0.024, reach), mats.woodDark, 0, 0, reach / 2);
  const stay = place(g, new THREE.BoxGeometry(0.016, 0.016, reach * 0.62), mats.woodDark, 0, 0.05, reach * 0.26);
  stay.rotation.x = 0.4;
  place(g, new THREE.OctahedronGeometry(0.024), mats.gold, 0, 0, reach + 0.01);
  for (const dz of [-0.45, 0.45]) {
    place(g, new THREE.BoxGeometry(0.01, 0.08, 0.01), mats.woodDark, 0, -0.04, hang + dz * radius);
  }
  // Rim, board and emblem step outward, each thicker than the one around it.
  const rim = place(g, new THREE.CylinderGeometry(radius, radius, 0.024, 8), mats.gold, 0, drop, hang);
  const board = place(g, new THREE.CylinderGeometry(radius * 0.84, radius * 0.84, 0.036, 8), boardMat, 0, drop, hang);
  rim.rotation.z = board.rotation.z = Math.PI / 2;
  const shape = new THREE.Shape(EMBLEMS[emblem].map(([x, y]) => new THREE.Vector2(x * radius, y * radius)));
  const carved = new THREE.ExtrudeGeometry(shape, { depth: 0.052, bevelEnabled: false });
  carved.translate(0, 0, -0.026);
  place(g, carved, mats.gold, 0, drop, hang).rotation.y = Math.PI / 2;
  return g;
}

/**
 * Fittings for the Blender Kontor, in the local space of `kontor-architecture`.
 * The offsets follow art/kontor.obj: upper front windows at x = -0.62, 0 and 0.62,
 * the jetty panel between the beams at y = 1.18 and 1.27, the clock gable at z = 0.86.
 */
export function createKontorCraft(mats: PaintedMaterialBank): THREE.Group {
  const g = new THREE.Group();
  for (const x of [-0.62, 0, 0.62]) {
    const box = createFlowerBox(0.3, mats, x === 0 ? mats.pennantCream : mats.pennantRed);
    box.position.set(x, 1.292, 0.766);
    g.add(box);
    for (const side of [-1, 1]) {
      const trim = createShutterTrim(0.09, 0.32, mats.pennantCream);
      trim.position.set(x + side * 0.185, 1.55, 0.7905);
      g.add(trim);
    }
  }

  // Painted joist ends under the upper storey
  for (let i = 0; i < 9; i++) {
    place(g, new THREE.BoxGeometry(0.06, 0.064, 0.09), mats.woodPlank, -0.8 + i * 0.2, 1.225, 0.755);
  }

  // Iron wall anchors on the stepped clock gable
  for (const [x, y] of [[-0.13, 2.605], [0.13, 2.605], [-0.275, 2.462], [0.275, 2.462]] as const) {
    place(g, batten(0.018, 0.1, 0.014), mats.woodDark, x, y, 0.861);
    place(g, batten(0.056, 0.016, 0.012), mats.woodDark, x, y, 0.861);
  }

  const sign = createGuildSign("crown", 0.135, mats.pennantBlue, mats);
  sign.position.set(-0.93, 1.7, 0.755);
  g.add(sign);
  return g;
}
