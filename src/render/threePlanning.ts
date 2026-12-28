import * as THREE from "#island-scene";
import { isGarden } from "../engine/gardens.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { RoadPlan } from "../engine/roads.ts";
import type { Site, SiteGrade } from "../engine/sites.ts";
import type { BuildingType, GridPos } from "../engine/types.ts";

type Height = (x: number, y: number, lift: number) => number;
const shades = { prime: 0x0affaf, fair: 0xffce56, poor: 0xff7048, blocked: 0x512d49 };

/** One draw for a cart's route. A dark rim under each brass dash keeps it
 * legible over roofs and pale roads even on high-density tablet screens. */
export function deliveryTrail(path: readonly GridPos[], height: Height) {
  const vertices: number[] = [];
  const colors: number[] = [];
  const rim = new THREE.Color(0x073938), gold = new THREE.Color(0xffdf79);
  for (let i=1;i<path.length;i++) {
    const a=path[i-1]!, b=path[i]!;
    const dx=b.x-a.x, dz=b.y-a.y, len=Math.hypot(dx,dz);
    if (!len) continue;
    const start=height(a.x,a.y,.11), rise=height(b.x,b.y,.11)-start;
    const point=(t:number,w:number,color:THREE.Color) => {
      vertices.push(a.x+t*dx-w*dz/len, start+t*rise, a.y+t*dz+w*dx/len);
      colors.push(color.r,color.g,color.b);
    };
    for (const t of [.25,.75]) {
      const dash=(half:number,w:number,c:THREE.Color)=>{
        point(t-half,w,c); point(t-half,-w,c); point(t+half,w,c);
        point(t+half,w,c); point(t-half,-w,c); point(t+half,-w,c);
      };
      dash(.215,.096,rim);
      dash(.17,.055,gold);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  return geo;
}

const pinSize = 64;
let pinPixels: Uint8Array<ArrayBuffer> | undefined;

// Every preview shares these pixels. The Rust renderer keys its texture atlas
// on them, so a new preview must not bring a fresh copy.
function paintPin(): Uint8Array<ArrayBuffer> {
  if (pinPixels) return pinPixels;
  const size = pinSize;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - 31.5, dy = y - 31.5;
      const r = Math.hypot(dx, dy);
      const petal = 19 + 4 * Math.cos(5 * Math.atan2(dx, dy));
      const rgb = r < 6 ? 0xffc553 : r < petal ? 0xfffae4 : r < 28 ? 0x12604e : 0xffdd85;
      pixels.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, r < 31 ? 255 : 0], (y * size + x) * 4);
    }
  }
  return pinPixels = pixels;
}

