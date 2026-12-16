// Only load the WebGL driver and its shader library when this backend is selected.
import { ACESFilmicToneMapping, PCFShadowMap, WebGLRenderer } from "three";
import { installSunFilter } from "./threeSunFilter.ts";

export { Raycaster } from "three";
export { createOcean } from "./threeOcean.ts";

export function createWebGL(canvas: HTMLCanvasElement) {
  installSunFilter();
  const gpu = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  gpu.shadowMap.enabled = true;
  gpu.shadowMap.autoUpdate = false;
  gpu.shadowMap.type = PCFShadowMap;
  gpu.toneMapping = ACESFilmicToneMapping;
  gpu.toneMappingExposure = 1.07;
  return gpu;
}
