// The art stores linear RGB. Source colours are sRGB, including CSS hex values.
type Triple = { x: number; y: number; z: number };
type Coords = { [index: number]: number; length: number };
interface Attribute {
  getX(n: number): number;
  getY(n: number): number;
  getZ(n: number): number;
}
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi));
const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t;
export const MathUtils = {
  clamp,
  lerp,
  smoothstep(x: number, lo: number, hi: number) {
    const u = clamp((x - lo) / (hi - lo), 0, 1);
    return u * u * (3 - 2 * u);
  },
};
export const DataUtils = {
  toHalfFloat(v: number) {
    const x = Math.min(65504, Math.abs(v));
    const sign = v < 0 || Object.is(v, -0) ? 32768 : 0;
    if (x < 2 ** -14) return sign + Math.floor(x * 2 ** 24);
    const exponent = Math.floor(Math.log2(x));
    return sign + ((exponent + 14) << 10) + Math.floor(x * 2 ** (10 - exponent));
  },
};
const linear = (c: number) => (c < 0.04045 ? c * 0.0773993808 : (c * 0.9478672986 + 0.0521327014) ** 2.4);
const SRGB_LINEAR_LUT = Float64Array.from({ length: 256 }, (_, byte) => linear(byte / 255));
export class Color {
  readonly isColor = true;
  r = 1;
  g = 1;
  b = 1;
  constructor(x?: number | string | Color, g?: number, b?: number) {
    if (g !== undefined && b !== undefined) this.setRGB(x as number, g, b);
    else if (x !== undefined) this.set(x);
  }
  set(x: number | string | Color) {
    if (typeof x === "object") return this.copy(x);
    return this.setHex(typeof x === "string" ? parseInt(x.replace("#", ""), 16) : x);
  }
  setScalar(v: number) {
    return this.setRGB(v, v, v);
  }
  setRGB(r: number, g: number, b: number, space = ""): this {
    if (space === "srgb") return this.setRGB(linear(r), linear(g), linear(b));
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
  getHex() {
    const byte = (x: number) =>
      Math.round(255 * clamp(x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055, 0, 1));
    return (byte(this.r) << 16) | (byte(this.g) << 8) | byte(this.b);
  }
  setHex(n: number) {
    this.r = SRGB_LINEAR_LUT[(n >> 16) & 255]!;
    this.g = SRGB_LINEAR_LUT[(n >> 8) & 255]!;
    this.b = SRGB_LINEAR_LUT[n & 255]!;
    return this;
  }
  copy(c: Color) {
    return this.setRGB(c.r, c.g, c.b);
  }
  clone() {
    return new Color(this.r, this.g, this.b);
  }
  lerp(c: Color, t: number) {
    return this.lerpColors(this, c, t);
  }
  lerpColors(a: Color, b: Color, t: number) {
    return this.setRGB(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t));
  }
  multiply(c: Color) {
    return this.setRGB(this.r * c.r, this.g * c.g, this.b * c.b);
  }
  multiplyScalar(v: number) {
    return this.setRGB(this.r * v, this.g * v, this.b * v);
  }
  toArray(a: Coords = [], i = 0) {
    a[i] = this.r;
    a[i + 1] = this.g;
    a[i + 2] = this.b;
    return a;
  }
  fromArray(a: ArrayLike<number>, i = 0) {
    return this.setRGB(a[i]!, a[i + 1]!, a[i + 2]!);
  }
  offsetHSL(dh: number, ds: number, dl: number) {
    const { r, g, b } = this;
    const hi = Math.max(r, g, b),
      lo = Math.min(r, g, b),
      d = hi - lo,
      l = (hi + lo) / 2;
    const h = d === 0 ? 0 : (hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d) / 6;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    const level = clamp(l + dl, 0, 1),
      amp = Math.min(level, 1 - level) * clamp(s + ds, 0, 1);
    const channel = (offset: number) => {
      const x = ((h + dh) * 12 + offset + 24) % 12;
      return level - amp * clamp(Math.min(x - 3, 9 - x), -1, 1);
    };
    return this.setRGB(channel(0), channel(8), channel(4));
  }
}
export class Vector2 {
  constructor(
    public x = 0,
    public y = 0,
  ) {}
  set(x: number, y: number) {
    this.x = x;
    this.y = y;
    return this;
  }
  clone() {
    return new Vector2(this.x, this.y);
  }
  copy(v: Vector2) {
    return this.set(v.x, v.y);
  }
  subVectors(a: Vector2, b: Vector2) {
    return this.set(a.x - b.x, a.y - b.y);
  }
  multiplyScalar(s: number) {
    return this.set(this.x * s, this.y * s);
  }
  toArray() {
    return [this.x, this.y];
  }
}
export class Vector4 {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
    public w = 1,
  ) {}
  set(x: number, y: number, z: number, w: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  clone() {
    return new Vector4(this.x, this.y, this.z, this.w);
  }
  copy(v: Vector4) {
    return this.set(v.x, v.y, v.z, v.w);
  }
  dot(v: Vector4) {
    return this.x * v.x + this.y * v.y + this.z * v.z + this.w * v.w;
  }
  multiplyScalar(s: number) {
    return this.set(this.x * s, this.y * s, this.z * s, this.w * s);
  }
}
type View = {
  projectionMatrix: Matrix4;
  matrixWorldInverse: Matrix4;
  matrixWorld: Matrix4;
  projectionMatrixInverse: Matrix4;
};
export class Vector3 {
  readonly isVector3 = true;
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
  ) {}
  set(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  setScalar(s: number) {
    return this.set(s, s, s);
  }
  setY(y: number) {
    this.y = y;
    return this;
  }
  copy(v: Triple) {
    return this.set(v.x, v.y, v.z);
  }
  clone() {
    return new Vector3(this.x, this.y, this.z);
  }
  equals(v: Triple) {
    return this.x === v.x && this.y === v.y && this.z === v.z;
  }
  fromBufferAttribute(a: Attribute, i: number) {
    return this.set(a.getX(i), a.getY(i), a.getZ(i));
  }
  fromArray(a: ArrayLike<number>, i = 0) {
    return this.set(a[i]!, a[i + 1]!, a[i + 2]!);
  }
  toArray(a: Coords = [], i = 0) {
    a[i] = this.x;
    a[i + 1] = this.y;
    a[i + 2] = this.z;
    return a;
  }
  setFromMatrixPosition(m: Matrix4) {
    return this.fromArray(m.elements, 12);
  }
  add(v: Triple) {
    return this.addScaledVector(v, 1);
  }
  addScaledVector(v: Triple, s: number) {
    return this.set(this.x + v.x * s, this.y + v.y * s, this.z + v.z * s);
  }
  sub(v: Triple) {
    return this.subVectors(this, v);
  }
  subVectors(a: Triple, b: Triple) {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  multiplyScalar(s: number) {
    return this.set(this.x * s, this.y * s, this.z * s);
  }
  divideScalar(s: number) {
    return this.multiplyScalar(1 / s);
  }
  negate() {
    return this.multiplyScalar(-1);
  }
  dot(v: Triple) {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  cross(v: Triple) {
    return this.crossVectors(this, v);
  }
  crossVectors(a: Triple, b: Triple) {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  lengthSq() {
    return this.dot(this);
  }
  length() {
    return Math.sqrt(this.lengthSq());
  }
  normalize() {
    return this.divideScalar(this.length() || 1);
  }
  distanceToSquared(v: Triple) {
    return (v.x - this.x) ** 2 + (v.y - this.y) ** 2 + (v.z - this.z) ** 2;
  }
  distanceTo(v: Triple) {
    return Math.sqrt(this.distanceToSquared(v));
  }
  lerp(v: Triple, t: number) {
    return this.set(lerp(this.x, v.x, t), lerp(this.y, v.y, t), lerp(this.z, v.z, t));
  }
  applyMatrix3(m: Matrix3) {
    const { x, y, z } = this,
      e = m.elements;
    return this.set(
      x * e[0]! + y * e[3]! + z * e[6]!,
      x * e[1]! + y * e[4]! + z * e[7]!,
      x * e[2]! + y * e[5]! + z * e[8]!,
    );
  }
  applyMatrix4(m: Matrix4) {
    const { x, y, z } = this,
      e = m.elements;
    const d = x * e[3]! + y * e[7]! + z * e[11]! + e[15]!;
    return this.set(
      (x * e[0]! + y * e[4]! + z * e[8]! + e[12]!) / d,
      (x * e[1]! + y * e[5]! + z * e[9]! + e[13]!) / d,
      (x * e[2]! + y * e[6]! + z * e[10]! + e[14]!) / d,
    );
  }
  applyQuaternion(q: Quaternion) {
    const { x, y, z } = this,
      a = 2 * (q.y * z - q.z * y),
      b = 2 * (q.z * x - q.x * z),
      c = 2 * (q.x * y - q.y * x);
    return this.set(
      x + q.w * a + q.y * c - q.z * b,
      y + q.w * b + q.z * a - q.x * c,
      z + q.w * c + q.x * b - q.y * a,
    );
  }
  project(camera: View) {
    return this.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  }
  unproject(camera: View) {
    return this.applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld);
  }
}
type Order = "XYZ" | "XZY" | "YXZ" | "YZX" | "ZYX" | "ZXY";
// For intrinsic rotations, i,j,k name the axes in application order.
// The last component is the parity of that permutation.
const orders = {
  XYZ: [0, 1, 2, 1],
  XZY: [0, 2, 1, -1],
  YXZ: [1, 0, 2, -1],
  YZX: [1, 2, 0, 1],
  ZYX: [2, 1, 0, -1],
  ZXY: [2, 0, 1, 1],
} as const;
class Rotation {
  protected changed = () => {};
  _onChange(fn: () => void) {
    this.changed = fn;
    return this;
  }
  constructor(
    protected a: number,
    protected b: number,
    protected c: number,
  ) {}
  get x() {
    return this.a;
  }
  set x(v: number) {
    this.a = v;
    this.changed();
  }
  get y() {
    return this.b;
  }
  set y(v: number) {
    this.b = v;
    this.changed();
  }
  get z() {
    return this.c;
  }
  set z(v: number) {
    this.c = v;
    this.changed();
  }
}
export class Euler extends Rotation {
  constructor(
    x = 0,
    y = 0,
    z = 0,
    private sequence: Order = "XYZ",
  ) {
    super(x, y, z);
  }
  get order() {
    return this.sequence;
  }
  set order(v: Order) {
    this.sequence = v;
    this.changed();
  }
  set(x: number, y: number, z: number, order = this.order) {
    this.a = x;
    this.b = y;
    this.c = z;
    this.sequence = order;
    this.changed();
    return this;
  }
  copy(v: Euler) {
    return this.set(v.x, v.y, v.z, v.order);
  }
  clone() {
    return new Euler(this.a, this.b, this.c, this.order);
  }
  setFromQuaternion(q: Quaternion, order = this.order, notify = true) {
    const [i, j, k, p] = orders[order];
    const m = rotationScratch.compose(zero, q, unit).elements;
    const middle = p * m[k * 4 + i]!;
    angles[j] = Math.asin(clamp(middle, -1, 1));
    if (Math.abs(middle) < 0.9999999) {
      angles[i] = Math.atan2(-p * m[k * 4 + j]!, m[k * 4 + k]!);
      angles[k] = Math.atan2(-p * m[j * 4 + i]!, m[i * 4 + i]!);
    } else {
      angles[i] = Math.atan2(p * m[j * 4 + k]!, m[j * 4 + j]!);
      angles[k] = 0;
    }
    this.sequence = order;
    this.a = angles[0]!;
    this.b = angles[1]!;
    this.c = angles[2]!;
    if (notify) this.changed();
    return this;
  }
}
const angles = new Float64Array(3);
export class Quaternion extends Rotation {
  constructor(
    x = 0,
    y = 0,
    z = 0,
    private d = 1,
  ) {
    super(x, y, z);
  }
  get w() {
    return this.d;
  }
  set w(v: number) {
    this.d = v;
    this.changed();
  }
  set(x: number, y: number, z: number, w: number, notify = true) {
    this.a = x;
    this.b = y;
    this.c = z;
    this.d = w;
    if (notify) this.changed();
    return this;
  }
  copy(v: Quaternion) {
    return this.set(v.x, v.y, v.z, v.w);
  }
  clone() {
    return new Quaternion(this.a, this.b, this.c, this.d);
  }
  toArray() {
    return [this.a, this.b, this.c, this.d];
  }
  invert() {
    return this.set(-this.a, -this.b, -this.c, this.d);
  }
  setFromAxisAngle(v: Triple, t: number) {
    const s = Math.sin(t / 2);
    return this.set(v.x * s, v.y * s, v.z * s, Math.cos(t / 2));
  }
  multiply(q: Quaternion) {
    return this.product(this, q);
  }
  premultiply(q: Quaternion) {
    return this.product(q, this);
  }
  private product(l: Quaternion, r: Quaternion) {
    const { x, y, z, w } = l;
    return this.set(
      w * r.x + x * r.w + y * r.z - z * r.y,
      w * r.y + y * r.w + z * r.x - x * r.z,
      w * r.z + z * r.w + x * r.y - y * r.x,
      w * r.w - x * r.x - y * r.y - z * r.z,
    );
  }
  setFromEuler(e: Euler, notify = true) {
    const ex = e.x;
    const ey = e.y;
    const ez = e.z;
    if (ex === 0 && ey === 0 && ez === 0) {
      return this.set(0, 0, 0, 1, notify);
    }
    if (ex === 0 && ez === 0) {
      const hy = ey * 0.5;
      return this.set(0, Math.sin(hy), 0, Math.cos(hy), notify);
    }
    if (ey === 0 && ez === 0) {
      const hx = ex * 0.5;
      return this.set(Math.sin(hx), 0, 0, Math.cos(hx), notify);
    }
    if (ex === 0 && ey === 0) {
      const hz = ez * 0.5;
      return this.set(0, 0, Math.sin(hz), Math.cos(hz), notify);
    }
    const [i, j, k, p] = orders[e.order];
    angles[0] = ex * 0.5;
    angles[1] = ey * 0.5;
    angles[2] = ez * 0.5;
    const a = angles[i]!,
      b = angles[j]!,
      c = angles[k]!;
    const sa = Math.sin(a),
      sb = Math.sin(b),
      sc = Math.sin(c),
      ca = Math.cos(a),
      cb = Math.cos(b),
      cc = Math.cos(c);
    angles[i] = sa * cb * cc + p * ca * sb * sc;
    angles[j] = ca * sb * cc - p * sa * cb * sc;
    angles[k] = ca * cb * sc + p * sa * sb * cc;
    return this.set(angles[0]!, angles[1]!, angles[2]!, ca * cb * cc - p * sa * sb * sc, notify);
  }
  setFromUnitVectors(a: Vector3, b: Vector3) {
    const w = 1 + a.dot(b);
    if (w < 1e-14) {
      if (Math.abs(a.x) > Math.abs(a.z)) rx.set(-a.y, a.x, 0);
      else rx.set(0, -a.z, a.y);
    } else rx.crossVectors(a, b);
    const f = 1 / Math.sqrt(rx.lengthSq() + w * w);
    return this.set(rx.x * f, rx.y * f, rx.z * f, w * f);
  }
  setFromRotationMatrix(m: Matrix4) {
    const t = m.elements,
      x = t[0]!,
      y = t[5]!,
      z = t[10]!,
      trace = x + y + z;
    if (trace > 0) {
      const f = 2 * Math.sqrt(1 + trace);
      return this.set((t[6]! - t[9]!) / f, (t[8]! - t[2]!) / f, (t[1]! - t[4]!) / f, f / 4);
    }
    const i = x > y && x > z ? 0 : y > z ? 1 : 2,
      j = (i + 1) % 3,
      k = (i + 2) % 3;
    const f = 2 * Math.sqrt(1 + t[i * 5]! - t[j * 5]! - t[k * 5]!);
    angles[i] = f / 4;
    angles[j] = (t[i * 4 + j]! + t[j * 4 + i]!) / f;
    angles[k] = (t[i * 4 + k]! + t[k * 4 + i]!) / f;
    return this.set(angles[0]!, angles[1]!, angles[2]!, (t[j * 4 + k]! - t[k * 4 + j]!) / f);
  }
}
const rx = new Vector3(),
  ry = new Vector3(),
  rz = new Vector3(),
  zero = new Vector3(),
  unit = new Vector3(1, 1, 1);
const scratch = new Float64Array(16);
const sq = (a: number) => a * a;
const axis = (e: number[], i: number) => sq(e[i]!) + sq(e[i + 1]!) + sq(e[i + 2]!);
// 3x3 minors of column-major homogeneous transforms, including projective cameras.
function cofactor(m: number[], r: number, c: number) {
  const i = (r + 1) & 3,
    j = (r + 2) & 3,
    k = (r + 3) & 3;
  const a = ((c + 1) & 3) * 4,
    b = ((c + 2) & 3) * 4,
    d = ((c + 3) & 3) * 4;
  const v =
    m[a + i]! * (m[b + j]! * m[d + k]! - m[b + k]! * m[d + j]!) -
    m[b + i]! * (m[a + j]! * m[d + k]! - m[a + k]! * m[d + j]!) +
    m[d + i]! * (m[a + j]! * m[b + k]! - m[a + k]! * m[b + j]!);
  return (r + c) & 1 ? -v : v;
}
export class Matrix4 {
  // Keep the 16 entries in column order for direct upload to WGSL.
  elements: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  identity() {
    return this.makeScale(1, 1, 1);
  }
  set(...v: number[]) {
    for (let i = 0; i < 16; i++) this.elements[i] = v[(i % 4) * 4 + (i >> 2)]!;
    return this;
  }
  equals(m: Matrix4) {
    return this.elements.every((x, i) => x === m.elements[i]);
  }
  fromArray(a: ArrayLike<number>, n = 0) {
    for (let i = 0; i < 16; i++) this.elements[i] = a[n + i]!;
    return this;
  }
  toArray(a: Coords = [], n = 0) {
    for (let i = 0; i < 16; i++) a[n + i] = this.elements[i]!;
    return a;
  }
  copy(m: Matrix4) {
    return this.fromArray(m.elements);
  }
  clone() {
    return new Matrix4().copy(this);
  }
  setPosition(v: Triple | number, y?: number, z?: number) {
    const e = this.elements;
    if (typeof v === "number") {
      e[12] = v;
      e[13] = y!;
      e[14] = z!;
    } else {
      e[12] = v.x;
      e[13] = v.y;
      e[14] = v.z;
    }
    return this;
  }
  makeTranslation(x: number, y: number, z: number) {
    return this.identity().setPosition(x, y, z);
  }
  makeScale(x: number, y: number, z: number) {
    return this.set(x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1);
  }
  makeRotationX(t: number) {
    const c = Math.cos(t),
      s = Math.sin(t);
    return this.set(1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1);
  }
  makeRotationY(t: number) {
    const c = Math.cos(t),
      s = Math.sin(t);
    return this.set(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1);
  }
  makeRotationZ(t: number) {
    const c = Math.cos(t),
      s = Math.sin(t);
    return this.set(c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  }
  multiply(m: Matrix4) {
    return this.multiplyMatrices(this, m);
  }
  premultiply(m: Matrix4) {
    return this.multiplyMatrices(m, this);
  }
  multiplyMatrices(a: Matrix4, b: Matrix4) {
    const lhs = a.elements;
    const rhs = b.elements;
    const out = this.elements;
    const l0 = lhs[0], l1 = lhs[1], l2 = lhs[2], l3 = lhs[3];
    const l4 = lhs[4], l5 = lhs[5], l6 = lhs[6], l7 = lhs[7];
    const l8 = lhs[8], l9 = lhs[9], l10 = lhs[10], l11 = lhs[11];
    const l12 = lhs[12], l13 = lhs[13], l14 = lhs[14], l15 = lhs[15];
    for (let col = 0; col < 16; col += 4) {
      const r0 = rhs[col]!;
      const r1 = rhs[col + 1]!;
      const r2 = rhs[col + 2]!;
      const r3 = rhs[col + 3]!;
      out[col] = l0 * r0 + l4 * r1 + l8 * r2 + l12 * r3;
      out[col + 1] = l1 * r0 + l5 * r1 + l9 * r2 + l13 * r3;
      out[col + 2] = l2 * r0 + l6 * r1 + l10 * r2 + l14 * r3;
      out[col + 3] = l3 * r0 + l7 * r1 + l11 * r2 + l15 * r3;
    }
    return this;
  }
  determinant() {
    const m = this.elements;
    return (
      m[0]! * cofactor(m, 0, 0) +
      m[1]! * cofactor(m, 1, 0) +
      m[2]! * cofactor(m, 2, 0) +
      m[3]! * cofactor(m, 3, 0)
    );
  }
  invert() {
    const e = this.elements,
      det = this.determinant();
    if (!det) {
      e.fill(0);
      return this;
    }
    for (let i = 0; i < 16; i++) scratch[i] = cofactor(e, i >> 2, i % 4) / det;
    return this.fromArray(scratch);
  }
  scale(v: Triple) {
    const e = this.elements;
    for (let i = 0; i < 12; i++) e[i] = e[i]! * (i < 4 ? v.x : i < 8 ? v.y : v.z);
    return this;
  }
  getMaxScaleOnAxis() {
    const e = this.elements;
    return Math.sqrt(Math.max(axis(e, 0), axis(e, 4), axis(e, 8)));
  }
  compose(v: Triple, q: Quaternion, s: Triple) {
    const { x, y, z, w } = q;
    const a = 2 * x,
      b = 2 * y,
      c = 2 * z;
    const e = this.elements;
    e[0] = (1 - y * b - z * c) * s.x;
    e[1] = (x * b + w * c) * s.x;
    e[2] = (x * c - w * b) * s.x;
    e[3] = 0;
    e[4] = (x * b - w * c) * s.y;
    e[5] = (1 - x * a - z * c) * s.y;
    e[6] = (y * c + w * a) * s.y;
    e[7] = 0;
    e[8] = (x * c + w * b) * s.z;
    e[9] = (y * c - w * a) * s.z;
    e[10] = (1 - x * a - y * b) * s.z;
    e[11] = 0;
    e[12] = v.x;
    e[13] = v.y;
    e[14] = v.z;
    e[15] = 1;
    return this;
  }
  extractRotation(m: Matrix4) {
    const e = m.elements;
    return this.copy(m)
      .scale(scales.set(1 / Math.sqrt(axis(e, 0)), 1 / Math.sqrt(axis(e, 4)), 1 / Math.sqrt(axis(e, 8))))
      .setPosition(zero);
  }
  decompose(v: Vector3, q: Quaternion, s: Vector3) {
    const e = this.elements;
    v.setFromMatrixPosition(this);
    s.set(
      (this.determinant() < 0 ? -1 : 1) * Math.sqrt(axis(e, 0)),
      Math.sqrt(axis(e, 4)),
      Math.sqrt(axis(e, 8)),
    );
    rotationScratch.copy(this).scale(scales.set(1 / s.x, 1 / s.y, 1 / s.z));
    q.setFromRotationMatrix(rotationScratch);
    return this;
  }
  lookAt(eye: Vector3, target: Vector3, up: Vector3) {
    rz.subVectors(eye, target);
    if (!rz.lengthSq()) rz.z = 1;
    rz.normalize();
    rx.crossVectors(up, rz);
    if (rx.lengthSq() === 0) {
      if (Math.abs(up.z) === 1) rz.x += 0.0001;
      else rz.z += 0.0001;
      rx.crossVectors(up, rz.normalize());
    }
    rx.normalize();
    ry.crossVectors(rz, rx);
    rx.toArray(this.elements);
    ry.toArray(this.elements, 4);
    rz.toArray(this.elements, 8);
    return this;
  }
}
const rotationScratch = new Matrix4(),
  scales = new Vector3();
export class Matrix3 {
  elements = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  getNormalMatrix(m: Matrix4) {
    const e = m.elements;
    const det = e[0]! * cofactor(e, 0, 0) + e[1]! * cofactor(e, 1, 0) + e[2]! * cofactor(e, 2, 0);
    for (let i = 0; i < 9; i++) this.elements[i] = det ? cofactor(e, i % 3, Math.floor(i / 3)) / det : 0;
    return this;
  }
}
export class Sphere {
  constructor(
    public center = new Vector3(),
    public radius = -1,
  ) {}
  copy(s: Sphere) {
    this.center.copy(s.center);
    this.radius = s.radius;
    return this;
  }
  clone() {
    return new Sphere().copy(this);
  }
  applyMatrix4(m: Matrix4) {
    this.center.applyMatrix4(m);
    this.radius *= m.getMaxScaleOnAxis();
    return this;
  }
}
const corner = new Vector3();
export class Box3 {
  constructor(
    public min = new Vector3().setScalar(Infinity),
    public max = new Vector3().setScalar(-Infinity),
  ) {}
  makeEmpty() {
    this.min.setScalar(Infinity);
    this.max.setScalar(-Infinity);
    return this;
  }
  clone() {
    return new Box3().copy(this);
  }
  copy(b: Box3) {
    this.min.copy(b.min);
    this.max.copy(b.max);
    return this;
  }
  expandByPoint(p: Triple) {
    const { min, max } = this;
    min.set(Math.min(min.x, p.x), Math.min(min.y, p.y), Math.min(min.z, p.z));
    max.set(Math.max(max.x, p.x), Math.max(max.y, p.y), Math.max(max.z, p.z));
    return this;
  }
  union(b: Box3) {
    if (b.min.x <= b.max.x) this.expandByPoint(b.min).expandByPoint(b.max);
    return this;
  }
  getBoundingSphere(s: Sphere) {
    if (this.min.x > this.max.x) {
      s.center.setScalar(0);
      s.radius = -1;
      return s;
    }
    s.center.copy(this.min).add(this.max).multiplyScalar(0.5);
    s.radius = this.min.distanceTo(this.max) / 2;
    return s;
  }
  applyMatrix4(m: Matrix4) {
    const { x, y, z } = this.min,
      { x: a, y: b, z: c } = this.max;
    if (x > a) return this;
    this.makeEmpty();
    for (let i = 0; i < 8; i++)
      this.expandByPoint(corner.set(i & 1 ? x : a, i & 2 ? y : b, i & 4 ? z : c).applyMatrix4(m));
    return this;
  }
}
export class Plane {
  constructor(
    public normal = new Vector3(1, 0, 0),
    public constant = 0,
  ) {}
  set(v: Vector3, c: number) {
    this.normal.copy(v);
    this.constant = c;
    return this;
  }
  distanceToPoint(p: Triple) {
    return this.normal.dot(p) + this.constant;
  }
}
export class Frustum {
  planes = Array.from({ length: 6 }, () => new Plane());
  setFromProjectionMatrix(m: Matrix4) {
    const e = m.elements;
    for (let i = 0; i < 6; i++) {
      const n = this.planes[i]!,
        j = i >> 1,
        s = i === 0 || i === 3 || i === 4 ? -1 : 1;
      n.normal.set(e[3]! + s * e[j]!, e[7]! + s * e[j + 4]!, e[11]! + s * e[j + 8]!);
      const length = n.normal.length();
      n.normal.divideScalar(length);
      n.constant = (e[15]! + s * e[j + 12]!) / length;
    }
    return this;
  }
  intersectsSphere(s: Sphere) {
    for (const plane of this.planes) if (plane.distanceToPoint(s.center) < -s.radius) return false;
    return true;
  }
  intersectsBox(b: Box3) {
    for (const plane of this.planes) {
      const { x, y, z } = plane.normal;
      if (
        plane.distanceToPoint(
          corner.set(x > 0 ? b.max.x : b.min.x, y > 0 ? b.max.y : b.min.y, z > 0 ? b.max.z : b.min.z),
        ) < 0
      )
        return false;
    }
    return true;
  }
}
