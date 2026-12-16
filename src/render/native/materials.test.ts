import { describe, expect, it, vi } from "vitest";
import { AdditiveBlending, DoubleSide, RepeatWrapping } from "./base.ts";
import { Color } from "./math.ts";
import { CanvasTexture, DataTexture, MeshBasicMaterial, MeshStandardMaterial } from "./materials.ts";

describe("island surface data", () => {
  it("shares artwork but keeps window and wall colours independent", () => {
    const paint = new Color(0x348ab2);
    const map = new CanvasTexture({ width: 256, height: 256 } as HTMLCanvasElement);
    const window = new MeshStandardMaterial({ color: paint, emissive: paint, map, metalness: .5 });
    const wall = new MeshStandardMaterial({ color: paint, map });
    window.emissive.set(0xff9123);
    window.color.set(0xffeeaf);
    map.repeat.set(4, 2);
    map.wrapS = RepeatWrapping;
    expect(wall.color).toEqual(paint);
    expect(window.emissive).not.toEqual(paint);
    expect(wall.map).toBe(window.map);
    expect(wall.map!.repeat.x).toBe(4);
    expect(wall.map!.flipY).toBe(true);
    expect(window.metalness).toBe(.5);
    expect(wall.metalness).toBe(0);
    const dispose = vi.fn();
    map.addEventListener("dispose", dispose);
    const variant = window.clone();
    expect(variant.id).not.toBe(window.id);
    expect(variant.emissive).toEqual(window.emissive);
    expect(variant.emissive).not.toBe(window.emissive);
    expect(variant.map).toBe(map);
    window.dispose();
    expect(dispose).not.toHaveBeenCalled();
    map.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("keeps effect texture pixels upright and exposes changes for upload", () => {
    const bytes = new Uint8Array([0, 0, 0, 255]);
    const map = new DataTexture(bytes, 1, 1);
    const glow = new MeshBasicMaterial({
      map, transparent: true, opacity: .35, side: DoubleSide, blending: AdditiveBlending, depthWrite: false,
    });
    expect(glow.map!.flipY).toBe(false);
    expect(glow).toMatchObject({ transparent: true, opacity: .35, side: 2, blending: 2, depthWrite: false });
    expect(map.image.data).toBe(bytes);
    bytes[0] = 128;
    map.addUpdateRange(0, 4);
    map.needsUpdate = true;
    expect(map.version).toBe(1);
    expect(map.updateRanges).toEqual([{start:0, count:4}]);
    map.clearUpdateRanges();
    expect(map.updateRanges).toHaveLength(0);
  });
});
