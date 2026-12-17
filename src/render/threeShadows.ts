import * as THREE from "#island-scene";

/** A light-space box only matters if its shadow can reach the picture.
 * Test the most favourable corner against each camera plane, allowing for
 * projection down to the sea floor and a little camera motion between maps. */
export class IslandShadowFrustum extends THREE.Frustum {
  constructor(private view: THREE.Frustum, private sun: THREE.Vector3) {
    super();
  }

  override intersectsBox(box: THREE.Box3) {
    if (!super.intersectsBox(box)) return false;
    if (this.sun.y <= 0) return true;
    const { min, max } = box;
    const reach = Math.max(0, max.y + 1.2) / this.sun.y;
    for (const plane of this.view.planes) {
      const n = plane.normal;
      const farthest = plane.constant + n.x * (n.x > 0 ? max.x : min.x) +
        n.y * (n.y > 0 ? max.y : min.y) + n.z * (n.z > 0 ? max.z : min.z);
      if (farthest + 2 < Math.min(0, n.dot(this.sun) * reach)) return false;
    }
    return true;
  }
}

/** Step the shadow-casting sun direction once per island minute (0.25° azimuth)
 * so 32–64 ms animated shadow refreshes do not rotate the shadow texel grid at 15–30 Hz. */
export const SHADOW_SUN_HOUR_STEP = 1 / 60;

/** Discrete orthographic shadow half-extents so zooming keeps texel scale constant
 * across each band instead of resizing the grid on every spring frame. */
export const SHADOW_FRUSTUM_BANDS = [10, 16, 26, 40, 54, 68] as const;
/** Reference frustum half-extent for sun light distance and far-plane scaling. */
export const SHADOW_SUN_REF_HALF = 26;
const SHADOW_BAND_HYSTERESIS = 2;

export function quantizeShadowHour(lightHour: number, stepHours = SHADOW_SUN_HOUR_STEP): number {
  if (!Number.isFinite(lightHour)) return 10;
  const wrapped = ((lightHour % 24) + 24) % 24;
  const steps = Math.max(1, Math.round(24 / stepHours));
  const idx = Math.round((wrapped / 24) * steps) % steps;
  return (idx * 24) / steps;
}

export function selectShadowHalf(distance: number, currentHalf: number = SHADOW_FRUSTUM_BANDS[0]): number {
  const raw = distance * 0.92;
  if (raw > currentHalf) {
    for (const band of SHADOW_FRUSTUM_BANDS) {
      if (raw <= band) return band;
    }
    return SHADOW_FRUSTUM_BANDS[SHADOW_FRUSTUM_BANDS.length - 1]!;
  }
  for (const band of SHADOW_FRUSTUM_BANDS) {
    if (band >= currentHalf) return currentHalf;
    const hysteresis = Math.min(SHADOW_BAND_HYSTERESIS, band * 0.12);
    if (raw <= band - hysteresis) return band;
  }
  return currentHalf;
}

/** Keeps PCF softening tight (less Vogel-disk shimmer), scales normalBias with the active
 * shadow texel size to prevent angled self-shadowing across all zoom bands, and keeps
 * constant depth bias small enough not to detach shadows around small walkers and carts. */
export function shadowTuningForHalf(shadowHalf: number, mapSize: number) {
  const texel = (shadowHalf * 2) / mapSize;
  const sunScale = Math.max(1, shadowHalf / SHADOW_SUN_REF_HALF);
  const far = 110 * sunScale;
  return {
    far,
    radius: 1.0,
    bias: -(texel * 0.45) / (far - 2),
    normalBias: texel * 1.15,
  };
}

/** Raises the perspective near plane when the camera sits well above the tallest roofs
 * (≤ 5.5 units above LAND_ELEVATION), increasing view depth precision up to 23×. */
export function cameraNearForHeight(heightAboveLand: number): number {
  return Math.max(0.35, Math.min(8, (heightAboveLand - 5.5) * 0.5));
}

/** Align the map in the sun's own projection so a slow pan doesn't make
 * roof edges crawl. Translate the target and light together to preserve yaw.
 * Pass a fixed island-center anchor so sun rotation pivots near the town rather than world origin. */
export function alignShadowMap(
  light: THREE.DirectionalLight,
  anchor?: { readonly x: number; readonly y: number; readonly z: number },
) {
  const camera = light.shadow.camera;
  const axes = camera.matrixWorld.elements;
  const ax = anchor?.x ?? 0;
  const ay = anchor?.y ?? 0;
  const az = anchor?.z ?? 0;
  const texelX = (camera.right - camera.left) / light.shadow.mapSize.x;
  const texelY = (camera.top - camera.bottom) / light.shadow.mapSize.y;
  for (let i = 0; i <= 4; i += 4) {
    const texel = i === 0 ? texelX : texelY;
    const x = axes[i]!, y = axes[i + 1]!, z = axes[i + 2]!;
    const p = light.position;
    const offset = (p.x - ax) * x + (p.y - ay) * y + (p.z - az) * z;
    const shift = Math.round(offset / texel) * texel - offset;
    p.x += shift * x;
    p.y += shift * y;
    p.z += shift * z;
    const target = light.target.position;
    target.x += shift * x;
    target.y += shift * y;
    target.z += shift * z;
  }
}
