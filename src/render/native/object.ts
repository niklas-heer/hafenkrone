import { EventDispatcher } from "./base.ts";
import {
  Color,
  Euler,
  Matrix4,
  Quaternion,
  Sphere,
  Vector3,
} from "./math.ts";
import type { Material, Texture } from "./materials.ts";

export type ColorInput = Color | number | string;

const _v1 = new Vector3();
const _q1 = new Quaternion();
const _m1 = new Matrix4();
const _target = new Vector3();
const _position = new Vector3();
const _scale = new Vector3();
const _quaternion = new Quaternion();
const _xAxis = new Vector3(1, 0, 0);
const _yAxis = new Vector3(0, 1, 0);
const _zAxis = new Vector3(0, 0, 1);

let _object3DId = 0;

export function toColor(value: ColorInput = 0xffffff): Color {
  if (value instanceof Color) return value.clone();
  return new Color(value);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function cloneUserData(source: Record<string, any>): Record<string, any> {
  try {
    return JSON.parse(JSON.stringify(source)) as Record<string, unknown>;
  } catch {
    return { ...source };
  }
}

export function emptySphere(target: Sphere): void {
  target.center.set(0, 0, 0);
  target.radius = -1;
}

export function unionSphere(target: Sphere, other: Sphere): void {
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

