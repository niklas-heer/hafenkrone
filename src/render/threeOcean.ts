import * as THREE from "three";
import type { GameState } from "../engine/types.ts";
import type { TerrainRig } from "./threeTerrain.ts";
import type { DaylightSample } from "./threeDaylight.ts";
import { waveTexture, patternTexture, shoreField } from "./threeOceanTextures.ts";
import { dome, sea, air } from "./threeOceanShaders.ts";

const wrap = (n: number) => n - Math.floor(n);
const clamp = THREE.MathUtils.clamp;
export type Ocean = ReturnType<typeof createOcean>;

/** A single reflection and two repeating wave maps for the renderer's
 * lifetime. Each new island owns its water and sky materials. */
export function createOcean(gpu: THREE.WebGLRenderer, scene: THREE.Scene, skip: THREE.Object3D[]) {
  const value = <T>(v: T) => ({value: v});
  const color = () => value(new THREE.Color()), vec2 = () => value(new THREE.Vector2());
  const u = {
    uPattern: value(patternTexture()), uWaves: value(waveTexture()), uShore: value<THREE.Texture | null>(null), uMirror: value<THREE.Texture | null>(null),
    uShoreFrame: value(new THREE.Vector4()), uMirrorMatrix: value(new THREE.Matrix4()),
    uHorizon: color(), uHaze: color(), uZenith: color(), uGlow: color(), uSunColor: color(), uSkyLight: color(), uFogColor: color(),
    uSunDir: value(new THREE.Vector3(0, 1, 0)), uSunScreen: vec2(), uCloudDrift: vec2(),
    uDriftA: vec2(), uDriftB: vec2(), uDriftC: vec2(),
    uGlowStrength: value(0), uNight: value(0), uCover: value(.5), uSunPower: value(1), uSwash: value(0), uBreath: value(0),
    uFogDensity: value(0), uMirrorStrength: value(0), uAir: value(0),
  };
  const pick = (...sources: string[]) => {
    const code = sources.join("\n");
    return Object.fromEntries(Object.entries(u).filter(([name]) => code.includes(name)));
  };

  // Rendering as if to the display keeps every island material on its existing
  // shader variant. A plain target would recompile the town without tone mapping.
  const target = new THREE.WebGLRenderTarget(1, 1, {colorSpace: THREE.SRGBColorSpace, generateMipmaps: false});
  // Three r187 selects matching tone mapping and RGBA8 output for display
  // targets. Check the encoding and shader count after a Three upgrade.
  Object.assign(target, { isXRRenderTarget: true });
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

  const hidden: THREE.Object3D[] = [];
  let shore: ReturnType<typeof shoreField>;
  let towerX = NaN, towerZ = NaN;
  function surface(state: GameState, sampleHeight: TerrainRig["sampleHeight"]) {
    shore?.map.dispose();
    shore = shoreField(state, sampleHeight);
    u.uShore.value = shore.map;
    u.uShoreFrame.value.copy(shore.frame);
    age = Infinity;
    towerX = towerZ = NaN;
    const water = new THREE.ShaderMaterial({
      name: "ocean-water", lights: true, transparent: true,
      uniforms: {...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...pick(sea.vertex, sea.fragment)},
      vertexShader: sea.vertex, fragmentShader: sea.fragment,
    });
    const sky = new THREE.ShaderMaterial({
      name: "ocean-sky", side: THREE.BackSide, depthWrite: false, uniforms: pick(dome.fragment),
      vertexShader: dome.vertex, fragmentShader: dome.fragment,
    });
    return {water, sky};
  }
  const ray = new THREE.Vector3(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
  function waterInView(camera: THREE.PerspectiveCamera) {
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
  function hide(o?: THREE.Object3D) {
    if (o?.visible) {
      o.visible = false;
      hidden.push(o);
    }
  }
  function mirror(camera: THREE.PerspectiveCamera, rig: TerrainRig, limit: number, needShadow: boolean) {
    gpu.getDrawingBufferSize(size);
    const scale = Math.min(.5, limit / Math.max(size.x, size.y));
    const w = Math.max(1, Math.round(size.x * scale)), h = Math.max(1, Math.round(size.y * scale));
    if (target.width !== w || target.height !== h) target.setSize(w, h);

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
    q.set((Math.sign(clip.x) + e[8]!) / e[0]!, (Math.sign(clip.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

    const background = scene.background, previous = gpu.getRenderTarget();
    const shadows = gpu.shadowMap.needsUpdate, alpha = gpu.getClearAlpha();
    gpu.getClearColor(clear);
    hide(rig.waterMesh);
    hide(rig.skyMesh);
    hide(rig.starsMesh);
    hide(airMesh);
    for (const o of skip) hide(o);
    scene.background = null;
    gpu.shadowMap.needsUpdate = needShadow;
    try {
      gpu.setClearColor(0, 0);
      gpu.setRenderTarget(target);
      gpu.render(scene, eye);
    } finally {
      gpu.setRenderTarget(previous);
      gpu.setClearColor(clear, alpha);
      gpu.shadowMap.needsUpdate = shadows;
      scene.background = background;
      for (const o of hidden) o.visible = true;
      hidden.length = 0;
    }
  }

  let hour = NaN, age = Infinity;
  const at = new THREE.Vector3(Infinity), facing = new THREE.Vector3(), look = new THREE.Vector3();
  function weather(camera: THREE.PerspectiveCamera, d: DaylightSample, t: number, power: number) {
    u.uHorizon.value.copy(d.skyHorizon);
    u.uHaze.value.copy(d.skyHaze);
    u.uZenith.value.copy(d.skyZenith);
    u.uGlow.value.copy(d.skyGlowColor);
    u.uGlowStrength.value = d.skyGlowStrength;
    u.uNight.value = d.nightFactor;
    u.uSunDir.value.copy(d.keyOffset).normalize();
    u.uSunColor.value.copy(d.keyColor);
    u.uSunPower.value = power * .5;
    u.uSkyLight.value.copy(d.hemiSky).multiplyScalar(d.hemiIntensity * .62);
    if (scene.fog instanceof THREE.FogExp2) {
      u.uFogColor.value.copy(scene.fog.color);
      u.uFogDensity.value = scene.fog.density;
    }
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

  return {
    surface,
    invalidate() { age = Infinity; },
    prepare(
      state: GameState, rig: TerrainRig, camera: THREE.PerspectiveCamera,
      light: THREE.DirectionalLight, daylight: DaylightSample, seconds: number,
      layoutChanged: boolean, paused: boolean, reduced: boolean, allowMirror = true,
    ) {
      const tower = rig.harbourLight;
      const changed = layoutChanged || tower.x !== towerX || tower.y !== towerZ;
      if (changed) {
        shore.update(state.buildings, tower);
        towerX = tower.x;
        towerZ = tower.y;
      }
      camera.updateMatrixWorld();
      weather(camera,daylight,seconds,light.intensity);
      u.uMirrorStrength.value = 0;
      const strength = allowMirror ? 1 - THREE.MathUtils.smoothstep(camera.position.y, 31, 51) : 0;
      if (!strength || !waterInView(camera)) {
        age = Infinity;
        return;
      }
      // Project each cached image with its own camera. A pan, an edit or a
      // paused redraw must still show the correct quay immediately.
      camera.getWorldDirection(look);
      const fresh = changed || paused || Math.abs(hour-daylight.hour) >= .05 ||
        at.distanceToSquared(camera.position) > .64 || facing.dot(look) < .9995;
      if (++age >= (reduced ? 3 : 2) || fresh) {
        mirror(camera, rig, reduced ? 420 : 640, !light.shadow.map);
        age = 0;
        hour = daylight.hour;
        at.copy(camera.position);
        facing.copy(look);
      }
      u.uMirrorStrength.value = strength;
    },
    dispose() {
      scene.remove(airMesh);
      airMesh.geometry.dispose();
      airMesh.material.dispose();
      target.dispose();
      u.uPattern.value.dispose();
      u.uWaves.value.dispose();
      shore?.map.dispose();
    },
  };
}
