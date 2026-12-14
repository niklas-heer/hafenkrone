import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildIndustry3D } from "./threeIndustries.ts";
import { collectBankMaterials, createPaintedMaterialBank, disposePaintedMaterialBank } from "./threeTextures.ts";

const INDUSTRY_SPECS: ReadonlyArray<{
  type: string;
  footprint: 2 | 3;
  minHeight: number;
  expectedAnimatedNames: readonly string[];
}> = [
  {
    type: "grain_farm",
    footprint: 3,
    minHeight: 1.5,
    expectedAnimatedNames: ["grain_farm-wheat-sway", "grain_farm-hoist-sack"],
  },
  {
    type: "windmill",
    footprint: 2,
    minHeight: 2.5,
    expectedAnimatedNames: ["windmill-rotor", "windmill-vane"],
  },
  {
    type: "bakery",
    footprint: 2,
    minHeight: 2.0,
    expectedAnimatedNames: ["bakery-oven-flames", "industry-smoke"],
  },
  {
    type: "iron_mine",
    footprint: 2,
    minHeight: 1.3,
    expectedAnimatedNames: ["iron_mine-lantern", "iron_mine-winch", "iron_mine-ore-cart"],
  },
  {
    type: "smithy",
    footprint: 2,
    minHeight: 2.0,
    expectedAnimatedNames: ["smithy-hammer", "smithy-bellows", "industry-smoke"],
  },
  {
    type: "orchard",
    footprint: 3,
    minHeight: 1.2,
    expectedAnimatedNames: ["orchard-canopies", "orchard-motes"],
  },
  {
    type: "cider_press",
    footprint: 2,
    minHeight: 2.0,
    expectedAnimatedNames: ["cider_press-screw", "cider_press-stream"],
  },
  {
    type: "tavern",
    footprint: 2,
    minHeight: 2.0,
    expectedAnimatedNames: ["tavern-sign", "tavern-bunting", "industry-smoke"],
  },
  {
    type: "guildhall",
    footprint: 3,
    minHeight: 4.2,
    expectedAnimatedNames: ["guildhall-bell", "guildhall-vane", "guildhall-banners"],
  },
];

function hasAnimatedAncestor(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.animated === true) return true;
    cur = cur.parent;
  }
  return false;
}

function snapshotTransform(obj: THREE.Object3D): string {
  return [
    obj.visible ? "1" : "0",
    obj.position.x.toFixed(5),
    obj.position.y.toFixed(5),
    obj.position.z.toFixed(5),
    obj.rotation.x.toFixed(5),
    obj.rotation.y.toFixed(5),
    obj.rotation.z.toFixed(5),
    obj.scale.x.toFixed(5),
    obj.scale.y.toFixed(5),
    obj.scale.z.toFixed(5),
  ].join(",");
}

