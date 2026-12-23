import type { CitizenTier } from "../engine/types.ts";
import { FIGURE } from "./figureRig.ts";

/** What someone wears. 0=shirt and braces, 1=dress, 2=frock coat, 3=waistcoat, 4=bib apron, 5=blouse and skirt, 6=shawl, 7=sailor's jacket */
export type TorsoStyle = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** 0=short crop, 1=bun, 2=tail over the shoulder, 3=full beard, 4=plaits, 5=moustache, 6=whiskers */
export type HairStyle = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** Headgear (null = bareheaded). 0=straw hat, 1=flat cap, 2=linen bonnet, 3=knitted cap, 4=bowler, 5=headscarf */
export type HatStyle = 0 | 1 | 2 | 3 | 4 | 5 | null;
/** 0=square jaw, 1=lean and old, 2=woman */
export type HeadStyle = 0 | 1 | 2;
/** 0=knotted kerchief, 1=open collar, 2=cravat (null = nothing) */
export type NeckStyle = 0 | 1 | 2 | null;
/** Carried errand bundles and evening lantern. */
export type PropKind = "none" | "basket" | "sack" | "satchel" | "lantern";

/** The sleeves that go with each outfit: 0=rolled up, 1=long, 2=puffed, 3=fitted. */
export const SLEEVES_OF: readonly (0 | 1 | 2 | 3)[] = [0, 3, 1, 0, 0, 2, 3, 1];
/** A skirt or a long hem leaves room for short steps only. */
export const STRIDE_OF: readonly number[] = [0.62, 0.3, 0.46, 0.62, 0.44, 0.3, 0.3, 0.62];

/** Joint anchors in resident local space (feet rest at y = 0, forward is +Z). */
export const RESIDENT_RIG = {
  hipY: FIGURE.hip,
  hipHalfWidth: FIGURE.hipHalf,
  shoulderX: FIGURE.shoulderX,
  shoulderY: FIGURE.shoulder, // relative to hipY
  neckY: FIGURE.neck, // relative to hipY
  neckZ: 0.002,
  collarY: FIGURE.collar, // relative to hipY
  handOffsetY: FIGURE.hand,
  handOffsetZ: FIGURE.handForward,
} as const;

export interface ResidentAppearance {
  torsoStyle: TorsoStyle;
  hairStyle: HairStyle;
  hatStyle: HatStyle;
  headStyle: HeadStyle;
  neckStyle: NeckStyle;
  heightScale: number;
  buildScale: number;
  skinColor: number;
  garmentColor: number;
  shirtColor: number;
  /** Trousers, or the skirt under a blouse. */
  legColor: number;
  /** Kerchief, shawl, waistcoat under a coat, apron over a skirt. */
  trimColor: number;
  hairColor: number;
  hatColor: number;
  propColor: number;
}

// Working clothes in earth, rust and slate, with one stronger colour near the face.
const SKIN_PALETTE = [0xecc09c, 0xe0ae86, 0xcf9870, 0xf0cba9, 0xb87e58, 0xd8a57c] as const;

const HAIR_PALETTE = [0x46301f, 0x6e4a2b, 0xb98a48, 0x2a201a, 0x8a4526, 0x583c25] as const;
const GREY_PALETTE = [0xb4ada2, 0x8f887f, 0xd2ccc0] as const;

const GARMENT_BY_TIER: Record<CitizenTier, readonly number[]> = {
  1: [0x8a7256, 0x7d8768, 0x7a8890, 0x9c6248, 0xa88a58, 0x6e7f7d, 0x8a7a68],
  2: [0x5f7a90, 0xa05446, 0xb08a4c, 0x6c866a, 0x866a7c, 0x64837f, 0x9c7250],
  3: [0x4d617c, 0x8f4746, 0x53766a, 0x745a74, 0x5c636b, 0x9c7c48, 0x94564a],
};

const SHIRT_PALETTE = [0xdccfb2, 0xe6dcc6, 0xb0543e, 0x9aa7ab, 0xcbbb9a, 0x8f9a7a, 0xc0965a, 0x8096a8] as const;
const LEG_PALETTE = [0x7a6650, 0x63666e, 0x8a7558, 0x586674, 0x6c5947, 0x8e8068] as const;
const TRIM_PALETTE = [0xb84434, 0xcf9c48, 0x54809a, 0xd9cba8, 0x6c8a64, 0xa85c42, 0x84627e] as const;
const HAT_PALETTE = [0x7c6a54, 0x5c6672, 0x8a775a, 0x686e5e, 0x635447] as const;
const BOWLER_PALETTE = [0x443c36, 0x6a5544, 0x4c535b] as const;
const COIF_PALETTE = [0xf0e6d0, 0xe9dcc2, 0xefe7d6] as const;
const STRAW_PALETTE = [0xd9b974, 0xcfa962, 0xe0c482] as const;
const PROP_PALETTE = [0xc89d60, 0x9c7146, 0xb88c52, 0xd8c8a8, 0x7c5c3e] as const;

function pick<T>(arr: readonly T[], hash: number): T {
  return arr[Math.abs(hash) % arr.length]!;
}

/** Picks an index from a list of chances that add up to 1. */
function draw(chances: readonly number[], hash: number): number {
  let roll = (hash % 1000) / 1000;
  for (let i = 0; i < chances.length; i++) if ((roll -= chances[i]!) < 0) return i;
  return chances.length - 1;
}

