import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { boat, meshing, settle, Yard, type V2 } from "./threeLandmarkKit.ts";
import { createPaintedMaterialBank } from "./threeTextures.ts";

const mats = createPaintedMaterialBank();

function corners(group: THREE.Object3D, only?: (mesh: THREE.Mesh) => boolean): THREE.Vector3[] {
  const all: THREE.Vector3[] = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (only && !only(mesh))) return;
    const p = mesh.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) all.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
  });
  return all;
}

describe("landmark kit", () => {
  it("keeps the floor of every boat above the water", () => {
    for (const [length, beam, depth] of [[0.6, 0.24, 0.12], [1.4, 0.5, 0.2], [2.2, 0.8, 0.35]] as const) {
      const y = new Yard(mats);
      const { deck } = boat(y, { length, beam, depth, paint: [0.5, 0.5, 0.5], band: [1, 1, 1] });
      expect(deck).toBeGreaterThanOrEqual(0.04);
    }
  });

  it("cuts deck boards along a slanted edge", () => {
    const outline: V2[] = [[-1, -0.6], [0.5, -0.6], [1, -0.1], [1, 0.6], [-1, 0.6]];
    const y = new Yard(mats);
    y.planks(outline, 0, { rim: 0 });
    const group = new THREE.Group();
    y.build(group, "deck");
    const points = corners(group);
    // The edge from (0.5, -0.6) to (1, -0.1) is x - z = 1.1.
    expect(Math.max(...points.map((p) => p.x - p.z))).toBeLessThan(1.13);
    // The boards reach the edge along its whole length.
    for (const x of [0.6, 0.75, 0.9]) expect(points.some((p) => Math.abs(p.x - x) < 0.08 && p.x - p.z > 1.05)).toBe(true);
  });

  it("lets the teeth of two wheels meet in each other's gaps", () => {
    for (const [teeth, next] of [[12, 12], [18, 11], [9, 24]] as const) for (const toward of [0, 0.7, 2.4]) for (const turn of [0, 0.31, 1.9]) {
      const other = meshing(turn, teeth, toward, next);
      // The place within a tooth where both wheels touch, from 0 to 1.
      const here = ((toward - turn) * teeth) / (Math.PI * 2), there = ((toward + Math.PI - other) * next) / (Math.PI * 2);
      const gap = here + there - 0.5;
      expect(Math.abs(gap - Math.round(gap))).toBeLessThan(1e-6);
    }
  });

  it("darkens the foot of a wall and leaves people and glass alone", () => {
    const paint = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 3).fill(1), 3));
    const floor = new THREE.Mesh(paint(new THREE.BoxGeometry(2, 0.1, 2, 12, 1, 12)), mats.pennantCream);
    floor.position.y = 0.5;
    const wall = new THREE.Mesh(paint(new THREE.BoxGeometry(2, 1, 0.1, 12, 8, 1)), mats.pennantCream);
    wall.position.y = 1.05;
    const pane = new THREE.Mesh(paint(new THREE.BoxGeometry(0.3, 0.3, 0.02)), mats.windowGlow);
    pane.position.set(0, 0.8, 0.06);
    const person = new THREE.Group();
    person.userData.isVillager = true;
    const body = new THREE.Mesh(paint(new THREE.BoxGeometry(0.1, 0.3, 0.1)), mats.pennantCream);
    body.position.set(0.3, 0.7, 0.1);
    person.add(body);
    const group = new THREE.Group();
    group.add(floor, wall, pane, person);
    settle(group);
    const lights = (m: THREE.Mesh): number[] => Array.from(m.geometry.getAttribute("color").array);
    expect(lights(pane).every((v) => v === 1)).toBe(true);
    expect(lights(body).every((v) => v === 1)).toBe(true);
    const front = (near: boolean): number[] => {
      const p = wall.geometry.getAttribute("position"), n = wall.geometry.getAttribute("normal"), c = wall.geometry.getAttribute("color");
      return Array.from({ length: p.count }, (_, i) => i).filter((i) => n.getZ(i) > 0.9 && Math.abs(p.getX(i)) < 0.6 && (near ? p.getY(i) < -0.45 : p.getY(i) > 0.3)).map((i) => c.getY(i));
    };
    expect(Math.max(...front(true))).toBeLessThan(Math.min(...front(false)));
  });
});
