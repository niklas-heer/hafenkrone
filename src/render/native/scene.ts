import { EventDispatcher, FloatType, RGBAFormat } from "./base.ts";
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
  Texture,
} from "./materials.ts";
import {
  Box3,
  Color,
  Euler,
  Frustum,
  Matrix4,
  Quaternion,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from "./math.ts";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const WEBGL_COORDINATE_SYSTEM = 2000;

type ColorInput = Color | number | string;

export interface CameraViewOffset {
  enabled: boolean;
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export interface ShadowMapTarget {
  texture?: Texture;
  dispose?: () => void;
}

// Reusable module-level scratch values keep matrix, camera and culling paths allocation-free.
const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _q1 = new Quaternion();
const _m1 = new Matrix4();
const _target = new Vector3();
const _position = new Vector3();
const _scale = new Vector3();
const _quaternion = new Quaternion();
const _xAxis = new Vector3(1, 0, 0);
const _yAxis = new Vector3(0, 1, 0);
const _zAxis = new Vector3(0, 0, 1);
const _v2Min = new Vector2();
const _v2Max = new Vector2();
const _instMat = new Matrix4();
const _box = new Box3();
const _sphere = new Sphere();
const _identityMatrix = new Matrix4();
const _basePosition = new Vector3();
const _boneMatrix = new Matrix4();
const _projScreenMatrix = new Matrix4();
const _lightPos = new Vector3();
const _lookTarget = new Vector3();

let _object3DId = 0;

function toColor(value: ColorInput = 0xffffff): Color {
  if (value instanceof Color) return value.clone();
  return new Color(value);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cloneUserData(source: Record<string, any>): Record<string, any> {
  try {
    return JSON.parse(JSON.stringify(source)) as Record<string, unknown>;
  } catch {
    return { ...source };
  }
}

function emptySphere(target: Sphere): void {
  target.center.set(0, 0, 0);
  target.radius = -1;
}

function unionSphere(target: Sphere, other: Sphere): void {
  if (other.radius < 0) return;
  if (target.radius < 0) {
    target.copy(other);
    return;
  }
  if (target.center.equals(other.center)) {
    target.radius = Math.max(target.radius, other.radius);
    return;
  }
  const dist = target.center.distanceTo(other.center);
  if (dist + other.radius <= target.radius) return;
  if (dist + target.radius <= other.radius) {
    target.copy(other);
    return;
  }
  const newRadius = (dist + target.radius + other.radius) * 0.5;
  const k = (newRadius - target.radius) / dist;
  target.center.x += (other.center.x - target.center.x) * k;
  target.center.y += (other.center.y - target.center.y) * k;
  target.center.z += (other.center.z - target.center.z) * k;
  target.radius = newRadius;
}

export class Layers {
  mask = 1 | 0;

  set(channel: number): void {
    this.mask = (1 << channel) >>> 0;
  }

  enable(channel: number): void {
    this.mask |= (1 << channel) >>> 0;
  }

  enableAll(): void {
    this.mask = 0xffffffff | 0;
  }

  toggle(channel: number): void {
    this.mask ^= (1 << channel) >>> 0;
  }

  disable(channel: number): void {
    this.mask &= ~((1 << channel) >>> 0);
  }

  disableAll(): void {
    this.mask = 0;
  }

  test(layers: Layers): boolean {
    return (this.mask & layers.mask) !== 0;
  }

  isEnabled(channel: number): boolean {
    return (this.mask & ((1 << channel) >>> 0)) !== 0;
  }
}

export class Object3D extends EventDispatcher {
  static DEFAULT_UP = new Vector3(0, 1, 0);
  static DEFAULT_MATRIX_AUTO_UPDATE = true;
  static DEFAULT_MATRIX_WORLD_AUTO_UPDATE = true;

  readonly isObject3D = true;
  readonly id: number = ++_object3DId;
  name = "";
  type = "Object3D";

  parent: Object3D | null = null;
  children: Object3D[] = [];

  up: Vector3 = Object3D.DEFAULT_UP.clone();
  readonly position = new Vector3();
  readonly rotation = new Euler();
  readonly quaternion = new Quaternion();
  readonly scale = new Vector3(1, 1, 1);

  matrix = new Matrix4();
  matrixWorld = new Matrix4();

  matrixAutoUpdate: boolean = Object3D.DEFAULT_MATRIX_AUTO_UPDATE;
  matrixWorldNeedsUpdate = false;
  matrixWorldAutoUpdate: boolean = Object3D.DEFAULT_MATRIX_WORLD_AUTO_UPDATE;

  layers = new Layers();
  visible = true;
  castShadow = false;
  receiveShadow = false;
  frustumCulled = true;
  renderOrder = 0;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  userData: Record<string, any> = {};

  customDepthMaterial?: Material;
  customDistanceMaterial?: Material;

  constructor() {
    super();
    this.rotation._onChange(() => {
      this.quaternion.setFromEuler(this.rotation, false);
    });
    this.quaternion._onChange(() => {
      this.rotation.setFromQuaternion(this.quaternion, undefined, false);
    });
  }

  onBeforeShadow(..._args: unknown[]): void {}
  onAfterShadow(..._args: unknown[]): void {}
  onBeforeRender(..._args: unknown[]): void {}
  onAfterRender(..._args: unknown[]): void {}
  raycast(_raycaster: unknown, _intersects: unknown[]): void {}

  applyMatrix4(matrix: Matrix4): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    this.matrix.premultiply(matrix);
    this.matrix.decompose(this.position, this.quaternion, this.scale);
  }

  applyQuaternion(q: Quaternion): this {
    this.quaternion.premultiply(q);
    return this;
  }

  setRotationFromAxisAngle(axis: Vector3, angle: number): void {
    this.quaternion.setFromAxisAngle(axis, angle);
  }

  setRotationFromEuler(euler: Euler): void {
    this.quaternion.setFromEuler(euler, true);
  }

  setRotationFromMatrix(m: Matrix4): void {
    this.quaternion.setFromRotationMatrix(m);
  }

  setRotationFromQuaternion(q: Quaternion): void {
    this.quaternion.copy(q);
  }

  rotateOnAxis(axis: Vector3, angle: number): this {
    _q1.setFromAxisAngle(axis, angle);
    this.quaternion.multiply(_q1);
    return this;
  }

  rotateOnWorldAxis(axis: Vector3, angle: number): this {
    _q1.setFromAxisAngle(axis, angle);
    this.quaternion.premultiply(_q1);
    return this;
  }

  rotateX(angle: number): this {
    return this.rotateOnAxis(_xAxis, angle);
  }

  rotateY(angle: number): this {
    return this.rotateOnAxis(_yAxis, angle);
  }

  rotateZ(angle: number): this {
    return this.rotateOnAxis(_zAxis, angle);
  }

  translateOnAxis(axis: Vector3, distance: number): this {
    _v1.copy(axis).applyQuaternion(this.quaternion);
    this.position.add(_v1.multiplyScalar(distance));
    return this;
  }

  translateX(distance: number): this {
    return this.translateOnAxis(_xAxis, distance);
  }

  translateY(distance: number): this {
    return this.translateOnAxis(_yAxis, distance);
  }

  translateZ(distance: number): this {
    return this.translateOnAxis(_zAxis, distance);
  }

  localToWorld(vector: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(this.matrixWorld);
  }

  worldToLocal(vector: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(_m1.copy(this.matrixWorld).invert());
  }

  lookAt(x: Vector3 | number, y = 0, z = 0): void {
    if (typeof x === "number") {
      _target.set(x, y, z);
    } else {
      _target.copy(x);
    }

    const parent = this.parent;
    this.updateWorldMatrix(true, false);
    _position.setFromMatrixPosition(this.matrixWorld);

    if ((this as { isCamera?: boolean }).isCamera || (this as { isLight?: boolean }).isLight) {
      _m1.lookAt(_position, _target, this.up);
    } else {
      _m1.lookAt(_target, _position, this.up);
    }

    this.quaternion.setFromRotationMatrix(_m1);

    if (parent !== null) {
      _m1.extractRotation(parent.matrixWorld);
      _q1.setFromRotationMatrix(_m1);
      this.quaternion.premultiply(_q1.invert());
    }
  }

  add(...objects: Object3D[]): this {
    for (let i = 0; i < objects.length; i++) {
      const object = objects[i];
      if (!object || object === this) continue;
      if (object.isObject3D) {
        object.removeFromParent();
        object.parent = this;
        this.children.push(object);
        object.dispatchEvent({ type: "added" });
        this.dispatchEvent({ type: "childadded", child: object });
      }
    }
    return this;
  }

  remove(...objects: Object3D[]): this {
    for (let i = 0; i < objects.length; i++) {
      const object = objects[i];
      if (!object) continue;
      const index = this.children.indexOf(object);
      if (index !== -1) {
        object.parent = null;
        this.children.splice(index, 1);
        object.dispatchEvent({ type: "removed" });
        this.dispatchEvent({ type: "childremoved", child: object });
      }
    }
    return this;
  }

  removeFromParent(): this {
    const parent = this.parent;
    if (parent !== null) parent.remove(this);
    return this;
  }

  clear(): this {
    return this.remove(...this.children);
  }

  attach(object: Object3D): this {
    this.updateWorldMatrix(true, false);
    _m1.copy(this.matrixWorld).invert();
    if (object.parent !== null) {
      object.parent.updateWorldMatrix(true, false);
      _m1.multiply(object.parent.matrixWorld);
    }
    object.applyMatrix4(_m1);
    object.removeFromParent();
    object.parent = this;
    this.children.push(object);
    object.updateWorldMatrix(false, true);
    object.dispatchEvent({ type: "added" });
    this.dispatchEvent({ type: "childadded", child: object });
    return this;
  }

  getObjectById(id: number): Object3D | undefined {
    return this.getObjectByProperty("id", id);
  }

  getObjectByName(name: string): Object3D | undefined {
    return this.getObjectByProperty("name", name);
  }

  getObjectByProperty(name: string, value: unknown): Object3D | undefined {
    if ((this as unknown as Record<string, unknown>)[name] === value) return this;
    const children = this.children;
    for (let i = 0; i < children.length; i++) {
      const found = children[i]!.getObjectByProperty(name, value);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  getObjectsByProperty(name: string, value: unknown, result: Object3D[] = []): Object3D[] {
    if ((this as unknown as Record<string, unknown>)[name] === value) result.push(this);
    const children = this.children;
    for (let i = 0; i < children.length; i++) {
      children[i]!.getObjectsByProperty(name, value, result);
    }
    return result;
  }

  getWorldPosition(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return target.setFromMatrixPosition(this.matrixWorld);
  }

  getWorldQuaternion(target: Quaternion): Quaternion {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(_position, target, _scale);
    return target;
  }

  getWorldScale(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(_position, _quaternion, target);
    return target;
  }

  getWorldDirection(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    const e = this.matrixWorld.elements;
    return target.set(e[8]!, e[9]!, e[10]!).normalize();
  }

  traverse(callback: (object: Object3D) => void): void {
    callback(this);
    const children = this.children;
    for (let i = 0; i < children.length; i++) {
      children[i]!.traverse(callback);
    }
  }

  traverseVisible(callback: (object: Object3D) => void): void {
    if (this.visible === false) return;
    callback(this);
    const children = this.children;
    for (let i = 0; i < children.length; i++) {
      children[i]!.traverseVisible(callback);
    }
  }

  traverseAncestors(callback: (object: Object3D) => void): void {
    const parent = this.parent;
    if (parent !== null) {
      callback(parent);
      parent.traverseAncestors(callback);
    }
  }

  updateMatrix(): void {
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.matrixWorldNeedsUpdate = true;
  }

  updateMatrixWorld(force = false): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldNeedsUpdate || force) {
      if (this.matrixWorldAutoUpdate === true) {
        if (this.parent === null) {
          this.matrixWorld.copy(this.matrix);
        } else {
          this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
        }
      }
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }

    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) {
      const child = children[i]!;
      if (child.matrixWorldAutoUpdate === true || force === true) {
        child.updateMatrixWorld(force);
      }
    }
  }

  updateWorldMatrix(updateParents = false, updateChildren = false): void {
    const parent = this.parent;
    if (updateParents === true && parent !== null) {
      parent.updateWorldMatrix(true, false);
    }
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldAutoUpdate === true) {
      if (this.parent === null) {
        this.matrixWorld.copy(this.matrix);
      } else {
        this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }
    }
    this.matrixWorldNeedsUpdate = false;

    if (updateChildren === true) {
      const children = this.children;
      for (let i = 0, l = children.length; i < l; i++) {
        children[i]!.updateWorldMatrix(false, true);
      }
    }
  }

  clone(recursive = true): this {
    return new (this.constructor as new () => this)().copy(this, recursive);
  }

  copy(source: this, recursive = true): this {
    this.name = source.name;
    this.up.copy(source.up);
    this.position.copy(source.position);
    this.rotation.order = source.rotation.order;
    this.quaternion.copy(source.quaternion);
    this.scale.copy(source.scale);

    this.matrix.copy(source.matrix);
    this.matrixWorld.copy(source.matrixWorld);
    this.matrixAutoUpdate = source.matrixAutoUpdate;
    this.matrixWorldNeedsUpdate = source.matrixWorldNeedsUpdate;
    this.matrixWorldAutoUpdate = source.matrixWorldAutoUpdate;

    this.layers.mask = source.layers.mask;
    this.visible = source.visible;
    this.castShadow = source.castShadow;
    this.receiveShadow = source.receiveShadow;
    this.frustumCulled = source.frustumCulled;
    this.renderOrder = source.renderOrder;
    this.userData = cloneUserData(source.userData);

    if (source.customDepthMaterial !== undefined) this.customDepthMaterial = source.customDepthMaterial;
    if (source.customDistanceMaterial !== undefined) this.customDistanceMaterial = source.customDistanceMaterial;

    if (recursive === true) {
      for (let i = 0; i < source.children.length; i++) {
        const child = source.children[i]!;
        this.add(child.clone());
      }
    }
    return this;
  }
}

