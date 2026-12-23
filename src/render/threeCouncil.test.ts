import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture } from "./threeBatch.ts";
import {
  buildCouncilLandmark,
  COUNCIL_THREADS,
  type CouncilChoice,
  type CouncilThread,
} from "./threeCouncil.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

/** People bring their own clothes and are always drawn in full detail, so they are counted apart. */
function partOfPerson(mesh: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (o.userData.isVillager) return !(mesh.name.endsWith("-tool") || /-tool-/.test(mesh.name));
  return false;
}

function countTriangles(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

function measureModel(group: THREE.Group): {
  meshCount: number;
  triangles: number;
  box: THREE.Box3;
  materialTriSignature: string;
  windowGlowTriangles: number;
} {
  group.updateMatrixWorld(true);
  let meshCount = 0;
  let triangles = 0;
  let windowGlowTriangles = 0;
  const box = new THREE.Box3();
  const matTris = new Map<string, number>();

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount++;
    const tris = countTriangles(mesh.geometry);
    triangles += tris;
    box.expandByObject(mesh);

    const mat = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
    const std = mat as THREE.MeshStandardMaterial;
    if (std.emissiveIntensity > 0.3 && std.emissive.getHex() !== 0) {
      windowGlowTriangles += tris;
    }
    const key = `${std.color.getHexString()}:${std.roughness.toFixed(2)}:${std.metalness.toFixed(2)}`;
    matTris.set(key, (matTris.get(key) ?? 0) + tris);
  });

  const materialTriSignature = [...matTris.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => `${k}=${v}`)
    .join("|");

  return { meshCount, triangles, box, materialTriSignature, windowGlowTriangles };
}

function snapshotAllTransforms(group: THREE.Object3D): string {
  const rows: string[] = [];
  group.traverse((obj) => {
    rows.push(
      [
        obj.name,
        obj.position.x.toFixed(5),
        obj.position.y.toFixed(5),
        obj.position.z.toFixed(5),
        obj.rotation.x.toFixed(5),
        obj.rotation.y.toFixed(5),
        obj.rotation.z.toFixed(5),
        obj.scale.x.toFixed(5),
        obj.scale.y.toFixed(5),
        obj.scale.z.toFixed(5),
      ].join(","),
    );
  });
  return rows.join(";");
}

