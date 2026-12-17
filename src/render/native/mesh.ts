import { FloatType, RGBAFormat } from "./base.ts";
import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
} from "./geometry.ts";
import {
  DataTexture,
  LineBasicMaterial,
  Material,
  MeshBasicMaterial,
  PointsMaterial,
} from "./materials.ts";
import {
  Box3,
  Color,
  Matrix4,
  Sphere,
  Vector2,
  Vector3,
} from "./math.ts";
import { emptySphere, Object3D, unionSphere } from "./object.ts";

const _v1 = new Vector3();
const _v2 = new Vector3();
const _m1 = new Matrix4();
const _instMat = new Matrix4();
const _box = new Box3();
const _sphere = new Sphere();
const _identityMatrix = new Matrix4();
const _basePosition = new Vector3();
const _boneMatrix = new Matrix4();

export class Mesh<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Object3D {
  readonly isMesh = true;
  override type = "Mesh";

  geometry: TGeometry;
  material: TMaterial;
  morphTargetInfluences?: number[];
  morphTargetDictionary?: Record<string, number>;

  constructor(geometry?: TGeometry, material?: TMaterial) {
    super();
    this.geometry = geometry ?? (new BufferGeometry() as TGeometry);
    this.material = material ?? (new MeshBasicMaterial() as unknown as TMaterial);
    this.updateMorphTargets();
  }

  updateMorphTargets(): void {
    const morphAttributes = this.geometry.morphAttributes as Record<string, Array<{ name?: string }> | undefined>;
    const keys = morphAttributes ? Object.keys(morphAttributes) : [];
    if (keys.length === 0) return;
    const morphAttribute = morphAttributes[keys[0]!];
    if (!morphAttribute) return;
    this.morphTargetInfluences = [];
    this.morphTargetDictionary = {};
    for (let i = 0; i < morphAttribute.length; i++) {
      const name = morphAttribute[i]?.name ?? String(i);
      this.morphTargetInfluences.push(0);
      this.morphTargetDictionary[name] = i;
    }
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    if (source.morphTargetInfluences !== undefined) {
      this.morphTargetInfluences = source.morphTargetInfluences.slice();
    }
    if (source.morphTargetDictionary !== undefined) {
      this.morphTargetDictionary = { ...source.morphTargetDictionary };
    }
    this.material = Array.isArray(source.material)
      ? (source.material.slice() as TMaterial)
      : source.material;
    this.geometry = source.geometry;
    return this;
  }

  override clone(recursive = true): this {
    return new (this.constructor as new (g?: TGeometry, m?: TMaterial) => this)(
      this.geometry,
      this.material,
    ).copy(this, recursive);
  }
}

export class InstancedMesh<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Mesh<TGeometry, TMaterial> {
  readonly isInstancedMesh = true;
  override type = "InstancedMesh";

  instanceMatrix: InstancedBufferAttribute;
  instanceColor: InstancedBufferAttribute | null = null;
  morphTexture: DataTexture | null = null;
  count: number;
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;

  constructor(geometry: TGeometry | undefined, material: TMaterial | undefined, count: number) {
    super(geometry, material);
    this.instanceMatrix = new InstancedBufferAttribute(new Float32Array(count * 16), 16);
    this.count = count;
  }

  computeBoundingBox(): void {
    const geometry = this.geometry;
    const count = this.count;
    if (this.boundingBox === null) this.boundingBox = new Box3();
    if (geometry.boundingBox === null) geometry.computeBoundingBox();
    this.boundingBox.makeEmpty();
    if (geometry.boundingBox === null) return;
    for (let i = 0; i < count; i++) {
      this.getMatrixAt(i, _instMat);
      _box.copy(geometry.boundingBox).applyMatrix4(_instMat);
      this.boundingBox.union(_box);
    }
  }

  computeBoundingSphere(): void {
    const geometry = this.geometry;
    const count = this.count;
    if (this.boundingSphere === null) this.boundingSphere = new Sphere();
    if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
    emptySphere(this.boundingSphere);
    if (geometry.boundingSphere === null) return;
    for (let i = 0; i < count; i++) {
      this.getMatrixAt(i, _instMat);
      _sphere.copy(geometry.boundingSphere).applyMatrix4(_instMat);
      unionSphere(this.boundingSphere, _sphere);
    }
  }

  getColorAt(index: number, color: Color): void {
    if (this.instanceColor !== null) {
      color.fromArray(this.instanceColor.array, index * 3);
    }
  }

  setColorAt(index: number, color: Color): void {
    if (this.instanceColor === null) {
      this.instanceColor = new InstancedBufferAttribute(
        new Float32Array(this.instanceMatrix.count * 3),
        3,
      );
    }
    color.toArray(this.instanceColor.array, index * 3);
  }

