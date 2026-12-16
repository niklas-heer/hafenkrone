import { phaseForHour, type DayPhase } from "../engine/calendar.ts";
import * as THREE from "#island-scene";
import { HORIZON_FOG_COLOR, type TerrainRig } from "./threeTerrain.ts";

/** Baseline 10:00 key light offset (matches the original Hafenkrone daylight angle). */
const BASE_LIGHT_X = -18;
const BASE_LIGHT_Y = 27.5;
const BASE_LIGHT_Z = -14;
const BASE_LIGHT_RADIUS = Math.hypot(BASE_LIGHT_X, BASE_LIGHT_Y, BASE_LIGHT_Z);
const BASE_AZIMUTH = Math.atan2(BASE_LIGHT_Z, BASE_LIGHT_X);
const BASE_FILL_RADIUS = Math.hypot(6, 10);
const BASE_FILL_AZIMUTH_DELTA = Math.atan2(10, 6) - BASE_AZIMUTH;

export interface DaylightSample {
  hour: number;
  phase: DayPhase;
  nightFactor: number;
  beaconGlow: number;
  starOpacity: number;
  exposure: number;
  fogDensityScale: number;
  keyColor: THREE.Color;
  keyIntensity: number;
  keyOffset: THREE.Vector3;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  fillPosition: THREE.Vector3;
  fogColor: THREE.Color;
  skyHorizon: THREE.Color;
  skyHaze: THREE.Color;
  skyZenith: THREE.Color;
  skyGlowColor: THREE.Color;
  skyGlowStrength: number;
  waterTint: THREE.Color;
  waterEmissive: THREE.Color;
  waterEmissiveIntensity: number;
  waterRoughness: number;
  foamColor: THREE.Color;
  foamOpacityScale: number;
  sparkleColor: THREE.Color;
  sparkleOpacity: number;
  windowColor: THREE.Color;
  windowEmissive: THREE.Color;
  windowEmissiveIntensity: number;
}

type CompiledKeyframe = Omit<DaylightSample, "phase" | "keyOffset" | "fillPosition">;
type RawKeyframe = Record<keyof CompiledKeyframe, number>;

