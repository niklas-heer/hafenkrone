import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture, TownBlocks } from "./threeBatch.ts";
import { buildGarden3D } from "./threeGardens.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

interface GardenSpec {
  readonly type: "rose_garden" | "linden" | "fountain";
  readonly footprint: 1 | 2;
  readonly maxTriangles: number;
  readonly minHeight: number;
  readonly requiresNightGlow: boolean;
  readonly expectedAnimatedNames: readonly string[];
}

const GARDEN_SPECS: readonly GardenSpec[] = [
  {
    type: "rose_garden",
    footprint: 1,
    maxTriangles: 1800,
    minHeight: 0.85,
    requiresNightGlow: false,
    expectedAnimatedNames: ["rose_garden-butterfly"],
  },
  {
    type: "linden",
    footprint: 1,
    maxTriangles: 1800,
    minHeight: 1.35,
    requiresNightGlow: true,
    expectedAnimatedNames: ["linden-canopy"],
  },
  {
    type: "fountain",
    footprint: 2,
    maxTriangles: 3500,
    minHeight: 1.3,
    requiresNightGlow: true,
    expectedAnimatedNames: ["fountain-jets", "fountain-droplets", "fountain-ripples"],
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

function countTriangles(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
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

function snapshotAllTransforms(root: THREE.Object3D): string {
  const rows: string[] = [];
  root.traverse((obj) => {
    rows.push(`${obj.name}:${snapshotTransform(obj)}`);
  });
  return rows.join("|");
}

function materialTriSignature(group: THREE.Group): string {
  const counts = new Map<string, number>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
    const std = mat as THREE.MeshStandardMaterial;
    const key = `${std.color.getHexString()}:${std.roughness.toFixed(2)}:${std.metalness.toFixed(2)}`;
    counts.set(key, (counts.get(key) ?? 0) + countTriangles(mesh.geometry));
  });
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => `${k}=${v}`)
    .join(";");
}