/** A cream-edged flower above each roof that gains a new amenity. */
export function gardenPins(centres: GridPos[]): THREE.Points {
  const map = new THREE.DataTexture(paintPin(), pinSize, pinSize);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const geometry = new THREE.BufferGeometry().setFromPoints(centres.map(c => new THREE.Vector3(c.x, 2.45, c.y)));
  const markers = new THREE.Points(geometry, new THREE.PointsMaterial({
    map, size: 23, sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  markers.name = "garden-beneficiaries";
  markers.renderOrder = 7;
  return markers;
}

/** Keep the sign legible over roofs, even at a low camera angle or high zoom. */
export class FacingMarker extends THREE.Group {
  private sign = new THREE.Group();
  private origin = new THREE.Vector3();
  private tip = new THREE.Vector3();
  private roof = new THREE.Vector3();
  private roofs?: Float32Array;

  constructor(x: number, z: number, size: number, yaw: number, private pins?: THREE.Points) {
    super();
    this.name = "building-facing";
    this.position.set(x, 0.6, z);
    this.rotation.y = yaw;
    this.sign.position.z = size / 2 + 0.36;
    this.sign.renderOrder = 20;
    this.add(this.sign);
    const layer = (geometry: THREE.BufferGeometry, color: number, order: number) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
        color, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
      }));
      mesh.renderOrder = order;
      this.sign.add(mesh);
    };
    layer(new THREE.CircleGeometry(1, 32), 0xffda82, 1);
    layer(new THREE.CircleGeometry(0.88, 32), 0x073938, 2);
    const arrow = new THREE.Shape();
    arrow.moveTo(0, 0.71);
    arrow.lineTo(-0.57, -0.5);
    arrow.lineTo(0, -0.22);
    arrow.lineTo(0.57, -0.5);
    arrow.closePath();
    layer(new THREE.ShapeGeometry(arrow), 0xffe399, 3);
  }

  align(camera: THREE.PerspectiveCamera, height: number): void {
    this.origin.copy(this.position).project(camera);
    this.tip.copy(this.sign.position).applyQuaternion(this.quaternion).add(this.position);
    const depth = -this.tip.applyMatrix4(camera.matrixWorldInverse).z;
    this.tip.applyMatrix4(camera.projectionMatrix).sub(this.origin);
    const angle = Math.atan2(-this.tip.x * camera.aspect, this.tip.y);
    this.sign.quaternion.copy(this.quaternion).invert().multiply(camera.quaternion);
    this.sign.rotateZ(angle);
    // Convert the desired 17 CSS pixel radius to world units at the sign's depth.
    this.sign.scale.setScalar(34 * depth / (height * camera.projectionMatrix.elements[5]));
    if (this.pins) this.clearRoofPins(this.pins, camera, height);
  }

  // At street level a nearby roof can project directly behind the compass.
  // Nudge only those flowers, starting from the original point on each frame.
  private clearRoofPins(pins: THREE.Points, camera: THREE.PerspectiveCamera, height: number) {
    const attr = pins.geometry.getAttribute("position");
    const roofs = this.roofs ??= new Float32Array(attr.array);
    const sign = this.tip.add(this.origin);
    const width = height * camera.aspect;
    let changed = false;
    for (let i = 0; i < attr.count; i++) {
      const roof = this.roof.fromArray(roofs, i * 3).project(camera);
      const dx = (roof.x - sign.x) * width / 2;
      const dy = (roof.y - sign.y) * height / 2;
      const distance = Math.hypot(dx, dy);
      if (distance < 32) {
        const angle = Math.atan2(dy, dx);
        roof.x = sign.x + 64 * Math.cos(angle) / width;
        roof.y = sign.y + 64 * Math.sin(angle) / height;
        roof.unproject(camera);
      } else roof.fromArray(roofs, i * 3);
      if (attr.getX(i) === Math.fround(roof.x) && attr.getY(i) === Math.fround(roof.y) &&
          attr.getZ(i) === Math.fround(roof.z)) continue;
      attr.setXYZ(i, roof.x, roof.y, roof.z);
      changed = true;
    }
    if (changed) attr.needsUpdate = true;
  }
}

/**
 * Two signs for the ends of a planned road: a dot where it starts, a flag where it goes. They keep
 * their size on screen at every zoom, so a finger can always grab them. A picked end turns brass.
 */
export class RoadHandles extends THREE.Group {
  constructor(start: THREE.Vector3, end: THREE.Vector3, picked: "from" | "to" | null) {
    super();
    this.name = "road-handles";
    const flag = new THREE.Shape();
    flag.moveTo(-0.32, -0.56);
    flag.lineTo(-0.32, 0.58);
    flag.lineTo(0.54, 0.24);
    flag.lineTo(-0.16, -0.08);
    flag.lineTo(-0.16, -0.56);
    flag.closePath();
    for (const [index, end3] of [start, end].entries()) {
      const active = picked === (index ? "to" : "from");
      const sign = new THREE.Group();
      sign.name = index ? "road-end" : "road-start";
      sign.position.copy(end3);
      const layer = (geometry: THREE.BufferGeometry, color: number, order: number) => {
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
          color, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
        }));
        mesh.renderOrder = 20 + index * 4 + order;
        sign.add(mesh);
      };
      layer(new THREE.CircleGeometry(1, 32), active ? 0x073938 : 0xffffff, 1);
      layer(new THREE.CircleGeometry(0.86, 32), active ? 0xffda82 : 0x073938, 2);
      layer(index ? new THREE.ShapeGeometry(flag) : new THREE.CircleGeometry(0.38, 24), active ? 0x073938 : 0xffe399, 3);
      this.add(sign);
    }
  }

  align(camera: THREE.PerspectiveCamera, height: number): void {
    for (const sign of this.children) {
      const depth = -sign.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
      sign.quaternion.copy(camera.quaternion);
      // 20 CSS pixels at the sign's depth, see FacingMarker.
      sign.scale.setScalar(40 * depth / (height * camera.projectionMatrix.elements[5]!));
    }
  }
}

