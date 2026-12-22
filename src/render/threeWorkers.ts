import * as THREE from "#island-scene";
import type { PaintedMaterialBank } from "./threeTextures.ts";
import { arm, blouse, coat, craftsman, dress, jacket, labourer, leg, lifted, neck, neckwear, type Neckwear, pouch, type Sleeve, waistcoat } from "./figureBody.ts";
import { FIGURE } from "./figureRig.ts";
import { face, type Hair, hair, type Hat, hat, sized } from "./figureHead.ts";
import { assemble, type Dye, type Palette, type Part, roughly } from "./figureSculpt.ts";

export type VillagerRole =
  | "harbormaster"
  | "pioneer"
  | "settler"
  | "citizen"
  | "woodcutter"
  | "fisher"
  | "market_vendor"
  | "townsfolk"
  | "carpenter"
  | "carrier";

export type GarmentStyle = "shirt" | "vest" | "coat" | "jacket" | "apron" | "gown" | "blouse";
export type HatStyle = "brimmed" | "straw" | "bowler" | "captain" | "watchcap" | "flatcap" | "coif" | "scarf" | "none";
export type HairStyle = "cropped" | "tail" | "bun" | "braids";
export type BeardStyle = "none" | "beard" | "moustache" | "whiskers";

/** Everything about a figure's looks. A role fills in what the caller leaves out. */
interface Look {
  garmentStyle: GarmentStyle;
  hatStyle: HatStyle;
  hairStyle: HairStyle;
  beard: BeardStyle;
  neckwear: Neckwear | "none";
  /** A lean old face with grey hair */
  old: boolean;
  /** The soft face and big head of a child */
  young: boolean;
  hasPouch: boolean;
  hairColor: number;
  skinColor: number;
  shirtColor: number;
  trouserColor: number;
  bootColor: number;
  /** Kerchief, shawl, waistcoat under a coat */
  accentColor: number;
  scale: number;
}

export interface VillagerOptions extends Partial<Look> {
  role?: VillagerRole;
  seed?: number;
  /** Always in full detail, for the few people of a scene that the camera visits. */
  closeUp?: boolean;
}

export interface VillagerRig {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
}

export type IdleGesture =
  | "relax"
  | "inspect_cargo"
  | "survey_harbor"
  | "browse_stall"
  | "draw_water"
  | "tend_garden"
  | "chat";

export interface PatrolStop {
  x: number;
  z: number;
  /** Seconds spent dwelling at this stop before walking to the next stop. */
  dwellSec: number;
  /** Seconds spent walking from this stop to the next stop. */
  walkSec: number;
  /** Target yaw (radians, 0 = +Z) while dwelling at this stop. */
  faceYaw: number;
  gesture: IdleGesture;
}

/** Hip pivot height above ground (sole sits cleanly at local y = 0). */
export const VILLAGER_HIP_Y = FIGURE.hip;
const SHOULDER_LOCAL_Y = FIGURE.shoulder;
const NECK_LOCAL_Y = FIGURE.neck;

const SKIN_PALETTE = [0xe6b68e, 0xdba67c, 0xefc8a4, 0xcb9268, 0xe2ae84] as const;
const HAIR_PALETTE = [0x46301f, 0x2a201a, 0x7b4b28, 0xa87c43, 0x8a4526, 0x583c25] as const;
const GREY_PALETTE = [0xb4ada2, 0x8f887f, 0xd2ccc0] as const;
const TROUSER_PALETTE = [0x7a6650, 0x63666e, 0x8a7558, 0x586674, 0x6c5947] as const;
const SHIRT_PALETTE = [0xe2d6bc, 0xd6c8a8, 0x9aa7ab, 0xcbbb9a] as const;
const ACCENT_PALETTE = [0xb84434, 0xcf9c48, 0x54809a, 0x6c8a64, 0xa85c42] as const;

