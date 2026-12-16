import * as THREE from "#island-scene";

export interface CanopyWindClock {
  value: number;
}

/**
 * Common period (in seconds) of both canopy wind waves (`1.8` and `3.5` rad/s:
 * `1.8 * 200π = 180 * 2π` and `3.5 * 200π = 350 * 2π`), keeping GPU float32
 * trig precision crisp over multi-hour sessions without any phase seam.
 */
export const CANOPY_WIND_PERIOD = 200 * Math.PI;

const INSTALLED_MATERIALS = new WeakSet<THREE.Material>();

const WIND_UNIFORM_DECL = /* glsl */ `
uniform float uCanopyWindTime;
`;

// A gust travels across the island. Derive phase from the tree's world root
// position so frustum compaction reordering never alters any tree's sway.
const WIND_VERTEX_CHUNK = /* glsl */ `
#include <begin_vertex>
#ifdef USE_INSTANCING
  vec2 hkWindRoot = instanceMatrix[3].xz;
  float hkWindGust = sin(dot(hkWindRoot, vec2(0.37, 0.22)) - uCanopyWindTime * 1.8);
  float hkWindFlutter = sin(dot(hkWindRoot, vec2(2.6, 1.9)) + position.y * 3.0 + uCanopyWindTime * 3.5);
  float hkWindBend = smoothstep(0.3, 2.4, position.y) * (0.052 * hkWindGust + 0.018 * hkWindFlutter);
  // Convert the shared wind direction to local tree space without magnifying
  // the bend when planning mode shrinks a tree in place.
  vec3 hkWindLocal = vec3(0.91, 0.0, 0.41) * mat3(instanceMatrix);
  float hkWindLen = length(hkWindLocal);
  if (hkWindLen > 1e-5) {
    transformed += (hkWindLocal / hkWindLen) * hkWindBend;
  }
#endif
`;

/** Wraps simulation time cleanly onto the shared wind wave period. */
export function wrapCanopyWindTime(timeSec: number): number {
  if (!Number.isFinite(timeSec)) return 0;
  return ((timeSec % CANOPY_WIND_PERIOD) + CANOPY_WIND_PERIOD) % CANOPY_WIND_PERIOD;
}

/**
 * Installs per-tree GPU canopy wind displacement on an instanced foliage or
 * shadow-depth material, chaining any existing cache key and compile hook.
 */
export function applyCanopyWindShader(material: THREE.Material, clock: CanopyWindClock): void {
  if (INSTALLED_MATERIALS.has(material)) return;
  INSTALLED_MATERIALS.add(material);

  const hasCustomHook =
    material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ||
    material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const prevCompile = material.onBeforeCompile.bind(material);
  const prevKey = hasCustomHook ? material.customProgramCacheKey() : "";
  material.customProgramCacheKey = () => (prevKey ? `${prevKey}-canopy-wind-v1` : "canopy-wind-v1");

  material.onBeforeCompile = (shader, renderer) => {
    prevCompile(shader, renderer);
    shader.uniforms.uCanopyWindTime = clock;
    shader.vertexShader = shader.vertexShader.includes("#include <common>")
      ? shader.vertexShader.replace("#include <common>", `#include <common>\n${WIND_UNIFORM_DECL}`)
      : `${WIND_UNIFORM_DECL}\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", WIND_VERTEX_CHUNK);
  };
  material.needsUpdate = true;
}

/** Creates a depth material with matching canopy wind displacement for shadow maps. */
export function createCanopyWindDepthMaterial(clock: CanopyWindClock): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  applyCanopyWindShader(depth, clock);
  return depth;
}

/**
 * Attaches a shared wind-animated depth material to instanced foliage meshes
 * and disposes it once the last attached mesh is disposed.
 */
export function bindCanopyDepthDisposal(
  meshes: readonly THREE.InstancedMesh[],
  depthMaterial: THREE.MeshDepthMaterial,
): void {
  if (meshes.length === 0) {
    depthMaterial.dispose();
    return;
  }
  let remaining = meshes.length;
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i]!;
    mesh.customDepthMaterial = depthMaterial;
    const onDispose = () => {
      mesh.removeEventListener("dispose", onDispose);
      if (--remaining === 0) {
        depthMaterial.dispose();
      }
    };
    mesh.addEventListener("dispose", onDispose);
  }
}