export class Group extends Object3D {
  readonly isGroup = true;
  override type = "Group";
}

export class Fog {
  readonly isFog = true;
  name = "";
  color: Color;
  near: number;
  far: number;

  constructor(color: ColorInput, near = 1, far = 1000) {
    this.color = toColor(color);
    this.near = near;
    this.far = far;
  }

  clone(): Fog {
    return new Fog(this.color, this.near, this.far);
  }
}

export class FogExp2 {
  readonly isFogExp2 = true;
  name = "";
  color: Color;
  density: number;

  constructor(color: ColorInput, density = 0.00025) {
    this.color = toColor(color);
    this.density = density;
  }

  clone(): FogExp2 {
    return new FogExp2(this.color, this.density);
  }
}

export class Scene extends Object3D {
  readonly isScene = true;
  override type = "Scene";

  background: Color | Texture | null = null;
  environment: Texture | null = null;
  fog: Fog | FogExp2 | null = null;
  backgroundBlurriness = 0;
  backgroundIntensity = 1;
  backgroundRotation = new Euler();
  environmentIntensity = 1;
  environmentRotation = new Euler();
  overrideMaterial: Material | null = null;

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    if (source.background !== null) {
      this.background = source.background instanceof Color ? source.background.clone() : source.background;
    }
    if (source.environment !== null) this.environment = source.environment;
    if (source.fog !== null) this.fog = source.fog.clone();
    this.backgroundBlurriness = source.backgroundBlurriness;
    this.backgroundIntensity = source.backgroundIntensity;
    this.backgroundRotation.copy(source.backgroundRotation);
    this.environmentIntensity = source.environmentIntensity;
    this.environmentRotation.copy(source.environmentRotation);
    if (source.overrideMaterial !== null) this.overrideMaterial = source.overrideMaterial;
    this.matrixAutoUpdate = source.matrixAutoUpdate;
    return this;
  }
}

