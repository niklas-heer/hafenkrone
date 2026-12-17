import type { Texture } from "./materials.ts";
import {
  Color,
  Frustum,
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
} from "./math.ts";
import { Camera, OrthographicCamera, PerspectiveCamera } from "./camera.ts";
import { type ColorInput, Object3D, toColor } from "./object.ts";

export interface ShadowMapTarget {
  texture?: Texture;
  dispose?: () => void;
}

const _projScreenMatrix = new Matrix4();
const _lightPos = new Vector3();
const _lookTarget = new Vector3();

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
