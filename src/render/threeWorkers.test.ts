import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CitizenTier, Facing } from "../engine/types.ts";
import { CarrierFleet } from "./threeFleet.ts";
import {
  buildBuilding3D,
  buildCarrier3D,
  buildConstructionSite3D,
  createVillager3D,
} from "./threeModels.ts";
import { disposeObject3D } from "./threeRenderer.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";
import {
  shortestAngleDelta,
  VILLAGER_HIP_Y,
  type GarmentStyle,
  type HairStyle,
  type HatStyle,
  type VillagerRole,
} from "./threeWorkers.ts";

function findIntersectingMeshBox(
  root: THREE.Object3D,
  box: THREE.Box3,
  margin = 0.004,
  exclude?: (obj: THREE.Object3D) => boolean,
): THREE.Box3 | null {
  const shrunk = box.clone().expandByScalar(-margin);
  if (shrunk.isEmpty()) return null;
  root.updateMatrixWorld(true);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const tri = new THREE.Triangle();
  let hit: THREE.Box3 | null = null;

  const visit = (obj: THREE.Object3D): void => {
    if (hit || exclude?.(obj)) return;
    if (obj instanceof THREE.Mesh && obj.visible) {
      const meshBox = new THREE.Box3().setFromObject(obj);
      if (meshBox.intersectsBox(shrunk)) {
        const pos = obj.geometry.attributes.position as THREE.BufferAttribute;
        const idx = obj.geometry.index;
        const triCount = idx ? idx.count / 3 : pos.count / 3;
        for (let i = 0; i < triCount; i++) {
          const a = idx ? idx.getX(i * 3) : i * 3;
          const b = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
          const c = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
          v0.fromBufferAttribute(pos, a).applyMatrix4(obj.matrixWorld);
          v1.fromBufferAttribute(pos, b).applyMatrix4(obj.matrixWorld);
          v2.fromBufferAttribute(pos, c).applyMatrix4(obj.matrixWorld);
          tri.set(v0, v1, v2);
          if (shrunk.intersectsTriangle(tri)) {
            hit = meshBox;
            return;
          }
        }
      }
    }
    for (const child of obj.children) visit(child);
  };
  visit(root);
  return hit;
}

