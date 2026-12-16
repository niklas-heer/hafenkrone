import type * as THREE from "three";
import { OBJLoader as Oracle } from "three/addons/loaders/OBJLoader.js";
import { describe, expect, it } from "vitest";
import cog from "../art/cog.obj?raw";
import kontor from "../art/kontor.obj?raw";
import { OBJLoader } from "./obj.ts";
import { Mesh } from "./scene.ts";

describe("Blender models", () => {
  it.each([["cog", cog], ["kontor", kontor]])("reads %s exactly like the reference", (_, text) => {
    const meshes = new OBJLoader().parse(text).children as Mesh[];
    const expected = new Oracle().parse(text).children as THREE.Mesh[];
    expect(meshes.map(m => m.name)).toEqual(expected.map(m => m.name));
    expect(new Set(meshes.map(m => m.material)).size).toBe(meshes.length);
    meshes.forEach((mesh, i) => {
      expect(mesh).toBeInstanceOf(Mesh);
      expect(mesh.geometry.index).toBeNull();
      for (const name of ["position", "normal"]) {
        expect(mesh.geometry.getAttribute(name).array).toEqual(expected[i]!.geometry.getAttribute(name).array);
      }
    });
  });

  it("fans out larger faces and accepts Windows line ends", () => {
    const [mesh] = new OBJLoader().parse("o deck\r\nv 0 0 0\r\nv 1 0 0\r\nv 1 1 0\r\nv 0 1 0\r\nf 1 2 3 4\r\n").children as Mesh[];
    expect(Array.from(mesh!.geometry.getAttribute("position").array)).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]);
    expect(mesh!.geometry.getAttribute("normal").array[2]).toBe(1);
  });

  it.each(["vn 0 0 1", "v 1 2", "v 1 2 x", "f 1 2 3", "f 1/1 2/2 3/3"])("names the line when an export contains %s", line => {
    expect(() => new OBJLoader().parse(`# comment\n${line}`)).toThrow(`line 2: ${line}`);
  });
});
