import * as THREE from "#island-scene";
import { hash2D } from "./threeTerrain.ts";
import type { GameState } from "../engine/types.ts";

/** Short, local shower of paper streamers. No changes to the island's random state. */
export class FestivalStreamers {
  readonly mesh: THREE.InstancedMesh;
  private notice = 0;
  private started = 0;
  private readonly dummy = new THREE.Object3D();
  constructor() {
    const colors = [0xfad169, 0xfef1b4, 0xf0614f, 0x86efd6, 0x579fee];
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.055, 0.12),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      100,
    );
    this.mesh.name = "festival-ribbons";
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < this.mesh.count; i++) this.mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]!));
  }
  update(state: GameState, time: number, reset: boolean) {
    if (reset) {
      this.notice = state.notices[0]?.id ?? 0;
      this.mesh.visible = false;
      return;
    }
    const newest = state.notices[0]?.id ?? 0;
    if (newest > this.notice) {
      const fest = state.notices.find((n) => n.id > this.notice && n.code === "festival");
      this.notice = newest;
      if (
        fest?.focusPos &&
        !(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      ) {
        this.mesh.position.set(fest.focusPos.x, 0, fest.focusPos.y);
        this.started = time;
        this.mesh.visible = true;
      }
    }
    if (!this.mesh.visible) return;
    const age = time - this.started;
    if (age > 6) {
      this.mesh.visible = false;
      return;
    }
    const obj = this.dummy;
    for (let i = 0; i < this.mesh.count; i++) {
      const t = age - (i % 3) * 0.65 - hash2D(i, 9, 47) * 0.7;
      const angle = i * 2.39996;
      const radius = (1.1 + hash2D(i, 7, 23) * 1.6) * (1 - Math.exp(-2 * Math.max(0, t)));
      const y = 1.5 + 3 * (1 - Math.exp(-3 * Math.max(0, t))) - 1.04 * t;
      obj.position.set(Math.cos(angle) * radius + Math.sin(t * 5 + i) * 0.16, y, Math.sin(angle) * radius + 0.14 * t);
      obj.rotation.set(t * 7 + i, t * 3.1, angle + t);
      obj.scale.setScalar(t <= 0 ? 0 : Math.max(0, Math.min(1, (y - 1) * 1.25)));
      obj.updateMatrix();
      this.mesh.setMatrixAt(i, obj.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
