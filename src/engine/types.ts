export type TerrainType = "deep_water" | "shallow_water" | "sand" | "grass" | "forest";

export type GoodType =
  | "wood"
  | "tools"
  | "fish"
  | "wool"
  | "cloth"
  | "grain"
  | "flour"
  | "bread"
  | "ore"
  | "apples"
  | "cider";

export type BuildingType =
  | "kontor"
  | "road"
  | "woodcutter"
  | "fishery"
  | "sheep_farm"
  | "weaver"
  | "grain_farm"
  | "windmill"
  | "bakery"
  | "iron_mine"
  | "smithy"
  | "orchard"
  | "cider_press"
  | "market"
  | "chapel"
  | "fire_station"
  | "healer"
  | "rose_garden"
  | "linden"
  | "fountain"
  | "tavern"
  | "guildhall"
  | "school"
  | "library"
  | "observatory"
  | "house";

export type CitizenTier = 1 | 2 | 3;

export type TaxLevel = "low" | "normal" | "high";

export type PlacementError =
  | "out_of_bounds"
  | "occupied"
  | "invalid_terrain"
  | "needs_coast"
  | "outside_territory"
  | "not_enough_gold"
  | "not_enough_wood"
  | "not_enough_tools"
  | "research_required"
  | "cannot_build_type";

export interface GridPos {
  x: number;
  y: number;
}

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  elevation: number; // 0 water, 1 beach, 2 meadow/forest
  variant: number; // deterministic visual variation 0..3
  buildingId: number | null;
}

export interface BuildingCost {
  gold: number;
  wood: number;
  tools: number;
}

export interface BuildingDef {
  type: BuildingType;
  category: "infrastructure" | "production" | "settlement" | "services";
  /** Square footprint side length in fine tiles (1 = 1x1 road, 2 = 2x2 house, 3 = 3x3 market/kontor). */
  footprint: 1 | 2 | 3;
  cost: BuildingCost;
  upkeep: number;
  influenceRadius?: number;
  serviceRadius?: number;
  workRadius?: number;
  produces?: GoodType;
  consumes?: GoodType;
  productionTicks?: number;
  maxOutputBuffer?: number;
  storageBonus?: number;
  maxCarts?: number;
  /** Workshop keeps its own carrier that hauls full loads to the nearest Kontor or market. */
  ownCart?: boolean;
  requiresCoast?: boolean;
  flammable: boolean;
  buildable: boolean;
}

export type RoadKind = "dirt" | "stone";
export type Facing = 0 | 1 | 2 | 3;

export interface Building {
  roadKind?: RoadKind;
  /**
   * Manual facing of any non-road building (0 = south/+y, 1 = east/+x, 2 = north/-y,
   * 3 = west/-x). Absent means automatic: houses face their street, fisheries the sea,
   * all else south. Purely visual: production and pathfinding ignore it.
   */
  facing?: Facing;
  id: number;
  type: BuildingType;
  /** Top-north anchor tile of the footprint (occupies [x..x+footprint-1, y..y+footprint-1]). */
  x: number;
  y: number;
  /** 0..100 construction progress (100 = operational, <100 = active Baustelle). */
  buildProgress: number;
  /** Physical input units delivered by carriers (e.g., wool at a weaver). */
  inputBuffer: number;
  /** Produced units waiting to be picked up by a carrier. */
  outputBuffer: number;
  /** Progress towards next production unit (in ticks). */
  productionProgress: number;
  /** 0..1 current working efficiency. */
  efficiency: number;
  /** House-specific fields */
  tier: CitizenTier;
  residents: number;
  satisfaction: number;
  upgradeProgress: number;
  onFire: boolean;
  fireTicks: number;
  sick: boolean;
  sickTicks: number;
  paused: boolean;
}

export type CarrierRole = "collect" | "supply" | "deliver_house" | "build";

export interface Cart {
  id: number;
  role: CarrierRole;
  homeBuildingId: number;
  targetBuildingId: number;
  good: GoodType;
  amount: number;
  state: "to_target" | "to_home";
  path: GridPos[];
  pathIndex: number;
  stepProgress: number;
  x: number;
  y: number;
}

/** Rebuild movement plans from the island. Persist only decisions already made. */
export interface MobilityState {
  tick: number;
  detours: number;
  pauses: [cart: number, stops: number[]][];
  pantry: [house: number, meals: number][];
  sales: [occupant: number, item: 0 | 1 | 2, arrival: number][];
}

export type TraderPhase = "approaching" | "docked" | "departing" | "away";

/** A surplus order the visiting merchant offers once per docked visit. */
export interface HarborOrder {
  good: GoodType;
  amount: number;
  gold: number;
  fulfilled: boolean;
}

export interface TraderShip {
  phase: TraderPhase;
  x: number;
  y: number;
  phaseTicks: number;
  stock: Record<GoodType, number>;
  /** Number of times the ship has docked (absent in older saves). */
  visits?: number;
  /** The merchant contract of the current docked visit (absent while away). */
  order?: HarborOrder;
  /** The player's standing orders for every arrival (absent until one is set). */
  rules?: import("./trade.ts").TradeRules;
}

export type NoticeSeverity = "info" | "success" | "warning" | "danger";

export interface AdvisorNotice {
  id: number;
  tick: number;
  severity: NoticeSeverity;
  code: string;
  params?: Record<string, string | number>;
  focusPos?: GridPos;
}

export interface EconomySummary {
  taxIncomePerCycle: number;
  upkeepPerCycle: number;
  /** Optional Tavern/Gildehaus bonus for serving bread and cider (see `prosperitySummary`). */
  prosperityPerCycle: number;
  /** Tax plus prosperity bonus minus upkeep and the residents’ share, what the treasury gains each tax cycle. */
  netPerCycle: number;
  residentShare: number;
  populationByTier: Record<CitizenTier, number>;
  totalPopulation: number;
  storageCapacity: number;
}

export interface GameState {
  mode?: import("./economyMode.ts").Mode;
  story?: import("./story.ts").Story;
  neighborhood?: import("./neighborhood.ts").Neighborhood;
  shipping?: import("./shipping.ts").ShippingState;
  expedition?: import("./campaign.ts").Expedition;
  discoveries?: string[];
  version: 3;
  seed: number;
  rngState: number;
  tick: number;
  speed: 0 | 1 | 2 | 3;
  mapWidth: number;
  mapHeight: number;
  tiles: Tile[];
  nextBuildingId: number;
  buildings: Building[];
  nextCartId: number;
  carts: Cart[];
  mobility?: MobilityState;
  goods: Record<GoodType, number>;
  gold: number;
  taxLevel: TaxLevel;
  trader: TraderShip;
  droughtTicksRemaining: number;
  nextNoticeId: number;
  notices: AdvisorNotice[];
  lastIncidentTick: number;
  stats: {
    peakPopulation: number;
    firesExtinguished: number;
    upgradesCompleted: number;
    tradesCompleted: number;
    deliveriesCompleted: number;
    /** Completed harbor charter steps, 0..5 (absent in older saves). */
    harborStage?: number;
    /** Merchant contracts fulfilled (absent in older saves). */
    contractsCompleted?: number;
    /** Cumulative local production (absent until the first unit is made). */
    breadProduced?: number;
    toolsProduced?: number;
    ciderProduced?: number;
    /** Town festivals held with bread and cider (absent until the first one). */
    festivals?: number;
  };
}
