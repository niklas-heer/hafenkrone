import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  applyCanopyWindShader,
  bindCanopyDepthDisposal,
  CANOPY_WIND_PERIOD,
  createCanopyWindDepthMaterial,
  wrapCanopyWindTime,
  type CanopyWindClock,
} from "./threeCanopyWind.ts";

function compileWithThreeShader(material: THREE.Material, shaderName: "physical" | "depth") {
  const base = THREE.ShaderLib[shaderName];
  const shader = {
    vertexShader: base.vertexShader,
    fragmentShader: base.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(base.uniforms),
  } as THREE.WebGLProgramParametersWithUniforms;

  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe("threeCanopyWind — per-tree GPU canopy wind and shadow depth sync", () => {
  it("injects matching instanced wind displacement into foliage and RGBA depth shaders sharing one clock", () => {
    const clock: CanopyWindClock = { value: 4.25 };
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true });
    const prevCompile = vi.fn();
    foliageMat.onBeforeCompile = prevCompile;
    foliageMat.customProgramCacheKey = () => "base-foliage";

    applyCanopyWindShader(foliageMat, clock);
    // Double application is a safe no-op.
    applyCanopyWindShader(foliageMat, clock);

    expect(foliageMat.customProgramCacheKey()).toBe("base-foliage-canopy-wind-v1");

    const foliageShader = compileWithThreeShader(foliageMat, "physical");
    expect(prevCompile).toHaveBeenCalledTimes(1);
    expect(foliageShader.uniforms.uCanopyWindTime).toBe(clock);
    expect(foliageShader.vertexShader).toContain("uniform float uCanopyWindTime;");
    expect(foliageShader.vertexShader).toContain("#ifdef USE_INSTANCING");
    expect(foliageShader.vertexShader).toContain("instanceMatrix[3].xz");
    expect(foliageShader.vertexShader).toContain("smoothstep(0.3, 2.4, position.y)");

    const depthMat = createCanopyWindDepthMaterial(clock);
    expect(depthMat.depthPacking).toBe(THREE.RGBADepthPacking);
    expect(depthMat.customProgramCacheKey()).toBe("canopy-wind-v1");

    const depthShader = compileWithThreeShader(depthMat, "depth");
    expect(depthShader.uniforms.uCanopyWindTime).toBe(clock);
    expect(depthShader.vertexShader).toContain("uniform float uCanopyWindTime;");
    expect(depthShader.vertexShader).toContain("instanceMatrix[3].xz");

    // Advancing the clock updates both compiled shaders through the shared uniform object.
    clock.value = 9.5;
    expect(foliageShader.uniforms.uCanopyWindTime!.value).toBe(9.5);
    expect(depthShader.uniforms.uCanopyWindTime!.value).toBe(9.5);

    foliageMat.dispose();
    depthMat.dispose();
  });

  it("wraps wind time seamlessly on the exact common wave period and guards non-finite inputs", () => {
    expect(wrapCanopyWindTime(0)).toBe(0);
    expect(wrapCanopyWindTime(12.75)).toBeCloseTo(12.75, 10);
    expect(wrapCanopyWindTime(Number.NaN)).toBe(0);
    expect(wrapCanopyWindTime(Number.POSITIVE_INFINITY)).toBe(0);

    const t0 = 17.3;
    const tWrapped = wrapCanopyWindTime(t0 + CANOPY_WIND_PERIOD * 7);
    expect(tWrapped).toBeCloseTo(t0, 6);
    expect(Math.sin(1.23 - tWrapped * 1.8)).toBeCloseTo(Math.sin(1.23 - (t0 + CANOPY_WIND_PERIOD * 7) * 1.8), 6);
    expect(Math.sin(4.56 + tWrapped * 3.5)).toBeCloseTo(Math.sin(4.56 + (t0 + CANOPY_WIND_PERIOD * 7) * 3.5), 6);
  });

  it("ref-counts shared depth material disposal across instanced canopy meshes", () => {
    const clock: CanopyWindClock = { value: 0 };
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial();
    const m1 = new THREE.InstancedMesh(geo, mat, 2);
    const m2 = new THREE.InstancedMesh(geo, mat, 2);
    const depth = createCanopyWindDepthMaterial(clock);
    const onDepthDispose = vi.fn();
    depth.addEventListener("dispose", onDepthDispose);

    bindCanopyDepthDisposal([m1, m2], depth);
    expect(m1.customDepthMaterial).toBe(depth);
    expect(m2.customDepthMaterial).toBe(depth);

    // Repeated dispose on one mesh must not prematurely release the sibling's depth material.
    m1.dispose();
    m1.dispose();
    expect(onDepthDispose).not.toHaveBeenCalled();

    m2.dispose();
    expect(onDepthDispose).toHaveBeenCalledTimes(1);

    // Empty mesh list disposes the depth material immediately.
    const orphanDepth = createCanopyWindDepthMaterial(clock);
    const onOrphanDispose = vi.fn();
    orphanDepth.addEventListener("dispose", onOrphanDispose);
    bindCanopyDepthDisposal([], orphanDepth);
    expect(onOrphanDispose).toHaveBeenCalledTimes(1);

    geo.dispose();
    mat.dispose();
  });
});
