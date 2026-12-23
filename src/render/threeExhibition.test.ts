import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { batchArchitecture } from "./threeBatch.ts";
import { buildExhibition, EXHIBITION_CHAPTERS } from "./threeExhibition.ts";
import {
  collectBankMaterials,
  createPaintedMaterialBank,
  disposePaintedMaterialBank,
} from "./threeTextures.ts";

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
  windowGlowTriangles: number;
  materialTriSignature: string;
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

  return { meshCount, triangles, box, windowGlowTriangles, materialTriSignature };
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
      ].join(","),
    );
  });
  return rows.join(";");
}

/** People bring their own clothes and are always drawn in full detail, so they are counted apart. */
function partOfPerson(mesh: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (o.userData.isVillager) return !(mesh.name.endsWith("-tool") || /-tool-/.test(mesh.name));
  return false;
}

describe("buildExhibition", () => {
  it("builds valid geometry from the shared PaintedMaterialBank within x,z ±2.6 across all stages and chapters", () => {
    const mats = createPaintedMaterialBank();
    const bankSet = collectBankMaterials(mats);

    // Exhaustively check all 5 stages on chapter 0 plus all 10 chapters at stage 5 and stage 1
    const cases: Array<readonly [number, number]> = [];
    for (let stage = 1; stage <= 5; stage++) cases.push([stage, 0]);
    for (let ch = 1; ch < EXHIBITION_CHAPTERS.length; ch++) {
      cases.push([1, ch]);
      cases.push([5, ch]);
    }

    for (const [stage, chapter] of cases) {
      const model = buildExhibition(mats, stage, chapter);
      const label = `stage=${stage} chapter=${chapter} (${EXHIBITION_CHAPTERS[chapter]})`;

      let meshCount = 0;
      let totalTriangles = 0;
      let glowMeshes = 0;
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

        // Check every component, with one assertion per buffer across the
        // hundreds of thousands of vertices in the exhibition variants.
        for (const [name, attribute, size] of [["position", pos!, 3], ["normal", norm!, 3], ["uv", uv!, 2]] as const) {
          expect(attribute.itemSize).toBe(size);
          expect(attribute.array.findIndex(n => !Number.isFinite(n)), `${label}:${mesh.name} invalid ${name} index`).toBe(-1);
        }

        expect(mesh.matrixWorld.determinant(), `${label}:${mesh.name} positive det`).toBeGreaterThan(0);

        const tris = countTriangles(geo);
        expect(tris, `${label}:${mesh.name} tris`).toBeGreaterThan(0);
        totalTriangles += tris;

        const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of meshMats) {
          expect(bankSet.has(m), `${label}:${mesh.name} uses shared bank material`).toBe(true);
          if (m === mats.windowGlow) glowMeshes++;
        }
      });

      // Luminous at night using mats.windowGlow
      expect(glowMeshes, `${label} includes mats.windowGlow`).toBeGreaterThan(0);

      expect(people.length, `${label} meshes of people`).toBe(stage >= 2 ? 12 : 6);
      expect(new Set(people.map((p) => p.material)).size).toBe(people.length / 6);

      // There is only one exhibition. Fine parts are left out in the overview.
      const raftStaticMeshes = model.group
        .getObjectByName("exhibition-raft")!
        .children.filter((c) => c.name.startsWith("exhibition-hall"));
      expect(raftStaticMeshes.length, `${label} hall has parts`).toBeGreaterThan(5);
      expect(raftStaticMeshes.length, `${label} merged hall`).toBeLessThanOrEqual(22);
      expect(meshCount, `${label} total draw calls`).toBeLessThanOrEqual(74);
      expect(totalTriangles, `${label} triangles`).toBeLessThanOrEqual(stage === 1 ? 40_000 : 140_000);

      // Verify strict x,z ±2.6 bounds and waterline grounding across multiple wave phases
      for (const t of [0, 0.85, 2.1, 4.35]) {
        model.animate(t);
        model.group.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model.group);
        expect(box.min.x, `${label} t=${t} min.x`).toBeGreaterThanOrEqual(-2.6);
        expect(box.max.x, `${label} t=${t} max.x`).toBeLessThanOrEqual(2.6);
        expect(box.min.z, `${label} t=${t} min.z`).toBeGreaterThanOrEqual(-2.6);
        expect(box.max.z, `${label} t=${t} max.z`).toBeLessThanOrEqual(2.6);
        // Anchored below y=0 waterline so bobbing never floats above sea
        expect(box.min.y, `${label} t=${t} below waterline`).toBeLessThan(-0.15);
        expect(box.max.y, `${label} t=${t} rises above waterline`).toBeGreaterThan(1.3);
      }
    }

    disposePaintedMaterialBank(mats);
  });

  it("grows visibly across all 5 stages into a celebratory landmark at stage 5", () => {
    const mats = createPaintedMaterialBank();
    const stats = [1, 2, 3, 4, 5].map((stage) => {
      const model = buildExhibition(mats, stage, 0);
      return { stage, model, ...measureModel(model.group) };
    });

    // Each stage adds visible height and sculpted geometry
    for (let i = 1; i < stats.length; i++) {
      const prev = stats[i - 1]!;
      const cur = stats[i]!;
      expect(cur.triangles, `stage ${cur.stage} > stage ${prev.stage} triangles`).toBeGreaterThan(
        prev.triangles + 150,
      );
      expect(cur.box.max.y, `stage ${cur.stage} > stage ${prev.stage} height`).toBeGreaterThan(
        prev.box.max.y + 0.35,
      );
    }

    // Stage 3 adds the ceremonial guild barge; Stage 4 expands lantern floats & vaulted glass; Stage 5 crowns with weather vane
    expect(stats[0]!.model.group.getObjectByName("exhibition-skiff")).toBeDefined();
    expect(stats[0]!.model.group.getObjectByName("exhibition-barge")).toBeUndefined();
    expect(stats[2]!.model.group.getObjectByName("exhibition-barge")).toBeDefined();
    expect(stats[3]!.model.group.getObjectByName("exhibition-floats-rear")).toBeDefined();
    expect(stats[3]!.windowGlowTriangles).toBeGreaterThan(stats[2]!.windowGlowTriangles + 100);
    expect(stats[3]!.model.group.getObjectByName("exhibition-vane")).toBeUndefined();
    expect(stats[4]!.model.group.getObjectByName("exhibition-vane")).toBeDefined();
    expect(stats[4]!.model.group.getObjectByName("exhibition-floats-channel")).toBeDefined();
    expect(stats[4]!.box.max.y).toBeGreaterThanOrEqual(4.7);

    disposePaintedMaterialBank(mats);
  });

  it("varies architecture and displays distinctly across all 10 themed chapters", () => {
    const mats = createPaintedMaterialBank();
    const signatures = new Set<string>();
    const featureNames = new Set<string>();

    for (let ch = 0; ch < EXHIBITION_CHAPTERS.length; ch++) {
      const model = buildExhibition(mats, 5, ch);
      const { materialTriSignature } = measureModel(model.group);
      const expectedFeature = `exhibition-feature-${EXHIBITION_CHAPTERS[ch]}`;
      const featureObj = model.group.getObjectByName(expectedFeature);

      expect(featureObj, `chapter ${ch} feature ${expectedFeature}`).toBeDefined();
      expect(featureObj!.userData.animated).toBe(true);
      featureNames.add(expectedFeature);
      signatures.add(materialTriSignature);
    }

    expect(EXHIBITION_CHAPTERS.length).toBe(10);
    expect(featureNames.size).toBe(10);
    // Every single chapter produces a unique sculpted/material build signature
    expect(signatures.size).toBe(10);

    // Out-of-range stage & chapter values clamp/wrap cleanly without throwing
    expect(() => buildExhibition(mats, 0, -3)).not.toThrow();
    expect(() => buildExhibition(mats, 99, 17)).not.toThrow();
    expect(() => buildExhibition(mats, Number.NaN, Number.NaN)).not.toThrow();

    disposePaintedMaterialBank(mats);
  });

  it("bobs and animates deterministically from supplied time only without mutating shared materials", () => {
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

    const model = buildExhibition(mats, 5, 6); // learning chapter at Stage 5
    const raft = model.group.getObjectByName("exhibition-raft")!;
    const skiff = model.group.getObjectByName("exhibition-skiff")!;
    const barge = model.group.getObjectByName("exhibition-barge")!;
    const float0 = model.group.getObjectByName("exhibition-float-0")!;
    const vane = model.group.getObjectByName("exhibition-vane")!;
    const pilings = model.group.children.filter((c) => c.name.startsWith("exhibition-pilings-static"));
    expect(pilings.length).toBeGreaterThan(0);

    model.animate(0);
    const snap0 = snapshotAllTransforms(model.group);
    const pilings0 = pilings.map((p) => snapshotAllTransforms(p));
    const raftY0 = raft.position.y;
    const skiffY0 = skiff.position.y;
    const bargeY0 = barge.position.y;
    const floatY0 = float0.position.y;
    const vaneRot0 = vane.children[vane.children.length - 1]!.rotation.y;

    model.animate(1.73);
    const snap1 = snapshotAllTransforms(model.group);
    expect(snap1).not.toBe(snap0);

    // Fixed seabed pilings remain anchored while floating elements bob & turn
    expect(pilings.map((p) => snapshotAllTransforms(p))).toEqual(pilings0);
    expect(Math.abs(raft.position.y - raftY0)).toBeGreaterThan(0.01);
    expect(Math.abs(skiff.position.y - skiffY0)).toBeGreaterThan(0.005);
    expect(Math.abs(barge.position.y - bargeY0)).toBeGreaterThan(0.005);
    expect(Math.abs(float0.position.y - floatY0)).toBeGreaterThan(0.005);
    expect(Math.abs(vane.children[vane.children.length - 1]!.rotation.y - vaneRot0)).toBeGreaterThan(0.1);

    // Pure time-only determinism: jumping back to t=0 and t=1.73 yields identical state
    model.animate(0);
    expect(snapshotAllTransforms(model.group)).toBe(snap0);
    model.animate(1.73);
    expect(snapshotAllTransforms(model.group)).toBe(snap1);

    // Shared material bank stays untouched
    for (const [m, orig] of matBefore) {
      expect(m.color.getHex()).toBe(orig.colorHex);
      expect(m.opacity).toBe(orig.opacity);
      expect(m.emissiveIntensity).toBe(orig.emissiveIntensity);
    }

    disposePaintedMaterialBank(mats);
  });

  it("allocates isolated geometries per instance and stays compatible with batchArchitecture", () => {
    const mats = createPaintedMaterialBank();
    const a = buildExhibition(mats, 5, 2);
    const b = buildExhibition(mats, 5, 2);

    const geosA = new Set<THREE.BufferGeometry>();
    a.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) geosA.add(m.geometry);
    });
    b.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        expect(geosA.has(m.geometry), "must not share BufferGeometry across instances").toBe(false);
      }
    });

    // Running batchArchitecture preserves raft bobbing & all animated subtrees
    batchArchitecture(a);
    a.animate(0);
    const raft = a.group.getObjectByName("exhibition-raft")!;
    const y0 = raft.position.y;
    a.animate(2.7);
    expect(Math.abs(raft.position.y - y0)).toBeGreaterThan(0.01);

    disposePaintedMaterialBank(mats);
  });
});
