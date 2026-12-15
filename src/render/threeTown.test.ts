import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createInitialState, pushNotice } from "../engine/simulation.ts";
import { batchArchitecture, MergedTownLayer, TownBlocks } from "./threeBatch.ts";
import { FestivalStreamers } from "./threeFestival.ts";
import { buildIndustry3D } from "./threeIndustries.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

describe("town rendering", () => {
  it("shares stationary masonry, keeps moving sails and only replaces a changed block", () => {
    const mats = createPaintedMaterialBank();
    const town = new TownBlocks();
    const mills = [1, 5, 23].map((x) => {
      const model = buildIndustry3D("windmill", mats, x)!;
      batchArchitecture(model);
      model.group.position.set(x, 0, 3);
      town.change(model.group, true);
      return model;
    });
    town.flush();
    const [near, far] = town.group.children;
    expect(town.group.children).toHaveLength(2);
    expect(near!.children.length).toBe(far!.children.length);
    const fixed = mills[0]!.group.children.find((m) => m.userData.architecture)!;
    expect(fixed.layers.isEnabled(1)).toBe(true);
    expect(fixed.layers.isEnabled(0)).toBe(false);
    const sails = mills[0]!.group.getObjectByName("windmill-rotor")!;
    expect(sails.layers.isEnabled(0)).toBe(true);
    const before = sails.quaternion.clone();
    mills[0]!.animate(1.2);
    expect(before.equals(sails.quaternion)).toBe(false);

    const distantMesh = far!.children[0]!;
    const release = vi.fn();
    (near!.children[0] as THREE.Mesh).geometry.addEventListener("dispose", release);
    town.change(mills[0]!.group, false);
    town.flush();
    expect(release).toHaveBeenCalledOnce();
    expect(far!.children[0]).toBe(distantMesh);
    const bounds = new THREE.Box3().setFromObject(near!);
    expect(bounds.min.x).toBeGreaterThan(3);
    town.clear();
    expect(town.group.children).toHaveLength(0);
    disposePaintedMaterialBank(mats);
  });

  it("keeps unchanged district buffers and removes old triangles from both passes", () => {
    const town = new TownBlocks();
    const layer = new MergedTownLayer();
    const material = new THREE.MeshStandardMaterial();
    const geometry = new THREE.BoxGeometry();
    const roots = [1, 13, 25, 37, 49].map(x => {
      const root = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.architecture = true;
      mesh.castShadow = true;
      root.add(mesh);
      root.position.x = x;
      town.change(root, true);
      return root;
    });
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().makeScale(0.01, 0.01, 0.01));
    const sync = (count: number) => {
      town.flush();
      layer.syncFrom(town);
      layer.cull(view, view);
      const meshes = layer.group.children as THREE.Mesh[];
      const indices = () => meshes.reduce((n, m) => n + m.geometry.drawRange.count, 0);
      expect(indices()).toBe(36 * count);
      for (const mesh of meshes) (mesh.onBeforeShadow as () => void)();
      expect(indices()).toBe(36 * count);
      for (const mesh of meshes) (mesh.onAfterShadow as () => void)();
    };
    sync(5);
    const original = layer.group.children[0];
    town.change(roots[0]!, false);
    sync(4);
    town.change(roots[0]!, true);
    sync(5);
    expect(layer.group.children[0]).toBe(original);
    town.change(roots[1]!, false);
    sync(4);
    expect(layer.group.children[0]).not.toBe(original);
    layer.clear();
    town.clear();
    material.dispose();
    geometry.dispose();
  });

  it("celebrates a fresh festival even beside another notice, without replaying on reload", () => {
    const state = createInitialState(1492);
    const party = new FestivalStreamers();
    party.update(state, 0, true);
    pushNotice(state, "success", "festival", { gold: 50 }, { x: 15, y: 20 });
    pushNotice(state, "info", "trader_arrived");
    party.update(state, 1, false);
    expect(party.mesh.visible).toBe(true);
    expect(party.mesh.position.toArray()).toEqual([15, 0, 20]);
    party.update(state, 2, false);
    expect(party.mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    party.update(state, 8, false);
    expect(party.mesh.visible).toBe(false);
    party.update(state, 9, true);
    party.update(state, 10, false);
    expect(party.mesh.visible).toBe(false);
  });
});