function countTriangles(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

describe("buildIndustry3D", () => {
  it("returns null for unknown building types", () => {
    const mats = createPaintedMaterialBank();
    expect(buildIndustry3D("", mats, 1)).toBeNull();
    expect(buildIndustry3D("house", mats, 1)).toBeNull();
    expect(buildIndustry3D("kontor", mats, 1)).toBeNull();
    expect(buildIndustry3D("unknown_factory", mats, 42)).toBeNull();
    expect(buildIndustry3D("GRAIN_FARM", mats, 7)).toBeNull();
    disposePaintedMaterialBank(mats);
  });

  it("builds all nine industry models with valid geometry, footprints, bank materials, and iPad draw-call budgets", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const heights = new Map<string, number>();

    for (const spec of INDUSTRY_SPECS) {
      const model = buildIndustry3D(spec.type, mats, 17);
      expect(model, `${spec.type} should build`).not.toBeNull();
      if (!model) continue;

      model.group.updateMatrixWorld(true);

      let staticMeshCount = 0;
      let totalTriangles = 0;
      const staticBox = new THREE.Box3();
      const fullBox = new THREE.Box3();

      model.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;

        const geo = mesh.geometry;
        const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
        const norm = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
        const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;

        expect(pos, `${spec.type}:${mesh.name} has position`).toBeDefined();
        expect(norm, `${spec.type}:${mesh.name} has normal`).toBeDefined();
        expect(uv, `${spec.type}:${mesh.name} has uv`).toBeDefined();
        expect(pos!.count).toBeGreaterThan(0);

        for (let i = 0; i < pos!.count; i++) {
          expect(Number.isFinite(pos!.getX(i))).toBe(true);
          expect(Number.isFinite(pos!.getY(i))).toBe(true);
          expect(Number.isFinite(pos!.getZ(i))).toBe(true);
          expect(Number.isFinite(norm!.getX(i))).toBe(true);
          expect(Number.isFinite(norm!.getY(i))).toBe(true);
          expect(Number.isFinite(norm!.getZ(i))).toBe(true);
        }

        const tris = countTriangles(geo);
        expect(tris).toBeGreaterThan(0);
        totalTriangles += tris;

        if (!obj.userData.ignorePick) {
          fullBox.expandByObject(mesh);
        }

        if (!hasAnimatedAncestor(obj)) {
          staticMeshCount++;
          staticBox.expandByObject(mesh);
          const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of meshMats) {
            expect(bankSet.has(m), `${spec.type}:${mesh.name} static mesh must use bank material`).toBe(
              true,
            );
          }
        }
      });

      // iPad draw-call & geometry efficiency budgets
      expect(staticMeshCount, `${spec.type} static draw calls`).toBeGreaterThan(2);
      expect(staticMeshCount, `${spec.type} static draw calls merged`).toBeLessThanOrEqual(18);
      expect(totalTriangles, `${spec.type} total triangles`).toBeLessThanOrEqual(8500);

      // Footprint grounding & bounds check (with slight eave overhang allowance)
      const halfLimit = spec.footprint * 0.5 + 0.14;
      expect(staticBox.min.x, `${spec.type} min.x`).toBeGreaterThanOrEqual(-halfLimit);
      expect(staticBox.max.x, `${spec.type} max.x`).toBeLessThanOrEqual(halfLimit);
      expect(staticBox.min.z, `${spec.type} min.z`).toBeGreaterThanOrEqual(-halfLimit);
      expect(staticBox.max.z, `${spec.type} max.z`).toBeLessThanOrEqual(halfLimit);
      expect(staticBox.min.y, `${spec.type} rests near y=0`).toBeGreaterThanOrEqual(-0.06);
      expect(staticBox.min.y, `${spec.type} touches ground`).toBeLessThanOrEqual(0.08);
      expect(fullBox.max.y, `${spec.type} height`).toBeGreaterThanOrEqual(spec.minHeight);

      heights.set(spec.type, fullBox.max.y);
    }

    // Guildhall must tower as the grand late-game centerpiece above all other industries
    const guildhallH = heights.get("guildhall")!;
    for (const [type, h] of heights) {
      if (type !== "guildhall") {
        expect(guildhallH, `guildhall taller than ${type}`).toBeGreaterThan(h);
      }
    }

    disposePaintedMaterialBank(mats);
  });

  it("tags every animated subtree root with userData.animated = true and never mutates static nodes or shared materials", () => {
    const mats = createPaintedMaterialBank();
    const initialMatState = new Map<
      THREE.MeshStandardMaterial,
      { opacity: number; emissiveIntensity: number; colorHex: number }
    >();
    for (const mat of Object.values(mats) as THREE.MeshStandardMaterial[]) {
      initialMatState.set(mat, {
        opacity: mat.opacity,
        emissiveIntensity: mat.emissiveIntensity,
        colorHex: mat.color.getHex(),
      });
    }

    for (const spec of INDUSTRY_SPECS) {
      const model = buildIndustry3D(spec.type, mats, 9);
      expect(model).not.toBeNull();
      if (!model) continue;

      // Expected animated roots exist and are tagged userData.animated = true
      for (const expectedName of spec.expectedAnimatedNames) {
        const animRoot = model.group.getObjectByName(expectedName);
        expect(animRoot, `${spec.type} animated root ${expectedName}`).toBeDefined();
        expect(animRoot!.userData.animated, `${spec.type}:${expectedName} userData.animated`).toBe(true);
      }

      // Snapshot all static objects before animation
      const staticBefore = new Map<THREE.Object3D, string>();
      const animatedBefore = new Map<THREE.Object3D, string>();
      model.group.traverse((obj) => {
        if (hasAnimatedAncestor(obj)) {
          animatedBefore.set(obj, snapshotTransform(obj));
        } else {
          staticBefore.set(obj, snapshotTransform(obj));
        }
      });

      expect(animatedBefore.size, `${spec.type} has animated nodes`).toBeGreaterThan(0);

      // Step through several timestamps (including hammer impact window & full cycles)
      let animatedChanged = false;
      for (const t of [0.12, 0.55, 1.37, 2.85, 4.42]) {
        model.animate(t);
        for (const [obj, before] of staticBefore) {
          expect(
            snapshotTransform(obj),
            `${spec.type} static node ${obj.name} mutated at t=${t}`,
          ).toBe(before);
        }
        for (const [obj, before] of animatedBefore) {
          if (snapshotTransform(obj) !== before) {
            animatedChanged = true;
          }
        }
      }

      expect(animatedChanged, `${spec.type} animates its tagged subtrees`).toBe(true);
    }

    // Verify no shared bank material was mutated
    for (const [mat, orig] of initialMatState) {
      expect(mat.opacity).toBe(orig.opacity);
      expect(mat.emissiveIntensity).toBe(orig.emissiveIntensity);
      expect(mat.color.getHex()).toBe(orig.colorHex);
    }

    disposePaintedMaterialBank(mats);
  });

  it("allocates no global mutable shared geometries between separate model instances", () => {
    const mats = createPaintedMaterialBank();

    for (const spec of INDUSTRY_SPECS) {
      const a = buildIndustry3D(spec.type, mats, 42)!;
      const b = buildIndustry3D(spec.type, mats, 42)!;

      const geosA = new Set<THREE.BufferGeometry>();
      a.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry) geosA.add(m.geometry);
      });

      b.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry) {
          expect(
            geosA.has(m.geometry),
            `${spec.type} must not share BufferGeometry across instances`,
          ).toBe(false);
        }
      });

      // Deterministic bounding box across repeated builds with the same seed
      const boxA = new THREE.Box3().setFromObject(a.group);
      const boxB = new THREE.Box3().setFromObject(b.group);
      expect(boxA.min.distanceTo(boxB.min)).toBeLessThan(1e-5);
      expect(boxA.max.distanceTo(boxB.max)).toBeLessThan(1e-5);
    }

    disposePaintedMaterialBank(mats);
  });

  it("verifies signature mechanics: windmill rotor turns cleanly and smoke puffs ignore picking", () => {
    const mats = createPaintedMaterialBank();

    const windmill = buildIndustry3D("windmill", mats, 3)!;
    const rotor = windmill.group.getObjectByName("windmill-rotor")!;
    windmill.animate(0);
    const z0 = rotor.rotation.z;
    windmill.animate(1.5);
    expect(Math.abs(rotor.rotation.z - z0)).toBeGreaterThan(1.0);

    for (const smokyType of ["bakery", "smithy", "tavern"]) {
      const model = buildIndustry3D(smokyType, mats, 5)!;
      const smokeRoot = model.group.getObjectByName("industry-smoke")!;
      let puffCount = 0;
      smokeRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          puffCount++;
          expect(obj.userData.ignorePick, `${smokyType} smoke puff ignorePick`).toBe(true);
        }
      });
      expect(puffCount).toBeGreaterThanOrEqual(3);
    }

    disposePaintedMaterialBank(mats);
  });
});
