import { BufferAttribute, BufferGeometry } from "./geometry.ts";

const TURN = Math.PI * 2;

/** Fills exactly sized arrays. Corner a of each quad follows the winding that
 * faces outwards, split along the diagonal b-d. */
class Surface {
  private readonly position: Float32Array;
  private readonly normal: Float32Array;
  private readonly uv: Float32Array;
  private readonly index: Uint16Array | Uint32Array;
  /** Vertices and index entries written so far. */
  vertices = 0;
  indices = 0;

  constructor(vertices: number, triangles: number) {
    this.position = new Float32Array(vertices * 3);
    this.normal = new Float32Array(vertices * 3);
    this.uv = new Float32Array(vertices * 2);
    // 65535 is reserved to restart a primitive, so it is never a vertex.
    this.index = vertices > 65535 ? new Uint32Array(triangles * 3) : new Uint16Array(triangles * 3);
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): void {
    const at = this.vertices * 3, uvAt = this.vertices * 2;
    this.position[at] = x;
    this.position[at + 1] = y;
    this.position[at + 2] = z;
    this.normal[at] = nx;
    this.normal[at + 1] = ny;
    this.normal[at + 2] = nz;
    this.uv[uvAt] = u;
    this.uv[uvAt + 1] = v;
    this.vertices++;
  }

  triangle(a: number, b: number, c: number): void {
    this.index[this.indices++] = a;
    this.index[this.indices++] = b;
    this.index[this.indices++] = c;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(a, b, d);
    this.triangle(b, c, d);
  }

  /** Quads over the rows of cols + 1 vertices that start at base. */
  grid(base: number, cols: number, rows: number): void {
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const a = base + row * (cols + 1) + col, b = a + cols + 1;
      this.quad(a, b, b + 1, a + 1);
    }
  }

  install(geometry: BufferGeometry): void {
    geometry.setIndex(new BufferAttribute(this.index, 1));
    geometry.setAttribute("position", new BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new BufferAttribute(this.normal, 3));
    geometry.setAttribute("uv", new BufferAttribute(this.uv, 2));
  }
}

const inverseLength = (x: number, y: number, z: number) => 1 / (Math.sqrt(x * x + y * y + z * z) || 1);

/** Groups run +X, -X, +Y, -Y, +Z, -Z, so a caller can pick single faces. */
export class BoxGeometry extends BufferGeometry {
  override readonly type: string = "BoxGeometry";

  constructor(width = 1, height = 1, depth = 1, widthSegments = 1, heightSegments = 1, depthSegments = 1) {
    super();
    const sx = Math.floor(widthSegments), sy = Math.floor(heightSegments), sz = Math.floor(depthSegments);
    const surface = new Surface(
      2 * ((sz + 1) * (sy + 1) + (sx + 1) * (sz + 1) + (sx + 1) * (sy + 1)),
      4 * (sz * sy + sx * sz + sx * sy),
    );
    const point = [0, 0, 0], normal = [0, 0, 0];
    let group = 0;
    // Looking at a face from outside, texture u runs along one axis and v runs
    // up another. The signs say whether the axis points the same way.
    const face = (
      uAxis: number, uSign: number, uSize: number, cols: number,
      vAxis: number, vSign: number, vSize: number, rows: number,
      axis: number, facing: number, distance: number,
    ) => {
      const base = surface.vertices, start = surface.indices;
      const uStep = uSize / cols, vStep = vSize / rows;
      normal.fill(0);
      normal[axis] = facing;
      point[axis] = distance / 2 * facing;
      for (let row = 0; row <= rows; row++) {
        point[vAxis] = (row * vStep - vSize / 2) * vSign;
        for (let col = 0; col <= cols; col++) {
          point[uAxis] = (col * uStep - uSize / 2) * uSign;
          surface.vertex(
            point[0]!, point[1]!, point[2]!, normal[0]!, normal[1]!, normal[2]!,
            col / cols, 1 - row / rows,
          );
        }
      }
      surface.grid(base, cols, rows);
      this.addGroup(start, surface.indices - start, group++);
    };
    face(2, -1, depth, sz, 1, -1, height, sy, 0, 1, width);
    face(2, 1, depth, sz, 1, -1, height, sy, 0, -1, width);
    face(0, 1, width, sx, 2, 1, depth, sz, 1, 1, height);
    face(0, 1, width, sx, 2, -1, depth, sz, 1, -1, height);
    face(0, 1, width, sx, 1, -1, height, sy, 2, 1, depth);
    face(0, -1, width, sx, 1, -1, height, sy, 2, -1, depth);
    surface.install(this);
  }
}