  getMatrixAt(index: number, matrix: Matrix4): void {
    matrix.fromArray(this.instanceMatrix.array, index * 16);
  }

  setMatrixAt(index: number, matrix: Matrix4): void {
    matrix.toArray(this.instanceMatrix.array, index * 16);
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.instanceMatrix.copy(source.instanceMatrix);
    if (source.instanceColor !== null) {
      this.instanceColor = source.instanceColor.clone();
    } else {
      this.instanceColor = null;
    }
    this.count = source.count;
    this.boundingBox = source.boundingBox !== null ? source.boundingBox.clone() : null;
    this.boundingSphere = source.boundingSphere !== null ? source.boundingSphere.clone() : null;
    return this;
  }

  override clone(recursive = true): this {
    return new (this.constructor as new (g?: TGeometry, m?: TMaterial, c?: number) => this)(
      this.geometry,
      this.material,
      this.count,
    ).copy(this, recursive);
  }

  dispose(): void {
    this.dispatchEvent({ type: "dispose" });
  }
}

export class Bone extends Object3D {
  readonly isBone = true;
  override type = "Bone";
}

export class Skeleton {
  bones: Bone[];
  boneInverses: Matrix4[];
  boneMatrices: Float32Array | null = null;
  boneTexture: DataTexture | null = null;
  frame = -1;

  constructor(bones: Bone[] = [], boneInverses: Matrix4[] = []) {
    this.bones = bones.slice(0);
    this.boneInverses = boneInverses;
    this.init();
  }

  init(): void {
    const bones = this.bones;
    const boneInverses = this.boneInverses;
    this.boneMatrices = new Float32Array(bones.length * 16);
    if (boneInverses.length === 0) {
      this.calculateInverses();
    } else if (bones.length !== boneInverses.length) {
      this.boneInverses = [];
      for (let i = 0; i < bones.length; i++) {
        this.boneInverses.push(new Matrix4());
      }
    }
  }

  calculateInverses(): void {
    this.boneInverses.length = 0;
    for (let i = 0; i < this.bones.length; i++) {
      const inverse = new Matrix4();
      const bone = this.bones[i];
      if (bone) inverse.copy(bone.matrixWorld).invert();
      this.boneInverses.push(inverse);
    }
  }

  pose(): void {
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      if (bone) bone.matrixWorld.copy(this.boneInverses[i]!).invert();
    }
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      if (bone) {
        if (bone.parent && (bone.parent as Bone).isBone) {
          bone.matrix.copy(bone.parent.matrixWorld).invert();
          bone.matrix.multiply(bone.matrixWorld);
        } else {
          bone.matrix.copy(bone.matrixWorld);
        }
        bone.matrix.decompose(bone.position, bone.quaternion, bone.scale);
      }
    }
  }

  update(): void {
    const bones = this.bones;
    const boneInverses = this.boneInverses;
    const boneMatrices = this.boneMatrices;
    const boneTexture = this.boneTexture;
    if (!boneMatrices) return;
    for (let i = 0; i < bones.length; i++) {
      const matrix = bones[i] ? bones[i]!.matrixWorld : _identityMatrix;
      _m1.multiplyMatrices(matrix, boneInverses[i]!);
      _m1.toArray(boneMatrices, i * 16);
    }
    if (boneTexture !== null) {
      boneTexture.needsUpdate = true;
    }
  }

  computeBoneTexture(): this {
    let size = Math.sqrt(this.bones.length * 4);
    size = Math.ceil(size / 4) * 4;
    size = Math.max(size, 4);
    const boneMatrices = new Float32Array(size * size * 4);
    if (this.boneMatrices) boneMatrices.set(this.boneMatrices);
    const boneTexture = new DataTexture(boneMatrices, size, size, RGBAFormat, FloatType);
    boneTexture.needsUpdate = true;
    this.boneMatrices = boneMatrices;
    this.boneTexture = boneTexture;
    return this;
  }

  getBoneByName(name: string): Bone | undefined {
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      if (bone && bone.name === name) return bone;
    }
    return undefined;
  }

  clone(): Skeleton {
    return new Skeleton(this.bones, this.boneInverses);
  }

  dispose(): void {
    if (this.boneTexture !== null) {
      this.boneTexture.dispose();
      this.boneTexture = null;
    }
  }
}

export class SkinnedMesh<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Mesh<TGeometry, TMaterial> {
  readonly isSkinnedMesh = true;
  override type = "SkinnedMesh";

  bindMode: "attached" | "detached" = "attached";
  bindMatrix = new Matrix4();
  bindMatrixInverse = new Matrix4();
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  skeleton!: Skeleton;