describe("Sculpted human figures (threeWorkers)", () => {
  it("builds believable, grounded, 6-mesh figures across all roles and outfit combinations within draw/tri budgets", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    const roles: VillagerRole[] = [
      "harbormaster",
      "pioneer",
      "settler",
      "citizen",
      "woodcutter",
      "fisher",
      "market_vendor",
      "townsfolk",
      "carpenter",
      "carrier",
    ];
    const garments: GarmentStyle[] = ["shirt", "vest", "coat", "jacket", "apron", "gown", "blouse"];
    const hats: HatStyle[] = ["brimmed", "straw", "bowler", "captain", "watchcap", "flatcap", "coif", "scarf", "none"];
    const hairs: HairStyle[] = ["cropped", "tail", "bun", "braids"];

    for (let i = 0; i < roles.length; i++) {
      const role = roles[i]!;
      const rig = createVillager3D(mats, 0x3b6e9e, 0x5c3e24, {
        role,
        seed: 100 + i * 17,
        scale: 1.0,
      });
      rig.group.updateMatrixWorld(true);

      // Preserve public rig contract + articulated upper body & head
      expect(rig.leftLeg.isMesh).toBe(true);
      expect(rig.rightLeg.isMesh).toBe(true);
      expect(rig.leftArm.isObject3D).toBe(true);
      expect(rig.rightArm.isObject3D).toBe(true);
      expect(rig.body.isObject3D).toBe(true);
      expect(rig.head.isObject3D).toBe(true);

      let meshCount = 0;
      let triCount = 0, fineCount = 0;
      const materials = new Set<THREE.Material>();
      const uniqueColors = new Set<string>();

      rig.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        meshCount += 1;
        materials.add(obj.material as THREE.Material);
        const geo = obj.geometry;
        const pos = geo.attributes.position as THREE.BufferAttribute;
        const col = geo.attributes.color as THREE.BufferAttribute;
        expect(col).toBeDefined();
        expect(col.count).toBe(pos.count);
        for (let k = 0; k < col.count; k += 7) {
          uniqueColors.add(
            `${Math.round(col.getX(k) * 20)},${Math.round(col.getY(k) * 20)},${Math.round(col.getZ(k) * 20)}`,
          );
        }
        triCount += geo.index ? geo.index.count / 3 : pos.count / 3;
        fineCount += geo.userData.fine().index.count / 3;
      });

      expect(meshCount).toBe(6);
      expect(materials.size).toBe(1);
      expect(triCount).toBeLessThan(3600);
      expect(fineCount).toBeGreaterThan(triCount * 2);
      // Only the few people right in front of the camera are this fine
      expect(fineCount).toBeLessThan(12_500);
      // Multi-tone vertex-colored clothes, skin, hair, hat, boots
      expect(uniqueColors.size).toBeGreaterThan(6);

      // Believable proportions & flush foot grounding
      const fullBox = new THREE.Box3().setFromObject(rig.group);
      expect(fullBox.min.y).toBeCloseTo(0, 2);
      expect(fullBox.max.y).toBeGreaterThan(0.62);
      expect(fullBox.max.y).toBeLessThan(0.76);
      expect(VILLAGER_HIP_Y / fullBox.max.y).toBeGreaterThan(0.35);

      // Forward-pointing boots extend farther toward +Z than -Z
      const legBox = new THREE.Box3().setFromObject(rig.leftLeg);
      expect(legBox.max.z).toBeGreaterThan(Math.abs(legBox.min.z));

      // Safe disposal without affecting PaintedMaterialBank
      disposeObject3D(rig.group, bankSet);
    }

    // Exercise every garment, hat, and hair style
    for (let i = 0; i < Math.max(garments.length, hats.length, hairs.length); i++) {
      const rig = createVillager3D(mats, 0x99352b, 0x452d1a, {
        garmentStyle: garments[i % garments.length],
        hatStyle: hats[i % hats.length],
        hairStyle: hairs[i % hairs.length],
        beard: (["beard", "moustache", "whiskers", "none"] as const)[i % 4]!,
        neckwear: (["kerchief", "collar", "cravat", "none"] as const)[i % 4]!,
        hasPouch: i % 2 === 1,
        young: i % 3 === 0,
        closeUp: i % 4 === 0,
      });
      const box = new THREE.Box3().setFromObject(rig.group);
      expect(Number.isFinite(box.min.y)).toBe(true);
      expect(Number.isFinite(box.max.y)).toBe(true);
      disposeObject3D(rig.group, bankSet);
    }

    // Separate instances never share BufferGeometry (safe disposal per building)
    const a = createVillager3D(mats, 0x3b6e9e);
    const b = createVillager3D(mats, 0x3b6e9e);
    const geosA = new Set<THREE.BufferGeometry>();
    a.group.traverse((o) => {
      if (o instanceof THREE.Mesh) geosA.add(o.geometry);
    });
    b.group.traverse((o) => {
      if (o instanceof THREE.Mesh) expect(geosA.has(o.geometry)).toBe(false);
    });
    disposeObject3D(a.group, bankSet);
    disposeObject3D(b.group, bankSet);

    disposePaintedMaterialBank(mats);
  });

  it("keys all worker animations purely by supplied simulation time (deterministic & order-independent)", () => {
    const mats = createPaintedMaterialBank();
    const models = [
      buildBuilding3D("kontor", 1, mats, 1, undefined, 0),
      buildBuilding3D("house", 2, mats, 5),
      buildBuilding3D("woodcutter", 1, mats, 3),
      buildBuilding3D("fishery", 1, mats, 4),
      buildBuilding3D("market", 1, mats, 7),
      buildConstructionSite3D(mats, 2),
    ];

    const snapshot = (root: THREE.Object3D): number[] => {
      root.updateMatrixWorld(true);
      const out: number[] = [];
      root.traverse((o) => {
        if (o.userData.animated || o.name.includes("villager") || o.name.includes("worker") || o.name.includes("master")) {
          out.push(o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z);
        }
      });
      return out;
    };

    for (const model of models) {
      model.animate(3.75);
      const first = snapshot(model.group);
      model.animate(11.2);
      model.animate(0.4);
      model.animate(3.75);
      const repeat = snapshot(model.group);
      expect(repeat.length).toBeGreaterThan(0);
      for (let i = 0; i < first.length; i++) {
        expect(repeat[i]).toBeCloseTo(first[i]!, 6);
      }
    }

    // Carrier determinism across moving & idle
    const carrier = buildCarrier3D(mats);
    carrier.animate(2.4, true);
    const pusher = carrier.group.getObjectByName("carrier-pusher")!;
    const p1 = pusher.position.clone();
    const r1 = pusher.rotation.clone();
    carrier.animate(6.1, false);
    carrier.animate(2.4, true);
    expect(pusher.position.distanceTo(p1)).toBeLessThan(1e-6);
    expect(pusher.rotation.y).toBeCloseTo(r1.y, 6);

    disposePaintedMaterialBank(mats);
  });

  it("avoids puppet snaps, alternates walking and resting, and keeps feet grounded on Kontor, Houses, and Market", () => {
    const mats = createPaintedMaterialBank();

    const checkSmoothPatrol = (
      animate: (t: number) => void,
      root: THREE.Object3D,
      villagerName: string,
      deckY: number,
    ): void => {
      const villager = root.getObjectByName(villagerName)!;
      expect(villager).toBeDefined();

      let prevYaw: number | null = null;
      let prevPos: THREE.Vector3 | null = null;
      let maxYawStep = 0;
      let dwellSamples = 0;
      let walkSamples = 0;

      for (let step = 0; step <= 180; step++) {
        const t = step * 0.1;
        animate(t);
        root.updateMatrixWorld(true);

        const pos = villager.position.clone();
        const yaw = villager.rotation.y;
        if (prevYaw !== null && prevPos !== null) {
          const dyaw = Math.abs(shortestAngleDelta(prevYaw, yaw));
          if (dyaw > maxYawStep) maxYawStep = dyaw;
          const dist = Math.hypot(pos.x - prevPos.x, pos.z - prevPos.z);
          if (dist < 1e-4) dwellSamples++;
          else if (dist > 0.008) walkSamples++;
        }
        prevYaw = yaw;
        prevPos = pos;

        // Feet remain firmly grounded on deckY (no floating or sinking)
        const box = new THREE.Box3().setFromObject(villager);
        expect(box.min.y).toBeGreaterThanOrEqual(deckY - 0.037);
        expect(box.min.y).toBeLessThanOrEqual(deckY + 0.03);
      }

      // Smooth yaw transitions (never an instantaneous PI puppet flip!)
      expect(maxYawStep).toBeLessThan(0.65);
      // Both purposeful walking and calm resting/inspecting dwells occur
      expect(dwellSamples).toBeGreaterThan(15);
      expect(walkSamples).toBeGreaterThan(15);
    };

    const kontor = buildBuilding3D("kontor", 1, mats, 1, undefined, 0);
    checkSmoothPatrol((t) => kontor.animate(t, 10), kontor.group, "kontor-master", 0.45);

    for (const tier of [1, 2, 3] as const) {
      const house = buildBuilding3D("house", tier, mats, 4);
      checkSmoothPatrol((t) => house.animate(t), house.group, "house-resident", 0);
    }

    const market = buildBuilding3D("market", 1, mats, 3);
    for (const name of ["market-villager-1", "market-villager-2", "market-villager-3"]) {
      checkSmoothPatrol((t) => market.animate(t), market.group, name, 0.08);
    }

    disposePaintedMaterialBank(mats);
  });

  it("keeps Market, House, Kontor, and Woodcutter workers strictly clear of walls, stalls, well, and yard props", () => {
    const mats = createPaintedMaterialBank();

    // 1) Market: all 3 villagers clear of stalls, central well, lantern post, and inside plaza curbs
    const market = buildBuilding3D("market", 1, mats, 2);
    const marketVillagerNames = new Set(["market-villager-1", "market-villager-2", "market-villager-3"]);
    const excludeMarketVillagers = (obj: THREE.Object3D): boolean => {
      if (marketVillagerNames.has(obj.name)) return true;
      // Exclude flat cobblestone plaza floor & curb at y <= 0.09
      if (obj instanceof THREE.Mesh) {
        const b = new THREE.Box3().setFromObject(obj);
        if (b.max.y <= 0.095) return true;
      }
      return false;
    };

    for (let i = 0; i < 60; i++) {
      const t = i * 0.35;
      market.animate(t);
      market.group.updateMatrixWorld(true);
      for (const name of marketVillagerNames) {
        const v = market.group.getObjectByName(name)!;
        expect(Math.abs(v.position.x)).toBeLessThan(1.3);
        expect(Math.abs(v.position.z)).toBeLessThan(1.3);
        const vBox = new THREE.Box3().setFromObject(v);
        // Trim sole contact right at floor (y = 0.08) so we test body/legs/arms against props
        vBox.min.y = 0.11;
        const hit = findIntersectingMeshBox(market.group, vBox, 0.008, excludeMarketVillagers);
        expect(
          hit,
          `market ${name} collided at t=${t.toFixed(2)} pos=(${v.position.x.toFixed(2)},${v.position.z.toFixed(2)}) vBox=${JSON.stringify(vBox)} hit=${JSON.stringify(hit)}`,
        ).toBeNull();
      }
    }

    // 2) Houses across all 3 tiers, 4 silhouettes and their yards: resident never clips walls, garden patch, bench, or planters
    for (const tier of [1, 2, 3] as readonly CitizenTier[]) {
      for (let seedId = 0; seedId < 24; seedId++) {
        const house = buildBuilding3D("house", tier, mats, seedId);
        const resident = house.group.getObjectByName("house-resident")!;
        const excludeResidentAndGround = (obj: THREE.Object3D): boolean => {
          if (obj.name === "house-resident") return true;
          if (obj instanceof THREE.Mesh) {
            const b = new THREE.Box3().setFromObject(obj);
            // Ignore flush stepping stones / flat walkway curb edging below y = 0.06
            if (b.max.y <= 0.06) return true;
          }
          return false;
        };
        for (let i = 0; i < 36; i++) {
          const t = i * 0.4;
          house.animate(t);
          house.group.updateMatrixWorld(true);
          const rBox = new THREE.Box3().setFromObject(resident);
          rBox.min.y = 0.065;
          const hit = findIntersectingMeshBox(house.group, rBox, 0.008, excludeResidentAndGround);
          expect(
            hit,
            `house tier=${tier} seed=${seedId} collided at t=${t.toFixed(2)} hit=${JSON.stringify(hit)}`,
          ).toBeNull();
        }
      }
    }

    // 3) Kontor across all 4 shore turns: harbor master clear of architecture at every phase
    for (const turn of [0, 1, 2, 3] as readonly Facing[]) {
      const kontor = buildBuilding3D("kontor", 1, mats, 1, undefined, turn);
      const arch = kontor.group.getObjectByName("kontor-architecture")!;
      const master = kontor.group.getObjectByName("kontor-master")!;
      const excludeSmoke = (o: THREE.Object3D): boolean => o.name === "kontor-smoke";
      for (let i = 0; i < 28; i++) {
        const t = i * 0.4;
        kontor.animate(t, 12);
        kontor.group.updateMatrixWorld(true);
        const mBox = new THREE.Box3().setFromObject(master, true);
        const hit = findIntersectingMeshBox(arch, mBox, 0.004, excludeSmoke);
        expect(
          hit,
          `kontor master turn=${turn} collided at t=${t.toFixed(2)} mBox=${JSON.stringify(mBox)} hit=${JSON.stringify(hit)}`,
        ).toBeNull();
      }
    }

    // 4) Woodcutter: exhibits both active chopping (chip visible) and rest beats (chip hidden)
    const woodcutter = buildBuilding3D("woodcutter", 1, mats, 2);
    let sawChip = false;
    let sawRest = false;
    for (let i = 0; i < 70; i++) {
      woodcutter.animate(i * 0.1);
      let anyChipVisible = false;
      woodcutter.group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.userData.animated && o.visible) anyChipVisible = true;
      });
      if (anyChipVisible) sawChip = true;
      else sawRest = true;
    }
    expect(sawChip).toBe(true);
    expect(sawRest).toBe(true);

    // 5) Fishery fisher stays grounded on pier deck (y = 0.24) with varied rod/body posture
    const fishery = buildBuilding3D("fishery", 1, mats, 4);
    const fisher = fishery.group.getObjectByName("fishery-fisher")!;
    const fisherBox0 = new THREE.Box3().setFromObject(fisher);
    expect(fisherBox0.min.y).toBeCloseTo(0.24, 1);
    const armAngles = new Set<number>();
    for (let i = 0; i < 20; i++) {
      fishery.animate(i * 0.55);
      fishery.group.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(fisher);
      expect(b.min.y).toBeGreaterThanOrEqual(0.21);
      expect(b.min.y).toBeLessThanOrEqual(0.27);
      // Fisher stays anchored on pier edge
      expect(fisher.position.z).toBeCloseTo(0.64, 5);
      armAngles.add(Math.round(fisher.children[2]!.rotation.x * 20));
    }
    expect(armAngles.size).toBeGreaterThan(2);

    // 6) Construction carpenter grounded at y = 0 with varied hammering & sighting motion
    const site = buildConstructionSite3D(mats, 2);
    const builder = site.group.getObjectByName("construction-builder")!;
    const bodyAngles = new Set<number>();
    for (let i = 0; i < 20; i++) {
      site.animate(i * 0.32);
      site.group.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(builder);
      expect(b.min.y).toBeGreaterThanOrEqual(-0.03);
      expect(b.min.y).toBeLessThanOrEqual(0.03);
      bodyAngles.add(Math.round(builder.children[2]!.rotation.y * 20));
    }
    expect(bodyAngles.size).toBeGreaterThan(2);

    // 7) Carrier & CarrierFleet instancing works cleanly with 6-mesh pusher & handle-aligned arms
    const carrier = buildCarrier3D(mats);
    carrier.animate(0.5, true);
    carrier.group.updateMatrixWorld(true);
    const pusher = carrier.group.getObjectByName("carrier-pusher")!;
    const pusherBox = new THREE.Box3().setFromObject(pusher);
    expect(pusherBox.min.y).toBeGreaterThanOrEqual(-0.035);
    expect(pusherBox.min.y).toBeLessThanOrEqual(0.03);

    const fleet = new CarrierFleet(mats);
    fleet.begin(4);
    fleet.add(1, 0, 2, 0.5, "wood", 1.2);
    fleet.add(3, 0, 4, -0.8, "bread", 2.7);
    fleet.end();
    expect(fleet.group.children.length).toBeGreaterThan(10);
    // Pusher contributes only 6 instanced meshes instead of 12
    expect(fleet.group.children.length).toBeLessThan(65);

    disposePaintedMaterialBank(mats);
  });
});