const RAW_KEYFRAMES: readonly RawKeyframe[] = [
  {
    // 00:00 — Deep luminous moonlit night (cool readable silver-blue light, warm windows)
    hour: 0.0,
    nightFactor: 1.0,
    beaconGlow: 1.0,
    starOpacity: 0.68,
    exposure: 1.02,
    fogDensityScale: 1.12,
    keyColor: 0x9ec4f5,
    keyIntensity: 0.92,
    hemiSky: 0x759dd0,
    hemiGround: 0x3e516b,
    hemiIntensity: 0.84,
    fillColor: 0x4f74a3,
    fillIntensity: 0.48,
    fogColor: 0x16253c,
    skyHorizon: 0x1b304d,
    skyHaze: 0x142640,
    skyZenith: 0x091326,
    skyGlowColor: 0x6b97cc,
    skyGlowStrength: 0.24,
    waterTint: 0x5a7fa3,
    waterEmissive: 0x154762,
    waterEmissiveIntensity: 0.3,
    waterRoughness: 0.24,
    foamColor: 0x7ca2c6,
    foamOpacityScale: 0.78,
    sparkleColor: 0xb6dcff,
    sparkleOpacity: 0.72,
    windowColor: 0xffe8b5,
    windowEmissive: 0xff9d2e,
    windowEmissiveIntensity: 2.15,
  },
  {
    // 04:30 — Late night holding steady before dawn begins at 05:00
    hour: 4.5,
    nightFactor: 0.96,
    beaconGlow: 0.96,
    starOpacity: 0.6,
    exposure: 1.02,
    fogDensityScale: 1.12,
    keyColor: 0xa0c2eb,
    keyIntensity: 0.88,
    hemiSky: 0x779ecc,
    hemiGround: 0x40536d,
    hemiIntensity: 0.85,
    fillColor: 0x5478a3,
    fillIntensity: 0.48,
    fogColor: 0x192a42,
    skyHorizon: 0x223654,
    skyHaze: 0x182b46,
    skyZenith: 0x0b162b,
    skyGlowColor: 0x769bcc,
    skyGlowStrength: 0.22,
    waterTint: 0x5e82a6,
    waterEmissive: 0x164963,
    waterEmissiveIntensity: 0.28,
    waterRoughness: 0.24,
    foamColor: 0x82a6c8,
    foamOpacityScale: 0.8,
    sparkleColor: 0xb8dcff,
    sparkleOpacity: 0.72,
    windowColor: 0xffe8b8,
    windowEmissive: 0xff9e30,
    windowEmissiveIntensity: 2.1,
  },
  {
    // 05:30 — Early dawn: rose-amber first light meeting cool nocturnal shadows
    hour: 5.5,
    nightFactor: 0.55,
    beaconGlow: 0.62,
    starOpacity: 0.18,
    exposure: 1.04,
    fogDensityScale: 1.08,
    keyColor: 0xff9f60,
    keyIntensity: 1.15,
    hemiSky: 0x8ea7cf,
    hemiGround: 0x4b474d,
    hemiIntensity: 0.82,
    fillColor: 0xd99e84,
    fillIntensity: 0.42,
    fogColor: 0x6b6c84,
    skyHorizon: 0xc4806c,
    skyHaze: 0x7b7a98,
    skyZenith: 0x273b61,
    skyGlowColor: 0xffb478,
    skyGlowStrength: 0.55,
    waterTint: 0x9bb0c4,
    waterEmissive: 0x2c222a,
    waterEmissiveIntensity: 0.16,
    waterRoughness: 0.28,
    foamColor: 0xdfc4ba,
    foamOpacityScale: 0.86,
    sparkleColor: 0xffcfa0,
    sparkleOpacity: 0.78,
    windowColor: 0xfff0cc,
    windowEmissive: 0xffa336,
    windowEmissiveIntensity: 1.55,
  },
  {
    // 06:45 — Golden amber sunrise across the harbor
    hour: 6.75,
    nightFactor: 0.18,
    beaconGlow: 0.24,
    starOpacity: 0.0,
    exposure: 1.06,
    fogDensityScale: 1.03,
    keyColor: 0xffbe76,
    keyIntensity: 1.68,
    hemiSky: 0xdce6f5,
    hemiGround: 0x7d7654,
    hemiIntensity: 0.86,
    fillColor: 0xffe0b2,
    fillIntensity: 0.54,
    fogColor: 0xc8b5a4,
    skyHorizon: 0xf0be8e,
    skyHaze: 0xd8c6bd,
    skyZenith: 0x5b85b3,
    skyGlowColor: 0xffd194,
    skyGlowStrength: 0.62,
    waterTint: 0xdfe6e8,
    waterEmissive: 0x302112,
    waterEmissiveIntensity: 0.07,
    waterRoughness: 0.3,
    foamColor: 0xfce9d6,
    foamOpacityScale: 0.94,
    sparkleColor: 0xffdf9e,
    sparkleOpacity: 0.84,
    windowColor: 0xfff8e6,
    windowEmissive: 0xe8a436,
    windowEmissiveIntensity: 0.92,
  },
  {
    // 08:15 — Fresh coastal morning entering full day
    hour: 8.25,
    nightFactor: 0.02,
    beaconGlow: 0.04,
    starOpacity: 0.0,
    exposure: 1.07,
    fogDensityScale: 1.0,
    keyColor: 0xffe5b8,
    keyIntensity: 1.96,
    hemiSky: 0xeaf4ff,
    hemiGround: 0x7c8f50,
    hemiIntensity: 0.94,
    fillColor: 0xfff2d4,
    fillIntensity: 0.6,
    fogColor: 0xa5cee0,
    skyHorizon: 0xb0d3e2,
    skyHaze: 0xcee5ee,
    skyZenith: 0x599bc4,
    skyGlowColor: 0xfff0cc,
    skyGlowStrength: 0.25,
    waterTint: 0xfafcfc,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0.0,
    waterRoughness: 0.32,
    foamColor: 0xf6fafc,
    foamOpacityScale: 1.0,
    sparkleColor: 0xfff6d4,
    sparkleOpacity: 0.78,
    windowColor: 0xffffff,
    windowEmissive: 0xd99b2e,
    windowEmissiveIntensity: 0.48,
  },
  {
    // 10:00 — Bright natural Hafenkrone signature daylight baseline
    hour: 10.0,
    nightFactor: 0.0,
    beaconGlow: 0.0,
    starOpacity: 0.0,
    exposure: 1.07,
    fogDensityScale: 1.0,
    keyColor: 0xfff0d2,
    keyIntensity: 2.05,
    hemiSky: 0xeef7ff,
    hemiGround: 0x7c914f,
    hemiIntensity: 0.96,
    fillColor: 0xfff6df,
    fillIntensity: 0.63,
    fogColor: HORIZON_FOG_COLOR,
    skyHorizon: HORIZON_FOG_COLOR,
    skyHaze: 0xc5e3ef,
    skyZenith: 0x579ec7,
    skyGlowColor: 0xfff8e6,
    skyGlowStrength: 0.12,
    waterTint: 0xffffff,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0.0,
    waterRoughness: 0.32,
    foamColor: 0xf4fbff,
    foamOpacityScale: 1.0,
    sparkleColor: 0xfff8dc,
    sparkleOpacity: 0.76,
    windowColor: 0xffffff,
    windowEmissive: 0xd99b2e,
    windowEmissiveIntensity: 0.42,
  },
  {
    // 13:00 — Crisp sunlit midday
    hour: 13.0,
    nightFactor: 0.0,
    beaconGlow: 0.0,
    starOpacity: 0.0,
    exposure: 1.08,
    fogDensityScale: 0.98,
    keyColor: 0xfff6e4,
    keyIntensity: 2.15,
    hemiSky: 0xf0f8ff,
    hemiGround: 0x7f9654,
    hemiIntensity: 1.0,
    fillColor: 0xf5f9ff,
    fillIntensity: 0.62,
    fogColor: 0x9cd0e8,
    skyHorizon: 0x9cd0e8,
    skyHaze: 0xc9e8f5,
    skyZenith: 0x4c96c4,
    skyGlowColor: 0xfffaf0,
    skyGlowStrength: 0.08,
    waterTint: 0xffffff,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0.0,
    waterRoughness: 0.31,
    foamColor: 0xf7fcff,
    foamOpacityScale: 1.0,
    sparkleColor: 0xfffbe6,
    sparkleOpacity: 0.8,
    windowColor: 0xffffff,
    windowEmissive: 0xd4962c,
    windowEmissiveIntensity: 0.34,
  },
  {
    // 16:15 — Warm honeyed late afternoon approaching dusk
    hour: 16.25,
    nightFactor: 0.03,
    beaconGlow: 0.05,
    starOpacity: 0.0,
    exposure: 1.07,
    fogDensityScale: 1.0,
    keyColor: 0xffe3b0,
    keyIntensity: 1.95,
    hemiSky: 0xebf1fa,
    hemiGround: 0x82894e,
    hemiIntensity: 0.92,
    fillColor: 0xffecc6,
    fillIntensity: 0.58,
    fogColor: 0xaec8d9,
    skyHorizon: 0xc2ced6,
    skyHaze: 0xd5dee4,
    skyZenith: 0x5590bc,
    skyGlowColor: 0xffe2a8,
    skyGlowStrength: 0.28,
    waterTint: 0xfaf6f0,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0.0,
    waterRoughness: 0.31,
    foamColor: 0xfaf4eb,
    foamOpacityScale: 1.0,
    sparkleColor: 0xffefc2,
    sparkleOpacity: 0.82,
    windowColor: 0xffffff,
    windowEmissive: 0xdf9e30,
    windowEmissiveIntensity: 0.55,
  },
  {
    // 18:00 — Amber coastal sunset with kindling windows & lanterns
    hour: 18.0,
    nightFactor: 0.3,
    beaconGlow: 0.42,
    starOpacity: 0.0,
    exposure: 1.05,
    fogDensityScale: 1.05,
    keyColor: 0xffa85c,
    keyIntensity: 1.58,
    hemiSky: 0xd4bfd8,
    hemiGround: 0x755f4a,
    hemiIntensity: 0.82,
    fillColor: 0xffc896,
    fillIntensity: 0.5,
    fogColor: 0xbd8d7b,
    skyHorizon: 0xe8986c,
    skyHaze: 0xc29299,
    skyZenith: 0x415c8c,
    skyGlowColor: 0xffb668,
    skyGlowStrength: 0.68,
    waterTint: 0xd8c8c2,
    waterEmissive: 0x361e14,
    waterEmissiveIntensity: 0.1,
    waterRoughness: 0.28,
    foamColor: 0xf7d8c1,
    foamOpacityScale: 0.92,
    sparkleColor: 0xffc97a,
    sparkleOpacity: 0.88,
    windowColor: 0xfff3d4,
    windowEmissive: 0xffa130,
    windowEmissiveIntensity: 1.35,
  },
  {
    // 19:20 — Blue hour twilight with glowing village windows & sweeping lighthouse
    hour: 19.35,
    nightFactor: 0.78,
    beaconGlow: 0.85,
    starOpacity: 0.32,
    exposure: 1.03,
    fogDensityScale: 1.1,
    keyColor: 0xc99696,
    keyIntensity: 0.92,
    hemiSky: 0x929fcb,
    hemiGround: 0x383d4c,
    hemiIntensity: 0.8,
    fillColor: 0x9c8899,
    fillIntensity: 0.38,
    fogColor: 0x3c4a6b,
    skyHorizon: 0x7c6270,
    skyHaze: 0x465173,
    skyZenith: 0x162445,
    skyGlowColor: 0xe08f6c,
    skyGlowStrength: 0.42,
    waterTint: 0x7c93b0,
    waterEmissive: 0x1e253d,
    waterEmissiveIntensity: 0.22,
    waterRoughness: 0.26,
    foamColor: 0xb0b8cc,
    foamOpacityScale: 0.84,
    sparkleColor: 0xd4d2e8,
    sparkleOpacity: 0.74,
    windowColor: 0xffebc0,
    windowEmissive: 0xff9e2e,
    windowEmissiveIntensity: 1.9,
  },
  {
    // 20:45 — Early moonlit night settling seamlessly toward midnight
    hour: 20.75,
    nightFactor: 0.98,
    beaconGlow: 0.98,
    starOpacity: 0.64,
    exposure: 1.02,
    fogDensityScale: 1.12,
    keyColor: 0x9bc0f0,
    keyIntensity: 0.9,
    hemiSky: 0x749bcc,
    hemiGround: 0x223348,
    hemiIntensity: 0.84,
    fillColor: 0x5276a6,
    fillIntensity: 0.48,
    fogColor: 0x182840,
    skyHorizon: 0x1e3352,
    skyHaze: 0x162944,
    skyZenith: 0x0a1529,
    skyGlowColor: 0x6b97cc,
    skyGlowStrength: 0.24,
    waterTint: 0x5d82a6,
    waterEmissive: 0x164862,
    waterEmissiveIntensity: 0.29,
    waterRoughness: 0.24,
    foamColor: 0x80a6c9,
    foamOpacityScale: 0.79,
    sparkleColor: 0xb8ddff,
    sparkleOpacity: 0.72,
    windowColor: 0xffe8b5,
    windowEmissive: 0xff9d2e,
    windowEmissiveIntensity: 2.12,
  },
];

