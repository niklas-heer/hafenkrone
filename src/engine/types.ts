export type TerrainType = "deep_water" | "shallow_water" | "sand" | "grass" | "forest";

export type GoodType = "wood" | "tools" | "fish" | "wool" | "cloth";

export type BuildingType =
  | "kontor"
  | "road"
  | "woodcutter"
  | "fishery"
  | "sheep_farm"
  | "weaver"
  | "market"
  | "chapel"
  | "fire_station"
  | "healer"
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
  | "cannot_build_type";

export interface GridPos {
  x: number;
  y: number;
}

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  elevation: number; // 0 for water, 1 for beach, 2 for meadow/forest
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
  cost: BuildingCost;
  upkeep: number; // gold per tax cycle
  influenceRadius?: number; // extends buildable territory in hex rings
  serviceRadius?: number; // service or collection radius in hex rings
  workRadius?: number; // tree/resource harvesting radius in hex rings
  produces?: GoodType;
  consumes?: GoodType;
  productionTicks?: number; // ticks per unit produced
  maxOutputBuffer?: number;
  storageBonus?: number;
  maxCarts?: number;
  requiresCoast?: boolean;
  flammable: boolean;
  buildable: boolean;
}

export interface Building {
  id: number;
  type: BuildingType;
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
  /** 0..1 current working efficiency (trees nearby, road/input, drought). */
  efficiency: number;
  /** House-specific fields */
  tier: CitizenTier;
  residents: number;
  /** 0..100 house satisfaction score */
  satisfaction: number;
  /** Ticks with full satisfaction toward next tier upgrade */
  upgradeProgress: number;
  /** Active internal incidents */
  onFire: boolean;
  fireTicks: number;
  sick: boolean;
  sickTicks: number;
  /** Pause toggle for production buildings */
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
  /** Progress 0..1 between current path hex and next path hex */
  stepProgress: number;
  x: number;
  y: number;
}

export type TraderPhase = "approaching" | "docked" | "departing" | "away";

export interface TraderShip {
  phase: TraderPhase;
  /** Visual world coordinates in hex offset-space */
  x: number;
  y: number;
  /** Progress ticks within current phase */
  phaseTicks: number;
  /** Available stock the trader brings when docked */
  stock: Record<GoodType, number>;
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
  netPerCycle: number;
  populationByTier: Record<CitizenTier, number>;
  totalPopulation: number;
  storageCapacity: number;
}

export interface GameState {
  version: 2;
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
  goods: Record<GoodType, number>;
  gold: number;
  taxLevel: TaxLevel;
  trader: TraderShip;
  droughtTicksRemaining: number;
  nextNoticeId: number;
  notices: AdvisorNotice[];
  /** Ticks since last incident to guarantee calm pacing */
  lastIncidentTick: number;
  stats: {
    peakPopulation: number;
    firesExtinguished: number;
    upgradesCompleted: number;
    tradesCompleted: number;
    deliveriesCompleted: number;
  };
}