function hashUnit(seed: number, salt: number): number {
  let n = Math.imul((seed | 0) + 17, 374761393) + Math.imul(salt + 31, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function pickPalette<T>(items: readonly T[], seed: number, salt: number): T {
  return items[Math.floor(hashUnit(seed, salt) * items.length) % items.length]!;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** Shortest signed angle delta from `a` to `b` in [-PI, PI]. */
export function shortestAngleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + shortestAngleDelta(a, b) * clamp(t, 0, 1);
}

const isWoman = (garment: GarmentStyle): boolean => garment === "gown" || garment === "blouse";

/** What people wear to work. `r` holds three random numbers between 0 and 1. */
function dressFor(role: VillagerRole, r: readonly [number, number, number]): Partial<Look> & { garmentStyle: GarmentStyle } {
  const woman = (garmentStyle: GarmentStyle): Partial<Look> & { garmentStyle: GarmentStyle } => ({
    garmentStyle, hatStyle: r[1] < 0.35 ? "coif" : r[1] < 0.6 ? "scarf" : "none", hairStyle: r[2] < 0.4 ? "bun" : r[2] < 0.72 ? "tail" : "braids",
  });
  const face: BeardStyle = r[2] < 0.3 ? "beard" : r[2] < 0.66 ? "moustache" : r[2] < 0.76 ? "whiskers" : "none";
  switch (role) {
    case "harbormaster":
      return { garmentStyle: "coat", hatStyle: "captain", beard: "whiskers", old: true, neckwear: "cravat", accentColor: 0x9c7434, trouserColor: 0x565c66 };
    case "woodcutter":
      return { garmentStyle: "shirt", hatStyle: r[0] < 0.7 ? "brimmed" : "flatcap", beard: "beard", neckwear: "kerchief", shirtColor: 0xb0543e };
    case "fisher":
      return { garmentStyle: "jacket", hatStyle: "watchcap", beard: "beard", neckwear: "kerchief", old: r[0] < 0.5 };
    case "carpenter":
      return { garmentStyle: "apron", hatStyle: "flatcap", beard: "moustache", neckwear: "collar", hasPouch: true };
    case "carrier":
      return { garmentStyle: "vest", hatStyle: "flatcap", beard: "moustache", neckwear: "kerchief" };
    case "pioneer":
      return r[0] < 0.45 ? woman("blouse") : { garmentStyle: r[0] < 0.78 ? "shirt" : "vest", hatStyle: r[1] < 0.5 ? "straw" : "flatcap", beard: face };
    case "settler":
      return r[0] < 0.45 ? woman(r[1] < 0.5 ? "gown" : "blouse") : { garmentStyle: r[0] < 0.75 ? "vest" : "apron", hatStyle: r[1] < 0.5 ? "flatcap" : "bowler", beard: face };
    case "citizen":
      return r[0] < 0.48 ? woman("gown") : { garmentStyle: "coat", hatStyle: "bowler", beard: face, neckwear: "cravat", old: r[2] > 0.5 };
    case "market_vendor":
      return r[0] < 0.55 ? { ...woman("blouse"), hatStyle: "coif", hasPouch: true } : { garmentStyle: "apron", hatStyle: "straw", beard: face, hasPouch: true };
    default:
      return r[0] < 0.45 ? woman("blouse") : { garmentStyle: r[0] < 0.75 ? "shirt" : "vest", hatStyle: r[1] < 0.55 ? "flatcap" : "straw", beard: face, hasPouch: r[1] > 0.6 };
  }
}

interface ResolvedProfile extends Look {
  tunicColor: number;
  hatColor: number;
}

function resolveProfile(tunicColor: number, hatColor: number, options: VillagerOptions = {}): ResolvedProfile {
  const { role = "townsfolk", seed = (tunicColor * 13 + hatColor * 7) & 0xffff, closeUp: _closeUp, ...chosen } = options;
  const suggested = dressFor(role, [hashUnit(seed, 1), hashUnit(seed, 2), hashUnit(seed, 3)]);
  const woman = isWoman(chosen.garmentStyle ?? suggested.garmentStyle);
  const old = chosen.old ?? suggested.old ?? false;
  const profile: ResolvedProfile = {
    hatStyle: "none",
    hairStyle: woman ? "bun" : "cropped",
    beard: "none",
    neckwear: hashUnit(seed, 13) < 0.6 ? "kerchief" : "collar",
    old,
    young: false,
    hasPouch: false,
    hairColor: pickPalette(old ? GREY_PALETTE : HAIR_PALETTE, seed, 5),
    skinColor: pickPalette(SKIN_PALETTE, seed, 7),
    shirtColor: woman ? 0xebe0c8 : pickPalette(SHIRT_PALETTE, seed, 15),
    trouserColor: pickPalette(TROUSER_PALETTE, seed, 9),
    bootColor: 0x4a3021,
    accentColor: pickPalette(ACCENT_PALETTE, seed, 17),
    scale: 0.96 + hashUnit(seed, 11) * 0.08,
    ...suggested,
    ...chosen,
    tunicColor,
    hatColor,
  };
  // The cut of the clothes decides what goes with them.
  if (woman) Object.assign(profile, { beard: "none", neckwear: "none" });
  if (profile.young) profile.beard = "none";
  if (woman === (profile.hairStyle === "cropped")) profile.hairStyle = woman ? "bun" : "cropped";
  return profile;
}

interface Figure {
  leftLeg: THREE.BufferGeometry;
  rightLeg: THREE.BufferGeometry;
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  leftArm: THREE.BufferGeometry;
  rightArm: THREE.BufferGeometry;
}
const LIMBS = ["leftLeg", "rightLeg", "torso", "head", "leftArm", "rightArm"] as const satisfies readonly (keyof Figure)[];

const HATS: Record<Exclude<HatStyle, "none">, Hat> = {
  brimmed: "felt", straw: "straw", bowler: "bowler", captain: "captain", watchcap: "knit", flatcap: "flat", coif: "coif", scarf: "scarf",
};
const OUTFITS: Record<GarmentStyle, { torso: () => Part[]; sleeve: Sleeve; dye: Dye; pouch: "trousers" | "skirt" | "coat" }> = {
  shirt: { torso: labourer, sleeve: "rolled", dye: "shirt", pouch: "trousers" },
  vest: { torso: waistcoat, sleeve: "rolled", dye: "shirt", pouch: "trousers" },
  coat: { torso: coat, sleeve: "long", dye: "cloth", pouch: "coat" },
  jacket: { torso: jacket, sleeve: "long", dye: "cloth", pouch: "trousers" },
  apron: { torso: craftsman, sleeve: "rolled", dye: "shirt", pouch: "trousers" },
  gown: { torso: dress, sleeve: "fitted", dye: "cloth", pouch: "skirt" },
  blouse: { torso: blouse, sleeve: "puff", dye: "shirt", pouch: "skirt" },
};

function sculpt(p: ResolvedProfile): Figure {
  const woman = isWoman(p.garmentStyle), outfit = OUTFITS[p.garmentStyle];
  const palette: Palette = {
    cloth: p.tunicColor, legs: p.trouserColor, skin: p.skinColor, trim: p.accentColor, shirt: p.shirtColor, hair: p.hairColor,
    hat: p.hatStyle === "coif" ? 0xf0e6d0 : p.hatStyle === "scarf" ? p.accentColor : p.hatStyle === "straw" ? 0xd9b974 : p.hatColor, prop: 0xffffff,
  };
  const make = (parts: Part[]): THREE.BufferGeometry => assemble(parts, palette);
  const torso = [...outfit.torso(), neck(woman || p.young)];
  if (p.neckwear !== "none") torso.push(...lifted(neckwear(p.neckwear), FIGURE.collar));
  if (p.hasPouch) torso.push(...pouch(outfit.pouch));
  const locks: Hair = p.hairStyle !== "cropped" ? p.hairStyle : p.beard === "none" ? "crop" : p.beard;
  const head = [...face(woman || p.young ? "woman" : p.old ? "elder" : "man"), ...hair(locks)];
  if (p.hatStyle !== "none") head.push(...hat(HATS[p.hatStyle], 0x2e2119));
  return {
    leftLeg: make(leg(-1, p.bootColor)),
    rightLeg: make(leg(1, p.bootColor)),
    torso: make(torso),
    head: make(sized(head)),
    leftArm: make(arm(-1, outfit.sleeve, outfit.dye)),
    rightArm: make(arm(1, outfit.sleeve, outfit.dye)),
  };
}

// A town dresses hundreds of people from a few dozen outfits.
// Up close the renderer asks for the fine figure in `userData.fine`.
const wardrobe = new Map<string, Figure>();
const WARDROBE_SIZE = 96;

function figureFor(profile: ResolvedProfile, closeUp = false): Figure {
  const { scale: _scale, ...look } = profile;
  const key = JSON.stringify([look, closeUp]);
  let figure = wardrobe.get(key);
  if (!figure) {
    if (wardrobe.size >= WARDROBE_SIZE) wardrobe.clear();
    figure = closeUp ? sculpt(profile) : roughly(() => sculpt(profile));
    let fine: Figure | undefined;
    if (!closeUp) for (const limb of LIMBS) {
      figure[limb].userData.fine = (): THREE.BufferGeometry => (fine ??= sculpt(profile))[limb];
    }
    wardrobe.set(key, figure);
  }
  return figure;
}

/**
 * A person at work, sculpted with the same tools as the town's residents. Six merged
 * meshes share one material, so CarrierFleet can instance them and disposeObject3D frees them.
 */
export const createVillager3D = (
  _mats: PaintedMaterialBank, tunicColor: number, hatColor?: number, options?: VillagerOptions,
): VillagerRig => createPerson(tunicColor, hatColor, options);

export function createPerson(tunicColor: number, hatColor = 0x5c3e24, options?: VillagerOptions): VillagerRig {
  const profile = resolveProfile(tunicColor, hatColor, options);

  // Each person owns copies, since the owner of a building disposes them with it.
  const figure = figureFor(profile, options?.closeUp);

  const group = new THREE.Group();
  group.userData.isVillager = true;
  group.userData.skirt = isWoman(profile.garmentStyle);
  const personMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.04,
  });

  // Hip-pivoted sculpted legs with forward-pointing leather boots resting flush on y = 0
  const leftLeg = new THREE.Mesh(figure.leftLeg.clone(), personMat);
  leftLeg.castShadow = true;
  leftLeg.receiveShadow = false;
  leftLeg.position.set(-FIGURE.hipHalf, VILLAGER_HIP_Y, 0);
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(figure.rightLeg.clone(), personMat);
  rightLeg.castShadow = true;
  rightLeg.receiveShadow = false;
  rightLeg.position.set(FIGURE.hipHalf, VILLAGER_HIP_Y, 0);
  group.add(rightLeg);

  // Pelvis-pivoted upper body so leaning, breathing, and torso twists feel grounded
  const body = new THREE.Group();
  body.position.set(0, VILLAGER_HIP_Y, 0);
  const torsoMesh = new THREE.Mesh(figure.torso.clone(), personMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  body.add(torsoMesh);

  // Neck-pivoted head + face + hair + hat
  const head = new THREE.Group();
  head.position.set(0, NECK_LOCAL_Y, 0);
  if (profile.young) head.scale.setScalar(1.24);
  const headMesh = new THREE.Mesh(figure.head.clone(), personMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = false;
  head.add(headMesh);
  body.add(head);

  // Shoulder-pivoted arms with natural elbow bend & sculpted hands
  const leftArm = new THREE.Group();
  leftArm.position.set(-FIGURE.shoulderX, SHOULDER_LOCAL_Y, 0);
  const leftArmMesh = new THREE.Mesh(figure.leftArm.clone(), personMat);
  leftArmMesh.castShadow = true;
  leftArmMesh.receiveShadow = false;
  leftArm.add(leftArmMesh);
  body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(FIGURE.shoulderX, SHOULDER_LOCAL_Y, 0);
  const rightArmMesh = new THREE.Mesh(figure.rightArm.clone(), personMat);
  rightArmMesh.castShadow = true;
  rightArmMesh.receiveShadow = false;
  rightArm.add(rightArmMesh);
  body.add(rightArm);

  group.add(body);
  group.scale.setScalar(profile.scale);

  return { group, leftLeg, rightLeg, leftArm, rightArm, body, head };
}

/**
 * Resets transient limb/body offsets cleanly before applying a deterministic pose.
 */
function resetPose(v: VillagerRig): void {
  v.leftLeg.rotation.set(0, 0, 0);
  v.rightLeg.rotation.set(0, 0, 0);
  v.leftLeg.position.set(-FIGURE.hipHalf, VILLAGER_HIP_Y, 0);
  v.rightLeg.position.set(FIGURE.hipHalf, VILLAGER_HIP_Y, 0);
  v.body.position.set(0, VILLAGER_HIP_Y, 0);
  v.body.rotation.set(0, 0, 0);
  v.head.rotation.set(0, 0, 0);
  v.leftArm.rotation.set(0, 0, -0.06);
  v.rightArm.rotation.set(0, 0, 0.06);
}

/**
 * Grounded natural walking gait with stride-synced hip drop (prevents floating boots),
 * gentle pelvis twist, subtle shoulder roll, counter-swinging arms, and stabilized head.
 */
export function applyWalkPose(v: VillagerRig, stridePhase: number, speedFactor = 1): void {
  const amp = clamp(speedFactor, 0, 1);
  // Short steps keep the boots inside a long skirt.
  const legAngle = Math.sin(stridePhase) * (v.group.userData.skirt ? 0.3 : 0.52) * amp;

  // Drop hip height slightly as legs scissor so the planted boot stays grounded on the deck
  const strideDrop = VILLAGER_HIP_Y * (1 - Math.cos(legAngle)) * 0.85;
  const hipY = VILLAGER_HIP_Y - strideDrop;

  v.leftLeg.position.set(-FIGURE.hipHalf, hipY, 0);
  v.rightLeg.position.set(FIGURE.hipHalf, hipY, 0);
  v.leftLeg.rotation.set(legAngle, 0, 0);
  v.rightLeg.rotation.set(-legAngle, 0, 0);

  v.body.position.set(0, hipY + Math.abs(Math.cos(stridePhase)) * 0.008 * amp, 0);
  v.body.rotation.set(
    0.055 * amp,
    -Math.sin(stridePhase) * 0.065 * amp,
    Math.cos(stridePhase) * 0.032 * amp,
  );

  // Counter-swinging arms held slightly clear of hips
  v.leftArm.rotation.set(-legAngle * 0.72, 0, -0.07);
  v.rightArm.rotation.set(legAngle * 0.72, 0, 0.07);

  // Head counter-rotates subtly to stay level and focused forward
  v.head.rotation.set(-0.03 * amp, Math.sin(stridePhase) * 0.04 * amp, -Math.cos(stridePhase) * 0.02 * amp);
}

/**
 * Subtle resting and contextual idle gestures while feet stay firmly planted on the ground.
 */
export function applyIdlePose(v: VillagerRig, timeSec: number, gesture: IdleGesture, seedOffset = 0): void {
  resetPose(v);
  const t = timeSec + seedOffset;
  const breath = Math.sin(t * 1.85);
  const sway = Math.sin(t * 0.75);

  // Grounded relaxed stance with tiny natural weight shift
  v.leftLeg.rotation.set(0.03, -0.06, 0);
  v.rightLeg.rotation.set(-0.04, 0.08, 0);
  v.body.position.y = VILLAGER_HIP_Y + breath * 0.003;
  v.body.rotation.z = sway * 0.024;
  v.body.rotation.x = 0.02 + breath * 0.012;

  switch (gesture) {
    case "inspect_cargo": {
      // Harbor master checking tally/manifest with left hand raised and right hand gesturing/checking
      v.body.rotation.x = 0.07 + breath * 0.012;
      v.body.rotation.y = Math.sin(t * 0.65) * 0.1;
      v.leftArm.rotation.set(-0.62 + Math.sin(t * 1.1) * 0.05, 0.25, -0.14);
      v.rightArm.rotation.set(-0.48 + Math.sin(t * 2.3) * 0.14, -0.22, 0.14);
      v.head.rotation.set(0.12 + Math.sin(t * 1.4) * 0.07, Math.sin(t * 0.9) * 0.24, 0);
      break;
    }
    case "survey_harbor": {
      // Looking out across the quay/water, one hand resting near hip, slow attentive head scan
      v.body.rotation.y = Math.sin(t * 0.5) * 0.12;
      v.leftArm.rotation.set(-0.14, 0, -0.18);
      v.rightArm.rotation.set(-0.22 + Math.sin(t * 0.8) * 0.06, 0, 0.12);
      v.head.rotation.set(-0.04 + Math.sin(t * 0.7) * 0.04, Math.sin(t * 0.65) * 0.36, 0.03 * sway);
      break;
    }
    case "browse_stall": {
      // Leaning slightly toward wares, raising hand to inspect produce or cloth, gentle nod
      v.body.rotation.x = 0.12 + Math.sin(t * 1.1) * 0.025;
      v.leftArm.rotation.set(-0.18, 0, -0.09);
      v.rightArm.rotation.set(-0.56 + Math.sin(t * 1.9) * 0.14, -0.16, 0.12);
      v.head.rotation.set(0.14 + Math.sin(t * 2.1) * 0.08, Math.sin(t * 0.85) * 0.22, 0.04 * Math.sin(t * 1.2));
      break;
    }
    case "draw_water": {
      // Leaning gently toward the market well rim, steady two-hand tending motion
      const lift = Math.sin(t * 1.5);
      v.body.rotation.x = 0.14 - lift * 0.04;
      v.leftArm.rotation.set(-0.52 + lift * 0.16, 0.14, -0.1);
      v.rightArm.rotation.set(-0.56 - lift * 0.16, -0.14, 0.1);
      v.head.rotation.set(0.18 - lift * 0.04, Math.sin(t * 0.7) * 0.12, 0);
      break;
    }
    case "tend_garden": {
      // Looking down warmly at the cottage garden patch or flowers
      v.body.rotation.x = 0.16 + Math.sin(t * 1.2) * 0.03;
      v.leftArm.rotation.set(-0.34 + Math.sin(t * 1.4) * 0.08, 0.12, -0.1);
      v.rightArm.rotation.set(-0.42 + Math.cos(t * 1.6) * 0.1, -0.12, 0.1);
      v.head.rotation.set(0.24 + Math.sin(t * 1.3) * 0.05, Math.sin(t * 0.8) * 0.2, 0);
      break;
    }
    case "chat": {
      // Relaxed neighborly gesturing and attentive nodding
      v.body.rotation.y = Math.sin(t * 0.7) * 0.1;
      v.leftArm.rotation.set(-0.24 + Math.sin(t * 1.7) * 0.12, 0.1, -0.12);
      v.rightArm.rotation.set(-0.36 + Math.cos(t * 2.1) * 0.16, -0.12, 0.14);
      v.head.rotation.set(Math.sin(t * 2.4) * 0.09, Math.sin(t * 0.9) * 0.24, 0.04 * Math.sin(t * 1.1));
      break;
    }
    default: {
      // Calm, breathing street-side rest with natural glances left & right
      v.leftArm.rotation.set(-0.08 + breath * 0.03, 0, -0.08);
      v.rightArm.rotation.set(-0.12 - breath * 0.03, 0, 0.08);
      v.head.rotation.set(Math.sin(t * 0.9) * 0.05, Math.sin(t * 0.62) * 0.32, 0.03 * sway);
      break;
    }
  }
}

/**
 * Pure deterministic waypoint patrol animator keyed strictly by supplied `timeSec`.
 * Smoothly accelerates/decelerates between stops, drives footsteps by actual walked distance
 * (zero foot-sliding), blends yaw smoothly (zero instant 180° puppet spins), and performs
 * grounded resting/inspection gestures during each dwell.
 */
export function animatePatrolVillager(
  v: VillagerRig,
  stops: readonly PatrolStop[],
  baseY: number,
  timeSec: number,
  phaseOffset = 0,
): void {
  if (stops.length === 0) return;

  let totalCycle = 0;
  for (let i = 0; i < stops.length; i++) {
    totalCycle += stops[i]!.dwellSec + stops[i]!.walkSec;
  }
  if (totalCycle <= 1e-4) return;

  const raw = timeSec + phaseOffset;
  const cycleTime = ((raw % totalCycle) + totalCycle) % totalCycle;

  let elapsed = 0;
  for (let i = 0; i < stops.length; i++) {
    const cur = stops[i]!;
    const next = stops[(i + 1) % stops.length]!;
    const prev = stops[(i - 1 + stops.length) % stops.length]!;

    // 1) Dwell phase at `cur`
    if (cycleTime < elapsed + cur.dwellSec) {
      const localT = cycleTime - elapsed;
      const incomingYaw = Math.atan2(cur.x - prev.x, cur.z - prev.z);
      const outgoingYaw = Math.atan2(next.x - cur.x, next.z - cur.z);

      // Smoothly continue turning from the incoming walk-end blend into the stop's point of
      // interest, then begin turning gently toward the next departure right before stepping off.
      let yaw = cur.faceYaw;
      const hasIncoming = Math.hypot(cur.x - prev.x, cur.z - prev.z) > 1e-3;
      const hasOutgoing = cur.walkSec > 0 && Math.hypot(next.x - cur.x, next.z - cur.z) > 1e-3;
      const settleDur = Math.min(0.65, cur.dwellSec * 0.35);
      const departDur = Math.min(0.55, cur.dwellSec * 0.3);
      if (localT < settleDur && hasIncoming) {
        const arrivalYaw = lerpAngle(incomingYaw, cur.faceYaw, 0.35);
        yaw = lerpAngle(arrivalYaw, cur.faceYaw, smoothstep(localT / settleDur));
      } else if (localT > cur.dwellSec - departDur && hasOutgoing) {
        const u = (localT - (cur.dwellSec - departDur)) / departDur;
        yaw = lerpAngle(cur.faceYaw, outgoingYaw, smoothstep(u) * 0.45);
      }

      v.group.position.set(cur.x, baseY, cur.z);
      v.group.rotation.y = yaw;
      applyIdlePose(v, timeSec, cur.gesture, phaseOffset + i * 1.7);
      return;
    }
    elapsed += cur.dwellSec;

    // 2) Walk phase from `cur` to `next`
    if (cycleTime < elapsed + cur.walkSec) {
      const localT = cycleTime - elapsed;
      const u = clamp(localT / Math.max(1e-4, cur.walkSec), 0, 1);

      // Smooth S-curve progress: zero velocity at endpoints, steady cruise in the middle
      const progress = 0.5 - 0.5 * Math.cos(Math.PI * u);
      const dx = next.x - cur.x;
      const dz = next.z - cur.z;
      const segDist = Math.hypot(dx, dz);

      const x = cur.x + dx * progress;
      const z = cur.z + dz * progress;

      // Exact derivative of progress gives instantaneous normalized speed in [0, 1]
      const speedNorm = Math.sin(Math.PI * u);
      const speedFactor = smoothstep(speedNorm * 1.45);

      // Smooth C0-continuous yaw blend at departure and arrival
      const walkYaw = segDist > 1e-4 ? Math.atan2(dx, dz) : cur.faceYaw;
      let yaw = walkYaw;
      if (u < 0.2) {
        const startYaw = lerpAngle(cur.faceYaw, walkYaw, 0.45);
        yaw = lerpAngle(startYaw, walkYaw, smoothstep(u / 0.2));
      } else if (u > 0.8) {
        yaw = lerpAngle(walkYaw, next.faceYaw, smoothstep((u - 0.8) / 0.2) * 0.35);
      }

      // Drive footsteps directly from distance walked (~0.24 world units per half-stride)
      const distWalked = segDist * progress;
      const stridePhase = distWalked * 13.5;

      v.group.position.set(x, baseY, z);
      v.group.rotation.y = yaw;
      applyWalkPose(v, stridePhase, speedFactor);
      return;
    }
    elapsed += cur.walkSec;
  }
}

/**
 * Weighted, multi-beat lumberjack axe-chopping cycle with 3 crisp strikes followed by
 * a believable pause to inspect the log and catch breath. Returns chip flight progress
 * in [0, 1] when a fresh woodchip is airborne, or -1 when hidden.
 */
export function animateWoodcutterWork(v: VillagerRig, timeSec: number, seedOffset = 0): number {
  const cycleSec = 6.8;
  const raw = timeSec + seedOffset;
  const u = ((raw % cycleSec) + cycleSec) % cycleSec;

  // Braced wide stance planted firmly on y = 0
  v.leftLeg.position.set(-0.052, VILLAGER_HIP_Y - 0.008, 0.025);
  v.rightLeg.position.set(0.052, VILLAGER_HIP_Y - 0.008, -0.025);
  v.leftLeg.rotation.set(-0.12, -0.14, 0.04);
  v.rightLeg.rotation.set(0.14, 0.16, -0.04);

  const strikeDur = 1.4;
  const activeDur = strikeDur * 3; // 4.2s of 3 chops, then 2.6s rest/check

  if (u < activeDur) {
    const local = u % strikeDur;
    const p = local / strikeDur;
    let swing = 0; // -1 = high wind-up, +1 = deep strike impact
    let chipProgress = -1;

    if (p < 0.46) {
      // Deliberate heavy lift overhead
      const k = smoothstep(p / 0.46);
      swing = 0.25 - k * 1.25; // +0.25 -> -1.0
    } else if (p < 0.62) {
      // Fast weighted accelerating downstroke
      const k = (p - 0.46) / 0.16;
      const accel = k * k;
      swing = -1.0 + accel * 2.0; // -1.0 -> +1.0
    } else if (p < 0.74) {
      // Tactile bite into the chopping stump
      const k = (p - 0.62) / 0.12;
      swing = 1.0 - k * 0.12;
    } else {
      // Smooth recovery back to ready grip
      const k = smoothstep((p - 0.74) / 0.26);
      swing = 0.88 - k * 0.63;
    }

    // Woodchip launches right at impact (p = 0.62 -> 0.96)
    if (p >= 0.61 && p <= 0.96) {
      chipProgress = (p - 0.61) / 0.35;
    }

    const crunch = Math.max(0, swing);
    const windup = Math.max(0, -swing);

    v.body.position.set(0, VILLAGER_HIP_Y - 0.01 - crunch * 0.022, 0);
    v.body.rotation.set(
      0.06 + crunch * 0.22 - windup * 0.15,
      -windup * 0.18 + crunch * 0.08,
      -windup * 0.04,
    );
    v.head.rotation.set(0.18 - windup * 0.14 + crunch * 0.08, windup * 0.12, 0);

    // Both arms drive the axe together naturally (left hand supporting the haft)
    v.rightArm.rotation.set(-0.95 + swing * 1.15, -0.14, 0.06);
    v.leftArm.rotation.set(-0.82 + swing * 0.92, 0.36, -0.16);
    return chipProgress;
  }

  // Short rest & inspect beat (4.2s .. 6.8s): lower axe, straighten back, wipe brow / inspect log
  const restP = (u - activeDur) / (cycleSec - activeDur);
  const ease = Math.sin(restP * Math.PI);
  const breath = Math.sin(timeSec * 2.1 + seedOffset);

  v.body.position.set(0, VILLAGER_HIP_Y - 0.006 + breath * 0.004, 0);
  v.body.rotation.set(0.05 * (1 - ease), Math.sin(restP * Math.PI * 2) * 0.12, 0.02 * breath);
  v.head.rotation.set(0.12 - ease * 0.08, Math.sin(restP * Math.PI * 2) * 0.28, 0);

  // Right arm lowers axe comfortably to side; left arm briefly rises toward brow then rests
  v.rightArm.rotation.set(-0.22 - (1 - ease) * 0.45, -0.06, 0.1);
  const wipe = restP > 0.22 && restP < 0.72 ? Math.sin(((restP - 0.22) / 0.5) * Math.PI) : 0;
  v.leftArm.rotation.set(-0.18 - wipe * 1.08, 0.22 * wipe, -0.12 - wipe * 0.12);
  return -1;
}

/**
 * Calm coastal fishing cycle: patient watch with subtle rod-tip twitches,
 * lively bite/tug with two-hand reel motion, and smooth recast.
 * Keeps `v.group.position` untouched so fishery shore-turn placement invariants hold exactly.
 */
export function animateFisherWork(v: VillagerRig, timeSec: number, seedOffset = 0): void {
  const cycleSec = 10.5;
  const raw = timeSec + seedOffset;
  const u = ((raw % cycleSec) + cycleSec) % cycleSec;
  const breath = Math.sin(raw * 1.65);

  // Relaxed sea-legs stance firmly planted on pier deck
  v.leftLeg.position.set(-0.048, VILLAGER_HIP_Y - 0.004, 0.015);
  v.rightLeg.position.set(0.048, VILLAGER_HIP_Y - 0.004, -0.015);
  v.leftLeg.rotation.set(-0.06, -0.1, 0);
  v.rightLeg.rotation.set(0.06, 0.12, 0);

  if (u < 5.8) {
    // Calm waiting & watching the water with subtle rod twitches
    const twitch = Math.sin(raw * 2.2) * 0.05 + Math.sin(raw * 5.3) * 0.02;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.004 + breath * 0.003, 0);
    v.body.rotation.set(0.06 + breath * 0.014, Math.sin(raw * 0.45) * 0.08, Math.sin(raw * 0.6) * 0.02);
    v.head.rotation.set(0.08 + Math.sin(raw * 0.7) * 0.05, Math.sin(raw * 0.55) * 0.26, 0);
    v.rightArm.rotation.set(-0.28 + twitch, -0.06, 0.06);
    v.leftArm.rotation.set(-0.24 + breath * 0.04, 0.16, -0.08);
  } else if (u < 8.2) {
    // Bite & gentle haul-in!
    const p = (u - 5.8) / 2.4;
    const pull = Math.sin(p * Math.PI);
    const tug = Math.sin(p * Math.PI * 5) * 0.09 * pull;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.008, 0);
    v.body.rotation.set(0.04 - pull * 0.13, -pull * 0.08, 0);
    v.head.rotation.set(0.1 - pull * 0.08, -pull * 0.06, 0);
    v.rightArm.rotation.set(-0.28 - pull * 0.46 + tug, -0.08, 0.08);
    // Left hand briskly hauling / cranking line
    v.leftArm.rotation.set(-0.54 + Math.sin(p * Math.PI * 6) * 0.18, 0.26, -0.14);
  } else {
    // Smooth gentle recast & settle
    const p = (u - 8.2) / 2.3;
    const backDraw = p < 0.4 ? smoothstep(p / 0.4) : 1 - smoothstep((p - 0.4) / 0.3);
    const flick = p >= 0.4 && p < 0.78 ? Math.sin(((p - 0.4) / 0.38) * Math.PI) : 0;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.004 + breath * 0.003, 0);
    v.body.rotation.set(0.04 - backDraw * 0.1 + flick * 0.12, -backDraw * 0.1, 0);
    v.head.rotation.set(0.06 - backDraw * 0.06 + flick * 0.08, 0, 0);
    v.rightArm.rotation.set(-0.28 - backDraw * 0.62 + flick * 0.34, -0.06, 0.06);
    v.leftArm.rotation.set(-0.26 - backDraw * 0.12, 0.14, -0.08);
  }
}

