import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ALL_GOODS } from "../engine/buildings.ts";
import type { BuildingType, CitizenTier, Facing } from "../engine/types.ts";
import { batchArchitecture } from "./threeBatch.ts";
import {
  buildBeacon3D,
  buildBuilding3D,
  buildCarrier3D,
  buildConstructionSite3D,
  buildKontorBeaconCauseway,
  buildSeagull3D,
  buildTraderShip3D,
  buildTreeCluster3D,
  createVillager3D,
  facingToYaw,
  type FisheryModelLayout,
} from "./threeModels.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

interface MeshStats {
  meshCount: number;
  triangleCount: number;
  bankMatMeshes: number;
  customMatMeshes: number;
  geometries: Set<THREE.BufferGeometry>;
}

function inspectAndValidateSubtree(
  root: THREE.Object3D,
  bankMats: ReadonlySet<THREE.Material>,
): MeshStats {
  const stats: MeshStats = {
    meshCount: 0,
    triangleCount: 0,
    bankMatMeshes: 0,
    customMatMeshes: 0,
    geometries: new Set(),
  };

  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    stats.meshCount += 1;

    const geo = mesh.geometry;
    expect(geo).toBeDefined();
    stats.geometries.add(geo);

    const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
    expect(pos).toBeDefined();
    expect(pos!.count).toBeGreaterThan(0);

    // Zero NaN/Infinity vertex coordinates
    let badPos = 0;
    for (let i = 0; i < pos!.count; i++) {
      if (
        !Number.isFinite(pos!.getX(i)) ||
        !Number.isFinite(pos!.getY(i)) ||
        !Number.isFinite(pos!.getZ(i))
      ) {
        badPos++;
      }
    }
    expect(badPos).toBe(0);

    // Normals & UVs present for clean shading and static mesh batching compatibility
    const norm = geo.attributes.normal as THREE.BufferAttribute | undefined;
    expect(norm).toBeDefined();
    expect(norm!.count).toBe(pos!.count);
    let badNorm = 0;
    for (let i = 0; i < norm!.count; i++) {
      if (
        !Number.isFinite(norm!.getX(i)) ||
        !Number.isFinite(norm!.getY(i)) ||
        !Number.isFinite(norm!.getZ(i))
      ) {
        badNorm++;
      }
    }
    expect(badNorm).toBe(0);
    const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
    expect(uv).toBeDefined();
    expect(uv!.count).toBe(pos!.count);

    // Positive world matrix determinant ensures clean winding & static batching compatibility
    expect(mesh.matrixWorld.determinant()).toBeGreaterThan(0);

    geo.computeBoundingBox();
    expect(geo.boundingBox).not.toBeNull();
    expect(Number.isFinite(geo.boundingBox!.min.x)).toBe(true);
    expect(Number.isFinite(geo.boundingBox!.max.y)).toBe(true);

    const tris = geo.index ? geo.index.count / 3 : pos!.count / 3;
    stats.triangleCount += tris;

    const mat = mesh.material as THREE.Material;
    if (bankMats.has(mat)) {
      stats.bankMatMeshes += 1;
    } else {
      stats.customMatMeshes += 1;
    }
  });

  return stats;
}

describe("PaintedMaterialBank contract & disposal", () => {
  it("preserves all PaintedMaterialBank keys and disposes cleanly", () => {
    const bank = createPaintedMaterialBank();
    const expectedKeys = [
      "quay",
      "plasterFachwerk",
      "plasterPlain",
      "stoneMasonry",
      "stoneDark",
      "timberLog",
      "woodPlank",
      "woodDark",
      "roofTerracotta",
      "roofCrimson",
      "roofShingle",
      "roofSlate",
      "roofGreen",
      "cobble",
      "roadDirt",
      "sailCloth",
      "gold",
      "windowGlow",
      "stripeRed",
      "stripeOchre",
      "stripeBlue",
      "foliagePineDark",
      "foliagePineLight",
      "foliageOak",
      "foliageOakSun",
      "bark",
      "woolWhite",
      "skinTone",
      "copperPatina",
      "lighthouseBand",
      "ropeHemp",
      "pennantRed",
      "pennantOchre",
      "pennantBlue",
      "pennantCream",
      "ironDark",
      "fieldStone",
      "fieldStoneRust",
      "wheatPale",
      "wheatRipe",
      "hangingFruit",
      "glass",
      "fountain",
    ].sort();

    expect(Object.keys(bank).sort()).toEqual(expectedKeys);
    expect(collectBankMaterials(bank).size).toBe(expectedKeys.length);
    expect(() => disposePaintedMaterialBank(bank)).not.toThrow();
  });
});

