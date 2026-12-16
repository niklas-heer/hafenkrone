import * as THREE from "three";
import { BUILDING_DEFS } from "/src/engine/buildings.ts";
import { waveTexture, patternTexture, shoreField } from "./textures.mjs";
import { dome, sea, air } from "./shaders.mjs";

const wrap = n => ((n % 1) + 1) % 1;
const clamp = THREE.MathUtils.clamp;

/** Replaces the sea and the sky of the regular renderer. Scene updates, camera,
 * picking, HUD, economy and saves stay with the game. */
export async function install(host) {
  const r = host.renderer, gpu = r.renderer, scene = r.scene;
  const flags = new URLSearchParams(location.search);
  const canMirror = flags.get("mirror") !== "0";
  const stats = window.engineLab = {
    mode: "ocean", draws: 0, mirrors: 0, mirrorCalls: 0, mirrorSize: [0, 0], shoreMs: 0,
  };

  const value = v => ({value: v});
  const color = () => value(new THREE.Color()), vec2 = () => value(new THREE.Vector2());
  const u = {
    uPattern: value(patternTexture()), uWaves: value(waveTexture()), uShore: value(null), uMirror: value(null),
    uShoreFrame: value(new THREE.Vector4()), uMirrorMatrix: value(new THREE.Matrix4()),
    uHorizon: color(), uHaze: color(), uZenith: color(), uGlow: color(), uSunColor: color(), uSkyLight: color(), uFogColor: color(),
    uSunDir: value(new THREE.Vector3(0, 1, 0)), uSunScreen: vec2(), uCloudDrift: vec2(),
    uDriftA: vec2(), uDriftB: vec2(), uDriftC: vec2(),
    uGlowStrength: value(0), uNight: value(0), uCover: value(.5), uSunPower: value(1), uSwash: value(0), uBreath: value(0),
    uFogDensity: value(0), uMirrorStrength: value(0), uAir: value(0),
  };
  const pick = (...sources) => {
    const code = sources.join("\n");
    return Object.fromEntries(Object.entries(u).filter(([name]) => code.includes(name)));
  };

  // Rendering as if to the display keeps every island material on its existing
  // shader variant. A plain target would recompile the town without tone mapping.
  const target = new THREE.WebGLRenderTarget(1, 1, {colorSpace: THREE.SRGBColorSpace, generateMipmaps: false});
  target.isXRRenderTarget = true;
  u.uMirror.value = target.texture;
  const eye = new THREE.PerspectiveCamera();
  eye.matrixAutoUpdate = true;

  const airMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    name: "ocean-air", uniforms: pick(air.fragment), vertexShader: air.vertex, fragmentShader: air.fragment,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  airMesh.geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  airMesh.frustumCulled = false;
  airMesh.renderOrder = 90;
  airMesh.raycast = () => {};
  scene.add(airMesh);

  let rig, shore, layout, wallsKey;
  function adopt(next) {
    rig = next;
    shore?.map.dispose();
    const start = performance.now();
    shore = shoreField(host.state(), rig.sampleHeight);
    stats.shoreMs = Math.round(performance.now() - start);
    u.uShore.value = shore.map;
    u.uShoreFrame.value.copy(shore.frame);
    layout = wallsKey = undefined;

    const water = new THREE.ShaderMaterial({
      name: "ocean-water", lights: true, transparent: true,
      uniforms: {...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...pick(sea.vertex, sea.fragment)},
      vertexShader: sea.vertex, fragmentShader: sea.fragment,
    });
    // The game writes its usual daylight here. This shader reads the sample directly.
    Object.assign(water, {color: new THREE.Color(), emissive: new THREE.Color(), emissiveIntensity: 0, roughness: 0, bumpScale: 0});
    rig.waterMesh.material.dispose();
    rig.waterMesh.material = water;

    rig.skyMesh.material.dispose();
    rig.skyMesh.material = new THREE.ShaderMaterial({
      name: "ocean-sky", side: THREE.BackSide, depthWrite: false, uniforms: pick(dome.fragment),
      vertexShader: dome.vertex, fragmentShader: dome.fragment,
    });
    for (const mesh of [rig.foamMesh, rig.rippleMesh, rig.sparkleMesh]) if (mesh) mesh.visible = false;
  }

  function walls() {
    if (layout === r.lastBuildingLayoutHash) return;
    layout = r.lastBuildingLayoutHash;
    const list = [];
    for (const b of host.state().buildings) {
      const n = BUILDING_DEFS[b.type].footprint, x = b.x + (n - 1) / 2, z = b.y + (n - 1) / 2;
      if (b.type === "kontor" || rig.sampleHeight(x, z) <= 0) list.push({x, z, r: b.type === "kontor" ? 1.46 : n / 2 - .06});
      if (b.type === "kontor" && rig.harbourLight.x > -900)
        list.push({x: x + rig.harbourLight.x, z: z + rig.harbourLight.y, r: .95, round: true});
    }
    const key = JSON.stringify(list);
    if (key !== wallsKey) shore.update(list);
    wallsKey = key;
  }

  const ray = new THREE.Vector3(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  function waterInView(camera) {
    for (let j = 0; j < 7; j++) for (let i = 0; i < 9; i++) {
      ray.set(i / 4 - 1, j / 3 - 1, .5).unproject(camera).sub(camera.position);
      if (ray.y > -.001) continue;
      ray.multiplyScalar(-camera.position.y / ray.y).add(camera.position);
      const d = shore.distance(ray.x, ray.z);
      if (d > 0 && d < 14) return true;
    }
    return false;
  }

  const size = new THREE.Vector2(), clear = new THREE.Color();
  // Small, flat or wet things add draw calls but nothing a ripple would show.
  const skipped = () => [rig.waterMesh, rig.skyMesh, rig.starsMesh, airMesh, r.overlayGroup, r.buildGridGroup, r.siteGroup,
    r.roadGroup, r.natureGroup, r.bay.group, r.followRing, r.delivery, r.life, r.smokePool.group, r.flock, r.crowd.group,
    r.fleet.group, r.villagerBatch.group];
  function mirror(camera) {
    gpu.getDrawingBufferSize(size);
    const scale = Math.min(.5, 720 / Math.max(size.x, size.y));
    const w = Math.max(1, Math.round(size.x * scale)), h = Math.max(1, Math.round(size.y * scale));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    stats.mirrorSize = [w, h];

    eye.position.copy(camera.position).setY(-camera.position.y);
    camera.getWorldDirection(ray);
    eye.up.set(0, 1, 0);
    eye.lookAt(eye.position.x + ray.x, eye.position.y - ray.y, eye.position.z + ray.z);
    eye.updateMatrixWorld();
    eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    u.uMirrorMatrix.value.copy(bias).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

    // Tilt the near plane onto the water (Lengyel). Nothing below it can leak
    // into the reflection, and no shader needs a clipping variant.
    plane.set(ray.set(0, 1, 0), -.015).applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

    const hidden = skipped().filter(o => o?.visible), background = scene.background;
    const shadows = gpu.shadowMap.needsUpdate, alpha = gpu.getClearAlpha(), calls = gpu.info.render.calls;
    gpu.getClearColor(clear);
    for (const o of hidden) o.visible = false;
    scene.background = null;
    gpu.shadowMap.needsUpdate = false;
    try {
      gpu.setClearColor(0, 0);
      gpu.setRenderTarget(target);
      draw(scene, eye);
    } finally {
      gpu.setRenderTarget(null);
      gpu.setClearColor(clear, alpha);
      gpu.shadowMap.needsUpdate = shadows;
      scene.background = background;
      for (const o of hidden) o.visible = true;
    }
    stats.mirrors++;
    stats.mirrorCalls = gpu.info.render.calls - calls;
  }

  let hour, age = Infinity, seconds = 0, drawnTiles;
  const at = new THREE.Vector3(Infinity), facing = new THREE.Vector3(), look = new THREE.Vector3();
  function weather(camera) {
    const d = r.daylight, t = seconds;
    u.uHorizon.value.copy(d.skyHorizon);
    u.uHaze.value.copy(d.skyHaze);
    u.uZenith.value.copy(d.skyZenith);
    u.uGlow.value.copy(d.skyGlowColor);
    u.uGlowStrength.value = d.skyGlowStrength;
    u.uNight.value = d.nightFactor;
    u.uSunDir.value.copy(d.keyOffset).normalize();
    u.uSunColor.value.copy(d.keyColor);
    u.uSunPower.value = r.sun.intensity * .5;
    u.uSkyLight.value.copy(r.hemi.color).multiplyScalar(r.hemi.intensity * .62);
    u.uFogColor.value.copy(scene.fog.color);
    u.uFogDensity.value = scene.fog.density;
    // Wrapped on the CPU, so an island that is years old keeps smooth water.
    u.uCloudDrift.value.set(wrap(t * .0011), wrap(t * .0006));
    u.uDriftA.value.set(wrap(-t * .011), wrap(t * .007));
    u.uDriftB.value.set(wrap(t * .019), wrap(-t * .023));
    u.uDriftC.value.set(wrap(-t * .041), wrap(-t * .027));
    u.uSwash.value = wrap(t * .17);
    u.uBreath.value = Math.sin(t * 1.07 % (Math.PI * 2));
    u.uCover.value = .53 + .05 * Math.sin(t * .011);
    ray.copy(u.uSunDir.value).multiplyScalar(300).add(camera.position).applyMatrix4(camera.matrixWorldInverse);
    const ahead = ray.z < 0;
    ray.applyMatrix4(camera.projectionMatrix);
    if (ahead) u.uSunScreen.value.set(clamp(ray.x, -1.5, 1.5), clamp(ray.y, -1.3, 1.7));
    else u.uSunScreen.value.set(0, 1.9);
    u.uAir.value = (ahead ? .13 : .05) * d.skyGlowStrength * (1 - d.nightFactor * .6);
  }

  const render = r.render.bind(r);
  let lightHour;
  r.render = (...args) => {
    seconds = args[3] / 1000;
    lightHour = args[4];
    render(...args);
  };
  const draw = gpu.render.bind(gpu);
  // Count both passes in the lab's own draw call and triangle figures.
  gpu.info.autoReset = false;
  gpu.render = (what, camera) => {
    if (what !== scene) return draw(what, camera);
    gpu.info.reset();
    if (r.terrainRig !== rig) adopt(r.terrainRig);
    walls();
    r.bay.glimmerMesh.visible = false;
    camera.updateMatrixWorld();
    weather(camera);

    const distance = camera.position.y;
    const strength = canMirror ? 1 - THREE.MathUtils.smoothstep(distance, 48, 78) : 0;
    u.uMirrorStrength.value = 0;
    if (strength > 0 && waterInView(camera)) {
      camera.getWorldDirection(look);
      const fresh = hour !== lightHour && !(Math.abs(hour - lightHour) < .05) || drawnTiles !== host.state().tiles ||
        at.distanceTo(camera.position) > .8 || facing.dot(look) < .9995;
      // Each image keeps its own projection, so alternate frames can reuse it.
      if (++age >= 2 || fresh) {
        if (!r.sun.shadow.map) draw(scene, camera);
        mirror(camera);
        age = 0;
        hour = lightHour;
        drawnTiles = host.state().tiles;
        at.copy(camera.position);
        facing.copy(look);
      }
      u.uMirrorStrength.value = strength;
    } else age = Infinity;
    draw(scene, camera);
    stats.draws++;
  };
  const dispose = gpu.dispose.bind(gpu);
  gpu.dispose = () => {
    scene.remove(airMesh);
    airMesh.geometry.dispose();
    airMesh.material.dispose();
    target.dispose();
    u.uPattern.value.dispose();
    u.uWaves.value.dispose();
    shore?.map.dispose();
    dispose();
  };
  host.invalidateScene();
}
