import type { CitizenTier } from "../engine/types.ts";
import { FIGURE } from "./figureRig.ts";

/** Body silhouette styles for distinguishable townsperson forms. */
export type TorsoStyle = 0 | 1 | 2 | 3; // 0=tunic, 1=dress, 2=coat, 3=cape
/** Hair styles worn under or without hats. */
export type HairStyle = 0 | 1 | 2 | 3 | 4; // 0=short crop, 1=bun, 2=shoulder waves, 3=crop with beard, 4=braids
/** Headgear variants (null = bareheaded). */
export type HatStyle = 0 | 1 | 2 | 3 | null; // 0=straw sunhat, 1=hanseatic beret, 2=linen coif, 3=mariner cap
/** Carried errand bundles and evening lantern. */
export type PropKind = "none" | "basket" | "sack" | "satchel" | "lantern";

export const TORSO_STYLE_COUNT = 4;
export const HAIR_STYLE_COUNT = 5;
export const HAT_STYLE_COUNT = 4;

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
  heightScale: number;
  buildScale: number;
  skinColor: number;
  garmentColor: number;
  legColor: number;
  collarColor: number;
  hairColor: number;
  hatColor: number;
  propColor: number;
}

// Warm historic Hanseatic color palettes tuned to harmonize with Hafenkrone's painted terrain & roofs
const SKIN_PALETTE = [0xf2ccb0, 0xe7bc98, 0xd8a37c, 0xf6d8be, 0xc98e67, 0xdfb18c] as const;

const HAIR_PALETTE = [
  0x4b3322, // warm chestnut
  0x7a5432, // light brown
  0xc89b52, // flaxen blonde
  0x2b211c, // dark espresso
  0x8f4728, // auburn
  0xa9a297, // silver-grey elder
  0x5e4229, // hazel brown
] as const;

const GARMENT_BY_TIER: Record<CitizenTier, readonly number[]> = {
  1: [
    0x6e7f5a, // sage wool
    0x8c6747, // russet brown
    0x56718a, // coastal slate blue
    0xb58644, // warm ochre
    0x9b5346, // madder brick
    0x7d7262, // undyed homespun
    0x4e7a6d, // sea pine
  ],
  2: [
    0x3b658c, // hanseatic indigo
    0xab4338, // crimson madder
    0xc99238, // guild ochre
    0x487858, // meadow green
    0x6f5478, // mulberry wool
    0x407578, // harbor teal
    0x9c6b42, // spiced chestnut
  ],
  3: [
    0x27476e, // deep navy brocade
    0x8e2c34, // patrician burgundy
    0x2f5e4e, // emerald velvet
    0x5a3b64, // royal plum
    0xb8862d, // burnished gold
    0x374c5c, // charcoal blue
    0x994832, // venetian terracotta
  ],
};

const LEG_PALETTE = [0x7a6048, 0x66626a, 0x8a6a48, 0x56697e, 0x80735f, 0x6d5442] as const;
const COLLAR_PALETTE = [0xf5ecda, 0xebe0c8, 0xe8d4a8, 0xdbe4ea, 0xebd3c5] as const;
const HAT_PALETTE = [0x6e4d30, 0x3e4d5e, 0x8b4236, 0x4f6348, 0xc9a968, 0x453a36, 0x624558] as const;
const COIF_PALETTE = [0xf6efe0, 0xefe5cf, 0xf2ead9] as const;
const STRAW_PALETTE = [0xd9b974, 0xcfa962, 0xe0c482] as const;
const PROP_PALETTE = [0xc89d60, 0x9c7146, 0xb88c52, 0xd8c8a8, 0x7c5c3e] as const;

function pick<T>(arr: readonly T[], hash: number): T {
  return arr[Math.abs(hash) % arr.length]!;
}

/** Deterministic appearance generator for a resident ID and home tier. */
export function generateResidentAppearance(residentSeed: number, tier: CitizenTier): ResidentAppearance {
  const h1 = Math.imul(residentSeed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const h2 = Math.imul(h1 ^ 0xc2b2ae35, 0x27d4eb2f) >>> 0;
  const h3 = Math.imul(h2 ^ 0x165667b1, 0x9e3779b1) >>> 0;
  const h4 = Math.imul(h3 ^ 0x45d9f3b, 0x45d9f3b) >>> 0;

  // Silhouettes reflect tier & natural town diversity (tunics, dresses, burgher coats, capelets)
  const silRoll = (h1 % 100) / 100;
  let torsoStyle: TorsoStyle;
  if (tier === 1) {
    torsoStyle = silRoll < 0.42 ? 0 : silRoll < 0.80 ? 1 : silRoll < 0.92 ? 3 : 2;
  } else if (tier === 2) {
    torsoStyle = silRoll < 0.30 ? 0 : silRoll < 0.64 ? 1 : silRoll < 0.84 ? 2 : 3;
  } else {
    torsoStyle = silRoll < 0.18 ? 0 : silRoll < 0.50 ? 1 : silRoll < 0.82 ? 2 : 3;
  }

  // Hair style matched naturally to silhouette while staying diverse
  const hairRoll = (h2 % 100) / 100;
  let hairStyle: HairStyle;
  if (torsoStyle === 1) {
    hairStyle = hairRoll < 0.36 ? 1 : hairRoll < 0.66 ? 2 : hairRoll < 0.94 ? 4 : 0;
  } else {
    hairStyle = hairRoll < 0.44 ? 0 : hairRoll < 0.78 ? 3 : hairRoll < 0.92 ? 2 : 1;
  }

  // ~66% wear hats/coifs; ~34% go bareheaded so hair styles shine
  const hatRoll = ((h2 >>> 8) % 100) / 100;
  let hatStyle: HatStyle = null;
  if (hatRoll < 0.68) {
    const typeRoll = ((h2 >>> 16) % 100) / 100;
    if (torsoStyle === 1) {
      hatStyle = typeRoll < 0.46 ? 2 : typeRoll < 0.78 ? 0 : 1;
    } else if (tier === 3 || torsoStyle === 2) {
      hatStyle = typeRoll < 0.58 ? 1 : typeRoll < 0.82 ? 0 : 3;
    } else {
      hatStyle = typeRoll < 0.38 ? 3 : typeRoll < 0.72 ? 0 : 1;
    }
  }

  const heightNorm = ((h3 & 0xff) / 255) * 2 - 1; // [-1, 1]
  const buildNorm = (((h3 >>> 8) & 0xff) / 255) * 2 - 1;

  const heightScale = 0.91 + (heightNorm * 0.5 + 0.5) * 0.17; // 0.91..1.08
  const buildScale = 0.93 + (buildNorm * 0.5 + 0.5) * 0.15; // 0.93..1.08

  const hatColor =
    hatStyle === 2
      ? pick(COIF_PALETTE, h4)
      : hatStyle === 0
        ? pick(STRAW_PALETTE, h4)
        : pick(HAT_PALETTE, h4);

  return {
    torsoStyle,
    hairStyle,
    hatStyle,
    heightScale,
    buildScale,
    skinColor: pick(SKIN_PALETTE, h1 >>> 12),
    garmentColor: pick(GARMENT_BY_TIER[tier], h1 >>> 4),
    legColor: pick(LEG_PALETTE, h2 >>> 4),
    collarColor: pick(COLLAR_PALETTE, h3 >>> 16),
    hairColor: pick(HAIR_PALETTE, h4 >>> 8),
    hatColor,
    propColor: pick(PROP_PALETTE, h4 >>> 16),
  };
}
