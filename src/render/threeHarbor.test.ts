import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture } from "./threeBatch.ts";
import { harborModel, mirrorBlenderModel, type BlenderModelName } from "./threeHarbor.ts";
import { buildBuilding3D, buildTraderShip3D } from "./threeModels.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

describe("Blender harbor art", () => {
  it("reefs the merchant's sails in port and restores the same cloth on departure", () => {
    const mats = createPaintedMaterialBank();
    const ship = buildTraderShip3D(mats);
    batchArchitecture(ship);
    const sails = ["trader-main", "trader-jib"].map(name => {
      const mesh = ship.group.getObjectByName(name) as THREE.Mesh;
      return mesh.geometry.getAttribute("position");
    });
    const opened = sails.map(attr => attr.array.slice());
    ship.trimSails(true, .3, false);
    const midway = sails.map(attr => attr.array.slice());
    ship.trimSails(true, 0, false);
    expect(sails.map(attr => attr.array)).toEqual(midway);
    ship.trimSails(true, 0, true);
    ship.group.position.set(57.5, 0, 121.6);
    const berth = ship.group.getObjectByName("trader-mooring")!;
    expect(berth.visible).toBe(false);
    for (const t of [0, 1, 2.45]) {
      ship.animate(t);
      ship.moor(true, 59, 118, .38);
      expect(berth.visible).toBe(true);
      const foot = berth.children[0]!.localToWorld(new THREE.Vector3(0, 0, -1));
      expect(foot.distanceTo(new THREE.Vector3(58.14, .35, 120.26))).toBeLessThan(.0001);
    }
    ship.moor(false, 59, 118, .38);
    expect(berth.visible).toBe(false);
    for (const [i, attr] of sails.entries()) {
      expect(attr.array).not.toEqual(midway[i]);
      expect(midway[i]).not.toEqual(opened[i]);
      expect(attr.array.every(Number.isFinite)).toBe(true);
    }
    ship.trimSails(false, 2, false);
    expect(sails.map(attr => attr.array)).toEqual(opened);
    disposePaintedMaterialBank(mats);
  });

  it("has a single deck surface under the coping, even at the corners", () => {
    const mats = createPaintedMaterialBank();
    const { group } = buildBuilding3D("kontor", 1, mats, 1);
    group.updateMatrixWorld(true);
    // Sample off the triangulation diagonal. A second coplanar hit here
    // can alternate with the deck when the perspective camera moves.
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, .02);
    for (const sign of [-1, 1]) {
      for (const span of [-1.416, -1.353, .36, 1.352, 1.418]) {
        for (const [x, z] of [[sign * 1.358, span], [span, sign * 1.358]] as const) {
          ray.ray.origin.set(x, .46, z);
          const hits = ray.intersectObject(group).filter(hit => Math.abs(hit.point.y - .45) < .0001);
          expect(hits, `Deck at ${x}, ${z}`).toHaveLength(1);
        }
      }
    }
    disposePaintedMaterialBank(mats);
  });

  it.each(["kontor", "cog"] as const)("loads %s with one mesh per shared paint and no external files", (name) => {
    const mats = createPaintedMaterialBank();
    const model = harborModel(name, mats);
    const paints = new Set<THREE.Material>();
    let triangles = 0;
    for (const child of model.children) {
      expect(child).toBeInstanceOf(THREE.Mesh);
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      expect(Object.values(mats)).toContain(mesh.material);
      paints.add(mesh.material);
      const geo = mesh.geometry;
      const pos = geo.getAttribute("position");
      const normal = geo.getAttribute("normal");
      expect(geo.getAttribute("uv").count).toBe(pos.count);
      expect(Array.from(geo.getAttribute("uv").array).every(Number.isFinite)).toBe(true);
      let shortest = 1;
      for (let i = 0; i < pos.count; i += 3) {
        shortest = Math.min(shortest, Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)));
      }
      expect(shortest).toBeGreaterThan(0.99);
      triangles += pos.count / 3;
    }
    expect(paints.size).toBe(model.children.length);
    expect(paints.size).toBeLessThanOrEqual(16);
    expect(triangles).toBeLessThan(3500);
    const bounds = new THREE.Box3().setFromObject(model);
    if (name === "kontor") {
      expect(bounds.min.y).toBeCloseTo(0.44, 1);
      expect(bounds.max.y).toBeGreaterThan(3);
      expect(Math.max(-bounds.min.z, -bounds.min.x, bounds.max.z, bounds.max.x)).toBeLessThan(1.46);
    } else {
      expect(bounds.min.y).toBeLessThan(0);
      expect(bounds.max.y).toBeGreaterThan(1);
      expect(bounds.max.x - bounds.min.x).toBeGreaterThan(3);
      expect(bounds.max.z - bounds.min.z).toBeLessThan(1.6);
    }
    disposePaintedMaterialBank(mats);
  });

  it("shows island time on the batched facade even while the world clock is paused", () => {
    const mats = createPaintedMaterialBank();
    const kontor = buildBuilding3D("kontor", 1, mats, 1);
    batchArchitecture(kontor);
    const minute = kontor.group.getObjectByName("clock-minute")!;
    const hour = kontor.group.getObjectByName("clock-hour")!;
    for (const animationTime of [0, 15, 60]) {
      kontor.animate(animationTime, 21.25);
      expect(minute.rotation.z).toBeCloseTo(-Math.PI / 2);
      expect(hour.rotation.z).toBeCloseTo(-9.25 * Math.PI / 6);
    }
    kontor.animate(61, 0);
    expect(minute.rotation.z).toBeCloseTo(0);
    expect(hour.rotation.z).toBeCloseTo(0);
    disposePaintedMaterialBank(mats);
  });

  it("loads all Blender town buildings and houses with raytraced vertex AO and clean mirroring", () => {
    const mats = createPaintedMaterialBank();
    const assets: BlenderModelName[] = [
      "windmill",
      "chapel",
      "market",
      "tavern",
      "guildhall",
      "house_t1_0",
      "house_t1_1",
      "house_t1_2",
      "house_t1_3",
      "house_t2_0",
      "house_t2_1",
      "house_t2_2",
      "house_t2_3",
      "house_t3_0",
      "house_t3_1",
      "house_t3_2",
      "house_t3_3",
    ];
    for (const name of assets) {
      const model = harborModel(name, mats);
      expect(model.children.length).toBeGreaterThan(2);
      let aoMeshes = 0;
      for (const child of model.children) {
        const mesh = child as THREE.Mesh;
        const pos = mesh.geometry.getAttribute("position");
        const uv = mesh.geometry.getAttribute("uv");
        expect(uv.count).toBe(pos.count);
        if (mesh.material !== mats.windowGlow) {
          const col = mesh.geometry.getAttribute("color");
          expect(col, `${name} AO color`).toBeDefined();
          expect(col.count).toBe(pos.count);
          aoMeshes++;
        }
      }
      expect(aoMeshes).toBeGreaterThan(1);
      mirrorBlenderModel(model);
      model.updateMatrixWorld(true);
      for (const child of model.children) {
        expect(child.matrixWorld.determinant()).toBeGreaterThan(0);
      }
    }
    disposePaintedMaterialBank(mats);
  });
});