describe("Existing Hafenkrone 3D models art pass", () => {
  const existingTypes: BuildingType[] = [
    "kontor",
    "house",
    "woodcutter",
    "fishery",
    "sheep_farm",
    "weaver",
    "market",
    "chapel",
    "fire_station",
    "healer",
  ];

  it("builds every existing building with finite geometry, UVs, shared bank materials, and iPad-safe triangle budgets", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    for (const type of existingTypes) {
      const model = buildBuilding3D(type, 1, mats, 4);
      const stats = inspectAndValidateSubtree(model.group, bankSet);
      expect(stats.meshCount).toBeGreaterThan(5);
      // Vast majority of architectural meshes use shared PaintedMaterialBank for static batching
      expect(stats.bankMatMeshes).toBeGreaterThan(stats.customMatMeshes);
      // Keep every building lean enough for smooth iPad rendering even in large towns
      expect(stats.triangleCount).toBeLessThan(11_500);

      // Animation runs smoothly across multiple timestamps without NaN transforms
      for (const t of [0, 1.25, 4.7]) {
        model.animate(t);
        model.group.updateMatrixWorld(true);
        expect(Number.isFinite(model.group.position.y)).toBe(true);
      }
    }

    // Unknown/externally-wired industry types fall back cleanly to placeholder
    const fallback = buildBuilding3D("bakery" as BuildingType, 1, mats, 1);
    const fbStats = inspectAndValidateSubtree(fallback.group, bankSet);
    expect(fbStats.meshCount).toBeGreaterThanOrEqual(3);

    disposePaintedMaterialBank(mats);
  });

  it("differentiates houses cleanly by citizen tier (height progression) and deterministic variant", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    const heights: Record<CitizenTier, number> = { 1: 0, 2: 0, 3: 0 };
    for (const tier of [1, 2, 3] as const) {
      const a = buildBuilding3D("house", tier, mats, 0);
      const b = buildBuilding3D("house", tier, mats, 4);
      const statsA = inspectAndValidateSubtree(a.group, bankSet);
      const statsB = inspectAndValidateSubtree(b.group, bankSet);

      // Variants should produce distinct structural mesh counts/geometries
      expect(statsA.triangleCount).not.toBe(statsB.triangleCount);

      // No shared BufferGeometry instances between separate house instances (safe disposal!)
      for (const geo of statsA.geometries) {
        expect(statsB.geometries.has(geo)).toBe(false);
      }

      const box = new THREE.Box3().setFromObject(a.group);
      heights[tier] = box.max.y;
    }

    expect(heights[2]).toBeGreaterThan(heights[1] + 0.35);
    expect(heights[3]).toBeGreaterThan(heights[2] + 0.35);

    disposePaintedMaterialBank(mats);
  });

  it("builds sculpted ships, beacon, causeway, trees, construction site, villagers, seagulls, and all 11 carrier cargoes", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    // Trader Cog
    const ship = buildTraderShip3D(mats);
    const shipStats = inspectAndValidateSubtree(ship.group, bankSet);
    expect(shipStats.meshCount).toBeGreaterThan(15);
    expect(shipStats.customMatMeshes).toBe(0);
    ship.animate(2.5);

    // Beacon & Causeway
    const beacon = buildBeacon3D(mats);
    inspectAndValidateSubtree(beacon.group, bankSet);
    beacon.animate(1.8);
    const causeway = buildKontorBeaconCauseway(mats);
    inspectAndValidateSubtree(causeway, bankSet);

    // Trees
    for (const variant of [0, 1]) {
      const tree = buildTreeCluster3D(mats, variant);
      inspectAndValidateSubtree(tree.group, bankSet);
      tree.animate(1.1);
    }

    // Construction sites
    for (const fp of [2, 3]) {
      const site = buildConstructionSite3D(mats, fp);
      inspectAndValidateSubtree(site.group, bankSet);
      site.setProgress(65);
      site.animate(2.0);
    }

    // Seagull & Villager
    const gull = buildSeagull3D(mats);
    inspectAndValidateSubtree(gull.group, bankSet);
    gull.animate(0.9);

    const villager = createVillager3D(mats, 0x3b6e9e);
    inspectAndValidateSubtree(villager.group, bankSet);
    expect(villager.leftLeg.isMesh).toBe(true);
    expect(villager.rightLeg.isMesh).toBe(true);

    // Handcart carrier supports every GoodType
    const carrier = buildCarrier3D(mats);
    inspectAndValidateSubtree(carrier.group, bankSet);
    for (const good of ALL_GOODS) {
      carrier.setCargo(good);
      carrier.animate(1.5, true);
    }
    carrier.setCargo(null);

    disposePaintedMaterialBank(mats);
  });
});

