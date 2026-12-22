import { EventDispatcher, StaticDrawUsage } from "./base.ts";
import { Box3, Matrix3, Matrix4, Sphere } from "./math.ts";

export type TypedArray =
  | Int8Array | Uint8Array | Uint8ClampedArray
  | Int16Array | Uint16Array
  | Int32Array | Uint32Array
  | Float32Array | Float64Array;

export interface UpdateRange { start: number; count: number }
export interface GeometryGroup { start: number; count: number; materialIndex?: number }
type Point = { x: number; y: number; z?: number };

/** The integer that stands for 1 when a normalized attribute packs a fraction. */
function fullScale(array: TypedArray): number {
  if (array instanceof Float32Array || array instanceof Float64Array) return 1;
  const signed = array instanceof Int8Array || array instanceof Int16Array || array instanceof Int32Array;
  return 2 ** (array.BYTES_PER_ELEMENT * 8 - (signed ? 1 : 0)) - 1;
}

const emptyLike = <T extends TypedArray>(array: T, length: number): T =>
  new (array.constructor as new (length: number) => T)(length);

/** Upload bookkeeping. A renderer sends the ranges, or everything when there
 * are none, whenever the version moved since its last visit. */
abstract class Upload {
  version = 0;
  usage: number = StaticDrawUsage;
  readonly updateRanges: UpdateRange[] = [];

  set needsUpdate(value: boolean) {
    if (value) this.version++;
  }
  setUsage(usage: number): this {
    this.usage = usage;
    return this;
  }
  addUpdateRange(start: number, count: number): void {
    this.updateRanges.push({ start, count });
  }
  clearUpdateRanges(): void {
    this.updateRanges.length = 0;
  }
}

/** Element access over an array in which element i starts at i * step + offset. */
interface Elements {
  readonly array: TypedArray;
  readonly itemSize: number;
  readonly normalized: boolean;
  readonly count: number;
  readonly version: number;
  needsUpdate: boolean;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
  getW(index: number): number;
  getComponent(index: number, component: number): number;
  setX(index: number, x: number): this;
  setY(index: number, y: number): this;
  setZ(index: number, z: number): this;
  setW(index: number, w: number): this;
  setComponent(index: number, component: number, value: number): this;
  setXY(index: number, x: number, y: number): this;
  setXYZ(index: number, x: number, y: number, z: number): this;
  setXYZW(index: number, x: number, y: number, z: number, w: number): this;
}

export class BufferAttribute extends Upload implements Elements {
  readonly isBufferAttribute = true;
  name = "";
  array: TypedArray;
  itemSize: number;
  normalized: boolean;
  count: number;
  private unit: number;

  constructor(array: TypedArray, itemSize: number, normalized = false) {
    super();
    this.array = array;
    this.itemSize = itemSize;
    this.normalized = normalized;
    this.count = array.length / itemSize;
    this.unit = normalized ? fullScale(array) : 1;
  }

  getComponent(index: number, component: number): number {
    const raw = this.array[index * this.itemSize + component]!;
    return this.unit === 1 ? raw : Math.max(raw / this.unit, -1);
  }
  setComponent(index: number, component: number, value: number): this {
    this.array[index * this.itemSize + component] = this.unit === 1 ? value : Math.round(value * this.unit);
    return this;
  }
  getX(index: number): number { return this.getComponent(index, 0); }
  getY(index: number): number { return this.getComponent(index, 1); }
  getZ(index: number): number { return this.getComponent(index, 2); }
  getW(index: number): number { return this.getComponent(index, 3); }
  setX(index: number, x: number): this { return this.setComponent(index, 0, x); }
  setY(index: number, y: number): this { return this.setComponent(index, 1, y); }
  setZ(index: number, z: number): this { return this.setComponent(index, 2, z); }
  setW(index: number, w: number): this { return this.setComponent(index, 3, w); }
  setXY(index: number, x: number, y: number): this {
    return this.setX(index, x).setY(index, y);
  }
  setXYZ(index: number, x: number, y: number, z: number): this {
    return this.setX(index, x).setY(index, y).setZ(index, z);
  }
  setXYZW(index: number, x: number, y: number, z: number, w: number): this {
    return this.setXYZ(index, x, y, z).setW(index, w);
  }

