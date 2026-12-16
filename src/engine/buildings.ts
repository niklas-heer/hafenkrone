import type { BuildingDef, BuildingType, CitizenTier, GoodType, TaxLevel } from "./types.ts";

export const TICK_MS = 250; // 4 simulation ticks per second at 1x speed
export const TAX_CYCLE_TICKS = 20; // every 5 seconds at 1x speed
export const CONSUMPTION_TICKS = 32;

/** Units per household supply round, before shoppers cover part of the meals. */
export function householdDemand(good: "fish" | "cloth", residents: number): number {
  return residents > 0 ? Math.max(1, Math.round(residents / (good === "fish" ? 22 : 28))) : 0;
}

export const BASE_STORAGE_CAPACITY = 60;
export const EMERGENCY_EXTINGUISH_COST = 40;
export const UPGRADE_SATISFACTION = { 1: 72, 2: 76 } as const;

/** Merchant ship timetable, in simulation ticks. */
export const TRADER_APPROACH_TICKS = 48;
export const TRADER_DOCK_TICKS = 140;
export const TRADER_DEPART_TICKS = 48;
export const TRADER_AWAY_TICKS = 160;

export const ALL_GOODS: readonly GoodType[] = [
  "wood",
  "tools",
  "fish",
  "wool",
  "cloth",
  "grain",
  "flour",
  "bread",
  "ore",
  "apples",
  "cider",
] as const;

/** Goods that Tavern and Gildehaus residents enjoy for the optional prosperity bonus. */
export const PROSPERITY_GOODS = ["bread", "cider"] as const satisfies readonly GoodType[];

/**
 * Prosperity bonus, in gold per resident per tax cycle for each prosperity good in
 * stock. Tavern: 0.05 + 0.05 x tier. Gildehaus: 0.08 x tier. Both stack.
 */
export const TAVERN_BONUS_BASE = 0.05;
export const TAVERN_BONUS_PER_TIER = 0.05;
export const GUILDHALL_BONUS_PER_TIER = 0.08;
/** Covered residents eat one bread (and drink one cider) per this many residents, every consumption beat. */
export const PROSPERITY_RESIDENTS_PER_UNIT = 80;

/** Bread and cider served per round, counting overlapping venues only once. */
export function hospitalityDemand(servedResidents: number): number {
  return servedResidents > 0 ? Math.max(1, Math.round(servedResidents / PROSPERITY_RESIDENTS_PER_UNIT)) : 0;
}
/** Festival beat (ticks), the houses it needs and the bread/cider it serves. */
export const FESTIVAL_INTERVAL_TICKS = 240;
export const FESTIVAL_MIN_HOUSES = 4;
export const FESTIVAL_GOODS = 3;

/**
 * Fine classic-Anno multi-tile footprints:
 * - 1x1 narrow cobblestone/dirt lanes (Feldweg)
 * - 2x2 houses & workshops (Wohnhaus, Holzfäller, Fischerhütte, Weberei, Feuerwache, Medicus)
 * - 3x3 town anchors & pastures (Kontor, Marktplatz, Kapelle, Schaffarm)
 */
