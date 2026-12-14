import type { BuildingType, CitizenTier } from "../engine/types.ts";

export interface LoadedImageSprite {
  image: HTMLImageElement;
  /** Logical world-space width when drawn at 1x camera zoom. */
  displayWidth: number;
  /** Anchor offset vertically as a fraction of rendered height (0 = top, 1 = bottom). */
  anchorYRatio: number;
  flipX?: boolean;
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

/**
 * Calibrated to fine multi-tile Anno squares (TILE_W=48, TILE_H=24):
 * - 1x1 road = 48x24
 * - 2x2 plot = 96x48 (houses & workshops)
 * - 3x3 plot = 144x72 (Kontor, Marktplatz, Kapelle, Schaffarm)
 */
const BUILDING_SPECS: Record<string, SpriteSpec> = {
  kontor: { file: "/sprites/kontor.webp", displayWidth: 146, anchorYRatio: 0.76, shadowRx: 58, shadowRy: 28 },
  market: { file: "/sprites/market.webp", displayWidth: 144, anchorYRatio: 0.69, shadowRx: 58, shadowRy: 28 },
  sheep_farm: { file: "/sprites/sheep_farm.webp", displayWidth: 142, anchorYRatio: 0.73, shadowRx: 56, shadowRy: 27 },
  chapel: { file: "/sprites/chapel.webp", displayWidth: 136, anchorYRatio: 0.80, shadowRx: 52, shadowRy: 25 },
  house_1: { file: "/sprites/house_1.webp", displayWidth: 94, anchorYRatio: 0.78, shadowRx: 36, shadowRy: 18 },
  house_2: { file: "/sprites/house_2.webp", displayWidth: 100, anchorYRatio: 0.80, shadowRx: 38, shadowRy: 19 },
  house_3: { file: "/sprites/house_3.webp", displayWidth: 106, anchorYRatio: 0.82, shadowRx: 40, shadowRy: 20 },
  woodcutter: { file: "/sprites/woodcutter.webp", displayWidth: 98, anchorYRatio: 0.78, shadowRx: 37, shadowRy: 18 },
  fishery: { file: "/sprites/fishery.webp", displayWidth: 108, anchorYRatio: 0.76, shadowRx: 38, shadowRy: 18 },
  weaver: { file: "/sprites/weaver.webp", displayWidth: 102, anchorYRatio: 0.79, shadowRx: 38, shadowRy: 19 },
  fire_station: { file: "/sprites/fire_station.webp", displayWidth: 100, anchorYRatio: 0.81, shadowRx: 38, shadowRy: 19 },
  healer: { file: "/sprites/healer.webp", displayWidth: 98, anchorYRatio: 0.80, shadowRx: 37, shadowRy: 18 },
};

const TREE_SPECS: SpriteSpec[] = [
  { file: "/sprites/tree_0.webp", displayWidth: 82, anchorYRatio: 0.84, shadowRx: 27, shadowRy: 13 },
  { file: "/sprites/tree_1.webp", displayWidth: 84, anchorYRatio: 0.84, shadowRx: 28, shadowRy: 13 },
];

const TRADER_SPEC: SpriteSpec = {
  file: "/sprites/trader_ship.webp",
  displayWidth: 118,
  anchorYRatio: 0.8,
  shadowRx: 38,
  shadowRy: 13,
};

const CART_SPEC: SpriteSpec = {
  file: "/sprites/cart.webp",
  displayWidth: 36,
  anchorYRatio: 0.84,
  shadowRx: 10,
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
