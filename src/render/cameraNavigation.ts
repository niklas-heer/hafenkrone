import type { Camera3D } from "./threeRenderer.ts";

export const CAMERA_FOV = 42;
export const CAMERA_AIM_HEIGHT = 0.35;
const HALF_VIEW = Math.tan(CAMERA_FOV * Math.PI / 360);

export function cameraPitch(cam: Camera3D): number {
  const close = Math.max(0, Math.min(1, (cam.distance - 6.5) / 28));
  const far = Math.max(0, Math.min(1, (cam.distance - 42) / 68));
  const base = 0.34 + close * 0.5 + far * far * (3 - 2 * far) * 0.32;
  return Math.max(0.22, Math.min(1.22, base + cam.pitchOffset));
}

/** Unclamped ground-plane world intersection for precise road picking & sub-tile touch snapping. */
export function groundWorld(cam: Camera3D, x: number, y: number, width: number, height: number) {
  const pitch = cameraPitch(cam);
  const rise = Math.sin(pitch) * cam.distance;
  const run = Math.cos(pitch) * cam.distance;
  const down = rise - CAMERA_AIM_HEIGHT;
  const scale = 2 * HALF_VIEW / height;
  const u = (x - width / 2) * scale;
  const v = (y - height / 2) * scale;
  const depth = rise / Math.max(down + v * run, 1e-4);
  const right = u * Math.hypot(run, down) * depth;
  const back = run + (v * down - run) * depth;
  const c = Math.cos(cam.yaw);
  const s = Math.sin(cam.yaw);
  return {
    x: cam.targetX + right * c + back * s,
    z: cam.targetZ + back * c - right * s,
  };
}

/** Where a point on the land appears on screen. The inverse of `groundWorld`; null behind the camera. */
export function groundToScreen(cam: Camera3D, x: number, z: number, width: number, height: number) {
  const pitch = cameraPitch(cam);
  const rise = Math.sin(pitch) * cam.distance;
  const run = Math.cos(pitch) * cam.distance;
  const down = rise - CAMERA_AIM_HEIGHT;
  const length = Math.hypot(run, down);
  const c = Math.cos(cam.yaw);
  const s = Math.sin(cam.yaw);
  const dx = x - cam.targetX;
  const dz = z - cam.targetZ;
  const right = dx * c - dz * s;
  const ahead = run - (dx * s + dz * c);
  const depth = (ahead * run + rise * down) / length;
  if (depth <= 0) return null;
  const up = (ahead * down - rise * run) / length;
  const scale = height / (2 * HALF_VIEW * depth);
  return { x: width / 2 + right * scale, y: height / 2 - up * scale };
}

/** Ground hit relative to the camera target, without changing the renderer or its shadow frustum. */
export function groundOffset(cam: Camera3D, x: number, y: number, width: number, height: number) {
  const pitch = cameraPitch(cam);
  const rise = Math.sin(pitch) * cam.distance;
  const run = Math.cos(pitch) * cam.distance;
  const down = rise - CAMERA_AIM_HEIGHT;
  const scale = 2 * HALF_VIEW / height;
  const u = (x - width / 2) * scale;
  const v = (y - height / 2) * scale;
  // Intersect the view ray with the island. At street level the upper part of
  // the screen can be sky. Limit the reach there so a small drag stays local.
  const depth = rise / Math.max(down + v * run, rise * 0.5);
  const right = u * Math.hypot(run, down) * depth;
  const back = run + (v * down - run) * depth;
  const c = Math.cos(cam.yaw);
  const s = Math.sin(cam.yaw);
  return { x: right * c + back * s, z: back * c - right * s };
}

/** Consume the slack once, then track incremental angles across the ±π seam. */
export function twistDelta(gesture: { angle: number; twisting: boolean }, angle: number): number {
  const delta = angle - gesture.angle;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  const slack = gesture.twisting ? 0 : 0.14;
  if (Math.abs(turn) <= slack) return 0;
  gesture.angle = angle;
  gesture.twisting = true;
  return turn - Math.sign(turn) * slack;
}