function subtreeIntersectsBox(
  root: THREE.Object3D,
  box: THREE.Box3,
  margin = 0.004,
  exclude?: (obj: THREE.Object3D) => boolean,
): boolean {
  const shrunk = box.clone().expandByScalar(-margin);
  if (shrunk.isEmpty()) return false;
  root.updateMatrixWorld(true);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const tri = new THREE.Triangle();
  let hit = false;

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
            hit = true;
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

describe("Shore-locked building rotation (Kontor & Fishery)", () => {
  const facings: readonly Facing[] = [0, 1, 2, 3];
  const expectedForward: Record<Facing, readonly [number, number]> = {
    0: [0, 1],
    1: [1, 0],
    2: [0, -1],
    3: [-1, 0],
  };

  it("rotates Kontor land architecture across all 4 facings while keeping port & water infrastructure fixed", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    const baseline = buildBuilding3D("kontor", 1, mats, 1);
    const explicitZero = buildBuilding3D("kontor", 1, mats, 1, undefined, 0);
    baseline.group.updateMatrixWorld(true);
    explicitZero.group.updateMatrixWorld(true);

    // Omitted shoreTurn matches explicit 0 identically and preserves original Kontor coordinates
    const baseBox = new THREE.Box3().setFromObject(baseline.group);
    const zeroBox = new THREE.Box3().setFromObject(explicitZero.group);
    expect(zeroBox.min.distanceTo(baseBox.min)).toBeLessThan(1e-5);
    expect(zeroBox.max.distanceTo(baseBox.max)).toBeLessThan(1e-5);
    const zeroClock = explicitZero.group.getObjectByName("clock-hour")!.getWorldPosition(new THREE.Vector3());
    expect(zeroClock.x).toBeCloseTo(-0.2, 5);
    expect(zeroClock.y).toBeCloseTo(2.218, 5);
    expect(zeroClock.z).toBeCloseTo(-0.35 + 0.944, 5);
    const zeroAwning = explicitZero.group.getObjectByName("kontor-awning")!.getWorldPosition(new THREE.Vector3());
    expect(zeroAwning.x).toBeCloseTo(-0.2, 5);
    expect(zeroAwning.y).toBeCloseTo(1.18, 5);
    expect(zeroAwning.z).toBeCloseTo(-0.35 + 0.68, 5);
    const zeroFlag = explicitZero.group.getObjectByName("kontor-flag")!.getWorldPosition(new THREE.Vector3());
    expect(zeroFlag.x).toBeCloseTo(-0.18, 5);
    expect(zeroFlag.y).toBeCloseTo(3.44, 5);
    expect(zeroFlag.z).toBeCloseTo(-0.35, 5);

    const baseSkiffBox = new THREE.Box3().setFromObject(baseline.group.getObjectByName("kontor-skiff")!);
    const collectSeawardFixedBox = (root: THREE.Object3D): THREE.Box3 => {
      root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const visit = (obj: THREE.Object3D): void => {
        if (obj.name === "kontor-architecture" || obj.name === "kontor-crane") return;
        if (obj instanceof THREE.Mesh && obj.visible) {
          const b = new THREE.Box3().setFromObject(obj, true);
          if (b.max.z > 1.15) box.union(b);
        }
        for (const child of obj.children) visit(child);
      };
      visit(root);
      return box;
    };
    const baseSeawardBox = collectSeawardFixedBox(baseline.group);

    for (const turn of facings) {
      const model = buildBuilding3D("kontor", 1, mats, 1, undefined, turn);
      const stats = inspectAndValidateSubtree(model.group, bankSet);
      expect(stats.triangleCount).toBeLessThan(11_500);

      const arch = model.group.getObjectByName("kontor-architecture")!;
      expect(arch).toBeDefined();
      expect(arch.rotation.y).toBeCloseTo(facingToYaw(turn), 5);

      // Clock, awning, smoke and flag are mounted inside kontor-architecture and turn with it
      const hour = arch.getObjectByName("clock-hour")!;
      const minute = arch.getObjectByName("clock-minute")!;
      const awning = arch.getObjectByName("kontor-awning")!;
      const smoke = arch.getObjectByName("kontor-smoke")!;
      const flag = arch.getObjectByName("kontor-flag")!;
      expect(hour).toBeDefined();
      expect(minute).toBeDefined();
      expect(awning).toBeDefined();
      expect(smoke).toBeDefined();
      expect(flag).toBeDefined();

      // Skiff stays outside kontor-architecture at its exact original seaward position
      const skiff = model.group.getObjectByName("kontor-skiff")!;
      expect(skiff).toBeDefined();
      expect(arch.getObjectByName("kontor-skiff")).toBeUndefined();
      model.group.updateMatrixWorld(true);
      const skiffBox = new THREE.Box3().setFromObject(skiff);
      expect(skiffBox.min.distanceTo(baseSkiffBox.min)).toBeLessThan(1e-5);
      expect(skiffBox.max.distanceTo(baseSkiffBox.max)).toBeLessThan(1e-5);
      expect(skiffBox.min.z).toBeGreaterThan(1.45);

      // Fixed seaward quay edge, fenders, bollards, mooring rope & skiff keep exact original bounds
      const seawardBox = collectSeawardFixedBox(model.group);
      expect(seawardBox.min.distanceTo(baseSeawardBox.min)).toBeLessThan(1e-5);
      expect(seawardBox.max.distanceTo(baseSeawardBox.max)).toBeLessThan(1e-5);

      // Clock & awning face the expected cardinal direction relative to the Kontor pivot
      const [fx, fz] = expectedForward[turn];
      const pivotWorld = arch.getWorldPosition(new THREE.Vector3());
      const clockWorld = hour.getWorldPosition(new THREE.Vector3());
      const awningWorld = awning.getWorldPosition(new THREE.Vector3());
      const clockDir = new THREE.Vector2(clockWorld.x - pivotWorld.x, clockWorld.z - pivotWorld.z).normalize();
      const awningDir = new THREE.Vector2(awningWorld.x - pivotWorld.x, awningWorld.z - pivotWorld.z).normalize();
      expect(clockDir.x).toBeCloseTo(fx, 4);
      expect(clockDir.y).toBeCloseTo(fz, 4);
      expect(awningDir.x).toBeCloseTo(fx, 4);
      expect(awningDir.y).toBeCloseTo(fz, 4);

      // Flag stays aligned on the rotated ridge above the pivot
      const flagWorld = flag.getWorldPosition(new THREE.Vector3());
      expect(Math.hypot(flagWorld.x - pivotWorld.x, flagWorld.z - pivotWorld.z)).toBeLessThan(0.05);
      expect(flagWorld.y).toBeCloseTo(3.44, 2);

      // Smoke rises above the rotated chimney location
      model.animate(0, 10);
      model.group.updateMatrixWorld(true);
      const expectedChimney = new THREE.Vector3(-0.62, 2.86, -0.34).applyMatrix4(arch.matrixWorld);
      const firstPuff = smoke.children[0]!;
      const puffWorld = firstPuff.getWorldPosition(new THREE.Vector3());
      expect(Math.hypot(puffWorld.x - expectedChimney.x, puffWorld.z - expectedChimney.z)).toBeLessThan(0.25);
      expect(puffWorld.y).toBeGreaterThanOrEqual(expectedChimney.y - 0.01);

      // Turned Kontor stays on the quay and never overlaps seaward bollards, skiff, crane, lantern or master
      const archBounds = new THREE.Box3();
      arch.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible && obj.parent?.name !== "kontor-smoke") {
          archBounds.union(new THREE.Box3().setFromObject(obj));
        }
      });
      expect(archBounds.min.x).toBeGreaterThanOrEqual(-1.49);
      expect(archBounds.max.x).toBeLessThanOrEqual(1.49);
      expect(archBounds.min.z).toBeGreaterThanOrEqual(-1.49);
      expect(archBounds.max.z).toBeLessThan(1.1);

      const excludeSmoke = (o: THREE.Object3D): boolean => o.name === "kontor-smoke";

      // Disjoint from seaward bollards, lantern post, and skiff
      const bollardsAndSkiff = [
        new THREE.Box3(new THREE.Vector3(-1.32, 0.44, 1.12), new THREE.Vector3(-1.08, 0.68, 1.36)),
        new THREE.Box3(new THREE.Vector3(-0.2, 0.44, 1.14), new THREE.Vector3(0.04, 0.68, 1.38)),
        new THREE.Box3(new THREE.Vector3(1.1, 0.44, 1.1), new THREE.Vector3(1.34, 0.68, 1.34)),
        new THREE.Box3(new THREE.Vector3(-1.34, 0.44, 0.98), new THREE.Vector3(-1.14, 1.7, 1.18)),
        skiffBox,
      ];
      for (const fixedBox of bollardsAndSkiff) {
        expect(subtreeIntersectsBox(arch, fixedBox, 0.004, excludeSmoke)).toBe(false);
      }

      // Check quay cargo (crates, barrels, cloth rolls) never clip into turned Kontor architecture
      if (turn !== 0) {
        const cargoVisit = (obj: THREE.Object3D): void => {
          if (
            obj.name === "kontor-architecture" ||
            obj.name === "kontor-crane" ||
            obj.name === "kontor-master" ||
            obj.name === "kontor-skiff"
          ) {
            return;
          }
          if (obj instanceof THREE.Mesh && obj.visible) {
            const box = new THREE.Box3().setFromObject(obj, true);
            // Deck-level cargo props sit on y >= 0.445 and below roof/bunting height
            if (box.min.y >= 0.445 && box.max.y <= 1.25 && box.max.z < 1.15) {
              expect(subtreeIntersectsBox(arch, box, 0.004, excludeSmoke), `cargo turn=${turn}`).toBe(false);
            }
          }
          for (const child of obj.children) cargoVisit(child);
        };
        cargoVisit(model.group);
      }

      // Check crane and harbor master across animation phases
      const crane = model.group.getObjectByName("kontor-crane")!;
      const master = model.group.getObjectByName("kontor-master")!;
      for (const t of [0, 1.5, 2.6, 5.2]) {
        model.animate(t, 15.5);
        model.group.updateMatrixWorld(true);
        const masterBox = new THREE.Box3().setFromObject(master, true);
        if (turn !== 0) {
          expect(subtreeIntersectsBox(arch, masterBox, 0.004, excludeSmoke), `master turn=${turn} t=${t}`).toBe(false);
        }
        // For turned orientations, every crane part must stay strictly clear of the Kontor structure
        if (turn !== 0) {
          crane.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.visible) {
              const cBox = new THREE.Box3().setFromObject(obj, true);
              expect(subtreeIntersectsBox(arch, cBox, 0.004, excludeSmoke), `crane turn=${turn} t=${t}`).toBe(false);
            }
          });
        }
      }

      // Static batching preserves rotated Kontor architecture & animated clock/flag/skiff/crane/master
      batchArchitecture(model);
      inspectAndValidateSubtree(model.group, bankSet);
      model.animate(3.2, 21.25);
      expect(model.group.getObjectByName("clock-minute")?.rotation.z).toBeCloseTo(-Math.PI / 2, 4);
      expect(model.group.getObjectByName("clock-hour")?.rotation.z).toBeCloseTo((-9.25 * Math.PI) / 6, 4);
    }

    disposePaintedMaterialBank(mats);
  });

  it("rotates fishery hut across all 4 turns without moving jetty, boat or fisher and without overlaps", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const boatAlongs = [-0.5, 0, 0.5] as const;

    for (const boatAlong of boatAlongs) {
      const layout: FisheryModelLayout = { boatAlong, waterLocalY: -0.38, hasWater: true };
      const baseline = buildBuilding3D("fishery", 1, mats, 4, layout);
      const explicitZero = buildBuilding3D("fishery", 1, mats, 4, layout, 0);
      baseline.group.updateMatrixWorld(true);
      explicitZero.group.updateMatrixWorld(true);

      // Omitted shoreTurn preserves existing turn-0 art verbatim
      const baseBox = new THREE.Box3().setFromObject(baseline.group);
      const zeroBox = new THREE.Box3().setFromObject(explicitZero.group);
      expect(zeroBox.min.distanceTo(baseBox.min)).toBeLessThan(1e-5);
      expect(zeroBox.max.distanceTo(baseBox.max)).toBeLessThan(1e-5);

      const baseBoatPos = baseline.group.getObjectByName("fishery-boat")!.getWorldPosition(new THREE.Vector3());
      const baseFisherPos = baseline.group.getObjectByName("fishery-fisher")!.getWorldPosition(new THREE.Vector3());
      const zeroDoorPos = explicitZero.group.getObjectByName("fishery-door")!.getWorldPosition(new THREE.Vector3());
      expect(zeroDoorPos.x).toBeCloseTo(-0.42, 5);
      expect(zeroDoorPos.y).toBeCloseTo(0.24, 5);
      expect(zeroDoorPos.z).toBeCloseTo(0.22, 5);

      for (const turn of facings) {
        const model = buildBuilding3D("fishery", 1, mats, 4, layout, turn);
        inspectAndValidateSubtree(model.group, bankSet);

        const arch = model.group.getObjectByName("fishery-architecture")!;
        expect(arch).toBeDefined();
        expect(arch.rotation.y).toBeCloseTo(facingToYaw(turn), 5);

        const boat = model.group.getObjectByName("fishery-boat")!;
        const fisher = model.group.getObjectByName("fishery-fisher")!;
        const door = arch.getObjectByName("fishery-door")!;
        expect(boat).toBeDefined();
        expect(fisher).toBeDefined();
        expect(door).toBeDefined();
        expect(arch.getObjectByName("fishery-boat")).toBeUndefined();
        expect(arch.getObjectByName("fishery-fisher")).toBeUndefined();

        model.group.updateMatrixWorld(true);

        // Boat and fisher stay fixed on the water-facing (+Z) base
        const boatPos = boat.getWorldPosition(new THREE.Vector3());
        const fisherPos = fisher.getWorldPosition(new THREE.Vector3());
        expect(boatPos.distanceTo(baseBoatPos)).toBeLessThan(1e-5);
        expect(fisherPos.distanceTo(baseFisherPos)).toBeLessThan(1e-5);

        // Hut front door rotates to face the expected local direction relative to the water-facing base
        const [fx, fz] = expectedForward[turn];
        const pivotWorld = arch.getWorldPosition(new THREE.Vector3());
        const doorWorld = door.getWorldPosition(new THREE.Vector3());
        // Door is offset at (-0.18, 0.48) in hut local space, so its forward projection along [fx, fz] is +0.48
        const forwardProj = (doorWorld.x - pivotWorld.x) * fx + (doorWorld.z - pivotWorld.z) * fz;
        expect(forwardProj).toBeCloseTo(0.48, 3);

        // No overlap between rotated hut and fisher, boat, jetty, drying rack, or barrels
        const archBox = new THREE.Box3().setFromObject(arch);

        // Jetty occupies z >= 0.89; hut stays strictly landward of jetty, boat, and fisher
        expect(archBox.max.z).toBeLessThan(0.5);

        for (const t of [0, 1.4, 3.1]) {
          model.animate(t);
          model.group.updateMatrixWorld(true);
          const fisherBox = new THREE.Box3().setFromObject(fisher);
          const boatBox = new THREE.Box3().setFromObject(boat);
          expect(subtreeIntersectsBox(arch, fisherBox)).toBe(false);
          expect(subtreeIntersectsBox(arch, boatBox)).toBe(false);
        }

        // Drying rack & barrels on the east pier deck never intersect any hut mesh
        const rackAndBarrels = [
          new THREE.Box3(new THREE.Vector3(0.52, 0.24, -0.66), new THREE.Vector3(0.6, 0.9, 0.0)),
          new THREE.Box3(new THREE.Vector3(0.335, 0.24, 0.155), new THREE.Vector3(0.585, 0.52, 0.405)),
          new THREE.Box3(new THREE.Vector3(0.55, 0.24, 0.05), new THREE.Vector3(0.77, 0.48, 0.27)),
        ];
        for (const propBox of rackAndBarrels) {
          expect(subtreeIntersectsBox(arch, propBox)).toBe(false);
        }

        // Static batching preserves rotated hut geometry and animated boat/fisher
        batchArchitecture(model);
        inspectAndValidateSubtree(model.group, bankSet);
        model.animate(2.2);
        expect(model.group.getObjectByName("fishery-architecture")?.rotation.y).toBeCloseTo(facingToYaw(turn), 5);
        expect(model.group.getObjectByName("fishery-boat")?.visible).toBe(true);
      }
    }

    // Dry preview (hasWater: false) hides boat while still turning the hut across all 4 facings
    for (const turn of facings) {
      const dry = buildBuilding3D("fishery", 1, mats, 4, { boatAlong: 0.5, waterLocalY: -0.38, hasWater: false }, turn);
      expect(dry.group.getObjectByName("fishery-boat")?.visible).toBe(false);
      expect(dry.group.getObjectByName("fishery-architecture")?.rotation.y).toBeCloseTo(facingToYaw(turn), 5);
    }

    disposePaintedMaterialBank(mats);
  });
});
