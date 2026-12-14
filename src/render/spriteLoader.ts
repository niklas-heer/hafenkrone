import type { BuildingType, CitizenTier } from "../engine/types.ts";

export interface LoadedImageSprite {
  image: HTMLImageElement;
  /** Logical world-space width when drawn at 1x camera zoom. */
  displayWidth: number;
  /** Anchor offset vertically as a fraction of rendered height (0 = top, 1 = bottom). */
  anchorYRatio: number;
  /** Horizontal flip for natural tree variation. */
  flipX?: boolean;
  /** Soft contact shadow radius (world-space) beneath this sprite. */
  shadowRx: number;
  shadowRy: number;
}

interface SpriteSpec {
  file: string;
  displayWidth: number;
  anchorYRatio: number;
  shadowRx: number;
  shadowRy: number;
}

const BUILDING_SPECS: Record<string, SpriteSpec> = {
  kontor: { file: "/sprites/kontor.webp", displayWidth: 118, anchorYRatio: 0.77, shadowRx: 42, shadowRy: 20 },
  house_1: { file: "/sprites/house_1.webp", displayWidth: 82, anchorYRatio: 0.78, shadowRx: 28, shadowRy: 14 },
  house_2: { file: "/sprites/house_2.webp", displayWidth: 92, anchorYRatio: 0.8, shadowRx: 31, shadowRy: 15 },
  house_3: { file: "/sprites/house_3.webp", displayWidth: 98, anchorYRatio: 0.82, shadowRx: 33, shadowRy: 16 },
  woodcutter: { file: "/sprites/woodcutter.webp", displayWidth: 90, anchorYRatio: 0.78, shadowRx: 30, shadowRy: 14 },
  fishery: { file: "/sprites/fishery.webp", displayWidth: 102, anchorYRatio: 0.76, shadowRx: 32, shadowRy: 15 },
  sheep_farm: { file: "/sprites/sheep_farm.webp", displayWidth: 102, anchorYRatio: 0.74, shadowRx: 34, shadowRy: 16 },
  weaver: { file: "/sprites/weaver.webp", displayWidth: 94, anchorYRatio: 0.79, shadowRx: 31, shadowRy: 15 },
  market: { file: "/sprites/market.webp", displayWidth: 106, anchorYRatio: 0.72, shadowRx: 38, shadowRy: 18 },
  chapel: { file: "/sprites/chapel.webp", displayWidth: 98, anchorYRatio: 0.82, shadowRx: 32, shadowRy: 15 },
  fire_station: { file: "/sprites/fire_station.webp", displayWidth: 94, anchorYRatio: 0.81, shadowRx: 31, shadowRy: 15 },
  healer: { file: "/sprites/healer.webp", displayWidth: 92, anchorYRatio: 0.8, shadowRx: 31, shadowRy: 15 },
};

const TREE_SPECS: SpriteSpec[] = [
  { file: "/sprites/tree_0.webp", displayWidth: 86, anchorYRatio: 0.83, shadowRx: 28, shadowRy: 13 },
  { file: "/sprites/tree_1.webp", displayWidth: 88, anchorYRatio: 0.83, shadowRx: 29, shadowRy: 13 },
];

const TRADER_SPEC: SpriteSpec = {
  file: "/sprites/trader_ship.webp",
  displayWidth: 108,
  anchorYRatio: 0.8,
  shadowRx: 34,
  shadowRy: 12,
};

const CART_SPEC: SpriteSpec = {
  file: "/sprites/cart.webp",
  displayWidth: 38,
  anchorYRatio: 0.82,
  shadowRx: 11,
  shadowRy: 5,
};

export function spriteKeyForBuilding(type: BuildingType, tier: CitizenTier = 1): string {
  return type === "house" ? `house_${tier}` : type;
}

export class ExternalSpriteBank {
  private buildings = new Map<string, LoadedImageSprite>();
  private trees: Array<LoadedImageSprite | null> = [null, null, null, null];
  private traderShip: LoadedImageSprite | null = null;
  private cart: LoadedImageSprite | null = null;

  constructor() {
    if (typeof Image === "undefined") return;

    for (const [key, spec] of Object.entries(BUILDING_SPECS)) {
      this.load(spec, (loaded) => this.buildings.set(key, loaded));
    }

    TREE_SPECS.forEach((spec, idx) => {
      this.load(spec, (loaded) => {
        this.trees[idx] = loaded;
        // Mirrored variation for lush organic forest variety
        this.trees[idx + 2] = { ...loaded, flipX: true };
      });
    });

    this.load(TRADER_SPEC, (loaded) => {
      this.traderShip = loaded;
    });

    this.load(CART_SPEC, (loaded) => {
      this.cart = loaded;
    });
  }

  private load(spec: SpriteSpec, onReady: (sprite: LoadedImageSprite) => void): void {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        onReady({
          image: img,
          displayWidth: spec.displayWidth,
          anchorYRatio: spec.anchorYRatio,
          shadowRx: spec.shadowRx,
          shadowRy: spec.shadowRy,
        });
      }
    };
    img.src = spec.file;
  }

  public getBuilding(type: BuildingType, tier: CitizenTier = 1): LoadedImageSprite | null {
    return this.buildings.get(spriteKeyForBuilding(type, tier)) ?? null;
  }

  public getTree(variant: number): LoadedImageSprite | null {
    return this.trees[variant % this.trees.length] ?? null;
  }

  public getTraderShip(): LoadedImageSprite | null {
    return this.traderShip;
  }

  public getCart(): LoadedImageSprite | null {
    return this.cart;
  }
}
