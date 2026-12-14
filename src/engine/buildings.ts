import type { BuildingDef, BuildingType, CitizenTier, GoodType, TaxLevel } from "./types.ts";

export const TICK_MS = 250; // 4 simulation ticks per second at 1x speed
export const TAX_CYCLE_TICKS = 20; // every 5 seconds at 1x speed
export const BASE_STORAGE_CAPACITY = 60;
export const EMERGENCY_EXTINGUISH_COST = 40;
export const UPGRADE_SATISFACTION = { 1: 72, 2: 76 } as const;

/** Merchant ship timetable, in simulation ticks. */
export const TRADER_APPROACH_TICKS = 48;
export const TRADER_DOCK_TICKS = 140;
export const TRADER_DEPART_TICKS = 48;
export const TRADER_AWAY_TICKS = 160;

export const ALL_GOODS: readonly GoodType[] = ["wood", "tools", "fish", "wool", "cloth"] as const;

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
};

export const BUILD_MENU_ORDER: readonly BuildingType[] = [
  "road",
  "house",
  "woodcutter",
  "fishery",
  "sheep_farm",
  "weaver",
  "market",
  "chapel",
  "fire_station",
  "healer",
] as const;