export function siteMarkers(type: BuildingType, sites: Iterable<Site>, height: Height): THREE.Group {
  const group = new THREE.Group();
  const shift = Math.floor((BUILDING_DEFS[type].footprint - 1) / 2);
  const byGrade: Record<SiteGrade, GridPos[]> = { prime: [], fair: [], poor: [], blocked: [] };
  const garden = isGarden(type);
  for (const s of sites) {
    if (garden && (s.grade === "poor" || s.grade === "blocked")) continue;
    byGrade[s.grade].push({ x: s.x + shift, y: s.y + shift });
  }
  const dummy = new THREE.Object3D();
  for (const grade of Object.keys(shades) as SiteGrade[]) {
    const points = byGrade[grade];
    if (!points.length) continue;
    const good = grade === "prime",
      blocked = grade === "blocked";
    const geom = blocked
      ? new THREE.PlaneGeometry(0.39, 0.077)
      : grade === "poor"
        ? new THREE.CircleGeometry(0.245, 3)
        : grade === "fair"
          ? new THREE.CircleGeometry(0.275, 4)
          : new THREE.RingGeometry(0.15, 0.267, 16);
    geom.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: shades[grade],
      transparent: true,
      opacity: blocked ? 0.48 : good ? 0.87 : 0.72,
      depthWrite: false,
    });
    const mesh = new THREE.InstancedMesh(geom, mat, points.length * (blocked ? 2 : 1));
    mesh.name =
      type === "fishery" && !blocked && !group.getObjectByName("fishery-anchor-hints")
        ? "fishery-anchor-hints"
        : "site-" + grade;
    mesh.renderOrder = 3;
    let index = 0;
    for (const p of points) {
      dummy.position.set(p.x, height(p.x, p.y, 0.073), p.y);
      dummy.rotation.y = blocked ? Math.PI / 4 : 0;
      dummy.updateMatrix();
      mesh.setMatrixAt(index++, dummy.matrix);
      if (blocked) {
        dummy.rotation.y = -Math.PI / 4;
        dummy.updateMatrix();
        mesh.setMatrixAt(index++, dummy.matrix);
      }
    }
    group.add(mesh);
  }
  return group;
}

/** Draws the route. A route with two free ends returns the handles that move them. */
export function previewRoad(
  group: THREE.Group, plan: RoadPlan, affordable: boolean, height: Height, picked: "from" | "to" | null = null,
): RoadHandles | undefined {
  const points = plan.path.length ? plan.path : [plan.from, ...(plan.to ? [plan.to] : [])];
  const color = !plan.path.length || !affordable ? 0xff5d3e : plan.kind === "stone" ? 0xb5acff : 0x54f6ad;
  const fresh = new Set(plan.fresh.map((p) => p.x + "," + p.y));
  const pad = new THREE.BoxGeometry(0.89, 0.04, 0.89);
  const ribbon = new THREE.InstancedMesh(
    pad,
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.84, depthWrite: false, depthTest: false }),
    points.length,
  );
  ribbon.name = "planned-road";
  ribbon.renderOrder = 5;
  const movable = plan.to && !plan.connection;
  for (const [i, p] of points.entries()) {
    const y = height(p.x, p.y, 0.127);
    const existing = plan.path.length && !fresh.has(p.x + "," + p.y);
    const tint = affordable && existing ? 0x80eaff : color;
    ribbon.setColorAt(i, new THREE.Color(tint));
    ribbon.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, y, p.y));
    if (!movable && (i === 0 || i === points.length - 1)) {
      const marker = new THREE.Mesh(
        new THREE.RingGeometry(0.43, 0.56, 32),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? 0xffdc75 : 0xffffff,
          depthTest: false,
          transparent: true,
          depthWrite: false,
        }),
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.set(p.x, y + 0.07, p.y);
      marker.renderOrder = 6;
      group.add(marker);
    }
  }
  group.add(ribbon);
  if (!movable) return;
  const [start, end] = [points[0]!, points.at(-1)!].map((p) => new THREE.Vector3(p.x, height(p.x, p.y, 0.127), p.y));
  const handles = new RoadHandles(start!, end!, picked);
  group.add(handles);
  return handles;
}
