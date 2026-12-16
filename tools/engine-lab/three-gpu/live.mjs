import * as THREE from "three";
import * as THREE_GPU from "three/webgpu";
import { buildingCenter } from "../../../src/engine/pathfinding.ts";
import {
  createLimbPoolNodeMaterial,
  createResidentClothNodeMaterial,
  createShoreRibbonNodeMaterial,
  createSmokeNodeMaterial,
  createTerrainNodeMaterial,
  createWaterNodeMaterial,
} from "./shaders.mjs";

const { WebGPURenderer } = THREE_GPU;

// Vite pre-bundles `three` and `three/webgpu` into separate chunks in dev/lab mode.
// Three r187 registers light node classes onto `Light.prototype._lightNode` inside `three/webgpu`,
// so lights instantiated from `"three"` need the same prototype registrations to illuminate WebGPU scenes.
function bridgeLightNodes() {
  const names = [
    "PointLight",
    "DirectionalLight",
    "RectAreaLight",
    "SpotLight",
    "AmbientLight",
    "HemisphereLight",
    "LightProbe",
  ];
  for (const name of names) {
    const gpuLight = THREE_GPU[name];
    const coreLight = THREE[name];
    const lightNode = gpuLight?.prototype?._lightNode;
    if (lightNode && coreLight && !coreLight.prototype._lightNode) {
      if (typeof coreLight.registerNode === "function") {
        coreLight.registerNode(lightNode);
      } else {
        coreLight.prototype._lightNode = lightNode;
      }
    }
  }
}

function readAdapterInfo(adapter) {
  const info = adapter?.info;
  if (!info) return null;
  return {
    vendor: info.vendor || "",
    architecture: info.architecture || "",
    device: info.device || "",
    description: info.description || "",
    isFallbackAdapter: Boolean(info.isFallbackAdapter ?? adapter.isFallbackAdapter),
  };
}

function installFallback(r, reason) {
  const stats = {
    mode: "three-gpu",
    backend: "webgl-fallback",
    supported: false,
    reason,
    draws: 0,
    calls: 0,
    triangles: 0,
  };
  window.engineLab = stats;
  const origRender = r.renderer.render.bind(r.renderer);
  r.renderer.render = (scene, camera) => {
    origRender(scene, camera);
    stats.draws++;
    stats.calls = r.renderer.info.render.calls;
    stats.triangles = r.renderer.info.render.triangles;
  };
  return undefined;
}

/**
 * Installs a live Three.js WebGPURenderer onto the existing ThreeIslandRenderer scene.
 * Preserves picking, HUD, saves, game loop, and WebGL fallback when WebGPU is unavailable.
 */
