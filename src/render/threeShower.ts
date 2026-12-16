import * as THREE from "#island-scene";
import { getTile } from "../engine/pathfinding.ts";
import { nextRandom } from "../engine/rng.ts";
import type { GameState } from "../engine/types.ts";
import type { Camera3D } from "./threeRenderer.ts";
import type { weather } from "../engine/islandLife.ts";

const COUNT = 920;
const PALETTE = [0x926ada, 0x679bec, 0x51d6da, 0x94d76e, 0xffe98a, 0xffaf62, 0xff7663];

function spectralArch() {
  const pos: number[] = [],
    colors: number[] = [],
    idx: number[] = [];
  const steps = 80;
  for (let i = 0; i <= steps; i++) {
    const a = (i * Math.PI) / steps;
    for (let j = 0; j < PALETTE.length; j++) {
      const r = 1 + 0.009 * j;
      pos.push(r * Math.cos(a), r * Math.sin(a), 0);
      const c = new THREE.Color(PALETTE[j]!);
      colors.push(c.r, c.g, c.b, Math.sin(a) ** 0.4 * (j === 0 || j === 6 ? 0 : 1));
      const k = i * PALETTE.length + j;
      if (i < steps && j < 6) idx.push(k, k + 1, k + 7, k + 7, k + 1, k + 8);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(idx);
  return new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
}

/** The shower follows a volume around the camera. The rainbow stands beyond the
 * town and is depth-tested, so a nearby steeple can pass in front of it. */
export class Shower extends THREE.Group {
  private stream = new Float32Array(COUNT * 4);
  private streaks = new THREE.BufferAttribute(new Float32Array(COUNT * 6), 3);
  private rain = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ transparent: true, color: 0xcae6fb, depthWrite: false }),
  );
  private rainbow = spectralArch();
  private pool = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    new THREE.MeshPhongMaterial({ color: 0x97c7dc, transparent: true, depthWrite: false, shininess: 90 }),
    64,
  );
  private glint = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.94, 1, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf7fbff, transparent: true, depthWrite: false }),
    64,
  );
  private mat = new THREE.Matrix4();

  constructor() {
    super();
    this.name = "harbor-weather";
    this.rainbow.name = "rainbow";
    this.rain.name = "fine-rain";
    this.pool.name = "puddles";
    this.streaks.setUsage(THREE.DynamicDrawUsage);
    this.rain.geometry.setAttribute("position", this.streaks);
    this.add(this.rain, this.rainbow, this.pool, this.glint);
    this.rain.frustumCulled = this.pool.frustumCulled = this.glint.frustumCulled = false;
    let seed = 3411;
    for (let i = 0; i < this.stream.length; i++) {
      const n = nextRandom(seed);
      this.stream[i] = n.value;
      seed = n.nextState;
    }
  }

  update(
    s: GameState,
    t: number,
    cam: Camera3D,
    camera: THREE.PerspectiveCamera,
    sample: (x: number, z: number) => number,
    sky: ReturnType<typeof weather>,
    reduced: boolean,
  ) {
    this.visible = sky.rain + sky.wet + sky.rainbow > 0;
    this.rain.visible = sky.rain > 0 && !reduced;
    this.rainbow.visible = sky.rainbow > 0;
    this.pool.visible = sky.wet > 0;
    this.glint.visible = sky.rain > 0 && sky.wet > 0 && !reduced;
    if (!this.visible) return;
    const d = Math.max(9, cam.distance),
      x = cam.targetX,
      z = cam.targetZ;
    if (this.rain.visible) {
      this.rain.material.opacity = 0.31 * sky.rain;
      const span = d * 1.35;
      for (let i = 0; i < COUNT; i++) {
        const j = i * 4;
        const y = (this.stream[j]! + t * (0.66 + 0.3 * this.stream[j + 1]!)) % 1;
        const px = x + (this.stream[j + 2]! - 0.5) * span - y * 0.68;
        const pz = z + (this.stream[j + 3]! - 0.5) * span;
        const py = (1 - y) * Math.min(d, 12);
        this.streaks.setXYZ(2 * i, px, py, pz);
        this.streaks.setXYZ(2 * i + 1, px - 0.027, py - 0.26, pz);
      }
      this.streaks.needsUpdate = true;
    }
    if (this.rainbow.visible) {
      this.rainbow.material.opacity = sky.rainbow * 0.57;
      const width = Math.min(1.3, camera.aspect);
      const r = width * d * 0.68,
        back = d * 1.12;
      this.rainbow.position.set(x - Math.sin(cam.yaw) * back, 0.12, z - Math.cos(cam.yaw) * back);
      this.rainbow.rotation.y = cam.yaw;
      this.rainbow.scale.set(r, d * 0.5, 1);
    }
    if (!this.pool.visible) return;
    this.pool.material.opacity = sky.wet * 0.49;
    this.glint.material.opacity = sky.rain * sky.wet * 0.62;
    this.pool.count = this.glint.count = 0;
    for (let dx = -7; dx <= 7 && this.pool.count < 64; dx++)
      for (let dz = -7; dz <= 7; dz++) {
        const tx = Math.round(x) + dx,
          tz = Math.round(z) + dz;
        const index = (Math.imul(tx, 1307) ^ Math.imul(tz, 3197) ^ s.seed) >>> 0;
        if (index % 5 !== 0) continue;
        const tile = getTile(s, tx, tz);
        if (!tile || tile.buildingId !== null || (tile.terrain !== "grass" && tile.terrain !== "sand"))
          continue;
        const y = sample(tx, tz) - 0.02;
        const size = (0.17 + this.stream[index % COUNT]! * 0.21) * sky.wet;
        this.pool.setMatrixAt(
          this.pool.count++,
          this.mat.makeScale(size, 1, size * 0.62).setPosition(tx, y, tz),
        );
        const ripple = size * ((t * 1.63 + (index % 100) * 0.01) % 1) * 0.6;
        this.glint.setMatrixAt(
          this.glint.count++,
          this.mat.makeScale(ripple, 1, ripple).setPosition(tx, y + 0.006, tz),
        );
        if (this.pool.count === 64) break;
      }
    this.pool.instanceMatrix.needsUpdate = this.glint.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    for (const obj of [this.rain, this.pool, this.glint, this.rainbow]) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    this.pool.dispose();
    this.glint.dispose();
  }
}
