import * as THREE from "#island-scene";
import type { GameState } from "../engine/types.ts";
import type { StreetFrame } from "../mobility/types.ts";
import { generateResidentAppearance, type ResidentAppearance } from "./threeResidentsGeo.ts";
import { MAX_RESIDENTS, ResidentSimulation, type ResidentAgent } from "./threeResidentsSim.ts";

// Keep the selected traveller in view when a roof crosses the camera ray.
// Shading and picking stay unchanged outside this small sightline. Apply the
// hook when a batch is built so entering the tour only updates one uniform.
export class StreetSightline {
  private readonly target = new THREE.Vector3();
  private readonly installed = new WeakSet<THREE.Material>();

  aim(camera: THREE.Camera, point?: THREE.Vector3) {
    if (point) {
      this.target.copy(point).y += .19;
      this.target.applyMatrix4(camera.matrixWorldInverse).negate();
    } else this.target.set(0,0,0);
  }

  install(layer: THREE.Group) {
    layer.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const m = object.material;
      if (!(m instanceof THREE.MeshStandardMaterial) || this.installed.has(m)) return;
      this.installed.add(m);
      const prepare = m.onBeforeCompile.bind(m);
      const key = m.customProgramCacheKey();
      m.customProgramCacheKey = () => key + "-street-view-v1";
      m.onBeforeCompile = (shader,renderer) => {
        prepare(shader,renderer);
        shader.uniforms.streetFocus = {value:this.target};
        shader.fragmentShader = "uniform vec3 streetFocus;\n" + shader.fragmentShader.replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
           if (streetFocus.z > vViewPosition.z + 0.56) {
             vec2 sight = vViewPosition.xy * (streetFocus.z / vViewPosition.z) - streetFocus.xy;
             float cut = 1.0 - smoothstep(0.54,0.68,length(sight));
             // Interleaved gradient noise. All layers share a screen-door
             // pattern, so overlapping walls fade like a single surface.
             float grain = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(0.06711,0.00584))));
             if (grain < cut) discard;
           }`,
        );
      };
      m.needsUpdate = true;
    });
  }
}

// A narrow brass rim with four compass points, a pale wash inside and a
// shadow outside. One translucent draw stays legible on sand and granite.
export function travellerRing() {
  const sections = 64;
  const bands = [
    [.04, 0xffc258, .02], [.22, 0xffc258, .22], [.230, 0x4c3019, .70],
    [.240, 0xffffcb, 1], [.259, 0xffcb58, 1], [.269, 0x402815, .8], [.31, 0x251e14, 0],
  ] as const;
  const vertices:number[] = [], colors:number[] = [], indices:number[] = [];
  for (let j=0; j<bands.length; j++) {
    const [radius,color,alpha] = bands[j]!;
    const { r,g,b } = new THREE.Color(color);
    for (let i=0; i<sections; i++) {
      const a = i*Math.PI*2/sections;
      const d = radius + (i%16===0 && j>=4 ? .049 : 0);
      vertices.push(Math.cos(a)*d, Math.sin(a)*d, 0);
      colors.push(r,g,b,alpha);
      if (j>0) {
        const from = sections*j+i, to = sections*j+(i+1)%sections;
        indices.push(from-sections,from,to,from-sections,to,to-sections);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,4));
  geo.setIndex(indices);
  return new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,toneMapped:false,
  }));
}

export interface StreetCullPlanes {
  readonly cam: readonly THREE.Plane[];
  readonly shd: readonly THREE.Plane[];
}

function pointInPlanes(planes: readonly THREE.Plane[], x: number, y: number, z: number, negRadius: number): boolean {
  for (let p = 0; p < 6; p++) {
    const pl = planes[p]!;
    const n = pl.normal;
    if (n.x * x + n.y * y + n.z * z + pl.constant < negRadius) return false;
  }
  return true;
}

// The first slots belong to the neighbors and their conversations. The
// inspector follows a commuter by schedule id even as other people go indoors.
export class StreetLife {
  /** Draw the followed walker first without reordering anyone's schedule. */
  focusIndex = -1;
  private people: ResidentAgent[] = [];
  private active: ResidentAgent[] = [];
  private wardrobe: ResidentAppearance[] = [];
  private planned = new Set<number>();
  private houseTiers = new Map<number, 1 | 2 | 3>();
  private occupied = new Set<number>();
  private inactive = ResidentSimulation.createBlankAgent(-1);
  private routines?: Uint32Array;
  private tierState?: GameState;
  private tierRoutines?: Uint32Array;
  private tierCount = -1;

  plannedHomes(frame: StreetFrame): ReadonlySet<number> {
    const { routines } = frame;
    if (routines !== this.routines) {
      this.routines = routines;
      this.wardrobe.length = 0;
      this.planned.clear();
      if (routines) for (let i = 0; i < routines.length; i += 10) this.planned.add(routines[i]!);
    }
    return this.planned;
  }

  update(
    state: GameState,
    frame: StreetFrame,
    time: number,
    hour: number,
    locals: ResidentAgent[],
    cullPlanes?: StreetCullPlanes,
  ) {
    const { walkers, fraction, routines, slot = 0 } = frame;
    this.plannedHomes(frame);
    if (this.tierState !== state || this.tierRoutines !== routines || this.tierCount !== state.buildings.length) {
      this.tierState = state;
      this.tierRoutines = routines;
      this.tierCount = state.buildings.length;
      this.houseTiers.clear();
      const buildings = state.buildings;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i]!;
        if (b.type === "house") this.houseTiers.set(b.id, b.tier);
      }
    }
    const width = state.mapWidth;
    let hasExtras = false;
    for (let i = 0; i < locals.length; i++) {
      const a = locals[i]!;
      if (a.active && (a.encounter || a.neighbor !== undefined || a.activity === "celebrating" || !this.planned.has(a.homeHouseId))) {
        hasExtras = true;
        break;
      }
    }
    const occupied = this.occupied;
    if (hasExtras) {
      occupied.clear();
      if (frame.carts) for (const c of frame.carts) {
        occupied.add(Math.round(c.x) + width * Math.round(c.z));
        occupied.add(Math.round(c.nx) + width * Math.round(c.nz));
      }
    }
    const camPlanes = cullPlanes && cullPlanes.cam.length === 6 ? cullPlanes.cam : null;
    const shdPlanes = cullPlanes && cullPlanes.shd.length === 6 ? cullPlanes.shd : null;
    const useCull = Boolean(camPlanes && shdPlanes);
    let outIdx = MAX_RESIDENTS;
    this.focusIndex = -1;
    const focusId = frame.focus?.walkerId;
    const isNight = hour >= 19 || hour < 6;
    let poolIdx = 0;
    for (let i = 0; i < walkers.length; i += 5) {
      const id = walkers[i]!;
      const x = walkers[i + 1]!, z = walkers[i + 2]!;
      const dx = walkers[i + 3]! - x, dz = walkers[i + 4]! - z;
      const wx = x + dx * fraction;
      const wz = z + dz * fraction;
      if (hasExtras) occupied.add(Math.round(wx) + width * Math.round(wz));
      if (useCull && id !== focusId &&
          !pointInPlanes(camPlanes!, wx, 2.0, wz, -5.0) &&
          !pointInPlanes(shdPlanes!, wx, 2.0, wz, -5.0)) {
        continue;
      }
      const row = id * 10;
      const home = routines?.[row] ?? -1;
      const a = this.people[poolIdx++] ??= ResidentSimulation.createBlankAgent(0);
      a.slot = MAX_RESIDENTS + id;
      a.active = true;
      a.activity = "walking";
      a.homeHouseId = home;
      a.homeTier = home < 0 ? 1 : (this.houseTiers.get(home) ?? 1);
      a.seed = state.seed ^ Math.imul(home, 65537) ^ (routines?.[row + 3] ?? id);
      a.appearance = this.wardrobe[id] ??= generateResidentAppearance(a.seed, a.homeTier);
      const market = routines?.[row + 2];
      const leavingWork = routines && slot >= routines[row + 6]!;
      const returning = routines && (slot >= routines[row + 8]! || (leavingWork && market === home));
      const shopping = leavingWork && !returning;
      a.destCategory = returning ? "home" : shopping ? "market" : "job";
      a.destBuildingId = routines?.[row + (returning ? 0 : shopping ? 2 : 1)] ?? null;
      if (isNight) a.prop = "lantern";
      else if (returning) a.prop = market !== home && frame.purchased?.(id) ? "basket" : "none";
      else a.prop = shopping ? "satchel" : a.seed % 3 === 0 ? "sack" : "none";
      a.x = wx;
      a.z = wz;
      if (id === focusId) this.focusIndex = outIdx;
      a.yaw = Math.atan2(dx, dz);
      a.speed = 2;
      a.idleTime = time;
      a.gaitPhase = time * 21 + (a.seed & 255);
      a.headYaw = Math.sin(time * 1.6 + a.slot) * 0.15;
      this.active[outIdx++] = a;
    }
    this.active.length = outIdx;
    // Preserve festivals, brief conversations and the named visitors in the
    // old tour. Only use ordinary ambient errands for homes without a plan.
    if (!hasExtras) {
      for (let i = 0; i < locals.length; i++) this.active[i] = this.inactive;
    } else {
      for (let i = 0; i < locals.length; i++) {
        const a = locals[i]!;
        const extra = a.encounter || a.neighbor !== undefined || a.activity === "celebrating" ||
          !this.planned.has(a.homeHouseId);
        this.active[i] = extra && !occupied.has(Math.round(a.x) + width * Math.round(a.z)) ? a : this.inactive;
      }
    }
    return this.active;
  }
}

/** Floats packed per distant walker instance (48 bytes). */
export const DISTANT_WALKER_STRIDE = 12;

const DISTANT_WALKER_INITIAL_CAPACITY = 128;

const WALKER_VERTEX_PRELUDE = /* glsl */ `
attribute vec3 joint;
attribute vec4 originYaw;
attribute vec4 shapePhase;
attribute vec4 wardrobe;
varying vec3 vWalkerCloth;
vec3 walkerDye(float value) {
  uint word = uint(value);
  vec3 srgb = vec3((uvec3(word) >> uvec3(16u, 8u, 0u)) & uvec3(255u)) / 255.0;
  return mix(srgb / 12.92, pow((srgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), srgb));
}
`;

const WALKER_POSE_CHUNK = /* glsl */ `
  float walkerPhase = shapePhase.z;
  float walkerStride = shapePhase.w;
  float walkerAngle = joint.y * sin(walkerPhase) * 0.55 * walkerStride;
  float walkerCos = cos(walkerAngle);
  float walkerSin = sin(walkerAngle);
  vec3 transformed = position;
  transformed.y -= joint.x;
  transformed.yz = mat2(walkerCos, walkerSin, -walkerSin, walkerCos) * transformed.yz;
  transformed.y += joint.x;
  if (joint.x > 0.15) transformed.y += 0.008 * abs(cos(walkerPhase)) * walkerStride;
  transformed *= shapePhase.xyx;
  float walkerYawSin = sin(originYaw.w);
  float walkerYawCos = cos(originYaw.w);
  transformed.xz = mat2(walkerYawCos, -walkerYawSin, walkerYawSin, walkerYawCos) * transformed.xz;
  transformed += originYaw.xyz;
  vWalkerCloth = walkerDye(wardrobe[clamp(int(joint.z + 0.5), 0, 3)]);
