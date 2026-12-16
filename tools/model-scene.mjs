import * as THREE from "three";
import { createResidents } from "../src/render/threeResidents.ts";
import { createBracedCrate } from "../src/render/threeModelParts.ts";
import { buildBuilding3D } from "../src/render/threeModels.ts";
import { createPaintedMaterialBank, disposePaintedMaterialBank } from "../src/render/threeTextures.ts";
import { shadowTuningForHalf } from "../src/render/threeShadows.ts";

// A fixed line-up of the actual instanced residents, including their walking poses.
export function drawModels(state) {
  const canvas = document.createElement("canvas");
  document.body.replaceChildren(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(1180, 380);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe4cc9f);
  const lamp = new THREE.DirectionalLight(0xffeed9, 2.1);
  lamp.position.set(-4, 6, 5);
  scene.add(lamp, new THREE.HemisphereLight(0xfffaff, 0xffdbbc, 1.6));
  const crowd = createResidents({ skinTone: { roughness: .8 }, windowGlow: new THREE.MeshStandardMaterial() });
  scene.add(crowd.group);
  const walkers = [], routines = new Uint32Array(60);
  const wardrobes = [15, 2, 7, 9, 10, 42];
  for (const [i, yaw] of [.45, 0, -.7, .1, -.28, 2.75].entries()) {
    const x = (i - 2.5) * .34;
    walkers.push(i, x, 0, x + Math.sin(yaw), Math.cos(yaw));
    routines.set([0, 5, 12, wardrobes[i], 0, 0, i === 3 ? 10 : 4, 0, i === 0 ? 8 : 9, 0], i * 10);
  }
  crowd.update(state, 5, () => 0, 11, undefined, true, {
    walkers, fraction: 0, routines, slot: 8, carts: [], purchased: () => true,
  });
  const camera = new THREE.OrthographicCamera(-1.04, 1.04, .335, -.335, .01, 100);
  camera.position.set(0, 1.45, 6);
  camera.lookAt(0, .24, 0);
  renderer.render(scene, camera);
  return {
    orbit() {
      scene.remove(crowd.group);
      crowd.dispose();
      return orbitCargo(renderer, scene);
    },
    pan: () => panShadow(renderer),
    quay: () => panQuay(renderer),
  };
}

// Sample the deck at oblique angles during a pan. Vary depth
// precision independently of framing to expose coincident top faces.
function panQuay(renderer) {
  const size = 512;
  renderer.setSize(size, size);
  renderer.shadowMap.enabled = false;
  const gl = renderer.getContext();
  const camera = new THREE.PerspectiveCamera(35, 1, .35, 920);
  const mats = createPaintedMaterialBank();
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI));
  const base = new Uint8Array(size * size * 4), pixels = base.slice();
  let changes = 0, samples = 0, missing = 0;
  for (let turn = 0; turn < 4; turn++) {
    const { group } = buildBuilding3D("kontor", 1, mats, 1, undefined, turn);
    // Keep the entire quay, including any independently modelled trim.
    // Exclude the building, cargo and pilings which occlude the joint.
    group.traverse(mesh => {
      if (!mesh.isMesh) return;
      const box = new THREE.Box3().setFromObject(mesh);
      const bounds = box.getSize(new THREE.Vector3());
      mesh.visible = Math.max(bounds.x, bounds.z) > 2.6 && Math.abs(box.max.y - .45) < .001;
    });
    scene.add(group);
    group.position.set(58, 0, 117);
    for (let step = 0; step < 4; step++) {
      camera.position.set(56.7 + step * .8, 5.2, 122);
      camera.lookAt(58, .45, 117);
      for (const target of [base, pixels]) {
        camera.near = target === base ? .35 : .13;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, target);
      }
      const point = new THREE.Vector3();
      for (const side of [-1, 1]) for (let k = -135; k <= 135; k++) {
        for (const [x, z] of [[side * 1.355, k / 100], [k / 100, side * 1.355]]) {
          point.set(58 + x, .45, 117 + z).project(camera);
          const col = Math.floor((point.x + 1) * size / 2);
          const row = Math.floor((point.y + 1) * size / 2);
          if (col < 0 || col >= size || row < 0 || row >= size) throw new Error("Deck outside frame");
          const i = (row * size + col) * 4;
          samples++;
          if (base[i] === 0 && base[i+1] === 0 && base[i+2] === 0) missing++;
          if ([0, 1, 2].some(c => Math.abs(base[i+c] - pixels[i+c]) > 20)) changes++;
        }
      }
    }
    scene.remove(group);
    group.traverse(mesh => mesh.geometry?.dispose());
  }
  disposePaintedMaterialBank(mats);
  return { changes, samples, missing };
}

