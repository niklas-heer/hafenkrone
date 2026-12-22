import type { ResidentAppearance } from "./residentAppearance.ts";

// Coat, hat, hair and skin for both the portrait and the walker, and the walker's cut of clothes.
type Cut = Pick<ResidentAppearance, "torsoStyle" | "headStyle" | "hairStyle" | "hatStyle" | "neckStyle"> & Partial<ResidentAppearance>;
export const OUTFITS = [
  [0xa3432f, 0xd9b974, 0x873828, 0xf2c39a, { torsoStyle: 5, headStyle: 2, hairStyle: 4, hatStyle: 0, neckStyle: null, legColor: 0x7a6650, trimColor: 0xd9a441 }],
  [0x4f7890, 0x3f6a86, 0x673722, 0xd89160, { torsoStyle: 3, headStyle: 0, hairStyle: 5, hatStyle: 1, neckStyle: 0, shirtColor: 0xe6dcc6, trimColor: 0xb23a2c }],
  [0x67896c, 0xf3e6cc, 0x352728, 0xad6847, { torsoStyle: 1, headStyle: 2, hairStyle: 1, hatStyle: 2, neckStyle: null }],
  [0x546f82, 0x4c667c, 0xd7cdb5, 0xe2a479, { torsoStyle: 7, headStyle: 1, hairStyle: 3, hatStyle: 3, neckStyle: 0, trimColor: 0xc8923a }],
  [0x8a6682, 0x9a5c84, 0x493330, 0xbb7957, { torsoStyle: 6, headStyle: 2, hairStyle: 2, hatStyle: 5, neckStyle: null, trimColor: 0xc99a4e }],
  [0xa0623f, 0x8f5c40, 0xac562c, 0xf2bb86, { torsoStyle: 4, headStyle: 0, hairStyle: 3, hatStyle: 1, neckStyle: 0, shirtColor: 0xdccfb2, trimColor: 0x3f6a7c }],
] as const satisfies readonly (readonly [number, number, number, number, Cut])[];
