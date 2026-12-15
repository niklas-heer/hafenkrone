import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { VOYAGE_SEEDS } from "../engine/mapgen.ts";
import { buildingCenter, getTile, isWaterTile } from "../engine/pathfinding.ts";
import { createInitialState } from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { kontorBeaconOffset } from "./coastLayout.ts";
import { LivingBay } from "./threeBay.ts";
import { buildTraderShip3D } from "./threeModels.ts";
import { disposeObject3D } from "./threeRenderer.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

function minLandDistance(state: GameState, wx: number, wz: number): number {
  let bestSq = 100;
  const mw = state.mapWidth;
  const mh = state.mapHeight;
  const x0 = Math.max(0, Math.floor(wx - 6));
  const x1 = Math.min(mw - 1, Math.ceil(wx + 6));
  const y0 = Math.max(0, Math.floor(wz - 6));
  const y1 = Math.min(mh - 1, Math.ceil(wz + 6));
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const tile = getTile(state, tx, ty);
      if (tile && (!isWaterTile(tile) || tile.buildingId !== null)) {
        const dSq = (wx - tx) ** 2 + (wz - ty) ** 2;
        if (dSq < bestSq) bestSq = dSq;
      }
    }
  }
  return Math.sqrt(bestSq);
}

function readInstancePositions(mesh: THREE.InstancedMesh): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    out.push(p.clone());
  }
  return out;
}