export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  kontor: {
    type: "kontor",
    category: "infrastructure",
    footprint: 3,
    cost: { gold: 0, wood: 0, tools: 0 },
    upkeep: 0,
    influenceRadius: 19,
    serviceRadius: 19,
    storageBonus: 60,
    maxCarts: 3,
    requiresCoast: true,
    flammable: false,
    buildable: false,
  },
  road: {
    type: "road",
    category: "infrastructure",
    footprint: 1,
    cost: { gold: 4, wood: 0, tools: 0 },
    upkeep: 0,
    flammable: false,
    buildable: true,
  },
  market: {
    type: "market",
    category: "infrastructure",
    footprint: 3,
    cost: { gold: 180, wood: 8, tools: 3 },
    upkeep: 4,
    influenceRadius: 16,
    serviceRadius: 16,
    storageBonus: 35,
    maxCarts: 3,
    flammable: true,
    buildable: true,
  },
  house: {
    type: "house",
    category: "settlement",
    footprint: 2,
    cost: { gold: 25, wood: 3, tools: 0 },
    upkeep: 0,
    flammable: true,
    buildable: true,
  },
  woodcutter: {
    type: "woodcutter",
    category: "production",
    footprint: 2,
    cost: { gold: 60, wood: 2, tools: 1 },
    upkeep: 2,
    workRadius: 6,
    produces: "wood",
    productionTicks: 22,
    maxOutputBuffer: 4,
    flammable: true,
    buildable: true,
  },
  fishery: {
    type: "fishery",
    category: "production",
    footprint: 2,
    cost: { gold: 80, wood: 4, tools: 1 },
    upkeep: 2,
    produces: "fish",
    productionTicks: 20,
    maxOutputBuffer: 4,
    requiresCoast: true,
    flammable: true,
    buildable: true,
  },
  sheep_farm: {
    type: "sheep_farm",
    category: "production",
    footprint: 3,
    cost: { gold: 110, wood: 4, tools: 2 },
    upkeep: 3,
    produces: "wool",
    productionTicks: 28,
    maxOutputBuffer: 4,
    flammable: true,
    buildable: true,
  },
  weaver: {
    type: "weaver",
    category: "production",
    footprint: 2,
    cost: { gold: 150, wood: 5, tools: 3 },
    upkeep: 4,
    consumes: "wool",
    produces: "cloth",
    productionTicks: 26,
    maxOutputBuffer: 4,
    flammable: true,
    buildable: true,
  },
  grain_farm: {
    type: "grain_farm",
    category: "production",
    footprint: 3,
    cost: { gold: 120, wood: 5, tools: 2 },
    upkeep: 3,
    produces: "grain",
    productionTicks: 20,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: true,
    buildable: true,
  },
  windmill: {
    type: "windmill",
    category: "production",
    footprint: 2,
    cost: { gold: 140, wood: 6, tools: 3 },
    upkeep: 3,
    consumes: "grain",
    produces: "flour",
    productionTicks: 20,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: true,
    buildable: true,
  },
  bakery: {
    type: "bakery",
    category: "production",
    footprint: 2,
    cost: { gold: 160, wood: 6, tools: 3 },
    upkeep: 4,
    consumes: "flour",
    produces: "bread",
    productionTicks: 22,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: true,
    buildable: true,
  },
  iron_mine: {
    type: "iron_mine",
    category: "production",
    footprint: 2,
    cost: { gold: 200, wood: 8, tools: 3 },
    upkeep: 4,
    produces: "ore",
    productionTicks: 26,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: false,
    buildable: true,
  },
  smithy: {
    type: "smithy",
    category: "production",
    footprint: 2,
    cost: { gold: 220, wood: 8, tools: 4 },
    upkeep: 5,
    consumes: "ore",
    produces: "tools",
    productionTicks: 30,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: true,
    buildable: true,
  },
  orchard: {
    type: "orchard",
    category: "production",
    footprint: 3,
    cost: { gold: 130, wood: 5, tools: 2 },
    upkeep: 3,
    produces: "apples",
    productionTicks: 22,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: true,
    buildable: true,
  },
  cider_press: {
    type: "cider_press",
    category: "production",
    footprint: 2,
    cost: { gold: 170, wood: 6, tools: 3 },
    upkeep: 4,
    consumes: "apples",
    produces: "cider",
    productionTicks: 22,
    maxOutputBuffer: 4,
    ownCart: true,
    flammable: true,
    buildable: true,
  },
  chapel: {
    type: "chapel",
    category: "services",
    footprint: 3,
    cost: { gold: 240, wood: 10, tools: 4 },
    upkeep: 5,
    serviceRadius: 17,
    flammable: true,
    buildable: true,
  },
  fire_station: {
    type: "fire_station",
    category: "services",
    footprint: 2,
    cost: { gold: 160, wood: 6, tools: 2 },
    upkeep: 4,
    serviceRadius: 14,
    flammable: false,
    buildable: true,
  },
  healer: {
    type: "healer",
    category: "services",
    footprint: 2,
    cost: { gold: 220, wood: 8, tools: 4 },
    upkeep: 6,
    serviceRadius: 14,
    flammable: false,
    buildable: true,
  },
  rose_garden: {
    type: "rose_garden",
    category: "services",
    footprint: 1,
    cost: { gold: 32, wood: 1, tools: 0 },
    upkeep: 0,
    serviceRadius: 5,
    flammable: false,
    buildable: true,
  },
  linden: {
    type: "linden",
    category: "services",
    footprint: 1,
    cost: { gold: 48, wood: 2, tools: 0 },
    upkeep: 0,
    serviceRadius: 5,
    flammable: false,
    buildable: true,
  },
  fountain: {
    type: "fountain",
    category: "services",
    footprint: 2,
    cost: { gold: 110, wood: 3, tools: 1 },
    upkeep: 0,
    serviceRadius: 5,
    flammable: false,
    buildable: true,
  },
  tavern: {
    type: "tavern",
    category: "services",
    footprint: 2,
    cost: { gold: 260, wood: 10, tools: 4 },
    upkeep: 5,
    serviceRadius: 13,
    flammable: true,
    buildable: true,
  },
  guildhall: {
    type: "guildhall",
    category: "services",
    footprint: 3,
    cost: { gold: 900, wood: 24, tools: 12 },
    upkeep: 12,
    serviceRadius: 18,
    flammable: true,
    buildable: true,
  },
  /** Unlocked by the "tutors" discovery; built from the discoveries screen, not the dock. */
  school: {
    type: "school",
    category: "services",
    footprint: 2,
    cost: { gold: 280, wood: 10, tools: 4 },
    upkeep: 5,
    serviceRadius: 12,
    flammable: true,
    buildable: true,
  },
  /** Unlocked by the "archives" discovery. */
  library: {
    type: "library",
    category: "services",
    footprint: 3,
    cost: { gold: 420, wood: 14, tools: 6 },
    upkeep: 7,
    storageBonus: 25,
    flammable: true,
    buildable: true,
  },
  /** Unlocked by the "stars" discovery. Widens territory like a market, but sends no carts. */
  observatory: {
    type: "observatory",
    category: "infrastructure",
    footprint: 3,
    cost: { gold: 640, wood: 16, tools: 10 },
    upkeep: 9,
    influenceRadius: 20,
    flammable: false,
    buildable: true,
  },
};

