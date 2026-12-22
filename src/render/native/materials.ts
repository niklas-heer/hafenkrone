import {
  ClampToEdgeWrapping, EventDispatcher, FrontSide, LinearFilter,
  LinearMipmapLinearFilter, NearestFilter, NoColorSpace, NormalBlending,
  RGBAFormat, UnsignedByteType, type ColorSpace, type Wrapping,
} from "./base.ts";
import { Color, Vector2 } from "./math.ts";

// Textures describe the source pixels. The island stream owns GPU storage.
type ImageDataSource = { data: ArrayBufferView; width: number; height: number };
type Pixels = HTMLCanvasElement | OffscreenCanvas | ImageDataSource;
let textureId = 0;
export class Texture<T extends Pixels = Pixels> extends EventDispatcher {
  readonly id = ++textureId;
  readonly isTexture = true;
  readonly offset = new Vector2();
  readonly repeat = new Vector2(1, 1);
  wrapS: Wrapping = ClampToEdgeWrapping;
  wrapT: Wrapping = ClampToEdgeWrapping;
  magFilter = LinearFilter;
  minFilter = LinearMipmapLinearFilter;
  generateMipmaps = true;
  anisotropy = 1;
  flipY = true;
  colorSpace: ColorSpace = NoColorSpace;
  version = 0;
  constructor(public image: T, public format = RGBAFormat, public type = UnsignedByteType) {
    super();
  }
  set needsUpdate(value: boolean) { if (value) this.version++; }
  dispose() { this.dispatchEvent({ type: "dispose" }); }
}

export class CanvasTexture extends Texture<HTMLCanvasElement | OffscreenCanvas> {
  readonly isCanvasTexture = true;
  constructor(image: HTMLCanvasElement | OffscreenCanvas) {
    super(image);
    this.needsUpdate = true;
  }
}

export class DataTexture extends Texture<ImageDataSource> {
  readonly isDataTexture = true;
  readonly updateRanges: { start: number; count: number }[] = [];
  constructor(data: ArrayBufferView, width: number, height: number, format = RGBAFormat, type = UnsignedByteType) {
    super({ data, width, height }, format, type);
    this.flipY = this.generateMipmaps = false;
    this.minFilter = this.magFilter = NearestFilter;
  }
  addUpdateRange(start: number, count: number) { this.updateRanges.push({ start, count }); }
  clearUpdateRanges() { this.updateRanges.length = 0; }
}

type Paint = number | Color;
interface Surface {
  color?: Paint;
  map?: Texture | null;
  side?: number;
  blending?: number;
  transparent?: boolean;
  opacity?: number;
  depthTest?: boolean;
  depthWrite?: boolean;
  vertexColors?: boolean;
  flatShading?: boolean;
  toneMapped?: boolean;
  polygonOffset?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
  fog?: boolean;
  visible?: boolean;
}
export interface MeshStandardMaterialParameters extends Surface {
  emissive?: Paint;
  emissiveIntensity?: number;
  emissiveMap?: Texture | null;
  roughness?: number;
  roughnessMap?: Texture | null;
  metalness?: number;
  bumpMap?: Texture | null;
  bumpScale?: number;
}

type Shader = { uniforms: Record<string, {value: unknown}>; vertexShader: string; fragmentShader: string };
let nextMaterial = 0;
function paint(value: Paint): Color {
  return typeof value === "number" ? new Color(value) : value.clone();
}

export class Material extends EventDispatcher {
  readonly id = ++nextMaterial;
  readonly isMaterial = true;
  name = "";
  version = 0;
  visible = true;
  color: Color;
  map: Texture | null = null;
  side = FrontSide;
  blending = NormalBlending;
  opacity = 1;
  transparent = false;
  depthTest = true;
  depthWrite = true;
  vertexColors = false;
  flatShading = false;
  toneMapped = true;
  polygonOffset = false;
  polygonOffsetFactor = 0;
  polygonOffsetUnits = 0;
  fog = true;
  /** Free notes for the packer, such as which leaves grow on a surface. */
  userData: Record<string, unknown> = {};

  constructor({color = 0xffffff, ...settings}: Surface = {}) {
    super();
    this.color = paint(color);
    Object.assign(this, settings);
  }
  set needsUpdate(value: boolean) { if (value) this.version++; }
  clone(): this {
    // A paint variant owns its colours and lifetime, but reuses texture pixels.
    const copy = new (this.constructor as new () => this)();
    for (const key of Object.keys(this)) {
      if (key === "listeners" || key === "id" || key === "version" ||
          key === "onBeforeCompile" || key === "customProgramCacheKey") continue;
      const value: unknown = Reflect.get(this, key);
      Reflect.set(copy, key, value instanceof Color ? value.clone() : key === "userData" ? { ...this.userData } : value);
    }
    return copy;
  }
  // Existing artwork can also provide hooks for the comparison renderer.
  // Rust reads the material fields and supplies its own shader programs.
  onBeforeCompile(_shader: Shader, _renderer: unknown): void {}
  customProgramCacheKey(): string { return ""; }
  dispose() { this.dispatchEvent({ type: "dispose" }); }
}

export class MeshStandardMaterial extends Material {
  readonly isMeshStandardMaterial = true;
  emissive: Color;
  emissiveIntensity: number;
  emissiveMap: Texture | null;
  roughness: number;
  roughnessMap: Texture | null;
  metalness: number;
  bumpMap: Texture | null;
  bumpScale: number;
  constructor({
    emissive = 0, emissiveIntensity = 1, emissiveMap = null, roughness = 1,
    roughnessMap = null, metalness = 0, bumpMap = null, bumpScale = 1, ...surface
  }: MeshStandardMaterialParameters = {}) {
    super(surface);
    this.emissive = paint(emissive);
    this.emissiveIntensity = emissiveIntensity;
    this.emissiveMap = emissiveMap;
    this.roughness = roughness;
    this.roughnessMap = roughnessMap;
    this.metalness = metalness;
    this.bumpMap = bumpMap;
    this.bumpScale = bumpScale;
  }
}
export class MeshBasicMaterial extends Material { readonly isMeshBasicMaterial = true; }
export class MeshLambertMaterial extends Material { readonly isMeshLambertMaterial = true; }
export class MeshPhongMaterial extends Material {
  readonly isMeshPhongMaterial = true;
  constructor(options: Surface & { shininess?: number } = {}) { super(options); }
}
export class LineBasicMaterial extends Material { readonly isLineBasicMaterial = true; }
export class MeshDepthMaterial extends Material {
  readonly isMeshDepthMaterial = true;
  constructor(options: Surface & { depthPacking?: number } = {}) { super(options); }
}
export class PointsMaterial extends Material {
  readonly isPointsMaterial = true;
  size: number;
  sizeAttenuation: boolean;
  constructor({size = 1, sizeAttenuation = true, ...surface}: Surface & { size?: number; sizeAttenuation?: boolean } = {}) {
    super(surface);
    this.size = size;
    this.sizeAttenuation = sizeAttenuation;
  }
}
