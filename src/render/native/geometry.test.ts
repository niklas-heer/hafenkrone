import { describe, expect, it, vi } from "vitest";
import {
  BufferAttribute, BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedInterleavedBuffer, InterleavedBufferAttribute, mergeGeometries, Uint8BufferAttribute,
} from "./geometry.ts";
import { BoxGeometry, OctahedronGeometry, SphereGeometry } from "./solids.ts";

const triangle = () => new BufferGeometry()
  .setAttribute("position", new Float32BufferAttribute([0, 0, 0, 2, 0, 0, 0, 2, 0], 3));

describe("attributes", () => {
  it("packs normalized fractions into integers", () => {
    const bytes = new BufferAttribute(new Uint8Array(4), 4, true).setXYZW(0, 1, 0.5, 0, 0.2);
    expect([...bytes.array]).toEqual([255, 128, 0, 51]);
    expect(bytes.getW(0)).toBeCloseTo(0.2);
    expect(new BufferAttribute(new Int8Array([-128]), 1, true).getX(0)).toBe(-1);
    expect(new Uint8BufferAttribute([1, 0], 1).getX(0)).toBe(1);
  });

  it("counts upload versions and keeps partial ranges", () => {
    const attribute = new BufferAttribute(new Float32Array(6), 3);
    attribute.addUpdateRange(0, 3);
    attribute.needsUpdate = true;
    expect([attribute.version, attribute.updateRanges]).toEqual([1, [{ start: 0, count: 3 }]]);
    attribute.clearUpdateRanges();
    expect(attribute.updateRanges).toEqual([]);
  });

  it("clones values into an independent attribute", () => {
    const source = new InstancedBufferAttribute(new Float32Array([1, 2]), 1, false, 3);
    source.needsUpdate = true;
    const copy = source.clone().setX(0, 9);
    expect(source.getX(0)).toBe(1);
    expect(copy).toBeInstanceOf(InstancedBufferAttribute);
    expect([copy.version, copy.meshPerAttribute]).toEqual([0, 3]);
  });

  it("keeps attributes interleaved when their geometry is cloned", () => {
    const buffer = new InstancedInterleavedBuffer(new Float32Array(16), 8);
    const geometry = new InstancedBufferGeometry();
    geometry.instanceCount = 2;
    geometry.setAttribute("origin", new InterleavedBufferAttribute(buffer, 4, 0));
    geometry.setAttribute("shape", new InterleavedBufferAttribute(buffer, 4, 4));
    geometry.getAttribute("shape").setXYZW(1, 1, 2, 3, 4).needsUpdate = true;
    expect([...buffer.array.slice(12)]).toEqual([1, 2, 3, 4]);
    expect(buffer.version).toBe(1);

    const copy = geometry.clone();
    const origin = copy.getAttribute("origin") as InterleavedBufferAttribute;
    const shape = copy.getAttribute("shape") as InterleavedBufferAttribute;
    expect(copy.instanceCount).toBe(2);
    expect(origin.data).toBe(shape.data);
    expect(origin.data).not.toBe(buffer);
    expect(origin.data).toBeInstanceOf(InstancedInterleavedBuffer);
    expect(shape.getW(1)).toBe(4);
  });
});

describe("geometry", () => {
  it("transforms points, normals and known bounds together", () => {
    const box = new BoxGeometry(2, 2, 2);
    box.computeBoundingBox();
    box.computeBoundingSphere();
    box.scale(2, 1, 1).rotateZ(Math.PI / 2).translate(5, 0, 0);
    expect(box.boundingBox!.min.x).toBeCloseTo(4);
    expect(box.boundingBox!.max.y).toBeCloseTo(2);
    expect(box.boundingSphere!.center.x).toBeCloseTo(5);
    expect(box.boundingSphere!.radius).toBeCloseTo(Math.sqrt(6));
    // The +X face now points up and still has unit normals.
    expect(box.getAttribute("normal").getX(0)).toBeCloseTo(0);
    expect(box.getAttribute("normal").getY(0)).toBeCloseTo(1);
    expect(box.getAttribute("position").version).toBe(3);
  });

  it("measures the sphere without inventing a bounding box", () => {
    const geometry = triangle();
    geometry.computeBoundingSphere();
    expect(geometry.boundingBox).toBeNull();
    expect(geometry.boundingSphere!.radius).toBeCloseTo(Math.SQRT2);
  });

  it("smooths shared vertices and keeps unshared faces flat", () => {
    const flat = triangle();
    flat.computeVertexNormals();
    expect([...flat.getAttribute("normal").array]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);

    const ridge = new BufferGeometry()
      .setAttribute("position", new Float32BufferAttribute([0, 1, 0, 0, 1, 1, 1, 0, 0, -1, 0, 0], 3))
      .setIndex([0, 1, 2, 1, 0, 3]);
    ridge.computeVertexNormals();
    ridge.computeVertexNormals();
    const normal = ridge.getAttribute("normal");
    expect([normal.getX(0), normal.getY(0), normal.getZ(0)]).toEqual([0, 1, 0]);
    expect(normal.getX(2)).toBeCloseTo(Math.SQRT1_2);
  });

  it("clones a solid without sharing arrays", () => {
    const box = new BoxGeometry();
    box.setDrawRange(6, 12);
    const copy = box.clone();
    copy.translate(1, 0, 0);
    copy.setDrawRange(0, 3);
    copy.groups[0]!.count = 0;
    expect(box.getAttribute("position").getX(0)).toBe(0.5);
    expect(box.drawRange).toEqual({ start: 6, count: 12 });
    expect(box.groups[0]!.count).toBe(6);
  });

  it("builds flat points and picks the index width", () => {
    const geometry = new BufferGeometry().setFromPoints([{ x: 1, y: 2 }, { x: 3, y: 4, z: 5 }]);
    expect([...geometry.getAttribute("position").array]).toEqual([1, 2, 0, 3, 4, 5]);
    expect(geometry.setIndex([0, 65534]).index!.array).toBeInstanceOf(Uint16Array);
    expect(geometry.setIndex([0, 65535]).index!.array).toBeInstanceOf(Uint32Array);
  });

  it("announces its disposal", () => {
    const released = vi.fn(), geometry = triangle();
    geometry.addEventListener("dispose", released);
    geometry.dispose();
    expect(released).toHaveBeenCalledOnce();
  });
});

describe("mergeGeometries", () => {
  it("joins indexed parts behind each other", () => {
    const merged = mergeGeometries([new BoxGeometry(), new SphereGeometry(1, 5, 3)]);
    expect(merged.getAttribute("position").count).toBe(24 + 24);
    expect(merged.index!.count).toBe(36 + 60);
    expect(merged.index!.getX(36)).toBe(new SphereGeometry(1, 5, 3).index!.getX(0) + 24);
    expect(merged.groups).toEqual([]);
  });

  it("refuses parts that would lose data", () => {
    const tinted = new BoxGeometry().setAttribute("color", new Float32BufferAttribute(new Float32Array(72), 3));
    expect(() => mergeGeometries([])).toThrow();
    expect(() => mergeGeometries([new BoxGeometry(), new OctahedronGeometry()])).toThrow();
    expect(() => mergeGeometries([new BoxGeometry(), tinted])).toThrow();
  });
});