  /** Write raw stored values, without packing normalized fractions. */
  set(values: ArrayLike<number>, offset = 0): this {
    this.array.set(values, offset);
    return this;
  }

  applyMatrix4(matrix: Matrix4): this {
    transformPoints(this, matrix.elements);
    return this;
  }

  copy(source: BufferAttribute): this {
    this.array = source.array.slice();
    this.describe(source);
    return this;
  }

  /** An independent copy with a fresh upload version. Typed helpers such as
   * Float32BufferAttribute come back as a plain BufferAttribute. */
  clone(): BufferAttribute {
    const copy = new BufferAttribute(this.array.slice(), this.itemSize, this.normalized);
    copy.describe(this);
    return copy;
  }

  protected describe(source: BufferAttribute): void {
    this.name = source.name;
    this.itemSize = source.itemSize;
    this.normalized = source.normalized;
    this.count = source.count;
    this.usage = source.usage;
    this.unit = source.unit;
  }
}

/** Copies its input, so builders can pass plain number lists. */
export class Float32BufferAttribute extends BufferAttribute {
  constructor(values: ArrayLike<number>, itemSize: number, normalized = false) {
    super(new Float32Array(values), itemSize, normalized);
  }
}

/** Copies its input, so builders can pass plain number lists. */
export class Uint8BufferAttribute extends BufferAttribute {
  constructor(values: ArrayLike<number>, itemSize: number, normalized = false) {
    super(new Uint8Array(values), itemSize, normalized);
  }
}

/** Advances once per instance, or once per meshPerAttribute instances. */
export class InstancedBufferAttribute extends BufferAttribute {
  readonly isInstancedBufferAttribute = true;
  meshPerAttribute: number;

  constructor(array: TypedArray, itemSize: number, normalized = false, meshPerAttribute = 1) {
    super(array, itemSize, normalized);
    this.meshPerAttribute = meshPerAttribute;
  }
  override copy(source: InstancedBufferAttribute): this {
    super.copy(source);
    this.meshPerAttribute = source.meshPerAttribute;
    return this;
  }
  override clone(): InstancedBufferAttribute {
    const copy = new InstancedBufferAttribute(
      this.array.slice(), this.itemSize, this.normalized, this.meshPerAttribute,
    );
    copy.describe(this);
    return copy;
  }
}

/** One array shared by several attributes that take turns within each stride. */
export class InterleavedBuffer extends Upload {
  readonly isInterleavedBuffer = true;
  readonly array: TypedArray;
  readonly stride: number;
  readonly count: number;

  constructor(array: TypedArray, stride: number) {
    super();
    this.array = array;
    this.stride = stride;
    this.count = array.length / stride;
  }
  set(values: ArrayLike<number>, offset = 0): this {
    this.array.set(values, offset);
    return this;
  }
  clone(): InterleavedBuffer {
    return new InterleavedBuffer(this.array.slice(), this.stride).setUsage(this.usage);
  }
}

export class InstancedInterleavedBuffer extends InterleavedBuffer {
  readonly isInstancedInterleavedBuffer = true;
  readonly meshPerAttribute: number;

  constructor(array: TypedArray, stride: number, meshPerAttribute = 1) {
    super(array, stride);
    this.meshPerAttribute = meshPerAttribute;
  }
  override clone(): InstancedInterleavedBuffer {
    return new InstancedInterleavedBuffer(this.array.slice(), this.stride, this.meshPerAttribute)
      .setUsage(this.usage);
  }
}

export class InterleavedBufferAttribute implements Elements {
  readonly isInterleavedBufferAttribute = true;
  name = "";
  readonly data: InterleavedBuffer;
  readonly itemSize: number;
  readonly offset: number;
  readonly normalized: boolean;
  private readonly unit: number;