export interface TierConfig {
  tier: CitizenTier;
  maxResidents: number;
  taxPerResident: number;
  needsGoods: readonly GoodType[];
  needsMarket: boolean;
  needsChapel: boolean;
  upgradeCost?: { wood: number; tools: number };
  upgradeTicksRequired?: number;
}

export const TIER_CONFIGS: Record<CitizenTier, TierConfig> = {
  1: {
    tier: 1,
    maxResidents: 8,
    taxPerResident: 0.9,
    needsGoods: ["fish"],
    needsMarket: true,
    needsChapel: false,
    upgradeCost: { wood: 3, tools: 0 },
    upgradeTicksRequired: 48,
  },
  2: {
    tier: 2,
    maxResidents: 15,
    taxPerResident: 1.45,
    needsGoods: ["fish", "cloth"],
    needsMarket: true,
    needsChapel: true,
    upgradeCost: { wood: 4, tools: 2 },
    upgradeTicksRequired: 64,
  },
  3: {
    tier: 3,
    maxResidents: 24,
    taxPerResident: 2.2,
    needsGoods: ["fish", "cloth"],
    needsMarket: true,
    needsChapel: true,
  },
};

export const TAX_MULTIPLIER: Record<TaxLevel, number> = {
  low: 0.75,
  normal: 1.0,
  high: 1.35,
};

export const TAX_HAPPINESS_MODIFIER: Record<TaxLevel, number> = {
  low: 12,
  normal: 0,
  high: -18,
};

export const TRADER_PRICES: Record<GoodType, { buy: number; sell: number }> = {
  wood: { buy: 12, sell: 6 },
  tools: { buy: 34, sell: 18 },
  fish: { buy: 14, sell: 8 },
  wool: { buy: 18, sell: 10 },
  cloth: { buy: 30, sell: 18 },
  grain: { buy: 10, sell: 5 },
  flour: { buy: 18, sell: 10 },
  bread: { buy: 30, sell: 18 },
  ore: { buy: 16, sell: 9 },
  apples: { buy: 10, sell: 5 },
  cider: { buy: 32, sell: 20 },
};

/** What the merchant ship carries on each arrival. */
export const TRADER_STOCK: Record<GoodType, number> = {
  wood: 20,
  tools: 14,
  fish: 20,
  wool: 20,
  cloth: 20,
  grain: 12,
  flour: 10,
  bread: 8,
  ore: 12,
  apples: 12,
  cider: 8,
};

export const BUILD_MENU_ORDER: readonly BuildingType[] = [
  "road",
  "house",
  "woodcutter",
  "fishery",
  "sheep_farm",
  "weaver",
  "grain_farm",
  "windmill",
  "bakery",
  "orchard",
  "cider_press",
  "iron_mine",
  "smithy",
  "market",
  "chapel",
  "fire_station",
  "healer",
  "tavern",
  "guildhall",
  "rose_garden",
  "linden",
  "fountain",
] as const;
