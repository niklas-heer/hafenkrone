import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createInitialState, pushNotice } from "../engine/simulation.ts";
import { batchArchitecture, MergedTownLayer, TownBlocks } from "./threeBatch.ts";
import { FestivalStreamers } from "./threeFestival.ts";
import { buildIndustry3D } from "./threeIndustries.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

describe("town rendering", () => {
  it("repartitions the same houses on switching to the WebGL fallback", () => {
    const town = new TownBlocks();
    const homes = [1, 5, 6, 11].map(x => {
      const home = new THREE.Group();
      home.position.x = x;
      return home;
    });
    const addHomes = () => {
      for (const home of homes) town.change(home, true);
      town.flush();
      return [...town.entries()].map(block => [...block.members].map(m => m.position.x));
    };
    expect(addHomes()).toEqual([[1, 5, 6, 11]]);
    town.clear(6);
    expect(addHomes()).toEqual([[1, 5], [6, 11]]);
    for (const home of homes.slice(2)) town.change(home, false);
    town.flush();
    expect(town.group.children).toHaveLength(1);
    town.clear();
    expect(addHomes()).toEqual([[1, 5, 6, 11]]);
  });

  it("keeps the large parts of every house in both passes through zoom and edits", () => {
    const town = new TownBlocks();
    const layer = new MergedTownLayer();
    const box = new THREE.BoxGeometry();
    const paint = new THREE.MeshStandardMaterial();
    const trim = new THREE.MeshStandardMaterial();
    const houses = [0, 3].map(x => {
      const group = new THREE.Group();
      // Same material for the wall and some fittings. The second material is all detail.
      for (let i = 0; i < 10; i++) {
        const mesh = new THREE.Mesh(box, i < 8 ? paint : trim);
        mesh.castShadow = true;
        if (i !== 4) mesh.scale.setScalar(0.1);
        group.add(mesh);
      }
      batchArchitecture({ group, animate() {} }, { splitDetail: true });
      group.position.x = x;
      town.change(group, true);
      return group;
    });
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().makeScale(0.1, 0.1, 0.1));
    const draw = (overview: boolean, count: number) => {
      if (town.flush()) layer.syncFrom(town);
      layer.cull(view, view, false, overview);
      const meshes = layer.group.children as THREE.Mesh[];
      const indices = () => meshes.reduce((n, m) => n + m.geometry.drawRange.count, 0);
      expect(indices()).toBe(count * 36);
      for (const mesh of meshes) (mesh.onBeforeShadow as () => void)();
      expect(indices()).toBe(count * 36);
      for (const mesh of meshes) (mesh.onAfterShadow as () => void)();
    };
    draw(false, 20);
    const wall = layer.group.children[0] as THREE.Mesh;
    const buffer = wall.geometry.index!;
    draw(true, 2);
    expect(layer.group.children[1]!.visible).toBe(false);
    const x = Array.from(buffer.array.slice(0, 72), i => wall.geometry.getAttribute("position").getX(i));
    expect(new Set(x)).toEqual(new Set([-0.5, 0.5, 2.5, 3.5]));
    draw(false, 20);
    expect((layer.group.children[0] as THREE.Mesh).geometry.index).toBe(buffer);
    draw(true, 2);
    town.change(houses[0]!, false);
    draw(true, 1);
    draw(false, 10);
    layer.clear();
    town.clear();
    box.dispose();
    paint.dispose();
    trim.dispose();
  });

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