/** Upright in the XY plane, facing +Z. */
export class PlaneGeometry extends BufferGeometry {
  override readonly type: string = "PlaneGeometry";

  constructor(width = 1, height = 1, widthSegments = 1, heightSegments = 1) {
    super();
    const cols = Math.floor(widthSegments), rows = Math.floor(heightSegments);
    const surface = new Surface((cols + 1) * (rows + 1), cols * rows * 2);
    const colStep = width / cols, rowStep = height / rows;
    for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
      surface.vertex(
        col * colStep - width / 2, -(row * rowStep - height / 2), 0,
        0, 0, 1, col / cols, 1 - row / rows,
      );
    }
    surface.grid(0, cols, rows);
    surface.install(this);
  }
}

/** Rows run from the north pole down. Poles repeat their vertex per column so
 * each triangle keeps its own texture centre. */
export class SphereGeometry extends BufferGeometry {
  override readonly type: string = "SphereGeometry";

  constructor(
    radius = 1, widthSegments = 32, heightSegments = 16,
    phiStart = 0, phiLength = TURN, thetaStart = 0, thetaLength = Math.PI,
  ) {
    super();
    const cols = Math.max(3, Math.floor(widthSegments));
    const rows = Math.max(2, Math.floor(heightSegments));
    const north = thetaStart <= 0;
    const south = Math.min(thetaStart + thetaLength, Math.PI) >= Math.PI;
    const surface = new Surface(
      (cols + 1) * (rows + 1), cols * (rows * 2 - (north ? 1 : 0) - (south ? 1 : 0)),
    );
    for (let row = 0; row <= rows; row++) {
      const v = row / rows, theta = thetaStart + v * thetaLength;
      // Math.sin(Math.PI) is not quite zero, and the pole should be one point.
      const ring = row === rows && south ? 0 : Math.sin(theta);
      const shift = row === 0 && thetaStart === 0 ? 0.5 / cols : row === rows && south ? -0.5 / cols : 0;
      for (let col = 0; col <= cols; col++) {
        const u = col / cols, phi = phiStart + u * phiLength;
        const x = -radius * Math.cos(phi) * ring;
        const y = radius * Math.cos(theta);
        const z = radius * Math.sin(phi) * ring;
        const unit = inverseLength(x, y, z);
        surface.vertex(x, y, z, x * unit, y * unit, z * unit, u + shift, 1 - v);
      }
    }
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const b = row * (cols + 1) + col, a = b + 1, c = b + cols + 1, d = c + 1;
      if (row > 0 || !north) surface.triangle(a, b, d);
      if (row < rows - 1 || !south) surface.triangle(b, c, d);
    }
    surface.install(this);
  }
}

/** Groups: 0 for the side, 1 for the top cap, 2 for the bottom cap. A radius
 * of zero brings that end to a point without a cap. */
export class CylinderGeometry extends BufferGeometry {
  override readonly type: string = "CylinderGeometry";