describe("buildGarden3D", () => {
  it("returns null for unrecognized garden types", () => {
    const mats = createPaintedMaterialBank();
    expect(buildGarden3D("", mats, 1)).toBeNull();
    expect(buildGarden3D("house", mats, 1)).toBeNull();
    expect(buildGarden3D("ROSE_GARDEN", mats, 2)).toBeNull();
    expect(buildGarden3D("park", mats, 3)).toBeNull();
    expect(buildGarden3D("unknown_garden", mats, 99)).toBeNull();
    disposePaintedMaterialBank(mats);
  });

  it("builds valid geometry from PaintedMaterialBank within mobile triangle and draw budgets", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    for (const spec of GARDEN_SPECS) {
      const model = buildGarden3D(spec.type, mats, 7);
      expect(model, `${spec.type} builds`).not.toBeNull();
      if (!model) continue;

      model.group.updateMatrixWorld(true);

      let totalTriangles = 0;
      let staticMeshes = 0;
      let dynamicMeshes = 0;
      let nightGlowMeshes = 0;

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
        expect(norm!.count).toBe(pos!.count);
        expect(uv!.count).toBe(pos!.count);

        for (let i = 0; i < pos!.count; i++) {
          expect(Number.isFinite(pos!.getX(i))).toBe(true);
          expect(Number.isFinite(pos!.getY(i))).toBe(true);
          expect(Number.isFinite(pos!.getZ(i))).toBe(true);
          expect(Number.isFinite(norm!.getX(i))).toBe(true);
          expect(Number.isFinite(norm!.getY(i))).toBe(true);
          expect(Number.isFinite(norm!.getZ(i))).toBe(true);
          expect(Number.isFinite(uv!.getX(i))).toBe(true);
          expect(Number.isFinite(uv!.getY(i))).toBe(true);
        }

        expect(mesh.matrixWorld.determinant(), `${spec.type}:${mesh.name} positive det`).toBeGreaterThan(0);

        const tris = countTriangles(geo);
        expect(tris, `${spec.type}:${mesh.name} has triangles`).toBeGreaterThan(0);
        totalTriangles += tris;

        const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of meshMats) {
          expect(bankSet.has(m), `${spec.type}:${mesh.name} uses shared PaintedMaterialBank`).toBe(true);
          if (m === mats.windowGlow) nightGlowMeshes++;
        }

        if (hasAnimatedAncestor(obj)) {
          dynamicMeshes++;
          expect(mesh.userData.architecture, `${spec.type}:${mesh.name} not static`).not.toBe(true);
        } else {
          staticMeshes++;
          expect(mesh.userData.architecture, `${spec.type}:${mesh.name} marked architecture`).toBe(true);
        }
      });

      expect(totalTriangles, `${spec.type} triangles < ${spec.maxTriangles}`).toBeLessThan(spec.maxTriangles);
      expect(staticMeshes, `${spec.type} has batched static meshes`).toBeGreaterThanOrEqual(4);
      expect(dynamicMeshes, `${spec.type} dynamic draws in 1..3`).toBeGreaterThanOrEqual(1);
      expect(dynamicMeshes, `${spec.type} dynamic draws in 1..3`).toBeLessThanOrEqual(3);

      if (spec.requiresNightGlow) {
        expect(nightGlowMeshes, `${spec.type} includes warm windowGlow lantern`).toBeGreaterThan(0);
      }
    }

    disposePaintedMaterialBank(mats);
  });

  it("stays strictly inside its tile footprint across all 4 cardinal turns and animation phases", () => {
    const mats = createPaintedMaterialBank();
    const phases = [0, 0.45, 1.37, 2.85, 4.9, 7.6];

    for (const spec of GARDEN_SPECS) {
      const halfLimit = spec.footprint * 0.5;
      for (const seed of [0, 1, 2, 19]) {
        const model = buildGarden3D(spec.type, mats, seed)!;
        for (let turn = 0; turn < 4; turn++) {
          model.group.rotation.y = (turn * Math.PI) / 2;
          for (const t of phases) {
            model.animate(t);
            model.group.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(model.group);
            expect(box.min.x, `${spec.type} seed=${seed} turn=${turn} t=${t} min.x`).toBeGreaterThanOrEqual(
              -halfLimit,
            );
            expect(box.max.x, `${spec.type} seed=${seed} turn=${turn} t=${t} max.x`).toBeLessThanOrEqual(
              halfLimit,
            );
            expect(box.min.z, `${spec.type} seed=${seed} turn=${turn} t=${t} min.z`).toBeGreaterThanOrEqual(
              -halfLimit,
            );
            expect(box.max.z, `${spec.type} seed=${seed} turn=${turn} t=${t} max.z`).toBeLessThanOrEqual(
              halfLimit,
            );
            expect(box.min.y, `${spec.type} grounded near y=0`).toBeGreaterThanOrEqual(-0.02);
            expect(box.min.y, `${spec.type} touches ground`).toBeLessThanOrEqual(0.05);
            expect(box.max.y, `${spec.type} readable silhouette height`).toBeGreaterThanOrEqual(
              spec.minHeight,
            );
          }
        }
      }
    }

    disposePaintedMaterialBank(mats);
  });

  it("batches cleanly into TownBlocks leaving only 1-3 dynamic layer-0 draws per building", () => {
    const mats = createPaintedMaterialBank();
    const town = new TownBlocks();
    const models = GARDEN_SPECS.map((spec, idx) => {
      const model = buildGarden3D(spec.type, mats, idx + 3)!;
      batchArchitecture(model);
      model.group.position.set(idx * 3, 0, 1);
      town.change(model.group, true);
      return { spec, model };
    });

    town.flush();
    expect(town.group.children.length, "TownBlocks builds district static meshes").toBeGreaterThan(0);

    const layer0 = new THREE.Layers();
    layer0.set(0);

    for (const { spec, model } of models) {
      let remainingDynamicDraws = 0;
      let movedStaticDraws = 0;
      model.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.layers.test(layer0)) {
          remainingDynamicDraws++;
          expect(hasAnimatedAncestor(mesh), `${spec.type} layer-0 draw is animated`).toBe(true);
        } else {
          movedStaticDraws++;
          expect(mesh.userData.architecture, `${spec.type} moved draw is architecture`).toBe(true);
        }
      });

      expect(movedStaticDraws, `${spec.type} static meshes merged into TownBlocks`).toBeGreaterThan(0);
      expect(remainingDynamicDraws, `${spec.type} post-merge dynamic draws >= 1`).toBeGreaterThanOrEqual(1);
      expect(remainingDynamicDraws, `${spec.type} post-merge dynamic draws <= 3`).toBeLessThanOrEqual(3);

      // Animated subtrees still animate cleanly after batchArchitecture + TownBlocks merge
      model.animate(0);
      const snap0 = snapshotAllTransforms(model.group);
      model.animate(1.6);
      expect(snapshotAllTransforms(model.group), `${spec.type} stays animated post-batch`).not.toBe(snap0);
    }

    town.clear();
    disposePaintedMaterialBank(mats);
  });

  it("animates deterministically from time only, holds completely still on pause, and leaves shared materials untouched", () => {
    const mats = createPaintedMaterialBank();
    const origMatState = new Map<
      THREE.MeshStandardMaterial,
      { colorHex: number; opacity: number; emissiveIntensity: number }
    >();
    for (const m of Object.values(mats) as THREE.MeshStandardMaterial[]) {
      origMatState.set(m, {
        colorHex: m.color.getHex(),
        opacity: m.opacity,
        emissiveIntensity: m.emissiveIntensity,
      });
    }

    for (const spec of GARDEN_SPECS) {
      const model = buildGarden3D(spec.type, mats, 5)!;

      for (const animName of spec.expectedAnimatedNames) {
        const node = model.group.getObjectByName(animName);
        expect(node, `${spec.type} has animated root ${animName}`).toBeDefined();
        expect(node!.userData.animated, `${spec.type}:${animName} tagged animated`).toBe(true);
      }

      const staticBefore = new Map<THREE.Object3D, string>();
      const animatedBefore = new Map<THREE.Object3D, string>();
      model.group.traverse((obj) => {
        if (hasAnimatedAncestor(obj)) animatedBefore.set(obj, snapshotTransform(obj));
        else staticBefore.set(obj, snapshotTransform(obj));
      });

      model.animate(0);
      const snap0 = snapshotAllTransforms(model.group);

      // Motion over time without touching static nodes
      let anyMoved = false;
      for (const t of [0.25, 0.9, 2.15, 3.8]) {
        model.animate(t);
        for (const [obj, before] of staticBefore) {
          expect(snapshotTransform(obj), `${spec.type} static ${obj.name} unchanged at t=${t}`).toBe(before);
        }
        for (const [obj, before] of animatedBefore) {
          if (snapshotTransform(obj) !== before) anyMoved = true;
        }
      }
      expect(anyMoved, `${spec.type} visibly animates tagged groups`).toBe(true);

      // Animation pause: holding timeSec constant produces identical transforms with zero drift
      model.animate(2.15);
      const pausedSnap = snapshotAllTransforms(model.group);
      model.animate(2.15);
      model.animate(2.15);
      expect(snapshotAllTransforms(model.group), `${spec.type} stays frozen when paused`).toBe(pausedSnap);

      // Pure time-only determinism: jumping back to t=0 matches initial pose exactly
      model.animate(0);
      expect(snapshotAllTransforms(model.group), `${spec.type} deterministic return to t=0`).toBe(snap0);

      // Non-finite time falls back cleanly to t=0 without NaN
      model.animate(Number.NaN);
      expect(snapshotAllTransforms(model.group), `${spec.type} NaN time safe fallback`).toBe(snap0);
    }

    for (const [m, orig] of origMatState) {
      expect(m.color.getHex()).toBe(orig.colorHex);
      expect(m.opacity).toBe(orig.opacity);
      expect(m.emissiveIntensity).toBe(orig.emissiveIntensity);
    }

    disposePaintedMaterialBank(mats);
  });

  it("allocates isolated geometries per instance and gives each garden type and seed a distinct look", () => {
    const mats = createPaintedMaterialBank();
    const typeSigs = new Set<string>();

    for (const spec of GARDEN_SPECS) {
      const a = buildGarden3D(spec.type, mats, 10)!;
      const b = buildGarden3D(spec.type, mats, 10)!;
      const c = buildGarden3D(spec.type, mats, 11)!;

      // No shared BufferGeometry across separate builds
      const geosA = new Set<THREE.BufferGeometry>();
      a.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) geosA.add(m.geometry);
      });
      b.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          expect(geosA.has(m.geometry), `${spec.type} must not share BufferGeometry`).toBe(false);
        }
      });

      // Deterministic for identical seedId
      const boxA = new THREE.Box3().setFromObject(a.group);
      const boxB = new THREE.Box3().setFromObject(b.group);
      expect(boxA.min.distanceTo(boxB.min)).toBeLessThan(1e-5);
      expect(boxA.max.distanceTo(boxB.max)).toBeLessThan(1e-5);
      expect(materialTriSignature(a.group)).toBe(materialTriSignature(b.group));

      // Distinct seeded look across different seedId values (palette / orientation / animation phase)
      const sigA = materialTriSignature(a.group);
      const sigC = materialTriSignature(c.group);
      a.animate(0);
      c.animate(0);
      const poseDiff = snapshotAllTransforms(a.group) !== snapshotAllTransforms(c.group);
      const boxC = new THREE.Box3().setFromObject(c.group);
      const geomDiff =
        sigA !== sigC ||
        boxA.min.distanceTo(boxC.min) > 1e-4 ||
        boxA.max.distanceTo(boxC.max) > 1e-4;
      expect(poseDiff || geomDiff, `${spec.type} varies subtly across seeds`).toBe(true);

      typeSigs.add(sigA);
    }

    // All three park types have completely distinct silhouettes & material signatures
    expect(typeSigs.size).toBe(3);

    disposePaintedMaterialBank(mats);
  });
});