  bind(skeleton: Skeleton, bindMatrix?: Matrix4): void {
    this.skeleton = skeleton;
    if (bindMatrix === undefined) {
      this.updateMatrixWorld(true);
      this.skeleton.calculateInverses();
      bindMatrix = this.matrixWorld;
    }
    this.bindMatrix.copy(bindMatrix);
    this.bindMatrixInverse.copy(bindMatrix).invert();
  }

  pose(): void {
    this.skeleton.pose();
  }

  normalizeSkinWeights(): void {
    const skinWeight = this.geometry.attributes.skinWeight;
    if (!skinWeight) return;
    for (let i = 0; i < skinWeight.count; i++) {
      const x = skinWeight.getX(i);
      const y = skinWeight.getY(i);
      const z = skinWeight.getZ(i);
      const w = skinWeight.getW(i);
      const scale = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z) + Math.abs(w));
      if (scale !== Infinity) {
        skinWeight.setXYZW(i, x * scale, y * scale, z * scale, w * scale);
      } else {
        skinWeight.setXYZW(i, 1, 0, 0, 0);
      }
    }
  }

  override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    if (this.bindMode === "attached") {
      this.bindMatrixInverse.copy(this.matrixWorld).invert();
    } else if (this.bindMode === "detached") {
      this.bindMatrixInverse.copy(this.bindMatrix).invert();
    }
  }

  applyBoneTransform(index: number, vector: Vector3): Vector3 {
    const skeleton = this.skeleton;
    const geometry = this.geometry;
    const skinIndex = geometry.attributes.skinIndex;
    const skinWeight = geometry.attributes.skinWeight;
    if (!skeleton || !skinIndex || !skinWeight) return vector;

    _basePosition.copy(vector).applyMatrix4(this.bindMatrix);
    vector.set(0, 0, 0);

    for (let i = 0; i < 4; i++) {
      const weight = skinWeight.getComponent(index, i);
      if (weight !== 0) {
        const boneIndex = skinIndex.getComponent(index, i);
        const bone = skeleton.bones[boneIndex];
        const inverse = skeleton.boneInverses[boneIndex];
        if (bone && inverse) {
          _boneMatrix.multiplyMatrices(bone.matrixWorld, inverse);
          vector.addScaledVector(_v1.copy(_basePosition).applyMatrix4(_boneMatrix), weight);
        }
      }
    }
    return vector.applyMatrix4(this.bindMatrixInverse);
  }

  computeBoundingBox(): void {
    const geometry = this.geometry;
    if (this.boundingBox === null) this.boundingBox = new Box3();
    this.boundingBox.makeEmpty();
    const position = geometry.attributes.position;
    if (!position) return;
    if (!this.skeleton || this.skeleton.bones.length === 0) {
      if (geometry.boundingBox === null) geometry.computeBoundingBox();
      if (geometry.boundingBox !== null) this.boundingBox.copy(geometry.boundingBox);
      return;
    }
    for (let i = 0; i < position.count; i++) {
      _v2.set(position.getX(i), position.getY(i), position.getZ(i));
      this.applyBoneTransform(i, _v2);
      this.boundingBox.expandByPoint(_v2);
    }
  }

  computeBoundingSphere(): void {
    const geometry = this.geometry;
    if (this.boundingSphere === null) this.boundingSphere = new Sphere();
    emptySphere(this.boundingSphere);
    const position = geometry.attributes.position;
    if (!position) return;
    if (!this.skeleton || this.skeleton.bones.length === 0) {
      if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
      if (geometry.boundingSphere !== null) this.boundingSphere.copy(geometry.boundingSphere);
      return;
    }
    this.computeBoundingBox();
    if (this.boundingBox === null) return;
    const { min, max } = this.boundingBox;
    const cx = (min.x + max.x) * 0.5;
    const cy = (min.y + max.y) * 0.5;
    const cz = (min.z + max.z) * 0.5;
    this.boundingSphere.center.set(cx, cy, cz);
    let maxRadiusSq = 0;
    for (let i = 0; i < position.count; i++) {
      _v2.set(position.getX(i), position.getY(i), position.getZ(i));
      this.applyBoneTransform(i, _v2);
      const dx = _v2.x - cx;
      const dy = _v2.y - cy;
      const dz = _v2.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxRadiusSq) maxRadiusSq = distSq;
    }
    this.boundingSphere.radius = Math.sqrt(maxRadiusSq);
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.bindMode = source.bindMode;
    this.bindMatrix.copy(source.bindMatrix);
    this.bindMatrixInverse.copy(source.bindMatrixInverse);
    this.skeleton = source.skeleton;
    if (source.boundingBox !== null) this.boundingBox = source.boundingBox.clone();
    if (source.boundingSphere !== null) this.boundingSphere = source.boundingSphere.clone();
    return this;
  }
}