  constructor(
    radiusTop = 1, radiusBottom = 1, height = 1, radialSegments = 32, heightSegments = 1,
    openEnded = false, thetaStart = 0, thetaLength = TURN,
  ) {
    super();
    const cols = Math.floor(radialSegments), rows = Math.floor(heightSegments);
    const topCap = !openEnded && radiusTop > 0, bottomCap = !openEnded && radiusBottom > 0;
    const caps = (topCap ? 1 : 0) + (bottomCap ? 1 : 0);
    const surface = new Surface(
      (cols + 1) * (rows + 1) + caps * (cols * 2 + 1),
      cols * (rows * 2 - (radiusTop > 0 ? 0 : 1) - (radiusBottom > 0 ? 0 : 1) + caps),
    );
    const half = height / 2;
    const slope = (radiusBottom - radiusTop) / height;
    for (let row = 0; row <= rows; row++) {
      const v = row / rows, radius = v * (radiusBottom - radiusTop) + radiusTop;
      for (let col = 0; col <= cols; col++) {
        const u = col / cols, theta = u * thetaLength + thetaStart;
        const sin = Math.sin(theta), cos = Math.cos(theta);
        const unit = inverseLength(sin, slope, cos);
        surface.vertex(
          radius * sin, -v * height + half, radius * cos,
          sin * unit, slope * unit, cos * unit, u, 1 - v,
        );
      }
    }
    for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
      const a = row * (cols + 1) + col, b = a + cols + 1, c = b + 1, d = a + 1;
      if (radiusTop > 0 || row > 0) surface.triangle(a, b, d);
      if (radiusBottom > 0 || row < rows - 1) surface.triangle(b, c, d);
    }
    this.addGroup(0, surface.indices, 0);

    const cap = (radius: number, side: number, group: number) => {
      const centre = surface.vertices, rim = centre + cols, start = surface.indices;
      // One centre per wedge, as at the poles of a sphere.
      for (let col = 0; col < cols; col++) surface.vertex(0, half * side, 0, 0, side, 0, 0.5, 0.5);
      for (let col = 0; col <= cols; col++) {
        const theta = col / cols * thetaLength + thetaStart;
        const sin = Math.sin(theta), cos = Math.cos(theta);
        surface.vertex(
          radius * sin, half * side, radius * cos, 0, side, 0,
          cos * 0.5 + 0.5, sin * 0.5 * side + 0.5,
        );
      }
      for (let col = 0; col < cols; col++) {
        if (side > 0) surface.triangle(rim + col, rim + col + 1, centre + col);
        else surface.triangle(rim + col + 1, rim + col, centre + col);
      }
      this.addGroup(start, surface.indices - start, group);
    };
    if (topCap) cap(radiusTop, 1, 1);
    if (bottomCap) cap(radiusBottom, -1, 2);
    surface.install(this);
  }
}

export class ConeGeometry extends CylinderGeometry {
  override readonly type: string = "ConeGeometry";

  constructor(
    radius = 1, height = 1, radialSegments = 32, heightSegments = 1,
    openEnded = false, thetaStart = 0, thetaLength = TURN,
  ) {
    super(0, radius, height, radialSegments, heightSegments, openEnded, thetaStart, thetaLength);
  }
}

/** Lies around the Z axis. An arc below a full turn leaves open ends. */
export class TorusGeometry extends BufferGeometry {
  override readonly type: string = "TorusGeometry";

  constructor(radius = 1, tube = 0.4, radialSegments = 12, tubularSegments = 48, arc = TURN) {
    super();
    const rows = Math.floor(radialSegments), cols = Math.floor(tubularSegments);
    const surface = new Surface((cols + 1) * (rows + 1), cols * rows * 2);
    for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
      const u = col / cols * arc, v = row / rows * TURN;
      const out = radius + tube * Math.cos(v);
      const x = out * Math.cos(u), y = out * Math.sin(u), z = tube * Math.sin(v);
      const nx = x - radius * Math.cos(u), ny = y - radius * Math.sin(u);
      const unit = inverseLength(nx, ny, z);
      surface.vertex(x, y, z, nx * unit, ny * unit, z * unit, col / cols, row / rows);
    }
    for (let row = 1; row <= rows; row++) for (let col = 1; col <= cols; col++) {
      const d = row * (cols + 1) + col, c = d - cols - 1;
      surface.quad(d - 1, c - 1, c, d);
    }
    surface.install(this);
  }
}

