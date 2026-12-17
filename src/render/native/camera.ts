import { Matrix4, Vector2, Vector3 } from "./math.ts";
import { Object3D } from "./object.ts";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const WEBGL_COORDINATE_SYSTEM = 2000;
const _v3 = new Vector3();
const _v2Min = new Vector2();
const _v2Max = new Vector2();

export interface CameraViewOffset {
  enabled: boolean;
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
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

