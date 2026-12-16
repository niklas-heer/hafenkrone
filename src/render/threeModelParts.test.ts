import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBracedCrate } from "./threeModelParts.ts";

describe("cargo on the quay", () => {
  it.each([.18, .24, .38])("keeps the %s crate lid clear of the battens from every angle", size => {
    const wood = new THREE.MeshBasicMaterial();
    const trim = new THREE.MeshBasicMaterial();
    const crate = createBracedCrate(wood, trim, size);
    crate.position.set(64, .45, 64);
    crate.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (let view = 0; view < 16; view++) {
      const angle = view * Math.PI / 8;
      const eye = new THREE.Vector3(Math.sin(angle), 2, Math.cos(angle)).add(crate.position);
      for (const x of [-.22, 0, .22]) {
        const lid = new THREE.Vector3(x, .81, .1).multiplyScalar(size).add(crate.position);
        ray.set(eye, lid.sub(eye).normalize());
        const hits = ray.intersectObject(crate);
        expect((hits[0]!.object as THREE.Mesh).material).toBe(wood);
        // No trim face may compete with the visible wood in the depth buffer.
        for (const hit of hits) {
          if ((hit.object as THREE.Mesh).material === trim) {
            expect(hit.distance - hits[0]!.distance).toBeGreaterThan(size * .01);
          }
        }
      }
    }
    const bounds = new THREE.Box3().setFromObject(crate);
    expect(bounds.min.y).toBeCloseTo(crate.position.y);
    expect(bounds.max.y).toBeCloseTo(crate.position.y + size * .88);
    crate.traverse(part => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
    wood.dispose();
    trim.dispose();
  });
});