// Use a real quay position and a perspective depth buffer. The centre of the
// lid stays in view throughout the orbit, so its unlit colour must stay put.
function orbitCargo(renderer, scene) {
  const wood = new THREE.MeshBasicMaterial({ color: 0xe9b864 });
  const rails = new THREE.MeshBasicMaterial({ color: 0x643620 });
  const crate = createBracedCrate(wood, rails, .38);
  scene.add(crate);
  crate.position.set(64, .45, 64);
  const camera = new THREE.PerspectiveCamera(42, 1, .35, 920);
  renderer.setSize(420, 420);
  const ctx = renderer.getContext();
  let previous, changes = 0, total = 0, missingWood = 0;
  for (let i = 0; i < 24; i++) {
    const t = .12 * i;
    camera.position.set(64 + Math.sin(t) * 1.1, 2.4, 64 + Math.cos(t) * 1.1);
    camera.lookAt(64, .45 + .38 * .88, 64);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(48 * 48 * 4);
    ctx.readPixels(186, 186, 48, 48, ctx.RGBA, ctx.UNSIGNED_BYTE, pixels);
    // Compare the red channel. Wood and rail differ by 133 levels.
    for (let k = 0; k < pixels.length; k += 4) {
      if (Math.abs(pixels[k] - 0xe9) > 10) missingWood++;
      if (previous) {
        total++;
        if (Math.abs(previous[k] - pixels[k]) > 50) changes++;
      }
    }
    previous = pixels;
  }
  return { changes, total, missingWood };
}

// Pan by exactly one pixel per frame and follow a strip of ground just
// outside the crate. The sun, ground and crate are stationary. A filter
// seeded from screen coordinates will shimmer along the edge of the shadow.
function panShadow(renderer) {
  renderer.setSize(512, 512);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 100);
  camera.up.set(0, 0, -1);
  const sun = new THREE.DirectionalLight(0xffffff, 3.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const { far, ...filter } = shadowTuningForHalf(26, 2048);
  Object.assign(sun.shadow, filter);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, bottom: -26, top: 26, near: 2, far });
  sun.shadow.camera.updateProjectionMatrix();
  sun.position.set(64 - 18, 27.5, 64 - 14);
  sun.target.position.set(64, 0, 64);
  scene.add(sun, sun.target, new THREE.AmbientLight(0xffffff, .35));
  const white = new THREE.MeshStandardMaterial({ roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), white);
  ground.position.set(64, 0, 64);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const crate = createBracedCrate(white, white, .38);
  crate.position.set(64, 0, 64);
  scene.add(ground, crate);
  const ctx = renderer.getContext();
  let previous, changes = 0, total = 0, min = 255, max = 0;
  for (let i = 0; i < 16; i++) {
    camera.position.set(64 + i / 256, 5, 64);
    camera.lookAt(camera.position.x, 0, 64);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(100 * 200 * 4);
    ctx.readPixels(307 - i, 112, 100, 200, ctx.RGBA, ctx.UNSIGNED_BYTE, pixels);
    for (let k = 0; k < pixels.length; k += 4) {
      min = Math.min(min, pixels[k]);
      max = Math.max(max, pixels[k]);
      if (previous) {
        total++;
        if (Math.abs(previous[k] - pixels[k]) > 10) changes++;
      }
    }
    previous = pixels;
  }
  return { changes, total, contrast: max - min };
}