export class Camera extends Object3D {
  readonly isCamera = true;
  override type = "Camera";

  matrixWorldInverse = new Matrix4();
  projectionMatrix = new Matrix4();
  projectionMatrixInverse = new Matrix4();
  coordinateSystem: number = WEBGL_COORDINATE_SYSTEM;

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.matrixWorldInverse.copy(source.matrixWorldInverse);
    this.projectionMatrix.copy(source.projectionMatrix);
    this.projectionMatrixInverse.copy(source.projectionMatrixInverse);
    this.coordinateSystem = source.coordinateSystem;
    return this;
  }

  override getWorldDirection(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    const e = this.matrixWorld.elements;
    return target.set(-e[8]!, -e[9]!, -e[10]!).normalize();
  }

  override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }

  override updateWorldMatrix(updateParents = false, updateChildren = false): void {
    super.updateWorldMatrix(updateParents, updateChildren);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }

  override clone(): this {
    return new (this.constructor as new () => this)().copy(this);
  }
}

export class PerspectiveCamera extends Camera {
  readonly isPerspectiveCamera = true;
  override type = "PerspectiveCamera";

  fov: number;
  zoom = 1;
  near: number;
  far: number;
  focus = 10;
  aspect: number;
  view: CameraViewOffset | null = null;
  filmGauge = 35;
  filmOffset = 0;

  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    super();
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    this.updateProjectionMatrix();
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.fov = source.fov;
    this.zoom = source.zoom;
    this.near = source.near;
    this.far = source.far;
    this.focus = source.focus;
    this.aspect = source.aspect;
    this.view = source.view === null ? null : { ...source.view };
    this.filmGauge = source.filmGauge;
    this.filmOffset = source.filmOffset;
    return this;
  }

  setFocalLength(focalLength: number): void {
    const vExtentSlope = (0.5 * this.getFilmHeight()) / focalLength;
    this.fov = RAD2DEG * 2 * Math.atan(vExtentSlope);
    this.updateProjectionMatrix();
  }

  getFocalLength(): number {
    const vExtentSlope = Math.tan(DEG2RAD * 0.5 * this.fov);
    return (0.5 * this.getFilmHeight()) / vExtentSlope;
  }

  getEffectiveFOV(): number {
    return RAD2DEG * 2 * Math.atan(Math.tan(DEG2RAD * 0.5 * this.fov) / this.zoom);
  }

  getFilmWidth(): number {
    return this.filmGauge * Math.min(this.aspect, 1);
  }

  getFilmHeight(): number {
    return this.filmGauge / Math.max(this.aspect, 1);
  }

  getViewBounds(distance: number, minTarget: Vector2, maxTarget: Vector2): void {
    _v3.set(-1, -1, 0.5).applyMatrix4(this.projectionMatrixInverse);
    minTarget.set(_v3.x, _v3.y).multiplyScalar(-distance / _v3.z);
    _v3.set(1, 1, 0.5).applyMatrix4(this.projectionMatrixInverse);
    maxTarget.set(_v3.x, _v3.y).multiplyScalar(-distance / _v3.z);
  }

  getViewSize(distance: number, target: Vector2): Vector2 {
    this.getViewBounds(distance, _v2Min, _v2Max);
    return target.subVectors(_v2Max, _v2Min);
  }

  setViewOffset(
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    this.aspect = fullWidth / fullHeight;
    if (this.view === null) {
      this.view = {
        enabled: true,
        fullWidth: 1,
        fullHeight: 1,
        offsetX: 0,
        offsetY: 0,
        width: 1,
        height: 1,
      };
    }
    this.view.enabled = true;
    this.view.fullWidth = fullWidth;
    this.view.fullHeight = fullHeight;
    this.view.offsetX = x;
    this.view.offsetY = y;
    this.view.width = width;
    this.view.height = height;
    this.updateProjectionMatrix();
  }

  clearViewOffset(): void {
    if (this.view !== null) this.view.enabled = false;
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix(): void {
    const near = this.near;
    let top = (near * Math.tan(DEG2RAD * 0.5 * this.fov)) / this.zoom;
    let height = 2 * top;
    let width = this.aspect * height;
    let left = -0.5 * width;
    const view = this.view;

    if (view !== null && view.enabled) {
      const fullWidth = view.fullWidth;
      const fullHeight = view.fullHeight;
      left += (view.offsetX * width) / fullWidth;
      top -= (view.offsetY * height) / fullHeight;
      width *= view.width / fullWidth;
      height *= view.height / fullHeight;
    }

    const skew = this.filmOffset;
    if (skew !== 0) left += (near * skew) / this.getFilmWidth();

    const right = left + width;
    const bottom = top - height;
    const far = this.far;
    const x = (2 * near) / (right - left);
    const y = (2 * near) / (top - bottom);
    const a = (right + left) / (right - left);
    const b = (top + bottom) / (top - bottom);
    const c = -(far + near) / (far - near);
    const d = (-2 * far * near) / (far - near);

    this.projectionMatrix.set(
      x, 0, a, 0,
      0, y, b, 0,
      0, 0, c, d,
      0, 0, -1, 0,
    );
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}

export class OrthographicCamera extends Camera {
  readonly isOrthographicCamera = true;
  override type = "OrthographicCamera";

  zoom = 1;
  view: CameraViewOffset | null = null;
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;

  constructor(left = -1, right = 1, top = 1, bottom = -1, near = 0.1, far = 2000) {
    super();
    this.left = left;
    this.right = right;
    this.top = top;
    this.bottom = bottom;
    this.near = near;
    this.far = far;
    this.updateProjectionMatrix();
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.left = source.left;
    this.right = source.right;
    this.top = source.top;
    this.bottom = source.bottom;
    this.near = source.near;
    this.far = source.far;
    this.zoom = source.zoom;
    this.view = source.view === null ? null : { ...source.view };
    return this;
  }

  setViewOffset(
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    if (this.view === null) {
      this.view = {
        enabled: true,
        fullWidth: 1,
        fullHeight: 1,
        offsetX: 0,
        offsetY: 0,
        width: 1,
        height: 1,
      };
    }
    this.view.enabled = true;
    this.view.fullWidth = fullWidth;
    this.view.fullHeight = fullHeight;
    this.view.offsetX = x;
    this.view.offsetY = y;
    this.view.width = width;
    this.view.height = height;
    this.updateProjectionMatrix();
  }

  clearViewOffset(): void {
    if (this.view !== null) this.view.enabled = false;
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix(): void {
    const dx = (this.right - this.left) / (2 * this.zoom);
    const dy = (this.top - this.bottom) / (2 * this.zoom);
    const cx = (this.right + this.left) / 2;
    const cy = (this.top + this.bottom) / 2;

    let left = cx - dx;
    let right = cx + dx;
    let top = cy + dy;
    let bottom = cy - dy;

    const view = this.view;
    if (view !== null && view.enabled) {
      const scaleW = (this.right - this.left) / view.fullWidth / this.zoom;
      const scaleH = (this.top - this.bottom) / view.fullHeight / this.zoom;
      left += scaleW * view.offsetX;
      right = left + scaleW * view.width;
      top -= scaleH * view.offsetY;
      bottom = top - scaleH * view.height;
    }

    const w = 1 / (right - left);
    const h = 1 / (top - bottom);
    const p = 1 / (this.far - this.near);
    const x = (right + left) * w;
    const y = (top + bottom) * h;
    const z = (this.far + this.near) * p;

    this.projectionMatrix.set(
      2 * w, 0, 0, -x,
      0, 2 * h, 0, -y,
      0, 0, -2 * p, -z,
      0, 0, 0, 1,
    );
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}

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

export class LightShadow<TCamera extends Camera = Camera> {
  camera: TCamera;
  intensity = 1;
  bias = 0;
  normalBias = 0;
  radius = 1;
  blurSamples = 8;
  mapSize = new Vector2(512, 512);
  map: ShadowMapTarget | null = null;
  mapPass: ShadowMapTarget | null = null;
  matrix = new Matrix4();
  autoUpdate = true;
  needsUpdate = false;

  _frustum = new Frustum();
  _frameExtents = new Vector2(1, 1);
  _viewportCount = 1;
  _viewports: Vector4[] = [new Vector4(0, 0, 1, 1)];

  constructor(camera: TCamera) {
    this.camera = camera;
  }

  get frustum(): Frustum {
    return this._frustum;
  }

  getViewportCount(): number {
    return this._viewportCount;
  }

  getFrustum(): Frustum {
    return this._frustum;
  }

  getFrameExtents(): Vector2 {
    return this._frameExtents;
  }

  getViewport(viewportIndex: number): Vector4 {
    return this._viewports[viewportIndex]!;
  }

  updateMatrices(light: Light & { target?: Object3D }): void {
    const shadowCamera = this.camera;
    const shadowMatrix = this.matrix;

    _lightPos.setFromMatrixPosition(light.matrixWorld);
    shadowCamera.position.copy(_lightPos);

    if (light.target) {
      _lookTarget.setFromMatrixPosition(light.target.matrixWorld);
      shadowCamera.lookAt(_lookTarget);
    }

    shadowCamera.updateMatrixWorld();

    _projScreenMatrix.multiplyMatrices(
      shadowCamera.projectionMatrix,
      shadowCamera.matrixWorldInverse,
    );
    this._frustum.setFromProjectionMatrix(_projScreenMatrix);

    shadowMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    shadowMatrix.multiply(_projScreenMatrix);
  }

  copy(source: this): this {
    this.camera = source.camera.clone() as TCamera;
    this.intensity = source.intensity;
    this.bias = source.bias;
    this.normalBias = source.normalBias;
    this.radius = source.radius;
    this.blurSamples = source.blurSamples;
    this.mapSize.copy(source.mapSize);
    this.autoUpdate = source.autoUpdate;
    this.needsUpdate = source.needsUpdate;
    this.matrix.copy(source.matrix);
    return this;
  }

  clone(): this {
    return new (this.constructor as new (c: TCamera) => this)(this.camera.clone() as TCamera).copy(this);
  }

  dispose(): void {
    this.map?.dispose?.();
    this.mapPass?.dispose?.();
  }
}

export class Light extends Object3D {
  readonly isLight = true;
  override type = "Light";

  color: Color;
  intensity: number;

  constructor(color?: ColorInput, intensity = 1) {
    super();
    this.color = toColor(color);
    this.intensity = intensity;
  }

  dispose(): void {}

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.color.copy(source.color);
    this.intensity = source.intensity;
    return this;
  }
}

export class AmbientLight extends Light {
  readonly isAmbientLight = true;
  override type = "AmbientLight";
}

export class HemisphereLight extends Light {
  readonly isHemisphereLight = true;
  override type = "HemisphereLight";

  groundColor: Color;

  constructor(skyColor?: ColorInput, groundColor?: ColorInput, intensity = 1) {
    super(skyColor, intensity);
    this.position.copy(Object3D.DEFAULT_UP);
    this.updateMatrix();
    this.groundColor = toColor(groundColor);
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.groundColor.copy(source.groundColor);
    return this;
  }
}

export class DirectionalLightShadow extends LightShadow<OrthographicCamera> {
  readonly isDirectionalLightShadow = true;

  constructor() {
    super(new OrthographicCamera(-5, 5, 5, -5, 0.5, 500));
  }
}

export class DirectionalLight extends Light {
  readonly isDirectionalLight = true;
  override type = "DirectionalLight";

  target = new Object3D();
  shadow = new DirectionalLightShadow();

  constructor(color?: ColorInput, intensity = 1) {
    super(color, intensity);
    this.position.copy(Object3D.DEFAULT_UP);
    this.updateMatrix();
  }

  override dispose(): void {
    this.shadow.dispose();
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.target = source.target.clone();
    this.shadow = source.shadow.clone();
    return this;
  }
}

export class PointLightShadow extends LightShadow<PerspectiveCamera> {
  readonly isPointLightShadow = true;

  constructor() {
    super(new PerspectiveCamera(90, 1, 0.5, 500));
  }
}

export class PointLight extends Light {
  readonly isPointLight = true;
  override type = "PointLight";

  distance: number;
  decay: number;
  shadow = new PointLightShadow();

  constructor(color?: ColorInput, intensity = 1, distance = 0, decay = 2) {
    super(color, intensity);
    this.distance = distance;
    this.decay = decay;
  }

  get power(): number {
    return this.intensity * 4 * Math.PI;
  }

  set power(power: number) {
    this.intensity = power / (4 * Math.PI);
  }

  override dispose(): void {
    this.shadow.dispose();
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.distance = source.distance;
    this.decay = source.decay;
    this.shadow = source.shadow.clone();
    return this;
  }
}
