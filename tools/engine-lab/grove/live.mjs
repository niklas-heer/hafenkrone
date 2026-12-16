import * as T from "three";
import { animatedWalkers } from "./walkers.mjs";

// A gust travels across the island. Apply the same offset to the depth pass.
// Derive phase from the tree position so the culler's reordering cannot change it.
function wind(material, clock) {
  material.customProgramCacheKey = () => "grove-wind-v1";
  material.onBeforeCompile = shader => {
    shader.uniforms.groveTime = clock;
    shader.vertexShader = "uniform float groveTime;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", `
      #include <begin_vertex>
      vec2 root = instanceMatrix[3].xz;
      float gust = sin(dot(root, vec2(.37, .22)) - groveTime * 1.8);
      float flutter = sin(dot(root, vec2(2.6, 1.9)) + position.y * 3. + groveTime * 3.5);
      float bend = smoothstep(.3, 2.4, position.y) * (.052 * gust + .018 * flutter);
      // Convert the shared wind direction to local tree space without scaling
      // the offset up when planning mode shrinks a tree.
      vec3 local = vec3(.91, 0., .41) * mat3(instanceMatrix);
      transformed += normalize(local) * bend;
    `);
  };
  material.needsUpdate = true;
}

export function install({renderer: island}) {
  const stats = window.engineLab = { mode: "grove", draws: 0, trees: 0, walkers: 0, uploadBytes: 0 };
  const crowd = island.crowd;
  crowd.distant.dispose();
  crowd.distant = animatedWalkers(crowd.group, stats);
  const clock = { value: 0 };
  const render = island.render.bind(island);
  island.render = (...args) => {
    clock.value = args[3] / 1000;
    stats.walkers = stats.uploadBytes = 0;
    render(...args);
  };
  const submit = island.renderer.render.bind(island.renderer);
  let group;
  island.renderer.render = (scene, camera) => {
    const canopy = island.forestLayer?.canopyGroup;
    if (canopy && group !== canopy) {
      group = canopy;
      const materials = new Set();
      for (const mesh of group.children) {
        if (!materials.has(mesh.material)) {
          wind(mesh.material, clock);
          materials.add(mesh.material);
        }
        const depth = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
        wind(depth, clock);
        mesh.customDepthMaterial = depth;
        mesh.addEventListener("dispose", () => depth.dispose());
      }
    }
    if (canopy) {
      // The WebGL game sways the whole canopy as one. Wind now lives in the shader.
      canopy.position.set(0,0,0);
      stats.trees = canopy.children.reduce((n, mesh) => n + mesh.count, 0);
    }
    submit(scene, camera);
    stats.draws++;
  };
}
