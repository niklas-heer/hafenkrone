import type { BuildingType, CitizenTier, TerrainType } from "../engine/types.ts";
import { hash2d, hexToRgba, PixelBuffer, type RGBA } from "./pixelCanvas.ts";

/** Exact 2:1 isometric pixel-art tile dimensions (Style B). */
export const PIXEL_TILE_W = 64;
export const PIXEL_TILE_H = 32;

// Unified Style B sunlit 32-bit Anno-1602-inspired maritime palette
const C = {
  outline: hexToRgba("#332419"),
  shadow: hexToRgba("#1d2a1b", 76),
  // Sea & coast
  deepSea1: hexToRgba("#215375"),
  deepSea2: hexToRgba("#275f84"),
  deepSeaWave: hexToRgba("#4d91b3"),
  deepSeaGlint: hexToRgba("#8fd0e6"),
  shallow1: hexToRgba("#3985a3"),
  shallow2: hexToRgba("#4899b5"),
  shallowFoam: hexToRgba("#daf5fa"),
  // Sand & cliffs
  sand1: hexToRgba("#e4cd8f"),
  sand2: hexToRgba("#d7be7e"),
  sandPebble: hexToRgba("#b99c62"),
  cliffLeft: hexToRgba("#9c825e"),
  cliffRight: hexToRgba("#766043"),
  cliffDark: hexToRgba("#5c4a34"),
  // Grass & trees
  grass1: hexToRgba("#78a94e"),
  grass2: hexToRgba("#83b457"),
  grass3: hexToRgba("#6a9844"),
  forestGrass1: hexToRgba("#649144"),
  forestGrass2: hexToRgba("#59833c"),
  flowerYellow: hexToRgba("#f7e07e"),
  flowerWhite: hexToRgba("#fbfaf2"),
  pineDark: hexToRgba("#24522a"),
  pineMid: hexToRgba("#367238"),
  pineLight: hexToRgba("#559748"),
  oakDark: hexToRgba("#2f6330"),
  oakMid: hexToRgba("#47853e"),
  oakLight: hexToRgba("#71b052"),
  // Roads & stone
  cobbleLight: hexToRgba("#cfc5b1"),
  cobbleMid: hexToRgba("#b6ab96"),
  cobbleDark: hexToRgba("#8f8470"),
  dirtLight: hexToRgba("#d8c195"),
  dirtMid: hexToRgba("#c0a678"),
  dirtEdge: hexToRgba("#987f56"),
  stoneLight: hexToRgba("#dbd4c5"),
  stoneMid: hexToRgba("#bfb7a6"),
  stoneDark: hexToRgba("#978f7f"),
  // Timber & plaster
  plasterLight: hexToRgba("#f4ead2"),
  plasterMid: hexToRgba("#e1d3b4"),
  plasterShade: hexToRgba("#cbbba0"),
  timberDark: hexToRgba("#573a23"),
  timberMid: hexToRgba("#845935"),
  timberLight: hexToRgba("#aa794b"),
  woodPlank: hexToRgba("#ba8b5c"),
  // Roofs
  thatchLight: hexToRgba("#e4c26c"),
  thatchMid: hexToRgba("#cba44f"),
  thatchDark: hexToRgba("#a37f36"),
  tileRedLight: hexToRgba("#d35c42"),
  tileRedMid: hexToRgba("#b8452e"),
  tileRedDark: hexToRgba("#8f3120"),
  tileRidge: hexToRgba("#e9a57d"),
  slateLight: hexToRgba("#6c8299"),
  slateMid: hexToRgba("#52677d"),
  slateDark: hexToRgba("#3c4d5e"),
  greenRoofLight: hexToRgba("#4d9468"),
  greenRoofMid: hexToRgba("#377550"),
  greenRoofDark: hexToRgba("#28593c"),
  // Accents
  windowDark: hexToRgba("#3e3128"),
  windowLit: hexToRgba("#f7d472"),
  gold: hexToRgba("#ebba49"),
  redAccent: hexToRgba("#cc3e2e"),
  blueAccent: hexToRgba("#366da6"),
  white: hexToRgba("#faf7ee"),
  sheepFace: hexToRgba("#3c332b"),
  crateLight: hexToRgba("#d6a35c"),
  crateDark: hexToRgba("#9c6d32"),
  sailLight: hexToRgba("#fbf5e6"),
  sailShade: hexToRgba("#ddd1b8"),
};

export interface BakedSprite {
  buffer: PixelBuffer;
  /** Anchor point inside the sprite corresponding to tile center (cx, cy). */
  anchorX: number;
  anchorY: number;
}

export interface SpriteAtlasData {
  terrain: Record<TerrainType, BakedSprite[]>;
  trees: BakedSprite[];
  roads: BakedSprite[]; // 16 bitmask variants (N=1, E=2, S=4, W=8)
  buildings: Record<string, BakedSprite>;
  cartEmpty: BakedSprite;
  cartLoaded: BakedSprite;
  traderShip: BakedSprite;
  seagulls: BakedSprite[];
}

export interface CanvasSprite {
  canvas: HTMLCanvasElement;
  anchorX: number;
  anchorY: number;
}

export interface CanvasSpriteAtlas {
  terrain: Record<TerrainType, CanvasSprite[]>;
  trees: CanvasSprite[];
  roads: CanvasSprite[];
  buildings: Record<string, CanvasSprite>;
  cartEmpty: CanvasSprite;
  cartLoaded: CanvasSprite;
  traderShip: CanvasSprite;
  seagulls: CanvasSprite[];
}