describe("LivingBay", () => {
  it("animates genuinely curved leaping porpoises in a pod with splash rings", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const bay = new LivingBay(mats);

    try {
      const p0 = bay.group.getObjectByName("bay-porpoise-0") as THREE.Mesh;
      const p1 = bay.group.getObjectByName("bay-porpoise-1") as THREE.Mesh;
      const p2 = bay.group.getObjectByName("bay-porpoise-2") as THREE.Mesh;
      const rings = bay.group.getObjectByName("bay-splash-rings") as THREE.InstancedMesh;
      const spray = bay.group.getObjectByName("bay-splash-spray") as THREE.InstancedMesh;

      expect(p0).toBeInstanceOf(THREE.Mesh);
      expect(p1).toBeInstanceOf(THREE.Mesh);
      expect(p2).toBeInstanceOf(THREE.Mesh);
      expect(p0.geometry.getAttribute("color")).toBeDefined();
      expect(p0.geometry.getAttribute("position").count).toBeGreaterThan(150);

      let maxY = -Infinity;
      let sawSubmerged = false;
      let sawUpwardPitch = false;
      let sawDownwardPitch = false;
      let maxSplashRings = 0;
      let maxSpray = 0;
      let noseDropAtApex = 0;

      // Sample across a full porpoising cycle
      for (let step = 0; step <= 80; step++) {
        const t = step * 0.1;
        bay.update(state, t, 10, null, step === 0);

        if (!p0.visible) {
          sawSubmerged = true;
        } else {
          if (p0.position.y > maxY) {
            maxY = p0.position.y;
            // Measure genuine spine arch at leap apex (mid-back Y vs snout/tail Y)
            const pos = p0.geometry.getAttribute("position") as THREE.BufferAttribute;
            let midY = -Infinity;
            let tipY = Infinity;
            for (let v = 0; v < pos.count; v++) {
              const vz = pos.getZ(v);
              const vy = pos.getY(v);
              if (Math.abs(vz) < 0.12 && vy > midY) midY = vy;
              if (Math.abs(vz) > 0.62 && vy < tipY) tipY = vy;
            }
            noseDropAtApex = midY - tipY;
          }
          // Euler YXZ: negative rotation.x pitches local +Z snout upward
          if (p0.rotation.x < -0.25) sawUpwardPitch = true;
          if (p0.rotation.x > 0.25) sawDownwardPitch = true;
        }

        if (rings.visible) maxSplashRings = Math.max(maxSplashRings, rings.count);
        if (spray.visible) maxSpray = Math.max(maxSpray, spray.count);
      }

      expect(sawSubmerged).toBe(true);
      expect(maxY).toBeGreaterThan(0.55);
      expect(maxY).toBeLessThan(1.2);
      expect(sawUpwardPitch).toBe(true);
      expect(sawDownwardPitch).toBe(true);
      // Curved cetacean arch over the leap crest (snout & tail arched well below dorsal mid-back)
      expect(noseDropAtApex).toBeGreaterThan(0.32);
      expect(maxSplashRings).toBeGreaterThanOrEqual(3);
      expect(maxSpray).toBeGreaterThanOrEqual(3);
    } finally {
      bay.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("keeps porpoises and buoys clear of shore, Kontor dock, and beacon while staying near the starting Kontor", () => {
    const seeds = [42, VOYAGE_SEEDS.bucht, VOYAGE_SEEDS.wald, VOYAGE_SEEDS.riff, VOYAGE_SEEDS.krone, 1_000_000_042];
    const mats = createPaintedMaterialBank();
    const bay = new LivingBay(mats);

    try {
      for (const seed of seeds) {
        const state = createInitialState(seed);
        const kontor = state.buildings.find((b) => b.type === "kontor")!;
        const kc = buildingCenter(kontor);
        const beaconOff = kontorBeaconOffset(state, kc, kontor.id);
        const beaconX = kc.x + beaconOff.x;
        const beaconZ = kc.y + beaconOff.z;
        const dockX = kc.x - 1.5;
        const dockZ = kc.y + 3.6;

        bay.update(state, 4.25, 10, null, true);

        // Verify all 3 pod members over 12 points around the full bay orbit
        for (let step = 0; step < 12; step++) {
          const t = 4.25 + step * 3.0;
          bay.update(state, t, 10, null, false);
          for (let i = 0; i < 3; i++) {
            const p = bay.group.getObjectByName(`bay-porpoise-${i}`) as THREE.Mesh;
            if (!p.visible) continue;
            const landDist = minLandDistance(state, p.position.x, p.position.z);
            const beaconDist = Math.hypot(p.position.x - beaconX, p.position.z - beaconZ);
            const dockDist = Math.hypot(p.position.x - dockX, p.position.z - dockZ);

            expect(landDist).toBeGreaterThanOrEqual(1.7);
            expect(beaconDist).toBeGreaterThanOrEqual(2.5);
            expect(dockDist).toBeGreaterThanOrEqual(2.0);
            // Visible south of starting Kontor at normal gameplay distance
            expect(p.position.z).toBeGreaterThan(kc.y + 3.5);
            expect(Math.hypot(p.position.x - kc.x, p.position.z - kc.y)).toBeLessThan(20);
          }
        }

        // Verify any placed channel buoys stay strictly clear of land and beacon
        for (let b = 0; b < 2; b++) {
          const buoy = bay.group.getObjectByName(`bay-channel-buoy-${b}`);
          if (!buoy || !buoy.visible) continue;
          expect(minLandDistance(state, buoy.position.x, buoy.position.z)).toBeGreaterThanOrEqual(2.0);
          expect(Math.hypot(buoy.position.x - beaconX, buoy.position.z - beaconZ)).toBeGreaterThanOrEqual(2.6);
        }
      }
    } finally {
      bay.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("aligns bow foam and twin curling trailing wake to the sailing trader and calms down when docked or away", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const shared = collectBankMaterials(mats);
    const traderModel = buildTraderShip3D(mats);
    const bay = new LivingBay(mats);

    try {
      const bowFoam = bay.group.getObjectByName("bay-trader-bow-foam") as THREE.Mesh;
      const wakePlumes = bay.group.getObjectByName("bay-trader-wake-plumes") as THREE.InstancedMesh;
      const wakeCurls = bay.group.getObjectByName("bay-trader-wake-curls") as THREE.InstancedMesh;
      const bowSpray = bay.group.getObjectByName("bay-trader-bow-spray") as THREE.InstancedMesh;

      // 1. Trader away -> everything hidden
      state.trader.phase = "away";
      traderModel.group.visible = false;
      bay.update(state, 1.0, 10, traderModel.group, true);
      expect(bowFoam.visible).toBe(false);
      expect(wakePlumes.visible).toBe(false);
      expect(wakeCurls.visible).toBe(false);
      expect(bowSpray.visible).toBe(false);

      // 2. Trader approaching due East (+X, yaw = 0)
      state.trader.phase = "approaching";
      traderModel.group.visible = true;
      traderModel.group.rotation.y = 0;
      for (let step = 0; step < 12; step++) {
        const t = 2.0 + step * 0.25;
        traderModel.group.position.set(14 + step * 0.55, 0.02, 34);
        bay.update(state, t, 10, traderModel.group, step === 0);
      }

      expect(bowFoam.visible).toBe(true);
      expect(bowFoam.position.x).toBeCloseTo(traderModel.group.position.x, 4);
      expect(bowFoam.position.z).toBeCloseTo(traderModel.group.position.z, 4);
      expect(bowFoam.rotation.y).toBeCloseTo(0, 4);

      expect(wakePlumes.visible).toBe(true);
      expect(wakePlumes.count).toBeGreaterThanOrEqual(8);
      expect(wakeCurls.visible).toBe(true);
      expect(wakeCurls.count).toBeGreaterThanOrEqual(6);
      expect(bowSpray.visible).toBe(true);

      // Verify twin trailing wake trails astern (-X) on both port (-Z) and starboard (+Z) flanks
      const plumePos = readInstancePositions(wakePlumes);
      let portCount = 0;
      let starboardCount = 0;
      for (const p of plumePos) {
        expect(p.x).toBeLessThan(traderModel.group.position.x);
        if (p.z < traderModel.group.position.z - 0.35) portCount++;
        if (p.z > traderModel.group.position.z + 0.35) starboardCount++;
      }
      expect(portCount).toBeGreaterThanOrEqual(3);
      expect(starboardCount).toBeGreaterThanOrEqual(3);

      // 2b. Departing along a diagonal heading aligns bow foam & trailing wake to rotated world heading
      state.trader.phase = "departing";
      const diagYaw = -Math.PI * 0.35; // forward (+cos, -sin) = (+0.45, +0.89)
      const diagFx = Math.cos(diagYaw);
      const diagFz = -Math.sin(diagYaw);
      traderModel.group.rotation.y = diagYaw;
      for (let step = 0; step < 8; step++) {
        traderModel.group.position.set(22 + diagFx * step * 0.5, 0, 35 + diagFz * step * 0.5);
        bay.update(state, 6.0 + step * 0.25, 10, traderModel.group, step === 0);
      }
      expect(bowFoam.rotation.y).toBeCloseTo(diagYaw, 4);
      expect(wakePlumes.count).toBeGreaterThanOrEqual(6);
      for (const p of readInstancePositions(wakePlumes)) {
        // Every wake plume lies astern of the ship along -forward
        const along = (p.x - traderModel.group.position.x) * diagFx + (p.z - traderModel.group.position.z) * diagFz;
        expect(along).toBeLessThan(0.1);
      }

      // 3. Trader docked -> underway wake settles and bow foam stays gentle so pier remains legible
      state.trader.phase = "docked";
      for (let step = 1; step <= 26; step++) {
        bay.update(state, 7.75 + step * 0.25, 10, traderModel.group, false);
      }
      expect(wakePlumes.count).toBe(0);
      expect(wakeCurls.count).toBe(0);
      expect(bowSpray.count).toBe(0);
      expect((bowFoam.material as THREE.MeshBasicMaterial).opacity).toBeLessThanOrEqual(0.2);

      // 4. Null trader is handled gracefully
      bay.update(state, 12.0, 10, null, false);
      expect(bowFoam.visible).toBe(false);
    } finally {
      bay.dispose();
      disposeObject3D(traderModel.group, shared);
      disposePaintedMaterialBank(mats);
    }
  });

  it("shifts coastal water glimmer between sunshine, golden sunset, and moonlit harbor reflections", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const bay = new LivingBay(mats);

    try {
      const glimmer = bay.group.getObjectByName("bay-water-glimmer") as THREE.InstancedMesh;
      const sampleColor = new THREE.Color();

      bay.update(state, 5.0, 13.0, null, true);
      expect(glimmer.visible).toBe(true);
      expect(glimmer.count).toBeGreaterThanOrEqual(40);

      // Every glimmer site sits strictly over water (never on land)
      const positions = readInstancePositions(glimmer);
      for (const p of positions) {
        if (p.x >= 0 && p.x < state.mapWidth && p.z >= 0 && p.z < state.mapHeight) {
          const tile = getTile(state, Math.round(p.x), Math.round(p.z));
          expect(tile && isWaterTile(tile)).toBe(true);
        }
      }

      // Compare average blue/red balance on open water (index >= 24) between golden sunset (18h) and midnight (0h)
      bay.update(state, 5.0, 18.0, null, false);
      let sunsetWarmRatio = 0;
      let sunsetSamples = 0;
      for (let i = 24; i < glimmer.count; i++) {
        glimmer.getColorAt(i, sampleColor);
        sunsetWarmRatio += sampleColor.r - sampleColor.b;
        sunsetSamples++;
      }

      bay.update(state, 5.0, 0.0, null, false);
      let nightCoolRatio = 0;
      let nightSamples = 0;
      for (let i = 24; i < glimmer.count; i++) {
        glimmer.getColorAt(i, sampleColor);
        nightCoolRatio += sampleColor.b - sampleColor.r;
        nightSamples++;
      }

      // Near-Kontor zone (first sites) glows warm amber at night compared to cool moonlit open water
      let harborWarm = 0;
      for (let i = 0; i < Math.min(10, glimmer.count); i++) {
        glimmer.getColorAt(i, sampleColor);
        harborWarm += sampleColor.r - sampleColor.b;
      }

      expect(sunsetWarmRatio / sunsetSamples).toBeGreaterThan(0);
      expect(nightCoolRatio / nightSamples).toBeGreaterThan(0);
      expect(harborWarm).toBeGreaterThan(0);
    } finally {
      bay.dispose();
      disposePaintedMaterialBank(mats);
    }
  });

  it("freezes deterministically during pause and cleanly resets on island change or reset flag", () => {
    const stateA = createInitialState(42);
    const stateB = createInitialState(VOYAGE_SEEDS.bucht);
    const mats = createPaintedMaterialBank();
    const shared = collectBankMaterials(mats);
    const traderModel = buildTraderShip3D(mats);
    const bay = new LivingBay(mats);

    try {
      stateA.trader.phase = "approaching";
      traderModel.group.visible = true;
      traderModel.group.position.set(16, 0, 34);
      traderModel.group.rotation.y = 0.15;

      // Advance then freeze at t = 4.5s
      bay.update(stateA, 4.0, 10, traderModel.group, true);
      traderModel.group.position.set(17.2, 0, 34);
      bay.update(stateA, 4.5, 10, traderModel.group, false);

      const p0 = bay.group.getObjectByName("bay-porpoise-0") as THREE.Mesh;
      const rings = bay.group.getObjectByName("bay-splash-rings") as THREE.InstancedMesh;
      const plumes = bay.group.getObjectByName("bay-trader-wake-plumes") as THREE.InstancedMesh;
      const glimmer = bay.group.getObjectByName("bay-water-glimmer") as THREE.InstancedMesh;

      const snapPos = p0.position.clone();
      const snapRot = p0.rotation.clone();
      const snapVerts = new Float32Array((p0.geometry.getAttribute("position") as THREE.BufferAttribute).array as Float32Array);
      const snapRingCount = rings.count;
      const snapPlumeCount = plumes.count;
      const snapPlumeBuf = new Float32Array(plumes.instanceMatrix.array as Float32Array);
      const snapGlimmerBuf = new Float32Array(glimmer.instanceMatrix.array as Float32Array);

      // Repeated paused calls at the exact same simulation timeSec
      for (let i = 0; i < 8; i++) {
        bay.update(stateA, 4.5, 10, traderModel.group, false);
      }

      expect(p0.position).toEqual(snapPos);
      expect(p0.rotation.equals(snapRot)).toBe(true);
      expect(Array.from((p0.geometry.getAttribute("position") as THREE.BufferAttribute).array)).toEqual(
        Array.from(snapVerts),
      );
      expect(rings.count).toBe(snapRingCount);
      expect(plumes.count).toBe(snapPlumeCount);
      expect(Array.from(plumes.instanceMatrix.array)).toEqual(Array.from(snapPlumeBuf));
      expect(Array.from(glimmer.instanceMatrix.array)).toEqual(Array.from(snapGlimmerBuf));

      // Reset onto a docked state on another island clears stale wake and repositions pod
      const oldPodPos = p0.position.clone();
      stateB.trader.phase = "docked";
      const kb = buildingCenter(stateB.buildings.find((b) => b.type === "kontor")!);
      traderModel.group.position.set(kb.x - 1.5, 0, kb.y + 3.6);
      bay.update(stateB, 4.5, 10, traderModel.group, true);

      expect(plumes.count).toBe(0);
      expect(p0.position.distanceTo(oldPodPos)).toBeGreaterThan(0.01);
    } finally {
      bay.dispose();
      disposeObject3D(traderModel.group, shared);
      disposePaintedMaterialBank(mats);
    }
  });

  it("keeps draw calls bounded, avoids per-frame GPU/geometry allocations, and strictly disposes owned resources", () => {
    const state = createInitialState(42);
    const mats = createPaintedMaterialBank();
    const sharedMats = collectBankMaterials(mats);
    const traderModel = buildTraderShip3D(mats);
    const bay = new LivingBay(mats);

    try {
      state.trader.phase = "approaching";
      traderModel.group.visible = true;
      traderModel.group.position.set(15, 0, 34);
      bay.update(state, 1.0, 10, traderModel.group, true);

      // Count bounded meshes & collect every owned resource before steady-state loop
      const ownedGeos = new Set<THREE.BufferGeometry>();
      const ownedMats = new Set<THREE.Material>();
      const ownedTexs = new Set<THREE.Texture>();
      const instancedMeshes = new Set<THREE.InstancedMesh>();
      let meshCount = 0;

      bay.group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) instancedMeshes.add(obj);
        if (obj instanceof THREE.Mesh) {
          meshCount++;
          ownedGeos.add(obj.geometry);
          const list = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of list) {
            if (!sharedMats.has(m)) {
              ownedMats.add(m);
              const basic = m as THREE.MeshBasicMaterial;
              if (basic.map) ownedTexs.add(basic.map);
            }
          }
        }
      });

      // Bounded iPad Safari draw calls
      expect(meshCount).toBeLessThanOrEqual(24);
      expect(ownedGeos.size).toBeGreaterThanOrEqual(8);
      expect(ownedMats.size).toBeGreaterThanOrEqual(6);
      expect(ownedTexs.size).toBeGreaterThanOrEqual(4);

      // Run 90 steady-state frames: zero new geometries, materials, textures, or scene nodes created
      const initialChildSnapshot = bay.group.children.slice();
      for (let i = 1; i <= 90; i++) {
        traderModel.group.position.x = 15 + i * 0.08;
        bay.update(state, 1.0 + i * 0.1, (10 + i * 0.15) % 24, traderModel.group, false);
      }
      expect(bay.group.children).toEqual(initialChildSnapshot);

      let postMeshCount = 0;
      bay.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          postMeshCount++;
          expect(ownedGeos.has(obj.geometry)).toBe(true);
        }
      });
      expect(postMeshCount).toBe(meshCount);

      // Spy on disposal of every owned resource AND shared bank materials
      const geoSpies = [...ownedGeos].map((g) => vi.spyOn(g, "dispose"));
      const matSpies = [...ownedMats].map((m) => vi.spyOn(m, "dispose"));
      const texSpies = [...ownedTexs].map((t) => vi.spyOn(t, "dispose"));
      const instSpies = [...instancedMeshes].map((m) => vi.spyOn(m, "dispose"));
      const sharedSpies = [...sharedMats].map((m) => vi.spyOn(m, "dispose"));

      bay.dispose();
      // Idempotent second dispose does not throw or double-dispose
      bay.dispose();

      for (const spy of geoSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of matSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of texSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of instSpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of sharedSpies) expect(spy).not.toHaveBeenCalled();
      expect(bay.group.children).toHaveLength(0);
    } finally {
      disposeObject3D(traderModel.group, sharedMats);
      disposePaintedMaterialBank(mats);
    }
  });
});