/** A fan around its centre in the XY plane, facing +Z. */
export class CircleGeometry extends BufferGeometry {
  override readonly type: string = "CircleGeometry";

  constructor(radius = 1, segments = 32, thetaStart = 0, thetaLength = TURN) {
    super();
    const cols = Math.max(3, Math.floor(segments));
    const surface = new Surface(cols + 2, cols);
    surface.vertex(0, 0, 0, 0, 0, 1, 0.5, 0.5);
    for (let col = 0; col <= cols; col++) {
      const theta = thetaStart + col / cols * thetaLength;
      const x = radius * Math.cos(theta), y = radius * Math.sin(theta);
      surface.vertex(x, y, 0, 0, 0, 1, (x / radius + 1) / 2, (y / radius + 1) / 2);
    }
    for (let col = 1; col <= cols; col++) surface.triangle(col, col + 1, 0);
    surface.install(this);
  }
}

/** Flat in the XY plane, facing +Z, with the texture laid over the full disc. */
export class RingGeometry extends BufferGeometry {
  override readonly type: string = "RingGeometry";

  constructor(
    innerRadius = 0.5, outerRadius = 1, thetaSegments = 32, phiSegments = 1,
    thetaStart = 0, thetaLength = TURN,
  ) {
    super();
    const cols = Math.max(3, Math.floor(thetaSegments)), rows = Math.max(1, Math.floor(phiSegments));
    const surface = new Surface((cols + 1) * (rows + 1), cols * rows * 2);
    const step = (outerRadius - innerRadius) / rows;
    let radius = innerRadius;
    for (let row = 0; row <= rows; row++, radius += step) for (let col = 0; col <= cols; col++) {
      const theta = thetaStart + col / cols * thetaLength;
      const x = radius * Math.cos(theta), y = radius * Math.sin(theta);
      surface.vertex(x, y, 0, 0, 0, 1, (x / outerRadius + 1) / 2, (y / outerRadius + 1) / 2);
    }
    surface.grid(0, cols, rows);
    surface.install(this);
  }
}

type ProfilePoint = { x: number; y: number };

/** Turn a profile around the Y axis. Vertices run along the profile first. */
export class LatheGeometry extends BufferGeometry {
  override readonly type: string = "LatheGeometry";
  readonly parameters: { readonly points: readonly ProfilePoint[] };

  constructor(
    points: readonly ProfilePoint[] = [{ x: 0, y: -0.5 }, { x: 0.5, y: 0 }, { x: 0, y: 0.5 }],
    segments = 12, phiStart = 0, phiLength = TURN,
  ) {
    super();
    this.parameters = { points };
    const cols = Math.floor(segments), rings = points.length, last = rings - 1;
    const sweep = Math.min(Math.max(phiLength, 0), TURN);
    const surface = new Surface((cols + 1) * rings, cols * last * 2);

    // A profile step (dx, dy) has the outward normal (dy, -dx). Inner points
    // blend the steps before and after them, weighted by length.
    const normals = new Float64Array(rings * 2);
    let beforeX = 0, beforeY = 0;
    for (let i = 0; i < rings; i++) {
      const stepX = i < last ? points[i + 1]!.y - points[i]!.y : 0;
      const stepY = i < last ? points[i]!.x - points[i + 1]!.x : 0;
      const x = stepX + beforeX, y = stepY + beforeY;
      const unit = inverseLength(x, y, 0);
      normals[i * 2] = x * unit;
      normals[i * 2 + 1] = y * unit;
      beforeX = stepX;
      beforeY = stepY;
    }

    const inverse = 1 / cols;
    for (let col = 0; col <= cols; col++) {
      const phi = phiStart + col * inverse * sweep;
      const sin = Math.sin(phi), cos = Math.cos(phi);
      for (let i = 0; i < rings; i++) {
        const { x, y } = points[i]!;
        const nx = normals[i * 2]!;
        surface.vertex(x * sin, y, x * cos, nx * sin, normals[i * 2 + 1]!, nx * cos, col / cols, i / last);
      }
    }
    for (let col = 0; col < cols; col++) for (let i = 0; i < last; i++) {
      const a = col * rings + i, b = a + rings;
      surface.triangle(a, b, a + 1);
      surface.triangle(b + 1, a + 1, b);
    }
    surface.install(this);
  }
}