export function buildingSpriteKey(type: BuildingType, tier: CitizenTier = 1): string {
  return type === "house" ? `house_${tier}` : type;
}

/**
 * Bakes the entire 32-bit pixel-art atlas into pure PixelBuffers.
 */
export function bakePixelAtlasData(): SpriteAtlasData {
  const terrain: Record<TerrainType, BakedSprite[]> = {
    deep_water: [0, 1, 2, 3].map((f) => bakeWaterTile(true, f)),
    shallow_water: [0, 1, 2, 3].map((f) => bakeWaterTile(false, f)),
    sand: [0, 1, 2, 3].map((v) => bakeLandTile("sand", v)),
    grass: [0, 1, 2, 3].map((v) => bakeLandTile("grass", v)),
    forest: [0, 1, 2, 3].map((v) => bakeLandTile("forest", v)),
  };

  const trees = [0, 1, 2, 3].map((v) => bakeForestCluster(v));
  const roads = Array.from({ length: 16 }, (_, mask) => bakeRoadTile(mask));

  const buildings: Record<string, BakedSprite> = {
    kontor: bakeKontor(),
    house_1: bakeHouseTier1(),
    house_2: bakeHouseTier2(),
    house_3: bakeHouseTier3(),
    woodcutter: bakeWoodcutter(),
    fishery: bakeFishery(),
    sheep_farm: bakeSheepFarm(),
    weaver: bakeWeaver(),
    market: bakeMarket(),
    chapel: bakeChapel(),
    fire_station: bakeFireStation(),
    healer: bakeHealer(),
  };

  return {
    terrain,
    trees,
    roads,
    buildings,
    cartEmpty: bakeCart(false),
    cartLoaded: bakeCart(true),
    traderShip: bakeTraderShip(),
    seagulls: [bakeSeagull(false), bakeSeagull(true)],
  };
}

export function createCanvasSpriteAtlas(): CanvasSpriteAtlas {
  const data = bakePixelAtlasData();
  const convert = (s: BakedSprite): CanvasSprite => ({
    canvas: s.buffer.toCanvas(),
    anchorX: s.anchorX,
    anchorY: s.anchorY,
  });

  const buildings: Record<string, CanvasSprite> = {};
  for (const [k, v] of Object.entries(data.buildings)) {
    buildings[k] = convert(v);
  }

  return {
    terrain: {
      deep_water: data.terrain.deep_water.map(convert),
      shallow_water: data.terrain.shallow_water.map(convert),
      sand: data.terrain.sand.map(convert),
      grass: data.terrain.grass.map(convert),
      forest: data.terrain.forest.map(convert),
    },
    trees: data.trees.map(convert),
    roads: data.roads.map(convert),
    buildings,
    cartEmpty: convert(data.cartEmpty),
    cartLoaded: convert(data.cartLoaded),
    traderShip: convert(data.traderShip),
    seagulls: data.seagulls.map(convert),
  };
}

// --- Terrain Sprites ---

