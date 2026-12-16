import { describe, expect, it } from "vitest";
import * as reference from "three";
import {
  Box3,
  Color,
  DataUtils,
  Euler,
  Frustum,
  Matrix3,
  Matrix4,
  Quaternion,
  Sphere,
  Vector3,
} from "./math.ts";

const orders = ["XYZ", "YZX", "ZXY", "XZY", "ZYX", "YXZ"] as const;

function compare(a: ArrayLike<number>, b: ArrayLike<number>) {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i]!, 9);
}

describe("island transforms", () => {
  it.each(orders)("preserves %s rotations, reflected scales and normals", (order) => {
    const e = new Euler(0.74, -0.33, 2.67, order);
    const q = new Quaternion().setFromEuler(e);
    const source = new reference.Quaternion().setFromEuler(new reference.Euler(e.x, e.y, e.z, order));
    compare(q.toArray(), source.toArray());
    const roundtrip = new Euler().setFromQuaternion(q, order);
    // Equivalent quaternions can differ in sign after normalising Euler angles.
    const normalized = new reference.Euler().setFromQuaternion(source, order);
    compare([roundtrip.x, roundtrip.y, roundtrip.z], [normalized.x, normalized.y, normalized.z]);
    const m = new Matrix4().compose(new Vector3(122, 0.38, 72), q, new Vector3(-2, 0.25, 3));
    const expected = new reference.Matrix4().compose(
      new reference.Vector3(122, 0.38, 72),
      source,
      new reference.Vector3(-2, 0.25, 3),
    );
    compare(m.elements, expected.elements);
    compare(
      new Matrix3().getNormalMatrix(m).elements,
      new reference.Matrix3().getNormalMatrix(expected).elements,
    );
    compare(m.clone().invert().elements, expected.clone().invert().elements);
    const product = m.clone();
    product.multiplyMatrices(product, product);
    compare(product.elements, expected.multiply(expected).elements);
  });

  it("keeps buildings and their shadows visible on the edge of a rotated view", () => {
    const eye = new reference.PerspectiveCamera(38, 1180 / 820, 0.35, 920);
    const view = new Matrix4();
    const ours = new Frustum();
    const theirs = new reference.Frustum();
    for (let i = 0; i < 32; i++) {
      eye.position.set(59 + 25 * Math.cos(i), 4 + i, 118 + 25 * Math.sin(i));
      eye.lookAt(59, 0, 118);
      eye.updateMatrixWorld();
      const vp = new reference.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      view.fromArray(vp.elements);
      compare(view.clone().invert().elements, vp.clone().invert().elements);
      ours.setFromProjectionMatrix(view);
      theirs.setFromProjectionMatrix(vp);
      for (let x = 10; x < 128; x += 7) {
        const pos = new Vector3(x, 1, 118);
        const box = new Box3(pos.clone().add(new Vector3(-1, -1, -1)), pos.clone().add(new Vector3(1, 4, 1)));
        const expected = new reference.Box3(
          new reference.Vector3(x - 1, 0, 117),
          new reference.Vector3(x + 1, 5, 119),
        );
        expect(ours.intersectsBox(box)).toBe(theirs.intersectsBox(expected));
        expect(ours.intersectsSphere(box.getBoundingSphere(new Sphere()))).toBe(
          theirs.intersectsSphere(expected.getBoundingSphere(new reference.Sphere())),
        );
      }
    }
  });
});

it("keeps paint in linear light and packs coastal distances in half precision", () => {
  for (let i = 0; i < 256; i++) {
    const hex = (i << 16) | ((255 - i) << 8) | ((i * 37) % 256);
    const c = new Color(hex);
    expect(c.getHex()).toBe(hex);
    compare(
      c.offsetHSL(0.07, -0.04, 0.02).toArray(),
      new reference.Color(hex).offsetHSL(0.07, -0.04, 0.02).toArray(),
    );
    const tide = (i - 128) * 0.0078125;
    expect(DataUtils.toHalfFloat(tide)).toBe(reference.DataUtils.toHalfFloat(tide));
  }
});