/**
 * Rhythmic carpenter hammering cycle with 4 crisp mallet strikes followed by a brief
 * pause to sight along the beam and check alignment.
 */
export function animateCarpenterWork(v: VillagerRig, timeSec: number, seedOffset = 0): void {
  const cycleSec = 5.8;
  const raw = timeSec + seedOffset;
  const u = ((raw % cycleSec) + cycleSec) % cycleSec;

  // Braced stance facing the scaffold beam
  v.leftLeg.position.set(-0.048, VILLAGER_HIP_Y - 0.005, 0.018);
  v.rightLeg.position.set(0.048, VILLAGER_HIP_Y - 0.005, -0.018);
  v.leftLeg.rotation.set(-0.08, -0.08, 0);
  v.rightLeg.rotation.set(0.09, 0.1, 0);

  const strikeDur = 0.9;
  const activeDur = strikeDur * 4; // 3.6s hammering, 2.2s sighting/inspecting

  if (u < activeDur) {
    const p = (u % strikeDur) / strikeDur;
    let armAngle: number;
    let dip = 0;
    if (p < 0.45) {
      const k = smoothstep(p / 0.45);
      armAngle = -0.35 - k * 0.92; // lift mallet
    } else if (p < 0.62) {
      const k = (p - 0.45) / 0.17;
      armAngle = -1.27 + k * k * 1.15; // crisp tap down
      dip = k * k;
    } else {
      const k = smoothstep((p - 0.62) / 0.38);
      armAngle = -0.12 - k * 0.23; // slight rebound
      dip = (1 - k) * 0.6;
    }

    v.body.position.set(0, VILLAGER_HIP_Y - 0.006 - dip * 0.012, 0);
    v.body.rotation.set(0.08 + dip * 0.09, -0.06 + dip * 0.08, 0);
    v.head.rotation.set(0.14 + dip * 0.06, -0.04, 0);
    v.rightArm.rotation.set(armAngle, -0.08, 0.06);
    // Left arm steadies the timber plank in front
    v.leftArm.rotation.set(-0.58 + dip * 0.04, 0.2, -0.1);
  } else {
    // Pause to sight along the frame and nod
    const restP = (u - activeDur) / (cycleSec - activeDur);
    const leanSide = Math.sin(restP * Math.PI * 2) * 0.07;
    v.body.position.set(0, VILLAGER_HIP_Y - 0.004 + Math.sin(raw * 2) * 0.003, 0);
    v.body.rotation.set(0.06, leanSide * 1.4, leanSide);
    v.head.rotation.set(-0.08 + Math.sin(restP * Math.PI * 3) * 0.06, leanSide * 2.2, -leanSide * 0.5);
    v.rightArm.rotation.set(-0.26, 0, 0.08);
    v.leftArm.rotation.set(-0.34, 0.12, -0.12);
  }
}