/** Shirt, frock coat, waistcoat, apron, jacket. */
const MEN: Record<CitizenTier, readonly number[]> = { 1: [0.4, 0.02, 0.16, 0.18, 0.24], 2: [0.2, 0.16, 0.3, 0.18, 0.16], 3: [0.05, 0.5, 0.29, 0.08, 0.08] };
const MEN_WEAR = [0, 2, 3, 4, 7] as const;
/** Dress, blouse and skirt, shawl. */
const WOMEN: Record<CitizenTier, readonly number[]> = { 1: [0.2, 0.46, 0.34], 2: [0.4, 0.38, 0.22], 3: [0.62, 0.24, 0.14] };
const WOMEN_WEAR = [1, 5, 6] as const;

const firstHash = (seed: number) => Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
/** Whether this resident is drawn as a woman, for a name that fits the figure. */
export const isWoman = (seed: number) => (firstHash(seed) >>> 3) % 100 < 47;
/** The street view's walkers take their look from the island, their house and their place in it. */
export const walkerSeed = (island: number, home: number, member: number) => island ^ Math.imul(home, 65537) ^ member;

/** Deterministic appearance generator for a resident ID and home tier. */
export function generateResidentAppearance(residentSeed: number, tier: CitizenTier): ResidentAppearance {
  const h1 = firstHash(residentSeed);
  const h2 = Math.imul(h1 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const h3 = Math.imul(h2 ^ 0x165667b1, 0x9e3779b1) >>> 0;
  const h4 = Math.imul(h3 ^ 0x45d9f3b, 0x45d9f3b) >>> 0;
  const h5 = Math.imul(h4 ^ (h4 >>> 15), 0x2c1b3c6d) >>> 0;

  const woman = isWoman(residentSeed);
  const old = (h1 >>> 14) % 100 < 24;
  const torsoStyle: TorsoStyle = woman ? WOMEN_WEAR[draw(WOMEN[tier], h2)]! : MEN_WEAR[draw(MEN[tier], h2)]!;
  const headStyle: HeadStyle = woman ? 2 : old ? 1 : 0;

  // Crop, beard, moustache or whiskers for men. Bun, tail or plaits for women.
  const hairStyle: HairStyle = woman
    ? ([1, 2, 4] as const)[draw(old ? [0.8, 0.2, 0] : [0.38, 0.34, 0.28], h2 >>> 10)]!
    : ([0, 3, 5, 6] as const)[draw(old ? [0.08, 0.28, 0.2, 0.44] : [0.3, 0.27, 0.33, 0.1], h2 >>> 10)]!;

  // Straw hat, flat cap, bonnet, knitted cap, bowler, headscarf, or nothing
  const hats: readonly number[] = woman
    ? torsoStyle === 6 ? [0, 0, 0.18, 0, 0, 0.62, 0.2] : torsoStyle === 5 ? [0.26, 0, 0.18, 0, 0, 0.26, 0.3] : [0.18, 0, 0.42, 0, 0, 0.08, 0.32]
    : torsoStyle === 7 ? [0, 0.3, 0, 0.55, 0, 0, 0.15] : torsoStyle === 2 ? [0.06, 0.06, 0, 0, 0.72, 0, 0.16] : torsoStyle === 3 ? [0.12, 0.38, 0, 0.04, 0.3, 0, 0.16] : [0.26, 0.46, 0, 0.12, 0, 0, 0.16];
  const worn = draw(hats, h3 >>> 18);
  const hatStyle = (worn === 6 ? null : worn) as HatStyle;

  const neckStyle: NeckStyle = woman ? null : torsoStyle === 2 ? 2 : (h5 >>> 4) % 100 < (torsoStyle === 7 ? 85 : 55) ? 0 : 1;

  const heightNorm = (h3 & 0xff) / 255, buildNorm = ((h3 >>> 8) & 0xff) / 255;
  // Craftsmen and burghers are heavy, old people and women lighter. Short people are wider.
  const heavy = woman ? 0.9 : old ? 0.94 : torsoStyle === 2 || torsoStyle === 4 ? 1.03 : 0.98;

  const hatColor = pick(hatStyle === 2 ? COIF_PALETTE : hatStyle === 0 ? STRAW_PALETTE : hatStyle === 4 ? BOWLER_PALETTE : hatStyle === 5 ? TRIM_PALETTE : HAT_PALETTE, h4);
  const trimColor = pick(TRIM_PALETTE, h3 >>> 16);

  return {
    torsoStyle,
    hairStyle,
    hatStyle,
    headStyle,
    neckStyle,
    heightScale: (woman ? 0.91 : 0.95) + heightNorm * 0.12, // 0.91..1.07
    buildScale: heavy + (buildNorm * 0.7 + (1 - heightNorm) * 0.3) * 0.12, // 0.90..1.15
    skinColor: pick(SKIN_PALETTE, h1 >>> 12),
    garmentColor: pick(GARMENT_BY_TIER[tier], h1 >>> 4),
    // Blouses are linen, or close to it.
    shirtColor: woman ? pick(COIF_PALETTE, h5 >>> 8) : pick(SHIRT_PALETTE, torsoStyle === 0 ? h5 >>> 8 : (h5 >>> 8) % 2),
    legColor: pick(torsoStyle === 5 ? GARMENT_BY_TIER[tier] : LEG_PALETTE, h2 >>> 4),
    trimColor: torsoStyle === 5 && trimColor === hatColor ? 0xd9cba8 : trimColor,
    hairColor: old ? pick(GREY_PALETTE, h4 >>> 8) : pick(HAIR_PALETTE, h4 >>> 8),
    hatColor,
    propColor: pick(PROP_PALETTE, h4 >>> 16),
  };
}