function compileFrame(k: RawKeyframe): CompiledKeyframe {
  return {
    ...k,
    keyColor: new THREE.Color(k.keyColor),
    hemiSky: new THREE.Color(k.hemiSky),
    hemiGround: new THREE.Color(k.hemiGround),
    fillColor: new THREE.Color(k.fillColor),
    fogColor: new THREE.Color(k.fogColor),
    skyHorizon: new THREE.Color(k.skyHorizon),
    skyHaze: new THREE.Color(k.skyHaze),
    skyZenith: new THREE.Color(k.skyZenith),
    skyGlowColor: new THREE.Color(k.skyGlowColor),
    waterTint: new THREE.Color(k.waterTint),
    waterEmissive: new THREE.Color(k.waterEmissive),
    foamColor: new THREE.Color(k.foamColor),
    sparkleColor: new THREE.Color(k.sparkleColor),
    windowColor: new THREE.Color(k.windowColor),
    windowEmissive: new THREE.Color(k.windowEmissive),
  };
}

const KEYFRAMES = RAW_KEYFRAMES.map(compileFrame);

const SCRATCH_SKY_COLOR = new THREE.Color();
const SCRATCH_RIPPLE_COLOR = new THREE.Color();
const COOL_RIPPLE_TINT = new THREE.Color(0xcdeef8);