`;

// One low-poly articulated figure per instance. Each vertex carries its local
// pivot height, limb swing direction and wardrobe swatch in the `joint` attribute.
function buildDistantWalkerGeometry(): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  const positions: number[] = [];
  const tags: number[] = [];
  const faces: number[] = [];

  const part = (
    x: number,
    y: number,
    height: number,
    width: number,
    depth: number,
    taper: number,
    sides: number,
    swatch: number,
    swing = 0,
  ) => {
    const start = positions.length / 3;
    for (let ring = 0; ring < 2; ring++) {
      const k = (ring ? taper : 1) / Math.cos(Math.PI / sides);
      for (let i = 0; i < sides; i++) {
        const theta = ((i + 0.5) * 2 * Math.PI) / sides;
        positions.push(
          x + Math.cos(theta) * width * k,
          y + height * ring,
          Math.sin(theta) * depth * k,
        );
        tags.push(y + height, swing, swatch);
      }
    }
    for (let i = 0; i < sides; i++) {
      const a = start + i;
      const b = start + ((i + 1) % sides);
      faces.push(a, a + sides, b, b, a + sides, b + sides);
    }
    for (let i = 1; i < sides - 1; i++) {
      faces.push(start, start + i, start + i + 1);
      faces.push(start + sides, start + sides + i + 1, start + sides + i);
    }
  };

  for (const side of [-1, 1] as const) {
    part(0.031 * side, 0.006, 0.123, 0.023, 0.032, 1.1, 4, 3, side);
    part(0.073 * side, 0.133, 0.124, 0.02, 0.025, 1.18, 4, 0, -side);
  }
  part(0, 0.095, 0.169, 0.069, 0.057, 0.89, 6, 0);
  part(0, 0.259, 0.083, 0.049, 0.05, 1.05, 6, 1);
  part(0, 0.329, 0.049, 0.072, 0.071, 0.67, 6, 2);

  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("joint", new THREE.Float32BufferAttribute(tags, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return geo;
}

function createDistantWalkerMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ flatShading: true });
  mat.customProgramCacheKey = () => "hafenkrone-distant-walkers-v1";
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.includes("#include <common>")
      ? shader.vertexShader.replace("#include <common>", `#include <common>\n${WALKER_VERTEX_PRELUDE}`)
      : `${WALKER_VERTEX_PRELUDE}\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", WALKER_POSE_CHUNK);
    shader.fragmentShader = shader.fragmentShader.includes("#include <common>")
      ? shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWalkerCloth;")
      : `varying vec3 vWalkerCloth;\n${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      "#include <color_fragment>\ndiffuseColor.rgb *= vWalkerCloth;",
    );
  };
  return mat;
}