export class Line<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Object3D {
  readonly isLine = true;
  override type = "Line";

  geometry: TGeometry;
  material: TMaterial;

  constructor(geometry?: TGeometry, material?: TMaterial) {
    super();
    this.geometry = geometry ?? (new BufferGeometry() as TGeometry);
    this.material = material ?? (new LineBasicMaterial() as unknown as TMaterial);
  }

  computeLineDistances(): this {
    const geometry = this.geometry;
    if (geometry.index === null) {
      const position = geometry.attributes.position;
      if (position && position.count > 0) {
        const lineDistances = new Float32Array(position.count);
        lineDistances[0] = 0;
        for (let i = 1; i < position.count; i++) {
          _v1.set(position.getX(i - 1), position.getY(i - 1), position.getZ(i - 1));
          _v2.set(position.getX(i), position.getY(i), position.getZ(i));
          lineDistances[i] = lineDistances[i - 1]! + _v1.distanceTo(_v2);
        }
        geometry.setAttribute("lineDistance", new BufferAttribute(lineDistances, 1));
      }
    }
    return this;
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.material = Array.isArray(source.material)
      ? (source.material.slice() as TMaterial)
      : source.material;
    this.geometry = source.geometry;
    return this;
  }

  override clone(recursive = true): this {
    return new (this.constructor as new (g?: TGeometry, m?: TMaterial) => this)(
      this.geometry,
      this.material,
    ).copy(this, recursive);
  }
}

export class LineSegments<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Line<TGeometry, TMaterial> {
  readonly isLineSegments = true;
  override type = "LineSegments";

  override computeLineDistances(): this {
    const geometry = this.geometry;
    if (geometry.index === null) {
      const position = geometry.attributes.position;
      if (position && position.count > 0) {
        const lineDistances = new Float32Array(position.count);
        for (let i = 0; i + 1 < position.count; i += 2) {
          _v1.set(position.getX(i), position.getY(i), position.getZ(i));
          _v2.set(position.getX(i + 1), position.getY(i + 1), position.getZ(i + 1));
          lineDistances[i] = i === 0 ? 0 : lineDistances[i - 1]!;
          lineDistances[i + 1] = lineDistances[i]! + _v1.distanceTo(_v2);
        }
        geometry.setAttribute("lineDistance", new BufferAttribute(lineDistances, 1));
      }
    }
    return this;
  }
}

export class LineLoop<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Line<TGeometry, TMaterial> {
  readonly isLineLoop = true;
  override type = "LineLoop";
}

export class Points<
  TGeometry extends BufferGeometry = BufferGeometry,
  TMaterial extends Material | Material[] = Material | Material[],
> extends Object3D {
  readonly isPoints = true;
  override type = "Points";

  geometry: TGeometry;
  material: TMaterial;

  constructor(geometry?: TGeometry, material?: TMaterial) {
    super();
    this.geometry = geometry ?? (new BufferGeometry() as TGeometry);
    this.material = material ?? (new PointsMaterial() as unknown as TMaterial);
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.material = Array.isArray(source.material)
      ? (source.material.slice() as TMaterial)
      : source.material;
    this.geometry = source.geometry;
    return this;
  }

  override clone(recursive = true): this {
    return new (this.constructor as new (g?: TGeometry, m?: TMaterial) => this)(
      this.geometry,
      this.material,
    ).copy(this, recursive);
  }
}

let _spriteGeometry: BufferGeometry | null = null;
function getSpriteGeometry(): BufferGeometry {
  if (_spriteGeometry === null) {
    _spriteGeometry = new BufferGeometry();
    _spriteGeometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3),
    );
    _spriteGeometry.setAttribute(
      "uv",
      new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2),
    );
    _spriteGeometry.setIndex([0, 1, 2, 0, 2, 3]);
  }
  return _spriteGeometry;
}

export class Sprite<TMaterial extends Material = Material> extends Object3D {
  readonly isSprite = true;
  override type = "Sprite";

  geometry: BufferGeometry;
  material: TMaterial;
  center = new Vector2(0.5, 0.5);

  constructor(material?: TMaterial) {
    super();
    this.geometry = getSpriteGeometry();
    this.material = material ?? (new MeshBasicMaterial() as unknown as TMaterial);
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.center.copy(source.center);
    this.material = source.material;
    return this;
  }

  override clone(recursive = true): this {
    return new (this.constructor as new (m?: TMaterial) => this)(this.material).copy(this, recursive);
  }
}