/**
 * Believable handcart-pushing posture: leaning purposefully into the handles with
 * grounded stride, hands aligned on the wooden push-grips, and head looking down the road.
 */
export function animateCarrierPush(v: VillagerRig, timeSec: number, moving: boolean): void {
  if (!moving) {
    applyIdlePose(v, timeSec, "relax");
    v.body.rotation.x = 0.08;
    v.leftArm.rotation.set(-0.56, 0.06, -0.12);
    v.rightArm.rotation.set(-0.56, -0.06, 0.12);
    return;
  }

  const stridePhase = timeSec * 8.2;
  const legAngle = Math.sin(stridePhase) * 0.48;
  const strideDrop = VILLAGER_HIP_Y * (1 - Math.cos(legAngle)) * 0.85;
  const hipY = VILLAGER_HIP_Y - strideDrop;

  v.leftLeg.position.set(-FIGURE.hipHalf, hipY, 0);
  v.rightLeg.position.set(FIGURE.hipHalf, hipY, 0);
  v.leftLeg.rotation.set(legAngle, 0, 0);
  v.rightLeg.rotation.set(-legAngle, 0, 0);

  // Purposeful forward pushing lean with subtle rhythmic effort sway
  v.body.position.set(0, hipY + Math.abs(Math.cos(stridePhase)) * 0.007, 0);
  v.body.rotation.set(
    0.18 + Math.abs(Math.sin(stridePhase)) * 0.025,
    -Math.sin(stridePhase) * 0.045,
    Math.cos(stridePhase) * 0.028,
  );

  // Hands gripping the wooden push handles cleanly (tiny effort push-pull synced to stride)
  const pushEffort = Math.sin(stridePhase) * 0.035;
  v.leftArm.rotation.set(-0.58 - pushEffort, 0.05, -0.12);
  v.rightArm.rotation.set(-0.58 + pushEffort, -0.05, 0.12);

  // Head tilted slightly up to watch the road ahead, gentle natural scan
  v.head.rotation.set(-0.12, Math.sin(timeSec * 0.9) * 0.14, -Math.cos(stridePhase) * 0.02);
}
