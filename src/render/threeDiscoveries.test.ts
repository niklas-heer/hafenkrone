import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture, TownBlocks } from "./threeBatch.ts";
import { buildDiscovery3D } from "./threeDiscoveries.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

const DISCOVERY_SPECS: ReadonlyArray<{
  type: "school" | "library" | "observatory";
  footprint: 2 | 3;
  minHeight: number;
  expectedAnimatedNames: readonly string[];
}> = [
  {
    type: "school",
    footprint: 2,
    minHeight: 2.5,
    expectedAnimatedNames: [
      "school-bell",
      "school-vane",
      "school-garden-canopy",
      "school-butterflies",
    ],
  },
  {
    type: "library",
    footprint: 3,
    minHeight: 3.4,
    expectedAnimatedNames: [
      "library-lantern-finial",
      "library-banners",
      "library-globe",
      "library-courtyard-foliage",
    ],
  },
  {
    type: "observatory",
    footprint: 3,
    minHeight: 4.3,
    expectedAnimatedNames: [
      "observatory-dome",
      "observatory-shutter-left",
      "observatory-shutter-right",
      "observatory-telescope",
      "observatory-armillary",
      "observatory-anemometer",
    ],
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

describe("buildDiscovery3D", () => {
  it("returns null for unrecognized building types", () => {
    const mats = createPaintedMaterialBank();
    expect(buildDiscovery3D("", mats, 1)).toBeNull();
    expect(buildDiscovery3D("house", mats, 1)).toBeNull();
    expect(buildDiscovery3D("guildhall", mats, 2)).toBeNull();
    expect(buildDiscovery3D("SCHOOL", mats, 3)).toBeNull();
    expect(buildDiscovery3D("unknown_discovery", mats, 99)).toBeNull();
    disposePaintedMaterialBank(mats);
  });

  it("builds all three discovery models with valid geometry, footprints, bank materials, and iPad budgets", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);
    const heights = new Map<string, number>();

    for (const spec of DISCOVERY_SPECS) {
      const model = buildDiscovery3D(spec.type, mats, 17);
      expect(model, `${spec.type} should build`).not.toBeNull();
      if (!model) continue;

      model.group.updateMatrixWorld(true);

      let staticMeshCount = 0;
      let totalMeshCount = 0;
      let totalTriangles = 0;
      const staticBox = new THREE.Box3();
      const fullBox = new THREE.Box3();

      model.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        totalMeshCount++;

        const geo = mesh.geometry;
        const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
        const norm = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
        const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;

        expect(pos, `${spec.type}:${mesh.name} has position`).toBeDefined();
        expect(norm, `${spec.type}:${mesh.name} has normal`).toBeDefined();
        expect(uv, `${spec.type}:${mesh.name} has uv`).toBeDefined();
        expect(pos!.count).toBeGreaterThan(0);
        expect(norm!.count).toBe(pos!.count);
        expect(uv!.count).toBe(pos!.count);

        for (let i = 0; i < pos!.count; i++) {
          expect(Number.isFinite(pos!.getX(i))).toBe(true);
          expect(Number.isFinite(pos!.getY(i))).toBe(true);
          expect(Number.isFinite(pos!.getZ(i))).toBe(true);
          expect(Number.isFinite(norm!.getX(i))).toBe(true);
          expect(Number.isFinite(norm!.getY(i))).toBe(true);
          expect(Number.isFinite(norm!.getZ(i))).toBe(true);
        }

        expect(mesh.matrixWorld.determinant(), `${spec.type}:${mesh.name} positive det`).toBeGreaterThan(0);

        const tris = countTriangles(geo);
        expect(tris).toBeGreaterThan(0);
        totalTriangles += tris;

        const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of meshMats) {
          expect(bankSet.has(m), `${spec.type}:${mesh.name} uses PaintedMaterialBank`).toBe(true);
        }

        if (!obj.userData.ignorePick) {
          fullBox.expandByObject(mesh);
        }

        if (!hasAnimatedAncestor(obj)) {
          staticMeshCount++;
          expect(mesh.userData.architecture, `${spec.type}:${mesh.name} marked architecture`).toBe(true);
          staticBox.expandByObject(mesh);
        }
      });

      // iPad draw-call & triangle efficiency budgets
      expect(staticMeshCount, `${spec.type} static draw calls`).toBeGreaterThanOrEqual(4);
      expect(staticMeshCount, `${spec.type} static draw calls merged`).toBeLessThanOrEqual(18);
      expect(totalMeshCount, `${spec.type} total draw calls`).toBeLessThanOrEqual(34);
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

    // Clear architectural progression: school < library < observatory (dramatic capstone)
    expect(heights.get("library")!).toBeGreaterThan(heights.get("school")! + 0.5);
    expect(heights.get("observatory")!).toBeGreaterThan(heights.get("library")! + 0.5);

    disposePaintedMaterialBank(mats);
  });

  it("tags all animated roots, animates smoothly without mutating static nodes or shared materials", () => {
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

    for (const spec of DISCOVERY_SPECS) {
      const model = buildDiscovery3D(spec.type, mats, 11)!;

      for (const expectedName of spec.expectedAnimatedNames) {
        const animRoot = model.group.getObjectByName(expectedName);
        expect(animRoot, `${spec.type} animated root ${expectedName}`).toBeDefined();
        expect(animRoot!.userData.animated, `${spec.type}:${expectedName} userData.animated`).toBe(true);
      }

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

      let animatedChanged = false;
      for (const t of [0.15, 0.72, 1.85, 3.4, 5.1]) {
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

    for (const [mat, orig] of initialMatState) {
      expect(mat.opacity).toBe(orig.opacity);
      expect(mat.emissiveIntensity).toBe(orig.emissiveIntensity);
      expect(mat.color.getHex()).toBe(orig.colorHex);
    }

    disposePaintedMaterialBank(mats);
  });

  it("allocates no shared geometries across instances and is deterministic per seed", () => {
    const mats = createPaintedMaterialBank();

    for (const spec of DISCOVERY_SPECS) {
      const a = buildDiscovery3D(spec.type, mats, 42)!;
      const b = buildDiscovery3D(spec.type, mats, 42)!;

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

      const boxA = new THREE.Box3().setFromObject(a.group);
      const boxB = new THREE.Box3().setFromObject(b.group);
      expect(boxA.min.distanceTo(boxB.min)).toBeLessThan(1e-5);
      expect(boxA.max.distanceTo(boxB.max)).toBeLessThan(1e-5);
    }

    disposePaintedMaterialBank(mats);
  });

  it("integrates cleanly with batchArchitecture and TownBlocks district batching", () => {
    const mats = createPaintedMaterialBank();
    const town = new TownBlocks();

    for (let i = 0; i < DISCOVERY_SPECS.length; i++) {
      const spec = DISCOVERY_SPECS[i]!;
      const model = buildDiscovery3D(spec.type, mats, i + 1)!;
      batchArchitecture(model);
      model.group.position.set(i * 4, 0, 2);
      town.change(model.group, true);

      const archMeshes = model.group.children.filter((c) => c.userData.architecture);
      expect(archMeshes.length, `${spec.type} has batched architecture meshes`).toBeGreaterThan(0);
    }

    town.flush();
    expect(town.group.children.length).toBeGreaterThan(0);

    town.clear();
    disposePaintedMaterialBank(mats);
  });

  it("verifies signature mechanics: school bell & butterflies, library globe, and observatory opening dome & skyward telescope", () => {
    const mats = createPaintedMaterialBank();

    // School: bell swings & garden butterflies flutter and ignore raycast picking
    const school = buildDiscovery3D("school", mats, 3)!;
    const bell = school.group.getObjectByName("school-bell")!;
    school.animate(0);
    const bellZ0 = bell.rotation.z;
    school.animate(0.8);
    expect(Math.abs(bell.rotation.z - bellZ0)).toBeGreaterThan(0.05);

    const butterflies = school.group.getObjectByName("school-butterflies")!;
    let wingCount = 0;
    butterflies.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        wingCount++;
        expect(obj.userData.ignorePick).toBe(true);
      }
    });
    expect(wingCount).toBe(4);

    // Library: skylight finial and forecourt globe rotate steadily
    const library = buildDiscovery3D("library", mats, 5)!;
    const finial = library.group.getObjectByName("library-lantern-finial")!;
    const globe = library.group.getObjectByName("library-globe")!;
    library.animate(0);
    const finY0 = finial.rotation.y;
    const globeY0 = globe.children[0]!.rotation.y;
    library.animate(2.0);
    expect(Math.abs(finial.rotation.y - finY0)).toBeGreaterThan(0.5);
    expect(Math.abs(globe.children[0]!.rotation.y - globeY0)).toBeGreaterThan(0.8);

    // Observatory: twin copper shutters part symmetrically, dome slews, brass telescope points skyward, armillary turns
    const obs = buildDiscovery3D("observatory", mats, 7)!;
    const dome = obs.group.getObjectByName("observatory-dome")!;
    const shutterL = obs.group.getObjectByName("observatory-shutter-left")!;
    const shutterR = obs.group.getObjectByName("observatory-shutter-right")!;
    const telescope = obs.group.getObjectByName("observatory-telescope")!;
    const armillary = obs.group.getObjectByName("observatory-armillary")!;

    // Already dramatically open & skyward at t=0 (for hero thumbnail & instant readability)
    expect(shutterL.rotation.z).toBeGreaterThan(0.2);
    expect(shutterR.rotation.z).toBeLessThan(-0.2);
    expect(shutterL.rotation.z).toBeCloseTo(-shutterR.rotation.z, 5);
    expect(telescope.rotation.x).toBeLessThan(-0.6);

    const domeY0 = dome.rotation.y;
    const shutterL0 = shutterL.rotation.z;
    const scopeX0 = telescope.rotation.x;
    const armY0 = armillary.children[0]!.rotation.y;

    obs.animate(3.2);
    expect(Math.abs(dome.rotation.y - domeY0)).toBeGreaterThan(0.05);
    expect(Math.abs(shutterL.rotation.z - shutterL0)).toBeGreaterThan(0.02);
    expect(shutterL.rotation.z).toBeCloseTo(-shutterR.rotation.z, 5);
    expect(telescope.rotation.x).toBeLessThan(-0.6);
    expect(Math.abs(telescope.rotation.x - scopeX0)).toBeGreaterThan(0.02);
    expect(Math.abs(armillary.children[0]!.rotation.y - armY0)).toBeGreaterThan(1.0);

    disposePaintedMaterialBank(mats);
  });
});