type Corner = readonly [number, number, number];

/** The triangles between an apex and consecutive rim corners. */
const fan = (apex: number, ...rim: number[]): number[] =>
  rim.slice(1).flatMap((corner, i) => [apex, rim[i]!, corner]);

// Where an azimuth lies on a wrapped texture, with -X on the seam.
const azimuth = (x: number, z: number) => Math.atan2(z, -x);
const around = (angle: number) => angle / 2 / Math.PI + 0.5;

/** Split each face of a regular solid into (detail + 1)² triangles and push
 * them out to the sphere. Vertices are not shared: without detail the faces
 * stay flat, with detail they are shaded as a sphere. */
class PolyhedronGeometry extends BufferGeometry {
  constructor(corners: readonly Corner[], faces: readonly number[], radius: number, detail: number) {
    super();
    const cols = Math.floor(detail) + 1;
    const count = faces.length * cols * cols;
    // Seam and pole checks need more precision than the final arrays have.
    const points = new Float64Array(count * 3), uvs = new Float64Array(count * 2);
    const net = new Float64Array((cols + 1) * (cols + 2) / 2 * 3);
    let write = 0;

    for (let face = 0; face < faces.length; face += 3) {
      const a = corners[faces[face]!]!, b = corners[faces[face + 1]!]!, c = corners[faces[face + 2]!]!;
      // Row 0 is the edge a-b. Each later row is one point shorter, up to c.
      for (let row = 0, at = 0; row <= cols; row++) {
        const steps = cols - row, up = row / cols;
        for (let step = 0; step <= steps; step++) for (let axis = 0; axis < 3; axis++, at++) {
          const left = a[axis]! + (c[axis]! - a[axis]!) * up;
          const right = b[axis]! + (c[axis]! - b[axis]!) * up;
          net[at] = steps ? left + (right - left) * (step / steps) : left;
        }
      }
      const put = (at: number) => {
        const x = net[at * 3]!, y = net[at * 3 + 1]!, z = net[at * 3 + 2]!;
        const unit = inverseLength(x, y, z);
        points[write++] = x * unit * radius;
        points[write++] = y * unit * radius;
        points[write++] = z * unit * radius;
      };
      for (let row = 0, base = 0; row < cols; row++) {
        const steps = cols - row, next = base + steps + 1;
        for (let step = 0; step < steps; step++) {
          put(base + step + 1); put(next + step); put(base + step);
          if (step < steps - 1) { put(base + step + 1); put(next + step + 1); put(next + step); }
        }
        base = next;
      }
    }

    for (let triangle = 0; triangle < count; triangle += 3) {
      let middleX = 0, middleZ = 0;
      for (let i = triangle; i < triangle + 3; i++) {
        middleX += points[i * 3]!;
        middleZ += points[i * 3 + 2]!;
      }
      const facing = azimuth(middleX, middleZ);
      let low = Infinity, high = -Infinity;
      for (let i = triangle; i < triangle + 3; i++) {
        const x = points[i * 3]!, y = points[i * 3 + 1]!, z = points[i * 3 + 2]!;
        let u = around(azimuth(x, z));
        // A corner on the seam or a pole takes the side its triangle is on.
        if (facing < 0 && u === 1) u = 0;
        if (x === 0 && z === 0) u = around(facing);
        uvs[i * 2] = u;
        uvs[i * 2 + 1] = 1 - (Math.atan2(-y, Math.sqrt(x * x + z * z)) / Math.PI + 0.5);
        low = Math.min(low, u);
        high = Math.max(high, u);
      }
      // A triangle across the seam continues past 1 instead of running back.
      if (high > 0.9 && low < 0.1) for (let i = triangle; i < triangle + 3; i++) {
        if (uvs[i * 2]! < 0.2) uvs[i * 2] = uvs[i * 2]! + 1;
      }
    }

    const position = new Float32Array(points);
    this.setAttribute("position", new BufferAttribute(position, 3));
    this.setAttribute("normal", new BufferAttribute(new Float32Array(count * 3), 3));
    this.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
    if (cols === 1) this.computeVertexNormals();
    else {
      const normal = this.getAttribute("normal");
      for (let i = 0; i < count; i++) {
        const x = position[i * 3]!, y = position[i * 3 + 1]!, z = position[i * 3 + 2]!;
        const unit = inverseLength(x, y, z);
        normal.setXYZ(i, x * unit, y * unit, z * unit);
      }
    }
  }
}