function bakeWaterTile(deep: boolean, frame: number): BakedSprite {
  const buf = new PixelBuffer(PIXEL_TILE_W, PIXEL_TILE_H + 2);
  const cx = PIXEL_TILE_W / 2;
  const cy = PIXEL_TILE_H / 2;

  buf.fillIsoDiamond(cx, cy, PIXEL_TILE_W / 2, PIXEL_TILE_H / 2, (x, y) => {
    const h = hash2d(x >> 1, y >> 1, frame + (deep ? 11 : 23));
    if (deep) {
      // Gentle subtle ocean texture with rare soft wave crest
      if (y === cy - 2 + (frame % 2) && x >= cx - 7 + frame * 2 && x <= cx - 2 + frame * 2) {
        return C.deepSeaWave;
      }
      if (y === cy + 5 - (frame % 2) && x >= cx + 2 - frame && x <= cx + 6 - frame) {
        return C.deepSeaWave;
      }
      return h < 34 ? C.deepSea2 : C.deepSea1;
    } else {
      // Clear coastal turquoise with gentle sunlit shimmer
      if (y === cy - 1 + (frame % 2) && x >= cx - 5 + frame && x <= cx + 1 + frame) {
        return hexToRgba("#7cc6d9");
      }
      if (y === cy + 6 - (frame % 2) && x >= cx - 9 && x <= cx - 5) {
        return hexToRgba("#bfeaf4");
      }
      return h < 38 ? C.shallow2 : C.shallow1;
    }
  });

  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeLandTile(kind: "sand" | "grass" | "forest", variant: number): BakedSprite {
  const cliffH = kind === "sand" ? 5 : 9;
  const buf = new PixelBuffer(PIXEL_TILE_W, PIXEL_TILE_H + cliffH + 2);
  const cx = PIXEL_TILE_W / 2;
  const cy = PIXEL_TILE_H / 2;

  // Rocky/earthy side skirts for crisp isometric tile thickness
  buf.fillPolygon(
    [
      [0, cy],
      [cx, cy + PIXEL_TILE_H / 2],
      [cx, cy + PIXEL_TILE_H / 2 + cliffH],
      [0, cy + cliffH],
    ],
    (x, y) => (hash2d(x, y, variant) < 30 ? C.cliffDark : C.cliffLeft),
  );
  buf.fillPolygon(
    [
      [cx, cy + PIXEL_TILE_H / 2],
      [PIXEL_TILE_W, cy],
      [PIXEL_TILE_W, cy + cliffH],
      [cx, cy + PIXEL_TILE_H / 2 + cliffH],
    ],
    (x, y) => (hash2d(x, y, variant + 7) < 35 ? C.cliffDark : C.cliffRight),
  );

  // Top isometric diamond surface with rich pixel dithering
  buf.fillIsoDiamond(cx, cy, PIXEL_TILE_W / 2, PIXEL_TILE_H / 2, (x, y) => {
    const h = hash2d(x, y, variant * 13);
    if (kind === "sand") {
      if (h < 5) return C.sandPebble;
      return h < 45 ? C.sand2 : C.sand1;
    }
    if (kind === "forest") {
      return h < 48 ? C.forestGrass2 : C.forestGrass1;
    }
    if (h < 22) return C.grass3;
    if (h > 72) return C.grass2;
    return C.grass1;
  });

  // Subtle pixel wildflowers on grass variants
  if (kind === "grass" && variant === 2) {
    buf.px(cx - 7, cy - 2, C.flowerYellow);
    buf.px(cx - 6, cy - 2, C.flowerYellow);
    buf.px(cx + 8, cy + 3, C.flowerWhite);
    buf.px(cx + 2, cy - 5, C.flowerYellow);
  } else if (kind === "grass" && variant === 1) {
    buf.px(cx - 10, cy + 2, C.grass3);
    buf.px(cx - 9, cy + 1, C.grass3);
    buf.px(cx + 6, cy - 3, C.grass3);
  }

  // Subtle tile rim highlight on northern bevels
  buf.line(1, cy, cx, 0, hexToRgba("#ffffff", 26));
  buf.line(cx, 0, PIXEL_TILE_W - 1, cy, hexToRgba("#000000", 22));

  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeRoadTile(mask: number): BakedSprite {
  const buf = new PixelBuffer(PIXEL_TILE_W, PIXEL_TILE_H + 2);
  const cx = PIXEL_TILE_W / 2;
  const cy = PIXEL_TILE_H / 2;

  const paintCobble = (x: number, y: number): RGBA => {
    const h = hash2d(x, y, mask);
    if (h < 18) return C.dirtEdge;
    if (h > 76) return C.dirtLight;
    return C.dirtMid;
  };

  // Center junction stone pad
  buf.fillEllipse(cx, cy, 9, 5, paintCobble);

  // Neighbor directions: N=1 (0,-1 -> +16,-8), E=2 (1,0 -> +16,+8), S=4 (0,1 -> -16,+8), W=8 (-1,0 -> -16,-8)
  const arms: Array<[number, number, number]> = [
    [1, 16, -8],
    [2, 16, 8],
    [4, -16, 8],
    [8, -16, -8],
  ];

  for (const [bit, dx, dy] of arms) {
    if ((mask & bit) === 0) continue;
    for (let t = 0; t <= 16; t++) {
      const px = cx + (dx * t) / 16;
      const py = cy + (dy * t) / 16;
      buf.fillEllipse(px, py, 6, 3.2, paintCobble);
    }
  }

  return { buffer: buf, anchorX: cx, anchorY: cy };
}

// --- Trees ---

function bakeForestCluster(variant: number): BakedSprite {
  const buf = new PixelBuffer(68, 64);
  const cx = 34;
  const cy = 46;

  const trees = [
    { x: cx - 12, y: cy - 3, type: variant % 2 === 0 ? "pine" : "oak", s: 0.9 },
    { x: cx + 11, y: cy - 2, type: variant % 2 === 1 ? "pine" : "oak", s: 0.88 },
    { x: cx + 1, y: cy + 4, type: "pine", s: 1.05 },
  ];

  for (const t of trees) {
    buf.fillEllipse(t.x + 2, t.y + 2, Math.round(7 * t.s), Math.round(3.5 * t.s), () => C.shadow);
    // Trunk
    buf.rect(t.x - 1, t.y - Math.round(7 * t.s), 3, Math.round(8 * t.s), C.timberDark);
    buf.px(t.x - 1, t.y - Math.round(5 * t.s), C.timberMid);

    if (t.type === "pine") {
      const tiers = [
        { yOff: 6, w: 9, h: 9 },
        { yOff: 12, w: 7, h: 8 },
        { yOff: 18, w: 5, h: 7 },
      ];
      for (const tier of tiers) {
        const y0 = Math.round(t.y - tier.yOff * t.s);
        const w = Math.round(tier.w * t.s);
        const h = Math.round(tier.h * t.s);
        buf.fillPolygon(
          [
            [t.x, y0 - h],
            [t.x - w, y0],
            [t.x + w, y0],
          ],
          (x, y) => {
            if (x < t.x - 1 && y < y0 - 2) return C.pineLight;
            if (x > t.x + 2 || y > y0 - 2) return C.pineDark;
            return C.pineMid;
          },
        );
      }
    } else {
      const r = Math.round(9 * t.s);
      const topY = t.y - Math.round(14 * t.s);
      buf.fillEllipse(t.x, topY, r, r - 1, (x, y) => {
        const dx = x - (t.x - 3);
        const dy = y - (topY - 3);
        if (dx * dx + dy * dy < r * r * 0.45) return C.oakLight;
        if (x > t.x + 2 || y > topY + 3) return C.oakDark;
        return C.oakMid;
      });
    }
  }

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

// --- Shared Architectural Pattern Helpers ---

function halfTimberWall(
  base: RGBA,
  beam: RGBA,
  relX: number,
  relY: number,
  w: number,
  h: number,
): RGBA {
  const ix = Math.floor(relX);
  const iy = Math.floor(relY);
  if (iy <= 1 || iy >= h - 1 || ix <= 1 || ix >= w - 1) return beam;
  if (iy === Math.floor(h / 2) || ix === Math.floor(w / 2)) return beam;
  return base;
}

function redTileRoof(light: RGBA, mid: RGBA, dark: RGBA, x: number, y: number): RGBA {
  const row = (y & 3) === 0;
  const col = ((x + (y >> 2) * 2) & 3) === 0;
  if (row) return dark;
  if (col) return light;
  return mid;
}

function thatchRoof(x: number, y: number): RGBA {
  const h = hash2d(x, y >> 1, 5);
  if ((y & 3) === 3) return C.thatchDark;
  return h < 45 ? C.thatchLight : C.thatchMid;
}

// --- Building Sprites (Style B crisp 32-bit pixel art) ---

function bakeKontor(): BakedSprite {
  const buf = new PixelBuffer(84, 84);
  const cx = 42;
  const cy = 58;

  // Heavy wooden & stone harbor pier base
  buf.fillIsoBox(
    cx,
    cy + 5,
    30,
    15,
    6,
    (x, y) => (hash2d(x, y, 1) < 35 ? C.timberDark : C.timberMid),
    (x, y) => (hash2d(x, y, 2) < 40 ? C.stoneDark : C.stoneMid),
    (x, y) => ((x + y) % 5 === 0 ? C.timberMid : C.woodPlank),
    C.outline,
  );

  // Main two-story Kontor warehouse
  buf.fillIsoBox(
    cx - 4,
    cy - 1,
    19,
    10,
    17,
    (_x, _y, rx, ry) => halfTimberWall(C.plasterLight, C.timberDark, rx, ry, 19, 17),
    (_x, _y, rx, ry) => halfTimberWall(C.plasterMid, C.timberDark, rx, ry, 19, 17),
    null,
    C.outline,
  );

  // Arched loading doorway on sunlit front-left wall
  buf.rect(cx - 14, cy - 8, 5, 7, C.timberDark);
  buf.rect(cx - 13, cy - 7, 3, 6, C.windowDark);
  // Warm lit upper windows
  buf.rect(cx + 5, cy - 12, 3, 3, C.windowLit);
  buf.rect(cx + 11, cy - 15, 3, 3, C.windowLit);

  // Rich brown-red shingled gabled roof
  buf.fillGabledRoof(
    cx - 4,
    cy - 1,
    19,
    10,
    17,
    12,
    (x, y) => redTileRoof(C.timberLight, C.timberMid, C.timberDark, x, y),
    (x, y) => redTileRoof(C.timberMid, C.timberDark, C.outline, x, y),
    () => C.plasterMid,
    C.woodPlank,
    C.outline,
  );

  // Harbor wooden crane on right pier corner
  buf.rect(cx + 18, cy - 18, 3, 21, C.timberMid);
  buf.line(cx + 19, cy - 18, cx + 31, cy - 12, C.timberMid);
  buf.line(cx + 19, cy - 17, cx + 31, cy - 11, C.timberDark);
  buf.line(cx + 30, cy - 11, cx + 30, cy - 2, C.white); // crane rope

  // Cargo crates & barrels on dock
  buf.rect(cx + 8, cy + 2, 5, 5, C.crateLight);
  buf.rect(cx + 11, cy + 3, 2, 4, C.crateDark);
  buf.rect(cx + 14, cy + 4, 4, 4, C.crateLight);

  // Golden crown pennant waving on rooftop
  buf.line(cx - 4, cy - 30, cx - 4, cy - 41, C.timberDark);
  buf.fillPolygon(
    [
      [cx - 3, cy - 41],
      [cx + 8, cy - 38],
      [cx - 3, cy - 34],
    ],
    () => C.gold,
  );

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeHouseTier1(): BakedSprite {
  const buf = new PixelBuffer(72, 68);
  const cx = 36;
  const cy = 48;

  // Ground shadow + tiny fenced garden plot
  buf.fillEllipse(cx + 1, cy + 2, 20, 10, () => C.shadow);
  buf.fillIsoDiamond(cx - 10, cy + 5, 8, 4, (x, y) =>
    ((x + y) & 1) === 0 ? C.grass3 : C.timberMid,
  );
  // Little cabbages in garden
  buf.px(cx - 11, cy + 4, C.oakLight);
  buf.px(cx - 8, cy + 6, C.oakLight);

  // Pioneer cottage walls
  buf.fillIsoBox(
    cx + 2,
    cy + 1,
    13,
    7,
    10,
    (_x, _y, rx, ry) => halfTimberWall(C.plasterLight, C.timberMid, rx, ry, 13, 10),
    (_x, _y, rx, ry) => halfTimberWall(C.plasterMid, C.timberDark, rx, ry, 13, 10),
    null,
    C.outline,
  );
  // Door & window
  buf.rect(cx - 5, cy - 3, 3, 5, C.timberDark);
  buf.rect(cx + 7, cy - 6, 3, 3, C.windowDark);

  // Golden thatched roof
  buf.fillGabledRoof(
    cx + 2,
    cy + 1,
    13,
    7,
    10,
    9,
    (x, y) => thatchRoof(x, y),
    (x, y) => (hash2d(x, y, 2) < 50 ? C.thatchDark : C.thatchMid),
    () => C.plasterMid,
    C.thatchLight,
    C.outline,
  );

  // Stone chimney
  buf.rect(cx - 3, cy - 22, 4, 6, C.stoneMid);
  buf.rect(cx - 3, cy - 23, 4, 1, C.stoneLight);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeHouseTier2(): BakedSprite {
  const buf = new PixelBuffer(72, 74);
  const cx = 36;
  const cy = 52;

  buf.fillEllipse(cx + 1, cy + 3, 22, 11, () => C.shadow);

  // Stone cellar plinth + half-timbered upper story
  buf.fillIsoBox(
    cx,
    cy + 2,
    16,
    8,
    15,
    (_x, _y, rx, ry) =>
      ry > 10 ? C.stoneLight : halfTimberWall(C.plasterLight, C.timberDark, rx, ry, 16, 11),
    (_x, _y, rx, ry) =>
      ry > 10 ? C.stoneMid : halfTimberWall(C.plasterMid, C.timberDark, rx, ry, 16, 11),
    null,
    C.outline,
  );

  // Warm windows + flower box
  buf.rect(cx - 10, cy - 9, 3, 3, C.windowLit);
  buf.rect(cx - 10, cy - 6, 3, 1, C.redAccent);
  buf.rect(cx + 6, cy - 9, 3, 3, C.windowLit);
  buf.rect(cx + 11, cy - 11, 3, 3, C.windowDark);

  // Crisp terracotta tiled roof
  buf.fillGabledRoof(
    cx,
    cy + 2,
    16,
    8,
    15,
    11,
    (x, y) => redTileRoof(C.tileRedLight, C.tileRedMid, C.tileRedDark, x, y),
    (x, y) => redTileRoof(C.tileRedMid, C.tileRedDark, C.outline, x, y),
    () => C.plasterMid,
    C.tileRidge,
    C.outline,
  );

  // Chimney
  buf.rect(cx + 3, cy - 29, 4, 7, C.stoneMid);
  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeHouseTier3(): BakedSprite {
  const buf = new PixelBuffer(74, 82);
  const cx = 37;
  const cy = 58;

  buf.fillEllipse(cx + 1, cy + 3, 24, 12, () => C.shadow);

  // Tall stately patrician Bürger townhouse
  buf.fillIsoBox(
    cx,
    cy + 2,
    18,
    9,
    22,
    (_x, _y, rx, ry) =>
      ry > 15 ? C.stoneLight : halfTimberWall(C.white, C.timberDark, rx, ry, 18, 16),
    (_x, _y, rx, ry) =>
      ry > 15 ? C.stoneMid : halfTimberWall(C.plasterLight, C.timberDark, rx, ry, 18, 16),
    null,
    C.outline,
  );

  // Twin rows of sunlit leaded windows & arched door
  buf.rect(cx - 12, cy - 15, 3, 4, C.windowLit);
  buf.rect(cx - 6, cy - 12, 3, 4, C.windowLit);
  buf.rect(cx + 5, cy - 13, 3, 4, C.windowLit);
  buf.rect(cx + 11, cy - 16, 3, 4, C.windowLit);
  buf.rect(cx - 9, cy - 4, 4, 6, C.timberDark);

  // Rich crimson steep gabled roof
  buf.fillGabledRoof(
    cx,
    cy + 2,
    18,
    9,
    22,
    13,
    (x, y) => redTileRoof(C.redAccent, C.tileRedMid, C.tileRedDark, x, y),
    (x, y) => redTileRoof(C.tileRedMid, C.tileRedDark, C.outline, x, y),
    () => C.plasterLight,
    C.gold,
    C.outline,
  );

  // Dormer window peeking from front slope
  buf.rect(cx - 7, cy - 27, 5, 5, C.plasterLight);
  buf.rect(cx - 6, cy - 26, 3, 3, C.windowLit);
  buf.line(cx - 8, cy - 28, cx - 2, cy - 28, C.tileRedDark);

  // Tall brick chimney
  buf.rect(cx + 5, cy - 39, 4, 8, C.stoneMid);
  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeWoodcutter(): BakedSprite {
  const buf = new PixelBuffer(72, 68);
  const cx = 36;
  const cy = 48;

  buf.fillEllipse(cx, cy + 2, 21, 10, () => C.shadow);

  // Rustic horizontal-log cabin
  buf.fillIsoBox(
    cx - 4,
    cy,
    13,
    7,
    11,
    (_x, y) => ((y & 1) === 0 ? C.timberLight : C.timberMid),
    (_x, y) => ((y & 1) === 0 ? C.timberMid : C.timberDark),
    null,
    C.outline,
  );

  buf.fillGabledRoof(
    cx - 4,
    cy,
    13,
    7,
    11,
    8,
    (x, y) => thatchRoof(x, y),
    (x, y) => (hash2d(x, y, 3) < 50 ? C.timberDark : C.thatchDark),
    () => C.timberMid,
    C.woodPlank,
    C.outline,
  );

  // Stacked timber log pile + chopping stump
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3 - row; col++) {
      const lx = cx + 10 + col * 4 + row * 2;
      const ly = cy + 4 - row * 3;
      buf.rect(lx, ly, 4, 3, C.timberMid);
      buf.px(lx, ly + 1, C.woodPlank);
    }
  }
  buf.rect(cx + 4, cy + 7, 4, 3, C.timberMid);
  buf.rect(cx + 4, cy + 6, 4, 1, C.plasterLight); // fresh stump top

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeFishery(): BakedSprite {
  const buf = new PixelBuffer(76, 70);
  const cx = 38;
  const cy = 48;

  // Wooden plank jetty extending south-east
  buf.fillIsoBox(
    cx + 4,
    cy + 5,
    20,
    10,
    4,
    (x, y) => (hash2d(x, y, 4) < 40 ? C.timberDark : C.timberMid),
    () => C.timberDark,
    (x, y) => ((x + y) % 4 === 0 ? C.timberMid : C.woodPlank),
    C.outline,
  );

  // Fisherman's shack
  buf.fillIsoBox(
    cx - 5,
    cy,
    11,
    6,
    10,
    () => C.woodPlank,
    () => C.timberMid,
    null,
    C.outline,
  );
  buf.fillGabledRoof(
    cx - 5,
    cy,
    11,
    6,
    10,
    7,
    (x, y) => redTileRoof(C.slateLight, C.slateMid, C.slateDark, x, y),
    () => C.slateDark,
    () => C.timberMid,
    C.slateLight,
    C.outline,
  );

  // Fish barrels on dock
  buf.rect(cx + 7, cy + 2, 4, 5, C.timberMid);
  buf.rect(cx + 12, cy + 4, 4, 5, C.timberLight);

  // Moored wooden rowboat beside pier
  buf.fillEllipse(cx + 17, cy + 12, 8, 3.5, (_x, y) =>
    y < cy + 12 ? C.timberLight : C.timberDark,
  );
  buf.line(cx + 13, cy + 12, cx + 21, cy + 12, C.plasterMid);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeSheepFarm(): BakedSprite {
  const buf = new PixelBuffer(72, 68);
  const cx = 36;
  const cy = 48;

  // Wooden split-rail fence around isometric paddock
  const drawFence = (x0: number, y0: number, x1: number, y1: number): void => {
    buf.line(x0, y0, x1, y1, C.timberDark);
    buf.line(x0, y0 - 2, x1, y1 - 2, C.timberLight);
    for (let i = 0; i <= 4; i++) {
      const px = Math.round(x0 + ((x1 - x0) * i) / 4);
      const py = Math.round(y0 + ((y1 - y0) * i) / 4);
      buf.rect(px, py - 4, 2, 5, C.timberDark);
    }
  };

  drawFence(cx - 24, cy, cx, cy - 12);
  drawFence(cx, cy - 12, cx + 24, cy);

  // Cozy sheep barn at back-left corner
  buf.fillIsoBox(
    cx - 8,
    cy - 5,
    10,
    5,
    9,
    () => C.plasterLight,
    () => C.plasterMid,
    null,
    C.outline,
  );
  buf.fillGabledRoof(
    cx - 8,
    cy - 5,
    10,
    5,
    9,
    6,
    (x, y) => redTileRoof(C.tileRedLight, C.tileRedMid, C.tileRedDark, x, y),
    () => C.tileRedDark,
    () => C.plasterMid,
    C.tileRidge,
    C.outline,
  );

  // Three fluffy pixel sheep grazing inside paddock
  const sheep = [
    { x: cx + 7, y: cy - 1 },
    { x: cx - 3, y: cy + 5 },
    { x: cx + 11, y: cy + 5 },
  ];
  for (const s of sheep) {
    buf.fillEllipse(s.x, s.y + 2, 4, 2, () => C.shadow);
    buf.fillEllipse(s.x, s.y, 4, 3, () => C.white);
    buf.rect(s.x + 3, s.y - 1, 2, 2, C.sheepFace);
    buf.px(s.x - 2, s.y + 3, C.sheepFace);
    buf.px(s.x + 1, s.y + 3, C.sheepFace);
  }

  // Front paddock fence rails
  drawFence(cx - 24, cy, cx, cy + 12);
  drawFence(cx, cy + 12, cx + 24, cy);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeWeaver(): BakedSprite {
  const buf = new PixelBuffer(74, 72);
  const cx = 37;
  const cy = 50;

  buf.fillEllipse(cx, cy + 2, 22, 11, () => C.shadow);

  // Workshop building
  buf.fillIsoBox(
    cx - 2,
    cy + 1,
    16,
    8,
    13,
    (_x, _y, rx, ry) => halfTimberWall(C.plasterLight, C.timberDark, rx, ry, 16, 13),
    (_x, _y, rx, ry) => halfTimberWall(C.plasterMid, C.timberDark, rx, ry, 16, 13),
    null,
    C.outline,
  );
  buf.fillGabledRoof(
    cx - 2,
    cy + 1,
    16,
    8,
    13,
    10,
    (x, y) => redTileRoof(C.slateLight, C.slateMid, C.slateDark, x, y),
    () => C.slateDark,
    () => C.plasterMid,
    C.slateLight,
    C.outline,
  );

  // Colorful dyed cloth bolts drying on wooden racks
  buf.rect(cx + 15, cy - 6, 2, 11, C.timberDark);
  buf.rect(cx + 22, cy - 3, 2, 11, C.timberDark);
  buf.line(cx + 15, cy - 5, cx + 23, cy - 2, C.timberMid);
  buf.rect(cx + 16, cy - 4, 3, 7, C.redAccent);
  buf.rect(cx + 19, cy - 3, 3, 7, C.gold);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeMarket(): BakedSprite {
  const buf = new PixelBuffer(76, 72);
  const cx = 38;
  const cy = 50;

  // Cobblestone market square diamond
  buf.fillIsoDiamond(cx, cy + 1, 29, 14, (x, y) => {
    const h = hash2d(x >> 1, y >> 1, 9);
    if (h < 22) return C.cobbleDark;
    if (h > 70) return C.cobbleLight;
    return C.cobbleMid;
  });

  // Helper for colorful striped market stall (inspired by Style B!)
  const drawStall = (sx: number, sy: number, stripeColor: RGBA): void => {
    buf.rect(sx - 6, sy - 6, 12, 6, C.timberMid);
    buf.rect(sx - 5, sy - 5, 10, 3, C.crateLight); // goods on counter
    buf.fillPolygon(
      [
        [sx - 8, sy - 6],
        [sx + 8, sy - 6],
        [sx + 6, sy - 12],
        [sx - 6, sy - 12],
      ],
      (x) => ((x & 2) === 0 ? stripeColor : C.white),
    );
  };

  drawStall(cx - 11, cy - 2, C.redAccent);
  drawStall(cx + 11, cy - 3, C.blueAccent);
  drawStall(cx + 9, cy + 7, C.gold);

  // Stone village well in plaza center
  buf.fillEllipse(cx - 2, cy + 5, 5, 3, () => C.stoneDark);
  buf.fillEllipse(cx - 2, cy + 3, 5, 2.5, () => C.stoneLight);
  buf.fillEllipse(cx - 2, cy + 3, 3, 1.5, () => C.shallow1);
  buf.rect(cx - 6, cy - 4, 1, 7, C.timberDark);
  buf.rect(cx + 2, cy - 4, 1, 7, C.timberDark);
  buf.rect(cx - 7, cy - 6, 11, 3, C.tileRedMid);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeChapel(): BakedSprite {
  const buf = new PixelBuffer(76, 84);
  const cx = 38;
  const cy = 60;

  buf.fillEllipse(cx, cy + 2, 23, 11, () => C.shadow);

  // Stone chapel nave
  buf.fillIsoBox(
    cx + 4,
    cy + 2,
    15,
    8,
    14,
    (x, y) => (hash2d(x >> 1, y >> 1, 3) < 35 ? C.stoneMid : C.stoneLight),
    (x, y) => (hash2d(x >> 1, y >> 1, 4) < 40 ? C.stoneDark : C.stoneMid),
    null,
    C.outline,
  );
  // Stained glass arched window
  buf.rect(cx + 10, cy - 8, 3, 5, C.blueAccent);
  buf.px(cx + 11, cy - 7, C.gold);

  buf.fillGabledRoof(
    cx + 4,
    cy + 2,
    15,
    8,
    14,
    9,
    (x, y) => redTileRoof(C.tileRedLight, C.tileRedMid, C.tileRedDark, x, y),
    () => C.tileRedDark,
    () => C.stoneLight,
    C.tileRidge,
    C.outline,
  );

  // Tall stone bell tower
  buf.fillIsoBox(
    cx - 10,
    cy - 2,
    8,
    4,
    27,
    () => C.stoneLight,
    () => C.stoneMid,
    null,
    C.outline,
  );
  // Belfry opening
  buf.rect(cx - 12, cy - 24, 3, 5, C.windowDark);
  buf.rect(cx - 7, cy - 24, 3, 5, C.windowDark);

  // Steep pyramid spire
  buf.fillPolygon(
    [
      [cx - 10, cy - 41],
      [cx - 19, cy - 28],
      [cx - 10, cy - 24],
    ],
    () => C.tileRedLight,
  );
  buf.fillPolygon(
    [
      [cx - 10, cy - 41],
      [cx - 1, cy - 28],
      [cx - 10, cy - 24],
    ],
    () => C.tileRedDark,
  );

  // Golden spire cross
  buf.rect(cx - 10, cy - 48, 1, 7, C.gold);
  buf.rect(cx - 12, cy - 46, 5, 1, C.gold);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeFireStation(): BakedSprite {
  const buf = new PixelBuffer(76, 80);
  const cx = 38;
  const cy = 56;

  buf.fillEllipse(cx, cy + 2, 22, 11, () => C.shadow);

  // Main firehouse
  buf.fillIsoBox(
    cx - 2,
    cy + 2,
    16,
    8,
    13,
    (_x, _y, rx, ry) => halfTimberWall(C.plasterLight, C.timberDark, rx, ry, 16, 13),
    (_x, _y, rx, ry) => halfTimberWall(C.plasterMid, C.timberDark, rx, ry, 16, 13),
    null,
    C.outline,
  );
  // Wide carriage doors for water wagon
  buf.rect(cx - 13, cy - 4, 7, 7, C.redAccent);
  buf.line(cx - 10, cy - 4, cx - 10, cy + 3, C.timberDark);

  buf.fillGabledRoof(
    cx - 2,
    cy + 2,
    16,
    8,
    13,
    9,
    (x, y) => redTileRoof(C.redAccent, C.tileRedMid, C.tileRedDark, x, y),
    () => C.tileRedDark,
    () => C.plasterMid,
    C.tileRidge,
    C.outline,
  );

  // Wooden watchtower & alarm bell
  buf.fillIsoBox(
    cx + 10,
    cy - 3,
    6,
    3,
    24,
    () => C.timberLight,
    () => C.timberMid,
    null,
    C.outline,
  );
  buf.rect(cx + 9, cy - 24, 3, 3, C.gold); // alarm bell
  buf.fillPolygon(
    [
      [cx + 10, cy - 35],
      [cx + 3, cy - 27],
      [cx + 17, cy - 27],
    ],
    () => C.redAccent,
  );

  // Blue-topped water barrels out front
  buf.rect(cx - 17, cy + 4, 4, 5, C.timberMid);
  buf.rect(cx - 17, cy + 4, 4, 1, C.shallow1);
  buf.rect(cx - 12, cy + 6, 4, 5, C.timberMid);
  buf.rect(cx - 12, cy + 6, 4, 1, C.shallow1);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeHealer(): BakedSprite {
  const buf = new PixelBuffer(74, 74);
  const cx = 37;
  const cy = 52;

  buf.fillEllipse(cx, cy + 2, 22, 11, () => C.shadow);

  // Clean white apothecary house
  buf.fillIsoBox(
    cx,
    cy + 1,
    16,
    8,
    14,
    (_x, _y, rx, ry) => halfTimberWall(C.white, C.stoneMid, rx, ry, 16, 14),
    (_x, _y, rx, ry) => halfTimberWall(C.plasterLight, C.stoneMid, rx, ry, 16, 14),
    null,
    C.outline,
  );

  // Forest-green apothecary roof
  buf.fillGabledRoof(
    cx,
    cy + 1,
    16,
    8,
    14,
    10,
    (x, y) => redTileRoof(C.greenRoofLight, C.greenRoofMid, C.greenRoofDark, x, y),
    () => C.greenRoofDark,
    () => C.white,
    C.oakLight,
    C.outline,
  );

  // White badge with green cross sign on facade
  buf.rect(cx - 11, cy - 11, 7, 7, C.white);
  buf.rect(cx - 10, cy - 8, 5, 1, C.greenRoofMid);
  buf.rect(cx - 8, cy - 10, 1, 5, C.greenRoofMid);

  // Herb garden bed out front
  buf.fillIsoDiamond(cx + 12, cy + 6, 7, 3.5, (x, y) =>
    ((x + y) & 1) === 0 ? C.greenRoofLight : C.oakLight,
  );

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

// --- Moving Entities ---

function bakeCart(loaded: boolean): BakedSprite {
  const buf = new PixelBuffer(26, 24);
  const cx = 13;
  const cy = 17;

  buf.fillEllipse(cx, cy + 2, 7, 3, () => C.shadow);
  // Wooden cart frame & wheels
  buf.rect(cx - 6, cy - 4, 10, 5, C.timberMid);
  buf.rect(cx - 5, cy - 3, 8, 3, C.woodPlank);
  buf.rect(cx - 5, cy + 1, 2, 2, C.timberDark);
  buf.rect(cx + 1, cy + 1, 2, 2, C.timberDark);

  if (loaded) {
    buf.rect(cx - 5, cy - 8, 5, 4, C.crateLight);
    buf.rect(cx, cy - 7, 4, 3, C.crateDark);
  }

  // Tiny blue-tunic carrier pushing cart
  buf.rect(cx + 5, cy - 5, 3, 5, C.blueAccent);
  buf.rect(cx + 5, cy - 8, 3, 3, C.plasterLight);

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeTraderShip(): BakedSprite {
  const buf = new PixelBuffer(84, 76);
  const cx = 42;
  const cy = 54;

  // Crisp pixel water wake
  buf.fillEllipse(cx, cy + 8, 25, 7, () => hexToRgba("#daf5fa", 130));
  buf.fillEllipse(cx, cy + 7, 21, 5, () => hexToRgba("#3985a3", 180));

  // Wooden medieval cog hull
  buf.fillPolygon(
    [
      [cx - 24, cy - 2],
      [cx + 24, cy - 3],
      [cx + 17, cy + 10],
      [cx - 16, cy + 10],
    ],
    (_x, y) => (y < cy + 2 ? C.timberLight : y < cy + 6 ? C.timberMid : C.timberDark),
  );
  // Stern castle deck
  buf.rect(cx - 24, cy - 8, 11, 7, C.timberMid);
  buf.rect(cx - 23, cy - 7, 9, 2, C.woodPlank);

  // Main mast & yardarm
  buf.rect(cx - 1, cy - 39, 3, 41, C.timberDark);
  buf.rect(cx - 16, cy - 33, 32, 2, C.timberMid);

  // Billowing white square sail with shaded folds and golden band
  buf.fillPolygon(
    [
      [cx - 15, cy - 31],
      [cx + 15, cy - 31],
      [cx + 18, cy - 17],
      [cx + 13, cy - 6],
      [cx - 12, cy - 7],
      [cx - 10, cy - 18],
    ],
    (x, y) => {
      if (y >= cy - 21 && y <= cy - 18) return C.gold;
      if (x > cx + 7 || y > cy - 10) return C.sailShade;
      return C.sailLight;
    },
  );

  // Red pennant at masthead
  buf.fillPolygon(
    [
      [cx + 2, cy - 40],
      [cx + 14, cy - 37],
      [cx + 2, cy - 34],
    ],
    () => C.redAccent,
  );

  buf.applySilhouetteOutline(C.outline);
  return { buffer: buf, anchorX: cx, anchorY: cy };
}

function bakeSeagull(wingsUp: boolean): BakedSprite {
  const buf = new PixelBuffer(11, 9);
  if (wingsUp) {
    buf.px(2, 2, C.white);
    buf.px(3, 3, C.white);
    buf.px(4, 4, C.white);
    buf.px(5, 4, C.white);
    buf.px(6, 4, C.white);
    buf.px(7, 3, C.white);
    buf.px(8, 2, C.white);
  } else {
    buf.px(2, 5, C.white);
    buf.px(3, 4, C.white);
    buf.px(4, 4, C.white);
    buf.px(5, 4, C.white);
    buf.px(6, 4, C.white);
    buf.px(7, 4, C.white);
    buf.px(8, 5, C.white);
  }
  buf.px(5, 5, C.cobbleDark);
  return { buffer: buf, anchorX: 5, anchorY: 4 };
}
