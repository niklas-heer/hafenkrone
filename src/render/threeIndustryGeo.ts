import * as THREE from "#island-scene";

export interface AddPartOptions {
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: number | readonly [number, number, number];
  matrix?: THREE.Matrix4;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Keep input geometry alive instead of disposing it after baking. */
  keepGeometry?: boolean;
  /** Number of leading indices to keep at overview zoom. Defaults to all. */
  overviewCount?: number;
}

interface MergeBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors?: Float32Array;
  indices: IndexList;
  detailIndices?: IndexList;
  vertexCount: number;
}

/** A list of indices that grows in place. A city bakes hundreds of thousands. */
class IndexList {
  array = new Uint32Array(192);
  length = 0;

  reserve(more: number): void {
    if (this.length + more <= this.array.length) return;
    const grown = new Uint32Array(Math.max(this.array.length * 2, this.length + more));
    grown.set(this.array);
    this.array = grown;
  }
}

function roomFor(values: Float32Array, length: number): Float32Array {
  if (length <= values.length) return values;
  const grown = new Float32Array(Math.max(values.length * 2, length));
  grown.set(values);
  return grown;
}

/** The first `size` numbers of every vertex, one after the other. Ordinary
 * attributes are stored that way already and come back without a copy. */
function flat(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: 2 | 3): Float32Array {
  const { array, count, itemSize } = attribute;
  if (!("data" in attribute) && array instanceof Float32Array && itemSize === size) return array;
  const values = new Float32Array(count * size);
  for (let i = 0; i < count; i++) {
    values[i * size] = attribute.getX(i);
    values[i * size + 1] = attribute.getY(i);
    if (size === 3) values[i * size + 2] = attribute.getZ(i);
  }
  return values;
}

/**
 * Deterministic local Mulberry32 PRNG (pure closure, zero global state).
 */
export function createLocalRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Collects static or sub-rig geometries and merges them per (material, castShadow, receiveShadow)
 * bucket into tight indexed BufferGeometries. Produces minimal draw calls for iPad while keeping
 * every mesh a standard THREE.Mesh compatible with raycast picking, ghosting, and static batching.
 */
export class StaticMeshBuilder {
  private readonly matIds = new Map<THREE.Material, number>();
  private readonly buckets = new Map<string, MergeBucket>();
  private nextMatId = 1;

  // Local scratch instances owned by this builder (no module-level mutable globals)
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpNormalMat = new THREE.Matrix3();