export async function install(host) {
  bridgeLightNodes();
  const r = host.renderer;
  const source = r.renderer.domElement;

  if (typeof navigator === "undefined" || !navigator.gpu) {
    return installFallback(r, "navigator.gpu unavailable");
  }

  let adapter = null;
  try {
    adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  } catch (error) {
    return installFallback(r, `requestAdapter failed: ${String(error)}`);
  }
  if (!adapter) {
    return installFallback(r, "No WebGPU adapter available");
  }

  const canvas = document.createElement("canvas");
  canvas.id = "three-gpu-view";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  canvas.width = Math.max(1, source.width);
  canvas.height = Math.max(1, source.height);

  const gpuRenderer = new WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    forceWebGL: false,
  });

  try {
    await gpuRenderer.init();
  } catch (error) {
    try {
      gpuRenderer.dispose();
    } catch {
      // Ignore cleanup errors on failed init.
    }
    return installFallback(r, `WebGPURenderer.init failed: ${String(error)}`);
  }

  if (!gpuRenderer.backend?.isWebGPUBackend) {
    gpuRenderer.dispose();
    return installFallback(r, "WebGPURenderer did not acquire a WebGPU backend");
  }

  source.after(canvas);

  const stats = {
    mode: "three-gpu",
    backend: "webgpu",
    supported: true,
    adapter: readAdapterInfo(adapter),
    draws: 0,
    calls: 0,
    triangles: 0,
    upgrades: {
      terrain: 0,
      water: 0,
      shore: 0,
      smoke: 0,
      residents: 0,
      limbs: 0,
    },
  };
  window.engineLab = stats;

  // Match initial WebGL renderer configuration.
  gpuRenderer.shadowMap.enabled = r.renderer.shadowMap.enabled;
  gpuRenderer.shadowMap.type = r.renderer.shadowMap.type;
  gpuRenderer.toneMapping = r.renderer.toneMapping;
  gpuRenderer.toneMappingExposure = r.renderer.toneMappingExposure;
  gpuRenderer.outputColorSpace = r.renderer.outputColorSpace;

  // In WebGPURenderer, per-light shadow.autoUpdate/needsUpdate controls shadow map refreshes.
  if (r.sun?.shadow) {
    r.sun.shadow.autoUpdate = false;
    r.sun.shadow.needsUpdate = true;
  }

  const sizeVec = new THREE.Vector2();
  let lastW = 0;
  let lastH = 0;
  let lastPr = 0;

  let patchedTerrainRig = null;
  let waterSync = null;
  let foamSync = null;
  let rippleSync = null;
  let smokeUpgraded = false;
  let residentsUpgraded = false;

  function upgradeTerrainRig(rig) {
    if (!rig || rig === patchedTerrainRig) return;
    patchedTerrainRig = rig;
    waterSync = null;
    foamSync = null;
    rippleSync = null;

    const state = host.state();

    if (rig.terrainMesh?.material && !rig.terrainMesh.material.isNodeMaterial) {
      const orig = rig.terrainMesh.material;
      const terrainMap = orig.map;
      const nodeMat = createTerrainNodeMaterial(orig, {
        seed: state.seed,
        groundWear: rig.groundWear,
        paving: r.mats?.cobble?.map,
      });
      const baseDispose = nodeMat.dispose.bind(nodeMat);
      nodeMat.dispose = () => {
        terrainMap?.dispose();
        baseDispose();
      };
      rig.terrainMesh.material = nodeMat;
      orig.dispose();
      stats.upgrades.terrain++;
    }

    if (rig.waterMesh?.material && !rig.waterMesh.material.isNodeMaterial) {
      const orig = rig.waterMesh.material;
      const port = state.buildings.find((b) => b.type === "kontor");
      const upgraded = createWaterNodeMaterial(orig, {
        harbourLight: rig.harbourLight,
        quay: port ? buildingCenter(port) : undefined,
        timeHandle: rig.waterTimeUniform,
      });
      rig.waterMesh.material = upgraded.material;
      waterSync = upgraded.sync;
      orig.dispose();
      stats.upgrades.water++;
    }

    if (rig.foamMesh?.material && !rig.foamMesh.material.isNodeMaterial) {
      const orig = rig.foamMesh.material;
      const upgraded = createShoreRibbonNodeMaterial(orig, {
        waveSpeed: 1.55,
        swashAmp: 0.085,
        breakStrength: 0.72,
        timeHandle: rig.foamTimeUniform,
      });
      rig.foamMesh.material = upgraded.material;
      foamSync = upgraded.sync;
      orig.dispose();
      stats.upgrades.shore++;
    }

    if (rig.rippleMesh?.material && !rig.rippleMesh.material.isNodeMaterial) {
      const orig = rig.rippleMesh.material;
      const upgraded = createShoreRibbonNodeMaterial(orig, {
        waveSpeed: 1.32,
        swashAmp: 0.095,
        breakStrength: 0.62,
        timeHandle: rig.rippleTimeUniform,
      });
      rig.rippleMesh.material = upgraded.material;
      rippleSync = upgraded.sync;
      orig.dispose();
      stats.upgrades.shore++;
    }
  }

  function upgradeSmoke() {
    if (smokeUpgraded || !r.smokePool?.material) return;
    if (!r.smokePool.material.isNodeMaterial) {
      const orig = r.smokePool.material;
      const nodeMat = createSmokeNodeMaterial(orig);
      r.smokePool.material = nodeMat;
      if (r.smokePool.mesh) r.smokePool.mesh.material = nodeMat;
      orig.dispose();
      stats.upgrades.smoke++;
    }
    smokeUpgraded = true;
  }

  function upgradeResidents() {
    if (residentsUpgraded || !r.crowd?.group) return;
    const clothReplacements = new Map();
    r.crowd.group.traverse((obj) => {
      if (!obj.isMesh || !obj.material || Array.isArray(obj.material)) return;
      const mat = obj.material;
      if (mat.isNodeMaterial) return;
      if (obj.geometry?.hasAttribute?.("undyed")) {
        let replacement = clothReplacements.get(mat);
        if (!replacement) {
          replacement = createResidentClothNodeMaterial(mat);
          clothReplacements.set(mat, replacement);
        }
        obj.material = replacement;
      }
    });
    for (const orig of clothReplacements.keys()) {
      orig.dispose();
      stats.upgrades.residents++;
    }
    residentsUpgraded = true;
  }

  function upgradeLimbPools(group, inverseTransposeNormals) {
    if (!group) return;
    for (const child of group.children) {
      if (!child.isSkinnedMesh) continue;
      if (!child.skeleton?.boneTexture) continue;
      // LimbPalette leaves skeleton.bones = [] and puts matrices directly in boneTexture.
      // Three's ShadowMaterial skinning checks skeleton.bones.length * 64 <= uniformBufferLimit;
      // giving bones a length above the limit routes shadow-pass skinning to boneTexture cleanly.
      if (child.skeleton.bones.length === 0) {
        child.skeleton.bones = { length: 4096 };
      }
      const mat = child.material;
      if (!mat || Array.isArray(mat) || mat.isNodeMaterial) continue;
      const nodeMat = createLimbPoolNodeMaterial(mat, child.skeleton.boneTexture, inverseTransposeNormals);
      child.material = nodeMat;
      mat.dispose();
      stats.upgrades.limbs++;
    }
  }

  function syncViewport() {
    r.renderer.getSize(sizeVec);
    const w = Math.max(1, Math.round(sizeVec.x));
    const h = Math.max(1, Math.round(sizeVec.y));
    const pr = r.renderer.getPixelRatio();
    if (w !== lastW || h !== lastH || pr !== lastPr) {
      lastW = w;
      lastH = h;
      lastPr = pr;
      gpuRenderer.setPixelRatio(pr);
      gpuRenderer.setSize(w, h, false);
    }
    canvas.hidden = source.hidden;
  }

  const origDispose = r.renderer.dispose.bind(r.renderer);
  r.renderer.dispose = () => {
    canvas.remove();
    gpuRenderer.dispose();
    origDispose();
  };

  r.renderer.render = (scene, camera) => {
    upgradeTerrainRig(r.terrainRig);
    upgradeSmoke();
    upgradeResidents();
    upgradeLimbPools(r.machinery, true);
    upgradeLimbPools(r.villagerBatch?.group, false);

    waterSync?.();
    foamSync?.();
    rippleSync?.();

    syncViewport();

    gpuRenderer.toneMapping = r.renderer.toneMapping;
    gpuRenderer.toneMappingExposure = r.renderer.toneMappingExposure;
    gpuRenderer.outputColorSpace = r.renderer.outputColorSpace;
    gpuRenderer.shadowMap.enabled = r.renderer.shadowMap.enabled;
    gpuRenderer.shadowMap.type = r.renderer.shadowMap.type;

    if (r.sun?.shadow && r.renderer.shadowMap.needsUpdate) {
      r.sun.shadow.needsUpdate = true;
      r.renderer.shadowMap.needsUpdate = false;
    }

    gpuRenderer.render(scene, camera);

    stats.draws++;
    const renderInfo = gpuRenderer.info?.render;
    if (renderInfo) {
      stats.calls = renderInfo.calls ?? renderInfo.drawCalls ?? 0;
      stats.triangles = renderInfo.triangles ?? 0;
      if (r.renderer.info?.render) {
        r.renderer.info.render.calls = stats.calls;
        r.renderer.info.render.triangles = stats.triangles;
      }
    }
  };

  host.invalidateScene();
  return undefined;
}