  constructor(data: InterleavedBuffer, itemSize: number, offset: number, normalized = false) {
    this.data = data;
    this.itemSize = itemSize;
    this.offset = offset;
    this.normalized = normalized;
    this.unit = normalized ? fullScale(data.array) : 1;
  }

  get array(): TypedArray { return this.data.array; }
  get count(): number { return this.data.count; }
  get version(): number { return this.data.version; }
  set needsUpdate(value: boolean) { this.data.needsUpdate = value; }

  getComponent(index: number, component: number): number {
    const raw = this.data.array[index * this.data.stride + this.offset + component]!;
    return this.unit === 1 ? raw : Math.max(raw / this.unit, -1);
  }
  setComponent(index: number, component: number, value: number): this {
    this.data.array[index * this.data.stride + this.offset + component] =
      this.unit === 1 ? value : Math.round(value * this.unit);
    return this;
  }
  getX(index: number): number { return this.getComponent(index, 0); }
  getY(index: number): number { return this.getComponent(index, 1); }
  getZ(index: number): number { return this.getComponent(index, 2); }
  getW(index: number): number { return this.getComponent(index, 3); }
  setX(index: number, x: number): this { return this.setComponent(index, 0, x); }
  setY(index: number, y: number): this { return this.setComponent(index, 1, y); }
  setZ(index: number, z: number): this { return this.setComponent(index, 2, z); }
  setW(index: number, w: number): this { return this.setComponent(index, 3, w); }
  setXY(index: number, x: number, y: number): this {
    return this.setX(index, x).setY(index, y);
  }
  setXYZ(index: number, x: number, y: number, z: number): this {
    return this.setX(index, x).setY(index, y).setZ(index, z);
  }
  setXYZW(index: number, x: number, y: number, z: number, w: number): this {
    return this.setXYZ(index, x, y, z).setW(index, w);
  }

  applyMatrix4(matrix: Matrix4): this {
    transformPoints(this, matrix.elements);
    return this;
  }

  /** Over the given buffer, or over a private copy of the whole interleaved
   * buffer. A geometry passes one copy to all attributes that shared one. */
  clone(data: InterleavedBuffer = this.data.clone()): InterleavedBufferAttribute {
    const copy = new InterleavedBufferAttribute(data, this.itemSize, this.offset, this.normalized);
    copy.name = this.name;
    return copy;
  }
}

export type VertexAttribute = BufferAttribute | InterleavedBufferAttribute;

/** The numbers themselves when three plain floats follow each other per element.
 * The loops below run over every vertex of the town while it loads, and going
 * through the accessors there takes several times as long. */
function plainTriples(points: Elements): Float32Array | null {
  return points instanceof BufferAttribute && points.itemSize === 3 && points.array instanceof Float32Array
    ? points.array : null;
}