  public add(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options: AddPartOptions = {},
  ): this {
    const castShadow = options.castShadow ?? true;
    const receiveShadow = options.receiveShadow ?? true;

    let matId = this.matIds.get(material);
    if (matId === undefined) {
      matId = this.nextMatId++;
      this.matIds.set(material, matId);
    }
    const key = `${matId}:${castShadow ? 1 : 0}:${receiveShadow ? 1 : 0}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        castShadow,
        receiveShadow,
        positions: new Float32Array(384),
        normals: new Float32Array(384),
        uvs: new Float32Array(256),
        indices: new IndexList(),
        vertexCount: 0,
      };
      this.buckets.set(key, bucket);
    }

    let mat4: THREE.Matrix4;
    if (options.matrix) {
      mat4 = options.matrix;
    } else {
      const p = options.pos;
      const r = options.rot;
      const sc = options.scale;
      this.tmpPos.set(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 0);
      this.tmpEuler.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0, "XYZ");
      this.tmpQuat.setFromEuler(this.tmpEuler);
      if (typeof sc === "number") {
        this.tmpScale.setScalar(sc);
      } else if (sc) {
        this.tmpScale.set(sc[0], sc[1], sc[2]);
      } else {
        this.tmpScale.set(1, 1, 1);
      }
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mat4 = this.tmpMatrix;
    }

    const posAttr = geometry.getAttribute("position");
    if (!posAttr || posAttr.count === 0) {
      if (!options.keepGeometry) geometry.dispose();
      return this;
    }

    if (!geometry.getAttribute("normal")) {
      geometry.computeVertexNormals();
    }
    const normAttr = geometry.getAttribute("normal");
    const uvAttr = geometry.getAttribute("uv");
    const colAttr = geometry.getAttribute("color");
    if (colAttr && !bucket.colors) bucket.colors = new Float32Array(bucket.positions.length).fill(1);

    this.tmpNormalMat.getNormalMatrix(mat4);
    const flipWinding = mat4.determinant() < 0;
    const baseVertex = bucket.vertexCount;
    const count = posAttr.count;
    const end = baseVertex + count;
    const positions = (bucket.positions = roomFor(bucket.positions, end * 3));
    const normals = (bucket.normals = roomFor(bucket.normals, end * 3));
    const uvs = (bucket.uvs = roomFor(bucket.uvs, end * 2));

    const from = flat(posAttr, 3);
    const facing = flat(normAttr, 3);
    const m = mat4.elements;
    const n = this.tmpNormalMat.elements;
    const side = flipWinding ? -1 : 1;
    for (let i = 0, at = baseVertex * 3; i < count * 3; i += 3, at += 3) {
      const x = from[i]!, y = from[i + 1]!, z = from[i + 2]!;
      positions[at] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      positions[at + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      positions[at + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      const fx = facing[i]!, fy = facing[i + 1]!, fz = facing[i + 2]!;
      const nx = n[0]! * fx + n[3]! * fy + n[6]! * fz;
      const ny = n[1]! * fx + n[4]! * fy + n[7]! * fz;
      const nz = n[2]! * fx + n[5]! * fy + n[8]! * fz;
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const unit = length > 1e-6 ? side / length : 0;
      normals[at] = nx * unit;
      normals[at + 1] = unit ? ny * unit : 1;
      normals[at + 2] = nz * unit;
    }
    // Fresh storage is zero, which is also the default.
    if (uvAttr) uvs.set(flat(uvAttr, 2).subarray(0, count * 2), baseVertex * 2);
    if (bucket.colors) {
      const colors = (bucket.colors = roomFor(bucket.colors, end * 3));
      if (colAttr) colors.set(flat(colAttr, 3).subarray(0, count * 3), baseVertex * 3);
      else colors.fill(1, baseVertex * 3, end * 3);
    }

    // Keep detail at the end even when combining several already-batched models.
    const index = geometry.getIndex();
    const length = index?.count ?? count;
    const triangles = length - (length % 3);
    const overview = Math.min(triangles, Math.ceil((options.overviewCount ?? length) / 3) * 3);
    const order = index?.array;
    const second = flipWinding ? 2 : 1;
    const append = (list: IndexList, start: number, stop: number) => {
      list.reserve(stop - start);
      const { array } = list;
      let at = list.length;
      for (let i = start; i < stop; i += 3) {
        array[at++] = baseVertex + (order ? order[i]! : i);
        array[at++] = baseVertex + (order ? order[i + second]! : i + second);
        array[at++] = baseVertex + (order ? order[i + 3 - second]! : i + 3 - second);
      }
      list.length = at;
    };
    append(bucket.indices, 0, overview);
    if (overview < triangles) append((bucket.detailIndices ??= new IndexList()), overview, triangles);

    bucket.vertexCount += count;

    if (!options.keepGeometry) {
      geometry.dispose();
    }
    return this;
  }

  public addBox(
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
    options: AddPartOptions = {},
  ): this {
    return this.add(new THREE.BoxGeometry(w, h, d), material, options);
  }

  public addCylinder(
    rTop: number,
    rBot: number,
    h: number,
    segs: number,
    material: THREE.Material,
    options: AddPartOptions = {},
  ): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, segs), material, options);
  }

  public addCone(
    r: number,
    h: number,
    segs: number,
    material: THREE.Material,
    options: AddPartOptions = {},
  ): this {
    return this.add(new THREE.ConeGeometry(r, h, segs), material, options);
  }

  public buildInto(parent: THREE.Object3D, namePrefix = "static"): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    let idx = 0;
    for (const bucket of this.buckets.values()) {
      const count = bucket.indices.length + (bucket.detailIndices?.length ?? 0);
      if (bucket.vertexCount === 0 || count === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(bucket.positions.slice(0, bucket.vertexCount * 3), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(bucket.normals.slice(0, bucket.vertexCount * 3), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(bucket.uvs.slice(0, bucket.vertexCount * 2), 2));
      if (bucket.colors) {
        geo.setAttribute("color", new THREE.BufferAttribute(bucket.colors.slice(0, bucket.vertexCount * 3), 3));
      }
      const indices = bucket.vertexCount <= 65535 ? new Uint16Array(count) : new Uint32Array(count);
      indices.set(bucket.indices.array.subarray(0, bucket.indices.length));
      if (bucket.detailIndices) {
        indices.set(bucket.detailIndices.array.subarray(0, bucket.detailIndices.length), bucket.indices.length);
        geo.userData.overviewCount = bucket.indices.length;
      }
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, bucket.material);
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.name = `${namePrefix}-${idx++}`;
      mesh.userData.architecture = namePrefix === "architecture" || namePrefix.endsWith("-static");
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    this.matIds.clear();
    return meshes;
  }
}

/**
 * Builds a bell-cast (gently flared eave) hipped roof centered at x=0, z=0 resting on y=0.
 * Set ridgeInsetX / ridgeInsetZ to shape pavilion, hipped, or clipped-gable silhouettes.
 */
export function createHippedRoofGeo(
  width: number,
  depth: number,
  height: number,
  ridgeInsetX = Math.min(width, depth) * 0.42,
  ridgeInsetZ = depth * 0.5,
  eaveFlare = 0.08,
): THREE.BufferGeometry {
  const hx = width / 2;
  const hz = depth / 2;
  const rx = Math.max(0, hx - ridgeInsetX);
  const rz = Math.max(0, hz - ridgeInsetZ);

  const midT = 0.34;
  const midY = height * midT;
  const pull = midT + eaveFlare;
  const mx = hx + (rx - hx) * pull;
  const mz = hz + (rz - hz) * pull;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  const pushTri = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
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
    if (nrm.lengthSq() < 1e-10) return;
    nrm.normalize();

    const base = positions.length / 3;
    positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    normals.push(nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z);
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
    indices.push(base, base + 1, base + 2);
  };

  const pushQuad = (
    bl: readonly [number, number, number],
    br: readonly [number, number, number],
    tr: readonly [number, number, number],
    tl: readonly [number, number, number],
  ): void => {
    const wBot = Math.hypot(br[0] - bl[0], br[2] - bl[2]);
    const wTop = Math.hypot(tr[0] - tl[0], tr[2] - tl[2]);
    const slope = Math.hypot(
      (tl[0] + tr[0]) * 0.5 - (bl[0] + br[0]) * 0.5,
      tl[1] - bl[1],
      (tl[2] + tr[2]) * 0.5 - (bl[2] + br[2]) * 0.5,
    );
    const uSpan = Math.max(0.15, wBot * 0.85);
    const uTopHalf = (wTop * 0.85) * 0.5;
    const uMid = uSpan * 0.5;
    const vSpan = Math.max(0.15, slope * 0.9);

    if (wTop < 1e-4) {
      pushTri(bl, br, tr, [0, 0], [uSpan, 0], [uMid, vSpan]);
    } else {
      pushTri(bl, br, tr, [0, 0], [uSpan, 0], [uMid + uTopHalf, vSpan]);
      pushTri(bl, tr, tl, [0, 0], [uMid + uTopHalf, vSpan], [uMid - uTopHalf, vSpan]);
    }
  };

  const addRingBand = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
  ): void => {
    // Front (+Z)
    pushQuad([-x0, y0, z0], [x0, y0, z0], [x1, y1, z1], [-x1, y1, z1]);
    // Right (+X)
    pushQuad([x0, y0, z0], [x0, y0, -z0], [x1, y1, -z1], [x1, y1, z1]);
    // Back (-Z)
    pushQuad([x0, y0, -z0], [-x0, y0, -z0], [-x1, y1, -z1], [x1, y1, -z1]);
    // Left (-X)
    pushQuad([-x0, y0, -z0], [-x0, y0, z0], [-x1, y1, z1], [-x1, y1, -z1]);
  };

  addRingBand(hx, 0, hz, mx, midY, mz);
  addRingBand(mx, midY, mz, rx, height, rz);

  // Solid underside cap
  pushTri([-hx, 0, hz], [-hx, 0, -hz], [hx, 0, -hz], [0, 0], [0, 1], [1, 1]);
  pushTri([-hx, 0, hz], [hx, 0, -hz], [hx, 0, hz], [0, 0], [1, 1], [1, 0]);

  // Flat top cap if mansard/curb top is non-zero
  if (rx > 1e-4 && rz > 1e-4) {
    pushTri([-rx, height, rz], [rx, height, rz], [rx, height, -rz], [0, 0], [1, 0], [1, 1]);
    pushTri([-rx, height, rz], [rx, height, -rz], [-rx, height, -rz], [0, 0], [1, 1], [0, 1]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a traditional European bell-cast curved gable roof (shell + solid gable wall infill).
 * Ridge runs along X, width along X, depth along Z, resting on y=0.
 */
export function createBellCastGableRoofParts(
  width: number,
  depth: number,
  height: number,
  eaveOverhang = 0.11,
  thickness = 0.085,
): { shell: THREE.BufferGeometry; gable: THREE.BufferGeometry } {
  const halfD = depth / 2;
  const eaveZ = halfD + eaveOverhang;
  const midZ = halfD * 0.56;
  const midY = height * 0.44;
  const flareDrop = -0.04;

  const shellShape = new THREE.Shape();
  shellShape.moveTo(-eaveZ, flareDrop);
  shellShape.lineTo(-midZ, midY);
  shellShape.lineTo(0, height + thickness);
  shellShape.lineTo(midZ, midY);
  shellShape.lineTo(eaveZ, flareDrop);
  shellShape.lineTo(eaveZ - thickness * 0.7, flareDrop - thickness * 0.6);
  shellShape.lineTo(midZ - thickness * 0.45, midY - thickness * 0.75);
  shellShape.lineTo(0, height - thickness * 0.15);
  shellShape.lineTo(-(midZ - thickness * 0.45), midY - thickness * 0.75);
  shellShape.lineTo(-(eaveZ - thickness * 0.7), flareDrop - thickness * 0.6);
  shellShape.closePath();

  const shellLen = width + eaveOverhang * 1.6;
  const shell = new THREE.ExtrudeGeometry(shellShape, {
    depth: shellLen,
    bevelEnabled: false,
  });
  shell.rotateY(Math.PI / 2);
  shell.translate(-shellLen / 2, 0, 0);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-halfD + 0.02, 0);
  gableShape.lineTo(-midZ + 0.03, midY - 0.02);
  gableShape.lineTo(0, height - 0.01);
  gableShape.lineTo(midZ - 0.03, midY - 0.02);
  gableShape.lineTo(halfD - 0.02, 0);
  gableShape.closePath();

  const gableLen = Math.max(0.05, width - 0.06);
  const gable = new THREE.ExtrudeGeometry(gableShape, {
    depth: gableLen,
    bevelEnabled: false,
  });
  gable.rotateY(Math.PI / 2);
  gable.translate(-gableLen / 2, 0, 0);

  return { shell, gable };
}

/**
 * Builds a classic two-pitch European gambrel barn roof (shell + solid gable wall infill).
 * Ridge runs along X, width along X, depth along Z, resting on y=0.
 */
export function createGambrelRoofParts(
  width: number,
  depth: number,
  lowerH: number,
  upperH: number,
): { shell: THREE.BufferGeometry; gable: THREE.BufferGeometry } {
  const halfD = depth / 2;
  const eaveZ = halfD + 0.1;
  const knuckleZ = halfD * 0.64;
  const totalH = lowerH + upperH;
  const t = 0.08;

  const shellShape = new THREE.Shape();
  shellShape.moveTo(-eaveZ, -0.04);
  shellShape.lineTo(-knuckleZ, lowerH + t * 0.5);
  shellShape.lineTo(0, totalH + t);
  shellShape.lineTo(knuckleZ, lowerH + t * 0.5);
  shellShape.lineTo(eaveZ, -0.04);
  shellShape.lineTo(eaveZ - t * 0.75, -0.04 - t * 0.5);
  shellShape.lineTo(knuckleZ - t * 0.55, lowerH - t * 0.45);
  shellShape.lineTo(0, totalH - t * 0.1);
  shellShape.lineTo(-(knuckleZ - t * 0.55), lowerH - t * 0.45);
  shellShape.lineTo(-(eaveZ - t * 0.75), -0.04 - t * 0.5);
  shellShape.closePath();

  const shellLen = width + 0.18;
  const shell = new THREE.ExtrudeGeometry(shellShape, {
    depth: shellLen,
    bevelEnabled: false,
  });
  shell.rotateY(Math.PI / 2);
  shell.translate(-shellLen / 2, 0, 0);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-halfD + 0.02, 0);
  gableShape.lineTo(-knuckleZ + 0.03, lowerH - 0.01);
  gableShape.lineTo(0, totalH - 0.01);
  gableShape.lineTo(knuckleZ - 0.03, lowerH - 0.01);
  gableShape.lineTo(halfD - 0.02, 0);
  gableShape.closePath();

  const gableLen = Math.max(0.05, width - 0.05);
  const gable = new THREE.ExtrudeGeometry(gableShape, {
    depth: gableLen,
    bevelEnabled: false,
  });
  gable.rotateY(Math.PI / 2);
  gable.translate(-gableLen / 2, 0, 0);

  return { shell, gable };
}

/**
 * Builds a solid stone archway wall block with an open semicircular Romanesque arch cutout.
 * Centered on X and Z, resting on y=0.
 */
export function createStoneArchwayGeo(
  width: number,
  height: number,
  depth: number,
  pillarWidth: number,
  crownMargin = 0.1,
): THREE.BufferGeometry {
  const hw = width / 2;
  const archR = Math.max(0.05, hw - pillarWidth);
  const springY = Math.max(0.04, height - crownMargin - archR);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(-archR, 0);
  shape.lineTo(-archR, springY);
  shape.absarc(0, springY, archR, Math.PI, 0, true);
  shape.lineTo(archR, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/**
 * Curved-stave oak barrel resting on y=0 (bulging belly, recessed top lid).
 */
export function createBarrelGeo(
  endRadius = 0.115,
  bellyRadius = 0.145,
  height = 0.3,
  radialSegs = 10,
): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(endRadius, 0),
    new THREE.Vector2(endRadius + (bellyRadius - endRadius) * 0.72, height * 0.24),
    new THREE.Vector2(bellyRadius, height * 0.5),
    new THREE.Vector2(endRadius + (bellyRadius - endRadius) * 0.72, height * 0.76),
    new THREE.Vector2(endRadius, height),
    new THREE.Vector2(endRadius * 0.84, height),
    new THREE.Vector2(endRadius * 0.84, height - 0.025),
    new THREE.Vector2(0, height - 0.025),
  ];
  return new THREE.LatheGeometry(pts, radialSegs);
}

/**
 * Sculpted Hanseatic patinated copper onion/bell cupola spire resting on y=0.
 */
export function createOnionSpireGeo(
  baseRadius: number,
  height: number,
  radialSegs = 12,
): THREE.BufferGeometry {
  const r = baseRadius;
  const h = height;
  const pts = [
    new THREE.Vector2(r * 1.12, 0),
    new THREE.Vector2(r * 0.96, h * 0.07),
    new THREE.Vector2(r * 1.14, h * 0.2),
    new THREE.Vector2(r * 1.06, h * 0.33),
    new THREE.Vector2(r * 0.7, h * 0.48),
    new THREE.Vector2(r * 0.36, h * 0.62),
    new THREE.Vector2(r * 0.22, h * 0.76),
    new THREE.Vector2(r * 0.08, h * 0.92),
    new THREE.Vector2(0.005, h),
  ];
  return new THREE.LatheGeometry(pts, radialSegs);
}

/**
 * Hourglass cinched wheat sheaf resting on y=0.
 */
export function createWheatSheafGeo(radius = 0.14, height = 0.42): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius * 1.05, 0),
    new THREE.Vector2(radius * 0.88, height * 0.24),
    new THREE.Vector2(radius * 0.54, height * 0.46),
    new THREE.Vector2(radius * 0.62, height * 0.56),
    new THREE.Vector2(radius * 1.08, height * 0.84),
    new THREE.Vector2(radius * 0.78, height),
    new THREE.Vector2(0, height * 0.94),
  ];
  return new THREE.LatheGeometry(pts, 8);
}

/**
 * Tuft of ripe wheat: seven thin stalks with nodding ears (77 triangles).
 * Resting on y=0 so it pivots naturally when swaying in the wind.
 */
export function createWheatTuftGeo(height = 0.34, spread = 0.075): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  type Point = readonly [number, number, number];
  // Flat faces, wound away from the axis of the stalk they belong to.
  const face = (axis: Point, ...corners: [Point, Point, Point]) => {
    const [a, b, c] = corners;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const out = [0, 1, 2].reduce((sum, k) => sum + n[k]! * ((a[k]! + b[k]! + c[k]!) / 3 - axis[k]!), 0);
    for (const p of out < 0 ? [a, c, b] : corners) {
      positions.push(...p);
      uvs.push(p[0] * 4 + 0.5, Math.min(1, Math.max(0, p[1] / height)));
    }
  };
  const ring = (center: Point, radius: number, sides: number, turn: number): Point[] =>
    Array.from({ length: sides }, (_, k) => {
      const angle = turn + (k / sides) * Math.PI * 2;
      return [center[0] + Math.cos(angle) * radius, center[1], center[2] + Math.sin(angle) * radius] as const;
    });

  // Seven thin stalks lean apart and end in heavy, nodding ears.
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.39996;
    const reach = spread * Math.sqrt((i + 0.3) / 7);
    const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
    const tall = height * (0.74 + 0.2 * ((i * 0.618) % 1));
    const root: Point = [ca * reach * 0.6, 0, sa * reach * 0.6];
    const neck: Point = [ca * reach, tall, sa * reach];
    const stem = ring(root, 0.0085, 3, angle);
    for (let k = 0; k < 3; k++) face([root[0], tall / 3, root[2]], stem[k]!, stem[(k + 1) % 3]!, neck);
    const belly: Point = [neck[0] + ca * 0.012, tall + height * 0.1, neck[2] + sa * 0.012];
    const tip: Point = [neck[0] + ca * 0.04, tall + height * 0.27, neck[2] + sa * 0.04];
    const ear = ring(belly, 0.021, 4, angle);
    for (let k = 0; k < 4; k++) {
      face(belly, ear[k]!, ear[(k + 1) % 4]!, tip);
      face(belly, ear[k]!, ear[(k + 1) % 4]!, neck);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(positions.filter((_, k) => k % 3 === 0).map((_, k) => k));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Self-contained animated smoke emitter whose root is marked userData.animated = true.
 * Smoke puffs are marked userData.ignorePick = true and own their local transparent materials.
 */
export function createIndustrySmokeRig(
  originX: number,
  originY: number,
  originZ: number,
  options: {
    puffCount?: number;
    color?: number;
    maxRise?: number;
    baseRadius?: number;
    maxOpacity?: number;
    speed?: number;
    phaseOffset?: number;
  } = {},
): { group: THREE.Group; animate: (timeSec: number) => void } {
  const count = options.puffCount ?? 4;
  const color = options.color ?? 0xf5efe3;
  const maxRise = options.maxRise ?? 1.05;
  const baseRadius = options.baseRadius ?? 0.095;
  const maxOpacity = options.maxOpacity ?? 0.46;
  const speed = options.speed ?? 0.44;
  const phaseOffset = options.phaseOffset ?? 0;

  const group = new THREE.Group();
  group.name = "industry-smoke";
  group.userData.animated = true;
  group.userData.smokeEmitter = {
    originX,
    originY,
    originZ,
    count,
    color,
    maxRise,
    baseRadius,
    maxOpacity,
    speed,
    phaseOffset,
    kind: "industry",
  };

  const puffGeo = new THREE.IcosahedronGeometry(baseRadius, 1);
  const puffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }> = [];

  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color,
      transparent: true,
      opacity: maxOpacity * 0.5,
      roughness: 1,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.ignorePick = true;
    mesh.position.set(originX, originY + (i / count) * maxRise, originZ);
    group.add(mesh);
    puffs.push({ mesh, mat });
  }

  group.userData.releaseSmoke = () => {
    puffGeo.dispose();
    for (const p of puffs) p.mat.dispose();
    group.clear();
    puffs.length = 0;
  };
  return {
    group,
    animate(timeSec: number) {
      for (let i = 0; i < puffs.length; i++) {
        const phase = (((timeSec * speed + phaseOffset + i / count) % 1) + 1) % 1;
        const entry = puffs[i]!;
        entry.mesh.position.set(
          originX + Math.sin(phase * 5.2 + i * 1.3) * 0.13,
          originY + phase * maxRise,
          originZ + Math.cos(phase * 4.1 + i * 0.9) * 0.09,
        );
        entry.mesh.scale.setScalar(0.55 + phase * 1.35);
        entry.mat.opacity = Math.sin(phase * Math.PI) * maxOpacity;
      }
    },
  };
}
