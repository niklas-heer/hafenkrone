import * as THREE from "three";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { RoadPlan } from "../engine/roads.ts";
import type { Site, SiteGrade } from "../engine/sites.ts";
import type { BuildingType, GridPos } from "../engine/types.ts";

type Height = (x: number, y: number, lift: number) => number;
const shades = { prime: 0x0affaf, fair: 0xffce56, poor: 0xff7048, blocked: 0x512d49 };

/** Keep the sign legible over roofs, even at a low camera angle or high zoom. */
export class FacingMarker extends THREE.Group {
  private sign = new THREE.Group();
  private origin = new THREE.Vector3();
  private tip = new THREE.Vector3();

  constructor(x: number, z: number, size: number, yaw: number) {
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
  }
}

export function siteMarkers(type: BuildingType, sites: Iterable<Site>, height: Height): THREE.Group {
  const group = new THREE.Group();
  const shift = Math.floor((BUILDING_DEFS[type].footprint - 1) / 2);
  const byGrade: Record<SiteGrade, GridPos[]> = { prime: [], fair: [], poor: [], blocked: [] };
  for (const s of sites) byGrade[s.grade].push({ x: s.x + shift, y: s.y + shift });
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

export function previewRoad(group: THREE.Group, plan: RoadPlan, affordable: boolean, height: Height): void {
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
  for (const [i, p] of points.entries()) {
    const y = height(p.x, p.y, 0.127);
    const existing = plan.path.length && !fresh.has(p.x + "," + p.y);
    const tint = affordable && existing ? 0x80eaff : color;
    ribbon.setColorAt(i, new THREE.Color(tint));
    ribbon.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, y, p.y));
    if (i === 0 || i === points.length - 1) {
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
}