// One GPU-animated instanced draw for distant and overflow commuters. Full
// articulated rigs stay active close up and for the followed traveller.
export class DistantWalkers {
  private readonly mat = createDistantWalkerMaterial();
  private mesh?: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>;
  private buffer?: THREE.InstancedInterleavedBuffer;
  private used = 0;
  private uploadedCount = 0;
  private dirty = false;

  constructor(private readonly group: THREE.Group) {}

  get count(): number {
    return this.used;
  }

  private allocate(capacity: number): void {
    const geometry = buildDistantWalkerGeometry();
    const next = new THREE.InstancedInterleavedBuffer(
      new Float32Array(capacity * DISTANT_WALKER_STRIDE),
      DISTANT_WALKER_STRIDE,
    );
    next.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("originYaw", new THREE.InterleavedBufferAttribute(next, 4, 0));
    geometry.setAttribute("shapePhase", new THREE.InterleavedBufferAttribute(next, 4, 4));
    geometry.setAttribute("wardrobe", new THREE.InterleavedBufferAttribute(next, 4, 8));
    geometry.instanceCount = 0;

    if (this.mesh && this.buffer) {
      next.array.set(this.buffer.array);
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }

    const mesh = new THREE.Mesh(geometry, this.mat);
    mesh.name = "street-walkers";
    // The resident loop already culls walkers against the active camera and shadow frusta.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.buffer = next;
    this.mesh = mesh;
    this.uploadedCount = 0;
    this.dirty = true;
    this.group.add(mesh);
  }