function transformPoints(points: Elements, m: ArrayLike<number>): void {
  const flat = plainTriples(points);
  if (flat && m[3] === 0 && m[7] === 0 && m[11] === 0 && m[15] === 1) {
    for (let i = 0; i + 2 < flat.length; i += 3) {
      const x = flat[i]!, y = flat[i + 1]!, z = flat[i + 2]!;
      flat[i] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      flat[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      flat[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
    }
    return;
  }
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    const w = 1 / (m[3]! * x + m[7]! * y + m[11]! * z + m[15]!);
    points.setXYZ(
      i,
      (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) * w,
      (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) * w,
      (m[2]! * x + m[6]! * y + m[10]! * z + m[14]!) * w,
    );
  }
}

/** Rotate unit vectors by the 3x3 matrix whose columns start at 0, next and
 * 2 * next: three for a Matrix3, four for the upper part of a Matrix4. */
function transformDirections(directions: Elements, m: ArrayLike<number>, next: number): void {
  const b = next, c = next * 2;
  for (let i = 0; i < directions.count; i++) {
    const x = directions.getX(i), y = directions.getY(i), z = directions.getZ(i);
    setUnit(
      directions, i,
      m[0]! * x + m[b]! * y + m[c]! * z,
      m[1]! * x + m[b + 1]! * y + m[c + 1]! * z,
      m[2]! * x + m[b + 2]! * y + m[c + 2]! * z,
    );
  }
}

/** Degenerate faces leave a zero vector, which has no direction to keep. */
function setUnit(target: Elements, i: number, x: number, y: number, z: number): void {
  const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
  target.setXYZ(i, x * scale, y * scale, z * scale);
}

/** Fit the box to the points. No points leave it empty: min above max. */
function measure(points: Elements | undefined, box: Box3): Box3 {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const flat = points && plainTriples(points);
  if (flat) for (let i = 0; i + 2 < flat.length; i += 3) {
    const x = flat[i]!, y = flat[i + 1]!, z = flat[i + 2]!;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  else if (points) for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  box.min.set(minX, minY, minZ);
  box.max.set(maxX, maxY, maxZ);
  return box;
}

// Building the town bakes thousands of small parts, so these are reused.
const extent = new Box3();
const matrix4 = new Matrix4();
const matrix3 = new Matrix3();

let nextGeometry = 0;
export class BufferGeometry extends EventDispatcher {
  // Rust caches effect meshes by this key, including across island reloads.
  readonly id = ++nextGeometry;
  readonly isBufferGeometry = true;
  readonly type: string = "BufferGeometry";
  name = "";
  index: BufferAttribute | null = null;
  attributes: Record<string, VertexAttribute> = {};
  /** Always empty: the artwork moves through shaders and skinning. */
  readonly morphAttributes: Readonly<Record<string, never>> = {};
  groups: GeometryGroup[] = [];
  drawRange: UpdateRange = { start: 0, count: Infinity };
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  // Same open shape as the userData of scene objects.
  userData: Record<string, any> = {};

  getIndex(): BufferAttribute | null { return this.index; }

  /** Number lists take 16 bits per index where they fit. 65535 is left out
   * because WebGL reserves it to restart a primitive. */
  setIndex(index: BufferAttribute | readonly number[] | null): this {
    if (index === null || index instanceof BufferAttribute) this.index = index;
    else this.index = new BufferAttribute(
      largest(index) < 65535 ? new Uint16Array(index) : new Uint32Array(index), 1,
    );
    return this;
  }

  getAttribute(name: string): VertexAttribute { return this.attributes[name]!; }
  hasAttribute(name: string): boolean { return this.attributes[name] !== undefined; }
  setAttribute(name: string, attribute: VertexAttribute): this {
    this.attributes[name] = attribute;
    return this;
  }
  deleteAttribute(name: string): this {
    delete this.attributes[name];
    return this;
  }

  addGroup(start: number, count: number, materialIndex = 0): void {
    this.groups.push({ start, count, materialIndex });
  }
  clearGroups(): void {
    this.groups = [];
  }
  setDrawRange(start: number, count: number): void {
    this.drawRange.start = start;
    this.drawRange.count = count;
  }

  setFromPoints(points: readonly Point[]): this {
    const position = new Float32Array(points.length * 3);
    points.forEach((p, i) => position.set([p.x, p.y, p.z ?? 0], i * 3));
    return this.setAttribute("position", new BufferAttribute(position, 3));
  }

  applyMatrix4(matrix: Matrix4): this {
    const { position, normal, tangent } = this.attributes;
    if (position) {
      transformPoints(position, matrix.elements);
      position.needsUpdate = true;
    }
    if (normal) {
      transformDirections(normal, matrix3.getNormalMatrix(matrix).elements, 3);
      normal.needsUpdate = true;
    }
    if (tangent) {
      transformDirections(tangent, matrix.elements, 4);
      tangent.needsUpdate = true;
    }
    if (this.boundingBox) this.computeBoundingBox();
    if (this.boundingSphere) this.computeBoundingSphere();
    return this;
  }
  rotateX(angle: number): this { return this.applyMatrix4(matrix4.makeRotationX(angle)); }
  rotateY(angle: number): this { return this.applyMatrix4(matrix4.makeRotationY(angle)); }
  rotateZ(angle: number): this { return this.applyMatrix4(matrix4.makeRotationZ(angle)); }
  translate(x: number, y: number, z: number): this {
    return this.applyMatrix4(matrix4.makeTranslation(x, y, z));
  }
  scale(x: number, y: number, z: number): this {
    return this.applyMatrix4(matrix4.makeScale(x, y, z));
  }

  computeBoundingBox(): void {
    measure(this.attributes.position, this.boundingBox ??= new Box3());
    const { min } = this.boundingBox;
    if (Number.isNaN(min.x + min.y + min.z)) {
      console.error(`Geometry "${this.name}" has NaN positions and no usable bounds.`);
    }
  }

  /** Centred on the bounding box. Slightly larger than the tightest sphere,
   * but stable while vertices move inside the same box. */
  computeBoundingSphere(): void {
    const sphere = this.boundingSphere ??= new Sphere();
    const position = this.attributes.position;
    if (!position) return;
    const { min, max } = measure(position, extent);
    const empty = position.count === 0;
    const cx = empty ? 0 : (min.x + max.x) * 0.5;
    const cy = empty ? 0 : (min.y + max.y) * 0.5;
    const cz = empty ? 0 : (min.z + max.z) * 0.5;
    let reach = 0;
    const flat = plainTriples(position);
    if (flat) for (let i = 0; i + 2 < flat.length; i += 3) {
      const x = cx - flat[i]!, y = cy - flat[i + 1]!, z = cz - flat[i + 2]!;
      reach = Math.max(reach, x * x + y * y + z * z);
    }
    else for (let i = 0; i < position.count; i++) {
      const x = cx - position.getX(i), y = cy - position.getY(i), z = cz - position.getZ(i);
      reach = Math.max(reach, x * x + y * y + z * z);
    }
    sphere.center.set(cx, cy, cz);
    sphere.radius = Math.sqrt(reach);
  }

  /** Smooth over shared vertices, weighted by triangle area. Without an index
   * every triangle owns its corners, so faces stay flat. */
  computeVertexNormals(): void {
    const { position } = this.attributes;
    if (!position) return;
    let { normal } = this.attributes;
    if (!normal || normal.count !== position.count) {
      normal = new BufferAttribute(new Float32Array(position.count * 3), 3);
      this.setAttribute("normal", normal);
    }
    const inPlace = normal instanceof BufferAttribute && normal.itemSize === 3 && normal.array instanceof Float32Array;
    const sums = inPlace ? normal.array.fill(0) : new Float32Array(position.count * 3);
    const { index } = this;
    const corners = index ? index.count : position.count;
    for (let i = 0; i + 2 < corners; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      const bx = position.getX(b), by = position.getY(b), bz = position.getZ(b);
      const ux = position.getX(c) - bx, uy = position.getY(c) - by, uz = position.getZ(c) - bz;
      const vx = position.getX(a) - bx, vy = position.getY(a) - by, vz = position.getZ(a) - bz;
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      addTo(sums, a, x, y, z);
      addTo(sums, b, x, y, z);
      addTo(sums, c, x, y, z);
    }
    for (let i = 0; i < position.count; i++) {
      setUnit(normal, i, sums[i * 3]!, sums[i * 3 + 1]!, sums[i * 3 + 2]!);
    }
    normal.needsUpdate = true;
  }

  copy(source: BufferGeometry): this {
    this.name = source.name;
    this.index = source.index && source.index.clone();
    this.attributes = {};
    const shared = new Map<InterleavedBuffer, InterleavedBuffer>();
    for (const [name, attribute] of Object.entries(source.attributes)) {
      if (attribute instanceof BufferAttribute) {
        this.attributes[name] = attribute.clone();
        continue;
      }
      let data = shared.get(attribute.data);
      if (!data) shared.set(attribute.data, data = attribute.data.clone());
      this.attributes[name] = attribute.clone(data);
    }
    this.groups = source.groups.map(group => ({ ...group }));
    this.boundingBox = source.boundingBox && source.boundingBox.clone();
    this.boundingSphere = source.boundingSphere && source.boundingSphere.clone();
    this.drawRange = { ...source.drawRange };
    this.userData = source.userData;
    return this;
  }

  /** Solids come back as a plain geometry: rebuilding their default shape
   * only to overwrite it would be wasted work. */
  clone(): BufferGeometry {
    return new BufferGeometry().copy(this);
  }

  /** Tell renderers to release their buffers. The CPU data stays usable. */
  dispose(): void {
    this.dispatchEvent({ type: "dispose" });
  }
}

export class InstancedBufferGeometry extends BufferGeometry {
  readonly isInstancedBufferGeometry = true;
  override readonly type: string = "InstancedBufferGeometry";
  instanceCount = Infinity;

  override copy(source: InstancedBufferGeometry): this {
    super.copy(source);
    this.instanceCount = source.instanceCount;
    return this;
  }
  override clone(): InstancedBufferGeometry {
    return new InstancedBufferGeometry().copy(this);
  }
}

function addTo(sums: TypedArray, vertex: number, x: number, y: number, z: number): void {
  const at = vertex * 3;
  sums[at] = sums[at]! + x;
  sums[at + 1] = sums[at + 1]! + y;
  sums[at + 2] = sums[at + 2]! + z;
}

function largest(values: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < values.length; i++) if (values[i]! > max) max = values[i]!;
  return max;
}

/** Join geometries that share one vertex layout into a single draw. Groups
 * are dropped. Throws when the layouts differ, as a part would go missing. */
export function mergeGeometries(geometries: readonly BufferGeometry[]): BufferGeometry {
  const first = geometries[0];
  if (!first) throw new Error("mergeGeometries needs at least one geometry.");
  const names = Object.keys(first.attributes);
  let vertices = 0, indices = 0;
  geometries.forEach((geometry, at) => {
    if (Object.keys(geometry.attributes).length !== names.length || !geometry.index !== !first.index) {
      throw new Error(`Geometry ${at} has other attributes or indexing than geometry 0.`);
    }
    const count = geometry.attributes.position?.count;
    if (count === undefined) throw new Error(`Geometry ${at} has no positions.`);
    for (const name of names) {
      const a = first.attributes[name]!, b = geometry.attributes[name];
      if (!b || b.itemSize !== a.itemSize || b.normalized !== a.normalized || b.count !== count ||
          b.array.constructor !== a.array.constructor) {
        throw new Error(`Attribute "${name}" of geometry ${at} does not match geometry 0.`);
      }
    }
    vertices += count;
    indices += geometry.index?.count ?? 0;
  });

  const merged = new BufferGeometry();
  for (const name of names) {
    const like = first.attributes[name]!;
    const target = new BufferAttribute(emptyLike(like.array, vertices * like.itemSize), like.itemSize, like.normalized);
    let vertex = 0;
    for (const geometry of geometries) {
      const source = geometry.attributes[name]!;
      if (source instanceof BufferAttribute) target.set(source.array, vertex * like.itemSize);
      else for (let i = 0; i < source.count; i++) {
        for (let c = 0; c < like.itemSize; c++) target.setComponent(vertex + i, c, source.getComponent(i, c));
      }
      vertex += source.count;
    }
    merged.setAttribute(name, target);
  }
  if (first.index) {
    const array = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    let write = 0, vertex = 0;
    for (const geometry of geometries) {
      const index = geometry.index!;
      for (let i = 0; i < index.count; i++) array[write++] = index.getX(i) + vertex;
      vertex += geometry.attributes.position!.count;
    }
    merged.setIndex(new BufferAttribute(array, 1));
  }
  return merged;
}