/** Wraps any finite decimal hour cleanly into [0, 24); falls back to 10 for NaN/Infinity. */
export function normalizeLightHour(lightHour: number): number {
  if (!Number.isFinite(lightHour)) return 10;
  const wrapped = ((lightHour % 24) + 24) % 24;
  return wrapped === 24 ? 0 : wrapped;
}

export function getDaylightPhase(lightHour: number): DayPhase {
  return phaseForHour(normalizeLightHour(lightHour));
}

/** Allocates a reusable DaylightSample object so per-frame sampling makes zero heap allocations. */
export function createDaylightSample(): DaylightSample {
  return {
    ...compileFrame(RAW_KEYFRAMES.find((frame) => frame.hour === 10)!),
    phase: "day",
    keyOffset: new THREE.Vector3(BASE_LIGHT_X, BASE_LIGHT_Y, BASE_LIGHT_Z),
    fillPosition: new THREE.Vector3(6, 2, 10),
  };
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Evaluates the continuous 24h solar/lunar shadow arc matching (-18, 27.5, -14) at 10:00,
 * dipping smoothly at dawn (~06:00) and dusk (~18:00), and staying well above horizon all night.
 */
export function sampleSunOffset(lightHour: number, out = new THREE.Vector3()): THREE.Vector3 {
  const h = normalizeLightHour(lightHour);
  const azimuth = BASE_AZIMUTH + ((h - 10) / 24) * Math.PI * 2;
  const noonPhase = ((h - 12) / 24) * Math.PI * 2;
  const elevDeg = 36.32 + 8.5 * Math.cos(noonPhase) + 13.3 * Math.cos(2 * noonPhase);
  const elevRad = (elevDeg * Math.PI) / 180;
  const horiz = Math.cos(elevRad) * BASE_LIGHT_RADIUS;
  return out.set(
    Math.cos(azimuth) * horiz,
    Math.sin(elevRad) * BASE_LIGHT_RADIUS,
    Math.sin(azimuth) * horiz,
  );
}

/**
 * Evaluates art-directed daylight, twilight, and moonlit night lighting continuously across 0..24h.
 * Mutates and returns `out` to avoid per-frame allocations.
 */
export function sampleDaylight(
  lightHour: number,
  out: DaylightSample = createDaylightSample(),
): DaylightSample {
  const h = normalizeLightHour(lightHour);

  // Locate bracketing keyframes with seamless circular wrap across midnight (24 -> 0)
  const count = KEYFRAMES.length;
  let a = KEYFRAMES[count - 1]!;
  let b = KEYFRAMES[0]!;
  let span = 24 - a.hour + b.hour;
  let offset = h >= a.hour ? h - a.hour : h + (24 - a.hour);

  for (let i = 0; i < count - 1; i++) {
    const cur = KEYFRAMES[i]!;
    const next = KEYFRAMES[i + 1]!;
    if (h >= cur.hour && h < next.hour) {
      a = cur;
      b = next;
      span = next.hour - cur.hour;
      offset = h - cur.hour;
      break;
    }
  }

  const rawT = span > 0 ? Math.max(0, Math.min(1, offset / span)) : 0;
  const t = rawT * rawT * (3 - 2 * rawT);

  out.hour = h;
  out.phase = phaseForHour(h);
  out.nightFactor = lerpNum(a.nightFactor, b.nightFactor, t);
  out.beaconGlow = lerpNum(a.beaconGlow, b.beaconGlow, t);
  out.starOpacity = lerpNum(a.starOpacity, b.starOpacity, t);
  out.exposure = lerpNum(a.exposure, b.exposure, t);
  out.fogDensityScale = lerpNum(a.fogDensityScale, b.fogDensityScale, t);

  out.keyColor.lerpColors(a.keyColor, b.keyColor, t);
  out.keyIntensity = lerpNum(a.keyIntensity, b.keyIntensity, t);
  out.hemiSky.lerpColors(a.hemiSky, b.hemiSky, t);
  out.hemiGround.lerpColors(a.hemiGround, b.hemiGround, t);
  out.hemiIntensity = lerpNum(a.hemiIntensity, b.hemiIntensity, t);
  out.fillColor.lerpColors(a.fillColor, b.fillColor, t);
  out.fillIntensity = lerpNum(a.fillIntensity, b.fillIntensity, t);

  out.fogColor.lerpColors(a.fogColor, b.fogColor, t);
  out.skyHorizon.lerpColors(a.skyHorizon, b.skyHorizon, t);
  out.skyHaze.lerpColors(a.skyHaze, b.skyHaze, t);
  out.skyZenith.lerpColors(a.skyZenith, b.skyZenith, t);
  out.skyGlowColor.lerpColors(a.skyGlowColor, b.skyGlowColor, t);
  out.skyGlowStrength = lerpNum(a.skyGlowStrength, b.skyGlowStrength, t);

  out.waterTint.lerpColors(a.waterTint, b.waterTint, t);
  out.waterEmissive.lerpColors(a.waterEmissive, b.waterEmissive, t);
  out.waterEmissiveIntensity = lerpNum(a.waterEmissiveIntensity, b.waterEmissiveIntensity, t);
  out.waterRoughness = lerpNum(a.waterRoughness, b.waterRoughness, t);
  out.foamColor.lerpColors(a.foamColor, b.foamColor, t);
  out.foamOpacityScale = lerpNum(a.foamOpacityScale, b.foamOpacityScale, t);
  out.sparkleColor.lerpColors(a.sparkleColor, b.sparkleColor, t);
  out.sparkleOpacity = lerpNum(a.sparkleOpacity, b.sparkleOpacity, t);

  out.windowColor.lerpColors(a.windowColor, b.windowColor, t);
  out.windowEmissive.lerpColors(a.windowEmissive, b.windowEmissive, t);
  out.windowEmissiveIntensity = lerpNum(a.windowEmissiveIntensity, b.windowEmissiveIntensity, t);

  // Continuous 24h solar/lunar shadow arc matching (-18, 27.5, -14) at 10:00,
  // dipping smoothly at dawn (~06:00) and dusk (~18:00), and staying well above horizon all night.
  sampleSunOffset(h, out.keyOffset);

  // Counter-orbiting bay reflection fill keeps shadowed facades legible across the full cycle
  const azimuth = BASE_AZIMUTH + ((h - 10) / 24) * Math.PI * 2;
  const fillAz = azimuth + BASE_FILL_AZIMUTH_DELTA;
  out.fillPosition.set(
    Math.cos(fillAz) * BASE_FILL_RADIUS,
    2,
    Math.sin(fillAz) * BASE_FILL_RADIUS,
  );

  return out;
}

/** Updates the terrain sky dome vertex colors and nocturnal starfield in-place. */
export function applySkyDomeLighting(rig: TerrainRig, sample: DaylightSample): void {
  if (rig.skyMesh && rig.skyDirs) {
    const colorAttr = rig.skyMesh.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (colorAttr) {
      const dirs = rig.skyDirs;
      const arr = colorAttr.array as Float32Array;
      const len = sample.keyOffset.length() || 1;
      const lx = sample.keyOffset.x / len;
      const ly = sample.keyOffset.y / len;
      const lz = sample.keyOffset.z / len;
      const glow = sample.skyGlowStrength;

      for (let i = 0; i < colorAttr.count; i++) {
        const i3 = i * 3;
        const dx = dirs[i3]!;
        const dy = dirs[i3 + 1]!;
        const dz = dirs[i3 + 2]!;
        const t = Math.max(0, Math.min(1, dy));

        if (t < 0.14) {
          SCRATCH_SKY_COLOR.copy(sample.skyHorizon).lerp(sample.skyHaze, t / 0.14);
        } else {
          SCRATCH_SKY_COLOR.copy(sample.skyHaze).lerp(
            sample.skyZenith,
            Math.pow((t - 0.14) / 0.86, 0.75),
          );
        }

        if (glow > 0.001) {
          const dot = dx * lx + dy * ly + dz * lz;
          const align = Math.max(0, dot);
          const horizonBand = Math.pow(1 - Math.min(1, t * 1.45), 1.6);
          // Broad atmospheric scatter around sun/moon + tighter luminous solar/lunar aureole
          const wideScatter = Math.pow(align, 2.8) * horizonBand * glow;
          const aureole = Math.pow(align, 14) * Math.pow(1 - Math.min(1, t * 0.9), 0.8) * glow * 0.48;
          const scatter = Math.min(0.88, wideScatter + aureole);
          if (scatter > 0.0005) {
            SCRATCH_SKY_COLOR.lerp(sample.skyGlowColor, scatter);
          }
          // Subtle anti-solar twilight shadow tint across the opposite low horizon at dawn/dusk
          if (glow > 0.35 && dot < -0.15) {
            const anti = Math.min(0.24, Math.pow(-dot - 0.15, 1.5) * horizonBand * (glow - 0.35) * 0.55);
            if (anti > 0.001) {
              SCRATCH_SKY_COLOR.lerp(sample.skyZenith, anti);
            }
          }
        }

        arr[i3] = SCRATCH_SKY_COLOR.r;
        arr[i3 + 1] = SCRATCH_SKY_COLOR.g;
        arr[i3 + 2] = SCRATCH_SKY_COLOR.b;
      }
      colorAttr.needsUpdate = true;
    }
  }

  if (rig.starsMesh) {
    const starMat = rig.starsMesh.material as THREE.PointsMaterial;
    const showStars = sample.starOpacity > 0.005;
    rig.starsMesh.visible = showStars;
    starMat.opacity = sample.starOpacity;
  }
}

/** Updates ocean tint, lunar sheen, shoreline foam color, and sunlit/lunar water glints in-place. */
export function applyWaterDaylight(rig: TerrainRig, sample: DaylightSample): void {
  const waterMat = rig.waterMesh.material as THREE.MeshStandardMaterial;
  waterMat.color.copy(sample.waterTint);
  waterMat.emissive.copy(sample.waterEmissive);
  waterMat.emissiveIntensity = sample.waterEmissiveIntensity;
  waterMat.roughness = sample.waterRoughness;

  if (rig.foamMesh) {
    const foamMat = rig.foamMesh.material as THREE.MeshBasicMaterial;
    foamMat.color.copy(sample.foamColor);
  }

  if (rig.rippleMesh) {
    const rippleMat = rig.rippleMesh.material as THREE.MeshBasicMaterial;
    // Outer coastal ripples stay slightly more translucent sea-tinted than cresting tide foam
    SCRATCH_RIPPLE_COLOR.copy(sample.foamColor).lerp(
      COOL_RIPPLE_TINT,
      0.24 * (1 - sample.nightFactor * 0.65),
    );
    rippleMat.color.copy(SCRATCH_RIPPLE_COLOR);
  }

  if (rig.sparkleMesh) {
    const sparkleMat = rig.sparkleMesh.material as THREE.MeshBasicMaterial;
    sparkleMat.color.copy(sample.sparkleColor);
    sparkleMat.opacity = sample.sparkleOpacity;
  }
}