// Corner and face order fix the vertex order, which the artwork relies on when
// it dents and tints single corners.
const OCTAHEDRON: readonly Corner[] = [[0, 1, 0], [0, 0, 1], [1, 0, 0], [0, -1, 0], [0, 0, -1], [-1, 0, 0]];
const OCTAHEDRON_FACES = [...fan(2, 0, 1, 3, 4, 0), ...fan(5, 0, 4, 3, 1, 0)];

const G = (1 + Math.sqrt(5)) / 2;
/** Three golden rectangles at right angles. */
const ICOSAHEDRON: readonly Corner[] = [
  [-G, 0, 1], [0, 1, G], [-1, G, 0], [1, G, 0], [0, 1, -G], [-G, 0, -1],
  [G, 0, 1], [0, -1, G], [-1, -G, 0], [0, -1, -G], [G, 0, -1], [1, -G, 0],
];
const ICOSAHEDRON_FACES = [
  ...fan(2, 0, 1, 3, 4, 5, 0),
  // The band: triangles up from the lower rim, then down from the upper rim.
  3, 1, 6, 1, 0, 7, 0, 5, 8, 5, 4, 9, 4, 3, 10,
  ...fan(11, 6, 7, 8, 9, 10, 6),
  7, 6, 1, 8, 7, 0, 9, 8, 5, 10, 9, 4, 6, 10, 3,
];

const g = 1 / G;
/** A cube plus three rectangles, one roof edge above each cube face. */
const DODECAHEDRON: readonly Corner[] = [
  [0, g, G], [1, 1, 1], [-1, 1, 1], [g, G, 0], [-g, G, 0],
  [G, 0, g], [G, 0, -g], [1, 1, -1], [1, -1, -1], [0, -g, -G],
  [0, g, -G], [-1, -1, -1], [-G, 0, -g], [-1, 1, -1], [-g, -G, 0],
  [-1, -1, 1], [-G, 0, g], [0, -g, G], [g, -G, 0], [1, -1, 1],
];
const DODECAHEDRON_FACES = [
  fan(2, 0, 1, 3, 4), fan(1, 5, 6, 7, 3), fan(6, 8, 9, 10, 7), fan(9, 11, 12, 13, 10),
  fan(11, 14, 15, 16, 12), fan(7, 10, 13, 4, 3), fan(13, 12, 16, 2, 4), fan(16, 15, 17, 0, 2),
  fan(8, 18, 14, 11, 9), fan(0, 17, 19, 5, 1), fan(5, 19, 18, 8, 6), fan(15, 14, 18, 19, 17),
].flat();

export class OctahedronGeometry extends PolyhedronGeometry {
  override readonly type: string = "OctahedronGeometry";
  constructor(radius = 1, detail = 0) { super(OCTAHEDRON, OCTAHEDRON_FACES, radius, detail); }
}

export class IcosahedronGeometry extends PolyhedronGeometry {
  override readonly type: string = "IcosahedronGeometry";
  constructor(radius = 1, detail = 0) { super(ICOSAHEDRON, ICOSAHEDRON_FACES, radius, detail); }
}

export class DodecahedronGeometry extends PolyhedronGeometry {
  override readonly type: string = "DodecahedronGeometry";
  constructor(radius = 1, detail = 0) { super(DODECAHEDRON, DODECAHEDRON_FACES, radius, detail); }
}
