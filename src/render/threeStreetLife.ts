import * as THREE from "three";
import { buildingById } from "../engine/pathfinding.ts";
import type { GameState } from "../engine/types.ts";
import type { StreetFrame } from "../mobility/types.ts";
import { uploadActive } from "./instanceUpdates.ts";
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

// The first slots belong to the neighbors and their conversations. The
// inspector follows a commuter by schedule id even as other people go indoors.
export class StreetLife {
  /** Draw the followed walker first without reordering anyone's schedule. */
  focusIndex = -1;
  private people: ResidentAgent[] = [];
  private active: ResidentAgent[] = [];
  private wardrobe: ResidentAppearance[] = [];
  private planned = new Set<number>();
  private occupied = new Set<number>();
  private inactive = ResidentSimulation.createBlankAgent(-1);
  private routines?: Uint32Array;

  update(state: GameState, frame: StreetFrame, time: number, hour: number, locals: ResidentAgent[]) {
    const { walkers, fraction, routines, slot = 0 } = frame;
    if (routines !== this.routines) {
      this.routines = routines;
      this.wardrobe.length = 0;
      this.planned.clear();
      if (routines) for (let i=0; i<routines.length; i+=10) this.planned.add(routines[i]!);
    }
    const width = state.mapWidth;
    const occupied = this.occupied;
    occupied.clear();
    if (frame.carts) for (const c of frame.carts) {
      occupied.add(Math.round(c.x) + width*Math.round(c.z));
      occupied.add(Math.round(c.nx) + width*Math.round(c.nz));
    }
    this.active.length = MAX_RESIDENTS;
    this.focusIndex = -1;
    for (let i=0; i<walkers.length; i+=5) {
      const id = walkers[i]!, row = id*10;
      const x = walkers[i+1]!, z = walkers[i+2]!;
      const dx = walkers[i+3]!-x, dz = walkers[i+4]!-z;
      const home = routines?.[row] ?? -1;
      const a = this.people[i/5] ??= ResidentSimulation.createBlankAgent(0);
      a.slot = MAX_RESIDENTS + id;
      a.active = true;
      a.activity = "walking";
      a.homeHouseId = home;
      a.homeTier = home < 0 ? 1 : buildingById(state,home)?.tier ?? 1;
      a.seed = state.seed ^ Math.imul(home, 65537) ^ (routines?.[row+3] ?? id);
      a.appearance = this.wardrobe[id] ??= generateResidentAppearance(a.seed,a.homeTier);
      const market = routines?.[row+2];
      const leavingWork = routines && slot >= routines[row+6]!;
      const returning = routines && (slot >= routines[row+8]! || (leavingWork && market===home));
      const shopping = leavingWork && !returning;
      a.destCategory = returning ? "home" : shopping ? "market" : "job";
      a.destBuildingId = routines?.[row+(returning ? 0 : shopping ? 2 : 1)] ?? null;
      if (hour >= 19 || hour < 6) a.prop = "lantern";
      else if (returning) a.prop = market!==home && frame.purchased?.(id) ? "basket" : "none";
      else a.prop = shopping ? "satchel" : a.seed%3 === 0 ? "sack" : "none";
      a.x = x + dx*fraction;
      a.z = z + dz*fraction;
      if (id === frame.focus?.walkerId) this.focusIndex = this.active.length;
      a.yaw = Math.atan2(dx,dz);
      a.speed = 2;
      a.idleTime = time;
      a.gaitPhase = time*21 + (a.seed & 255);
      a.headYaw = Math.sin(time*1.6 + a.slot)*0.15;
      occupied.add(Math.round(a.x) + width*Math.round(a.z));
      this.active.push(a);
    }
    // Preserve festivals, brief conversations and the named visitors in the
    // old tour. Only use ordinary ambient errands for homes without a plan.
    for (let i=0; i<locals.length; i++) {
      const a = locals[i]!;
      const extra = a.encounter || a.neighbor !== undefined || a.activity === "celebrating" ||
        !this.planned.has(a.homeHouseId);
      this.active[i] = extra && !occupied.has(Math.round(a.x)+width*Math.round(a.z)) ? a : this.inactive;
    }
    return this.active;
  }
}

// A tunic, face and hat share a single draw at street-map scale. This pool
// grows with the busiest visible crowd, independently of the detailed rigs.
export class DistantWalkers {
  private readonly geo = new THREE.CylinderGeometry(.76,1,1,5);
  private readonly mat = new THREE.MeshLambertMaterial({flatShading:true});
  private readonly matrix = new THREE.Matrix4();
  private readonly tint = new THREE.Color();
  private mesh?: THREE.InstancedMesh;

  constructor(private readonly group: THREE.Group) {}

  begin() {
    if (this.mesh) this.mesh.count = 0;
  }

  add(person: ResidentAgent, ground: number) {
    const previous = this.mesh;
    if (!previous || previous.count+3 > previous.instanceMatrix.count) {
      const mesh = new THREE.InstancedMesh(this.geo, this.mat, previous ? previous.instanceMatrix.count*2 : 384);
      mesh.name = "street-walkers";
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = previous?.count ?? 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, this.tint);
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      if (previous) {
        mesh.instanceMatrix.array.set(previous.instanceMatrix.array);
        mesh.instanceColor!.array.set(previous.instanceColor!.array);
        this.group.remove(previous);
        previous.dispose();
      }
      this.mesh = mesh;
      this.group.add(mesh);
    }
    const { x,z,appearance:a } = person;
    const h = a.heightScale, w = a.buildScale;
    const bob = Math.sin(person.gaitPhase*2)*.007;
    this.part(x,ground+.125*h,z,.102*w,.24*h,.084*w,a.garmentColor);
    this.part(x,ground+.284*h+bob,z,.064*w,.09*h,.063*w,a.skinColor);
    this.part(x,ground+.349*h+bob,z,(a.hatStyle===0 ? .12 : .079)*w,.068*h,.077*w,
      a.hatStyle===null ? a.hairColor : a.hatColor);
  }

  private part(x:number, y:number, z:number, w:number, h:number, d:number, color:number) {
    const mesh = this.mesh!;
    const i = mesh.count++;
    mesh.setMatrixAt(i,this.matrix.makeScale(w,h,d).setPosition(x,y,z));
    mesh.setColorAt(i,this.tint.setHex(color));
  }

  end() {
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.visible = mesh.count > 0;
    uploadActive(mesh.instanceMatrix,mesh.count);
    uploadActive(mesh.instanceColor!,mesh.count);
  }

  dispose() {
    this.mesh?.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}