describe("buildCouncilLandmark", () => {
  it("builds valid, tightly-budgeted, strictly-bounded geometry from the shared bank for all 24 variants", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    for (const thread of COUNCIL_THREADS) {
      for (let level = 1; level <= 4; level++) {
        for (const choice of [0, 1] as const satisfies readonly CouncilChoice[]) {
          const model = buildCouncilLandmark(mats, thread, level, choice);
          const label = `${thread}:L${level}:C${choice}`;

          let meshCount = 0;
          let totalTriangles = 0;
          let glowMeshes = 0;
          let staticBatchMeshes = 0;
          const people: THREE.Mesh[] = [];

          model.group.updateMatrixWorld(true);
          model.group.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            if (partOfPerson(mesh)) {
              people.push(mesh);
              return;
            }
            meshCount++;
            if (mesh.name.startsWith(`${thread}-static-`)) staticBatchMeshes++;

            const geo = mesh.geometry;
            const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
            const norm = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
            const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;

            expect(pos, `${label}:${mesh.name} position`).toBeDefined();
            expect(norm, `${label}:${mesh.name} normal`).toBeDefined();
            expect(uv, `${label}:${mesh.name} uv`).toBeDefined();
            expect(pos!.count).toBeGreaterThan(0);
            expect(norm!.count).toBe(pos!.count);
            expect(uv!.count).toBe(pos!.count);

            let nonFiniteVerts = 0;
            for (let i = 0; i < pos!.count; i++) {
              if (
                !Number.isFinite(pos!.getX(i)) ||
                !Number.isFinite(pos!.getY(i)) ||
                !Number.isFinite(pos!.getZ(i)) ||
                !Number.isFinite(norm!.getX(i)) ||
                !Number.isFinite(norm!.getY(i)) ||
                !Number.isFinite(norm!.getZ(i)) ||
                !Number.isFinite(uv!.getX(i)) ||
                !Number.isFinite(uv!.getY(i))
              ) {
                nonFiniteVerts++;
              }
            }
            expect(nonFiniteVerts, `${label}:${mesh.name} finite pos/norm/uv`).toBe(0);

            expect(mesh.matrixWorld.determinant(), `${label}:${mesh.name} det > 0`).toBeGreaterThan(0);

            const tris = countTriangles(geo);
            expect(tris, `${label}:${mesh.name} tris > 0`).toBeGreaterThan(0);
            totalTriangles += tris;

            const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of meshMats) {
              expect(bankSet.has(m), `${label}:${mesh.name} uses shared bank material`).toBe(true);
              if (m === mats.windowGlow) glowMeshes++;
            }
          });

          // Luminous warm details at dusk/night
          expect(glowMeshes, `${label} includes mats.windowGlow`).toBeGreaterThan(0);

          // At most a dozen of these stand at the harbour. Fine parts are left out in the overview.
          expect(people.length, `${label} meshes of people`).toBeLessThanOrEqual(2 * 6);
          expect(new Set(people.map((p) => p.material)).size).toBe(people.length / 6);
          expect(staticBatchMeshes, `${label} static batch meshes`).toBeGreaterThan(3);
          expect(staticBatchMeshes, `${label} static batch capped`).toBeLessThanOrEqual(24);
          expect(meshCount, `${label} draw calls`).toBeLessThan(48);
          expect(totalTriangles, `${label} triangles`).toBeLessThanOrEqual(56_000);

          // Bounds & below-waterline grounding across wave/animation phases
          for (const t of [0, 0.75, 1.9, 3.85, 6.2]) {
            model.animate(t);
            model.group.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(model.group);
            expect(box.min.x, `${label} t=${t} min.x`).toBeGreaterThanOrEqual(-1.9);
            expect(box.max.x, `${label} t=${t} max.x`).toBeLessThanOrEqual(1.9);
            expect(box.min.z, `${label} t=${t} min.z`).toBeGreaterThanOrEqual(-1.9);
            expect(box.max.z, `${label} t=${t} max.z`).toBeLessThanOrEqual(1.9);
            expect(box.min.y, `${label} t=${t} grounded below y=0`).toBeLessThan(-0.15);
            expect(box.max.y, `${label} t=${t} visible above water`).toBeGreaterThan(1.1);
          }
        }
      }
    }

    disposePaintedMaterialBank(mats);
  });

  it("grows distinctly across all 4 stages for each landmark thread", () => {
    const mats = createPaintedMaterialBank();

    for (const thread of COUNCIL_THREADS) {
      const stages = [1, 2, 3, 4].map((level) => {
        const model = buildCouncilLandmark(mats, thread, level, 0);
        return { level, model, ...measureModel(model.group) };
      });

      for (let i = 1; i < stages.length; i++) {
        const prev = stages[i - 1]!;
        const cur = stages[i]!;
        // Some levels add width, others a tower. None of them shrinks.
        const size = (m: typeof cur): number => { const v = m.box.getSize(new THREE.Vector3()); return v.x * v.y * v.z; };
        expect(size(cur), `${thread} L${cur.level} not smaller than L${prev.level}`).toBeGreaterThan(size(prev) * 0.98);
        expect(cur.triangles, `${thread} L${cur.level} richer than L${prev.level}`).toBeGreaterThan(
          prev.triangles + 100,
        );
      }

      // The last level stands clearly above the first.
      expect(stages[3]!.box.max.y, `${thread} L4 grand height`).toBeGreaterThan(stages[0]!.box.max.y + 1);
    }

    // Verify specific progressive architectural landmarks unlock at expected stages
    const g1 = buildCouncilLandmark(mats, "garden", 1, 0).group;
    const g3 = buildCouncilLandmark(mats, "garden", 3, 0).group;
    const g4 = buildCouncilLandmark(mats, "garden", 4, 0).group;
    expect(g1.getObjectByName("garden-fountain-jets")).toBeDefined();
    expect(g1.getObjectByName("garden-flags")).toBeUndefined();
    expect(g1.getObjectByName("garden-cupola-finial")).toBeUndefined();
    expect(g3.getObjectByName("garden-flags")).toBeDefined();
    expect(g3.getObjectByName("garden-cupola-finial")).toBeDefined();
    expect(g3.getObjectByName("garden-lotus-floats")).toBeUndefined();
    expect(g4.getObjectByName("garden-lotus-floats")).toBeDefined();

    const c1 = buildCouncilLandmark(mats, "craft", 1, 0).group;
    const c2 = buildCouncilLandmark(mats, "craft", 2, 0).group;
    const c3 = buildCouncilLandmark(mats, "craft", 3, 0).group;
    const c4 = buildCouncilLandmark(mats, "craft", 4, 0).group;
    expect(c1.getObjectByName("craft-clockwork")).toBeDefined();
    expect(c1.getObjectByName("craft-clock-hands")).toBeUndefined();
    expect(c2.getObjectByName("craft-clock-hands")).toBeDefined();
    expect(c2.getObjectByName("craft-bell")).toBeUndefined();
    expect(c3.getObjectByName("craft-bell")).toBeDefined();
    expect(c2.getObjectByName("craft-automaton-lead")).toBeUndefined();
    expect(c3.getObjectByName("craft-automaton-lead")).toBeDefined();
    expect(c3.getObjectByName("craft-spire-orrery")).toBeUndefined();
    expect(c4.getObjectByName("craft-automaton-partner")).toBeDefined();
    expect(c4.getObjectByName("craft-spire-orrery")).toBeDefined();
    expect(c4.getObjectByName("craft-supply-skiff")).toBeDefined();

    const s1 = buildCouncilLandmark(mats, "sail", 1, 0).group;
    const s3 = buildCouncilLandmark(mats, "sail", 3, 0).group;
    const s4 = buildCouncilLandmark(mats, "sail", 4, 0).group;
    expect(s1.getObjectByName("sail-yacht")).toBeDefined();
    expect(s1.getObjectByName("sail-semaphore-left")).toBeUndefined();
    expect(s3.getObjectByName("sail-semaphore-left")).toBeDefined();
    expect(s3.getObjectByName("sail-channel-buoy")).toBeUndefined();
    expect(s4.getObjectByName("sail-signal-beacon")).toBeDefined();
    expect(s4.getObjectByName("sail-channel-buoy")).toBeDefined();

    disposePaintedMaterialBank(mats);
  });

  it("produces visually distinct builds across threads and across choice 0 vs choice 1", () => {
    const mats = createPaintedMaterialBank();
    const threadSigs = new Set<string>();

    for (const thread of COUNCIL_THREADS) {
      for (let level = 1; level <= 4; level++) {
        const m0 = measureModel(buildCouncilLandmark(mats, thread, level, 0).group);
        const m1 = measureModel(buildCouncilLandmark(mats, thread, level, 1).group);
        expect(
          m0.materialTriSignature,
          `${thread} L${level} choice 0 differs from choice 1`,
        ).not.toBe(m1.materialTriSignature);
      }
      threadSigs.add(measureModel(buildCouncilLandmark(mats, thread, 4, 0).group).materialTriSignature);
    }

    expect(threadSigs.size).toBe(3);

    // Out-of-range level and non-finite inputs clamp safely without throwing
    expect(() => buildCouncilLandmark(mats, "garden", 0, 0)).not.toThrow();
    expect(() => buildCouncilLandmark(mats, "craft", 99, 1)).not.toThrow();
    expect(() => buildCouncilLandmark(mats, "sail", Number.NaN, 0)).not.toThrow();

    disposePaintedMaterialBank(mats);
  });

  it("animates deterministically from supplied time only without mutating shared materials", () => {
    const mats = createPaintedMaterialBank();
    const matBefore = new Map<
      THREE.MeshStandardMaterial,
      { colorHex: number; opacity: number; emissiveIntensity: number }
    >();
    for (const m of Object.values(mats) as THREE.MeshStandardMaterial[]) {
      matBefore.set(m, {
        colorHex: m.color.getHex(),
        opacity: m.opacity,
        emissiveIntensity: m.emissiveIntensity,
      });
    }

    // Check determinism and kinetic motion for every thread at Level 4
    const threadChecks: Record<CouncilThread, (g: THREE.Group) => number[]> = {
      garden: (g) => [
        g.getObjectByName("garden-flag")!.rotation.y,
        g.getObjectByName("garden-cupola-finial")!.rotation.y,
        g.getObjectByName("garden-lotus-floats")!.position.y,
      ],
      craft: (g) => [
        g.getObjectByName("craft-wheel-0")!.rotation.z,
        g.getObjectByName("craft-wheel-1")!.rotation.z,
        g.getObjectByName("craft-pendulum")!.rotation.z,
        g.getObjectByName("craft-clock-hands")!.children[0]!.children[0]!.rotation.z,
        g.getObjectByName("craft-bell")!.rotation.z,
        g.getObjectByName("craft-automaton-lead")!.position.x,
        g.getObjectByName("craft-spire-orrery")!.rotation.y,
        g.getObjectByName("craft-supply-skiff")!.position.y,
      ],
      sail: (g) => [
        g.getObjectByName("sail-yacht")!.position.y,
        g.getObjectByName("sail-yacht-pennant")!.rotation.y,
        g.getObjectByName("sail-semaphore-left")!.rotation.z,
        g.getObjectByName("sail-signal-beacon")!.rotation.y,
        g.getObjectByName("sail-channel-buoy")!.position.y,
      ],
    };

    for (const thread of COUNCIL_THREADS) {
      const model = buildCouncilLandmark(mats, thread, 4, 1);

      model.animate(0);
      const snap0 = snapshotAllTransforms(model.group);
      const vals0 = threadChecks[thread](model.group);

      model.animate(1.73);
      const snap1 = snapshotAllTransforms(model.group);
      const vals1 = threadChecks[thread](model.group);
      expect(snap1, `${thread} animates between t=0 and t=1.73`).not.toBe(snap0);

      for (let i = 0; i < vals0.length; i++) {
        expect(Math.abs(vals1[i]! - vals0[i]!), `${thread} animated channel #${i}`).toBeGreaterThan(
          0.004,
        );
      }

      // Meshing gears on craft spin in opposite directions
      if (thread === "craft") {
        const d0 = vals1[0]! - vals0[0]!;
        const d1 = vals1[1]! - vals0[1]!;
        expect(d0 * d1, "adjacent craft gears counter-rotate").toBeLessThan(0);
      }

      // Pure time-only determinism: jumping back yields exact identical transforms
      model.animate(0);
      expect(snapshotAllTransforms(model.group)).toBe(snap0);
      model.animate(1.73);
      expect(snapshotAllTransforms(model.group)).toBe(snap1);

      // Non-finite time falls back safely to t=0 without NaNs
      model.animate(Number.NaN);
      expect(snapshotAllTransforms(model.group)).toBe(snap0);
    }

    // Shared material bank stays completely untouched
    for (const [m, orig] of matBefore) {
      expect(m.color.getHex()).toBe(orig.colorHex);
      expect(m.opacity).toBe(orig.opacity);
      expect(m.emissiveIntensity).toBe(orig.emissiveIntensity);
    }

    disposePaintedMaterialBank(mats);
  });

  it("allocates isolated geometries per instance and stays compatible with batchArchitecture", () => {
    const mats = createPaintedMaterialBank();

    for (const thread of COUNCIL_THREADS) {
      const a = buildCouncilLandmark(mats, thread, 4, 0);
      const b = buildCouncilLandmark(mats, thread, 4, 0);

      const geosA = new Set<THREE.BufferGeometry>();
      a.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) geosA.add(m.geometry);
      });
      b.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          expect(geosA.has(m.geometry), `${thread} must not share BufferGeometry`).toBe(false);
        }
      });

      // Running batchArchitecture preserves animated subtrees
      batchArchitecture(a);
      a.animate(0);
      const snap0 = snapshotAllTransforms(a.group);
      a.animate(2.4);
      const snap1 = snapshotAllTransforms(a.group);
      expect(snap1, `${thread} remains animated after batchArchitecture`).not.toBe(snap0);
    }

    disposePaintedMaterialBank(mats);
  });
});