  begin(): void {
    this.used = 0;
    this.dirty = false;
  }

  add(person: ResidentAgent, ground: number): void {
    if (!this.buffer || this.used === this.buffer.count) {
      this.allocate(this.buffer ? this.buffer.count * 2 : DISTANT_WALKER_INITIAL_CAPACITY);
    }
    const a = person.appearance;
    const data = this.buffer!.array as Float32Array;
    const base = this.used++ * DISTANT_WALKER_STRIDE;

    const v0 = Math.fround(person.x);
    const v1 = Math.fround(ground);
    const v2 = Math.fround(person.z);
    const v3 = Math.fround(person.yaw);
    const v4 = Math.fround(a.buildScale);
    const v5 = Math.fround(a.heightScale);
    const v6 = Math.fround(person.gaitPhase);
    const v7 = Math.fround(Math.min(1, Math.max(0, person.speed * 0.75)));
    const v8 = a.garmentColor & 0xffffff;
    const v9 = a.skinColor & 0xffffff;
    const v10 = (a.hatStyle === null ? a.hairColor : a.hatColor) & 0xffffff;
    const v11 = a.legColor & 0xffffff;

    if (
      !this.dirty &&
      (data[base] !== v0 ||
        data[base + 1] !== v1 ||
        data[base + 2] !== v2 ||
        data[base + 3] !== v3 ||
        data[base + 4] !== v4 ||
        data[base + 5] !== v5 ||
        data[base + 6] !== v6 ||
        data[base + 7] !== v7 ||
        data[base + 8] !== v8 ||
        data[base + 9] !== v9 ||
        data[base + 10] !== v10 ||
        data[base + 11] !== v11)
    ) {
      this.dirty = true;
    }

    data[base] = v0;
    data[base + 1] = v1;
    data[base + 2] = v2;
    data[base + 3] = v3;
    data[base + 4] = v4;
    data[base + 5] = v5;
    data[base + 6] = v6;
    data[base + 7] = v7;
    data[base + 8] = v8;
    data[base + 9] = v9;
    data[base + 10] = v10;
    data[base + 11] = v11;
  }

  end(): void {
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.visible = this.used > 0;
    mesh.geometry.instanceCount = this.used;
    if (this.used > 0 && this.buffer && (this.dirty || this.used > this.uploadedCount)) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(0, this.used * DISTANT_WALKER_STRIDE);
      this.buffer.needsUpdate = true;
      this.uploadedCount = this.used;
    }
  }

  dispose(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = undefined;
    }
    this.buffer = undefined;
    this.used = 0;
    this.uploadedCount = 0;
    this.dirty = false;
    this.mat.dispose();
  }
}
