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
  positions: number[];
  normals: number[];
  uvs: number[];
  colors?: number[];
  indices: number[];
  detailIndices?: number[];
  vertexCount: number;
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
  private readonly tmpVec = new THREE.Vector3();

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
        positions: [],
        normals: [],
        uvs: [],
        indices: [],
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
    if (colAttr && !bucket.colors) {
      bucket.colors = new Array<number>(bucket.vertexCount * 3).fill(1);
    }

    this.tmpNormalMat.getNormalMatrix(mat4);
    const flipWinding = mat4.determinant() < 0;
    const baseVertex = bucket.vertexCount;
    const count = posAttr.count;

    for (let i = 0; i < count; i++) {
      this.tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(mat4);
      bucket.positions.push(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);

      if (normAttr) {
        this.tmpVec.fromBufferAttribute(normAttr, i).applyMatrix3(this.tmpNormalMat);
        if (flipWinding) this.tmpVec.negate();
        const len = this.tmpVec.length();
        if (len > 1e-6) {
          this.tmpVec.divideScalar(len);
        } else {
          this.tmpVec.set(0, 1, 0);
        }
        bucket.normals.push(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);
      } else {
        bucket.normals.push(0, 1, 0);
      }

      if (uvAttr) {
        bucket.uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      } else {
        bucket.uvs.push(0, 0);
      }

      if (bucket.colors) {
        if (colAttr) {
          bucket.colors.push(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i));
        } else {
          bucket.colors.push(1, 1, 1);
        }
      }
    }

    // Keep detail at the end even when combining several already-batched models.
    const index = geometry.getIndex();
    const length = index?.count ?? count;
    const overviewCount = options.overviewCount ?? length;
    for (let i = 0; i + 2 < length; i += 3) {
      const indices = i < overviewCount ? bucket.indices : (bucket.detailIndices ??= []);
      const a = baseVertex + (index ? index.getX(i) : i);
      const b = baseVertex + (index ? index.getX(i + 1) : i + 1);
      const c = baseVertex + (index ? index.getX(i + 2) : i + 2);
      if (flipWinding) indices.push(a, c, b);
      else indices.push(a, b, c);
    }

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
      geo.setAttribute("position", new THREE.Float32BufferAttribute(bucket.positions, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(bucket.normals, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(bucket.uvs, 2));
      if (bucket.colors) {
        geo.setAttribute("color", new THREE.Float32BufferAttribute(bucket.colors, 3));
      }
      const indices = bucket.vertexCount <= 65535 ? new Uint16Array(count) : new Uint32Array(count);
      indices.set(bucket.indices);
      if (bucket.detailIndices) {
        indices.set(bucket.detailIndices, bucket.indices.length);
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
 * Low-poly golden wheat tuft (3 angled slender tapered grain stalks, 24 triangles total).
 * Resting on y=0 so it pivots naturally when swaying in the wind.
 */
export function createWheatTuftGeo(height = 0.34, spread = 0.075): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const stalks = [
    { angle: 0.2, lean: spread, h: height, w: 0.032, ox: 0, oz: 0 },
    { angle: 2.3, lean: spread * 1.08, h: height * 0.92, w: 0.03, ox: 0.025, oz: 0.015 },
    { angle: 4.35, lean: spread * 0.95, h: height * 1.04, w: 0.031, ox: -0.022, oz: 0.02 },
  ];

  let base = 0;
  for (const st of stalks) {
    const ca = Math.cos(st.angle);
    const sa = Math.sin(st.angle);
    const midX = st.ox + ca * st.lean * 0.45;
    const midZ = st.oz + sa * st.lean * 0.45;
    const midY = st.h * 0.62;
    const tipX = st.ox + ca * st.lean;
    const tipZ = st.oz + sa * st.lean;
    const tipY = st.h;

    // Triangular prism stalk base + nodding grain head pyramid
    const b0 = [st.ox + ca * st.w, 0, st.oz + sa * st.w] as const;
    const b1 = [
      st.ox + (-0.5 * ca - 0.866 * sa) * st.w,
      0,
      st.oz + (0.866 * ca - 0.5 * sa) * st.w,
    ] as const;
    const b2 = [
      st.ox + (-0.5 * ca + 0.866 * sa) * st.w,
      0,
      st.oz + (-0.866 * ca - 0.5 * sa) * st.w,
    ] as const;

    const ew = st.w * 1.18;
    const m0 = [midX + ca * ew, midY, midZ + sa * ew] as const;
    const m1 = [
      midX + (-0.5 * ca - 0.866 * sa) * ew,
      midY,
      midZ + (0.866 * ca - 0.5 * sa) * ew,
    ] as const;
    const m2 = [
      midX + (-0.5 * ca + 0.866 * sa) * ew,
      midY,
      midZ + (-0.866 * ca - 0.5 * sa) * ew,
    ] as const;

    const pts = [b0, b1, b2, m0, m1, m2, [tipX, tipY, tipZ] as const];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      positions.push(p[0], p[1], p[2]);
      normals.push(ca * 0.25, 0.94, sa * 0.25);
      uvs.push(i % 2, p[1] / st.h);
    }

    // 3 outward-wound side quads (base -> mid) + 3 upper ear triangles (mid -> tip)
    indices.push(
      base + 0, base + 4, base + 1,
      base + 0, base + 3, base + 4,
      base + 1, base + 5, base + 2,
      base + 1, base + 4, base + 5,
      base + 2, base + 3, base + 0,
      base + 2, base + 5, base + 3,
      base + 3, base + 6, base + 4,
      base + 4, base + 6, base + 5,
      base + 5, base + 6, base + 3,
    );
    base += 7;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Deterministically faceted craggy boulder resting near y=0.
 */
export function createBoulderGeo(radius: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Quantize direction so seam vertices receive identical displacement
    const qx = Math.round(x * 100);
    const qy = Math.round(y * 100);
    const qz = Math.round(z * 100);
    let h = Math.imul(qx * 73856093 ^ qy * 19349663 ^ qz * 83492791 ^ (seed * 2654435761), 0x45d9f3b);
    h = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    const scale = 0.78 + h * 0.38;
    const ny = y < 0 ? y * 0.58 : y * scale;
    pos.setXYZ(i, x * scale, ny, z * scale);
  }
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
