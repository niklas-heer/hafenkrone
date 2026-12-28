/**
 * Überseehandel ("Handelsflotte"): the island's own merchant ships sail automatic routes to
 * five overseas ports. A route carries one surplus good out (keeping a reserve at home) and
 * brings either gold or one import good back. Ports pay by their own needs, the island
 * calendar and how much they were recently sold; good trade earns lasting relations that
 * open new ports, ship classes, gifts and fleet-wide perks.
 *
 * Everything is pure and deterministic. Randomness (the seasonal fairs) uses a private
 * Mulberry32 stream seeded from the island seed, so the main simulation stream is untouched.
 * Goods are never destroyed: cargo stays aboard until the warehouse has room for it.
 */
import { remember } from "./story.ts";
import { recordFlow } from "./flows.ts";
import { bonuses } from "./neighborhood.ts";
import { ALL_GOODS, TRADER_PRICES } from "./buildings.ts";
import { DAYS_PER_YEAR, DAYS_PER_SEASON, islandTime } from "./calendar.ts";
import { getStorageCapacity } from "./common.ts";
import { getHarborStage } from "./harbor.ts";
import { nextRandom } from "./rng.ts";
import type { GameState, GoodType } from "./types.ts";

export type PortId = "salzwiek" | "birkenholm" | "sonnenkap" | "erzfoerde" | "nebelmark";
export type ShipKind = "jolle" | "kogge" | "fleute";
export type ShipStatus = "docked" | "outbound" | "at_port" | "inbound";
export type PortPerk = "pilot" | "shipwright" | "favor" | "brokers" | "convoy";
/** What a route brings home: the sale proceeds as gold, or one import good bought with them. */
export type RouteReturn = "gold" | GoodType;

export interface ShipRoute {
  port: PortId;
  /** Surplus good carried out, or null while the route is not set up yet. */
  export: GoodType | null;
  /** Units of the export good that always stay in the island store. */
  reserve: number;
  back: RouteReturn;
  /** Sail the route again and again on its own. */
  auto: boolean;
}

export interface Ship {
  id: number;
  kind: ShipKind;
  /** 1..MAX_SHIP_LEVEL. */
  level: number;
  status: ShipStatus;
  /** Ticks left in the current phase, and the phase length for progress bars. */
  ticks: number;
  total: number;
  route: ShipRoute;
  /** Destination of the current voyage; null on a recalled voyage (it does not count). */
  voyagePort: PortId | null;
  cargo: Partial<Record<GoodType, number>>;
  /** Gold aboard, paid into the treasury on return. */
  purse: number;
  voyages: number;
  /** Lifetime gold earned by sales. */
  earned: number;
  /** Home with cargo the full warehouse cannot take yet. */
  blocked: boolean;
}

export interface PortLedger {
  relation: number;
  visits: number;
  /** Highest relation level whose one-time rewards were paid. */
  rewarded: number;
}

export type ShippingLogCode =
  | "built"
  | "upgraded"
  | "sailed"
  | "sold"
  | "returned"
  | "recalled"
  | "storage"
  | "level"
  | "gift";

export interface ShippingLogEntry {
  tick: number;
  code: ShippingLogCode;
  ship?: number;
  port?: PortId;
  good?: GoodType;
  amount?: number;
  gold?: number;
  level?: number;
}

export interface ShippingState {
  version: 1;
  /** Private PRNG stream for the seasonal fairs. */
  rng: number;
  nextShipId: number;
  ships: Ship[];
  ports: Record<PortId, PortLedger>;
  /** Market pressure per port and good: positive after sales (glut), negative after purchases. */
  pressure: Record<PortId, Partial<Record<GoodType, number>>>;
  /** The good each port celebrates (pays extra for) this season. */
  fairs: Record<PortId, GoodType>;
  /** Season index (year * 4 + season) the fairs were drawn for; -1 before the first draw. */
  fairSeason: number;
  /** Ship shown in the route editor. */
  focus: number | null;
  voyages: number;
  log: ShippingLogEntry[];
}

export interface PortDef {
  id: PortId;
  /** One-way sailing time in ticks for a ship of speed 1. */
  distance: number;
  /** Goods the port pays well for (multiplier on the base value). */
  wants: Partial<Record<GoodType, number>>;
  /** Goods the port sells (multiplier on the base value). */
  offers: Partial<Record<GoodType, number>>;
  /** Local value of goods per season (0 spring … 3 winter). Above 1 scarce, below 1 plentiful. */
  seasons: readonly [Partial<Record<GoodType, number>>, Partial<Record<GoodType, number>>, Partial<Record<GoodType, number>>, Partial<Record<GoodType, number>>];
  /** Goods a seasonal fair can ask for. */
  fairPool: readonly GoodType[];
  /** Relation level another port must reach before its captains share the sea chart. */
  opensWith: { port: PortId; level: number } | null;
  /** Gold gift paid once at level 2. */
  gift: number;
  /** Ship class whose plans the port shares at level 2. */
  unlocksKind?: ShipKind;
  /** Fleet-wide perk granted at level 3 (alliance). */
  perk: PortPerk;
}

export const PORT_IDS: readonly PortId[] = ["salzwiek", "birkenholm", "sonnenkap", "erzfoerde", "nebelmark"];

export const PORTS: Readonly<Record<PortId, PortDef>> = {
  salzwiek: {
    id: "salzwiek",
    distance: 420,
    wants: { wood: 1.6, grain: 1.5, bread: 1.4, tools: 1.2 },
    offers: { fish: 0.6, wool: 0.75 },
    seasons: [{ wood: 1.15 }, { grain: 0.9 }, { grain: 1.2 }, { bread: 1.3, wood: 1.25 }],
    fairPool: ["wood", "grain", "bread", "cloth"],
    opensWith: null,
    gift: 250,
    perk: "pilot",
  },
  birkenholm: {
    id: "birkenholm",
    distance: 540,
    wants: { fish: 1.5, cloth: 1.5, tools: 1.4, cider: 1.2 },
    offers: { wood: 0.5, apples: 0.7 },
    seasons: [{ cloth: 1.2 }, { fish: 1.2 }, { apples: 0.8 }, { fish: 1.3, wood: 1.15 }],
    fairPool: ["fish", "cloth", "tools", "bread"],
    opensWith: null,
    gift: 300,
    unlocksKind: "kogge",
    perk: "shipwright",
  },
  sonnenkap: {
    id: "sonnenkap",
    distance: 780,
    wants: { wool: 1.6, cloth: 1.5, fish: 1.4, ore: 1.2 },
    offers: { apples: 0.55, cider: 0.7, grain: 0.6 },
    seasons: [{ wool: 1.2 }, { fish: 1.25, cider: 1.1 }, { apples: 0.75, cider: 0.85, grain: 0.85 }, { wool: 1.3, cloth: 1.2 }],
    fairPool: ["wool", "cloth", "fish", "tools"],
    opensWith: { port: "salzwiek", level: 1 },
    gift: 400,
    perk: "favor",
  },
  erzfoerde: {
    id: "erzfoerde",
    distance: 900,
    wants: { bread: 1.6, cider: 1.6, cloth: 1.4, fish: 1.3 },
    offers: { ore: 0.55, tools: 0.75 },
    seasons: [{ bread: 1.1 }, { cider: 1.25 }, { cloth: 1.1 }, { bread: 1.35, cloth: 1.3, ore: 1.15 }],
    fairPool: ["bread", "cider", "cloth", "wool"],
    opensWith: { port: "birkenholm", level: 1 },
    gift: 500,
    perk: "brokers",
  },
  nebelmark: {
    id: "nebelmark",
    distance: 1260,
    wants: { tools: 1.7, cider: 1.8, bread: 1.5, wool: 1.3 },
    offers: { cloth: 0.65, flour: 0.7 },
    seasons: [{ tools: 1.15 }, { wool: 1.1 }, { bread: 1.15 }, { cider: 1.3, flour: 1.2 }],
    fairPool: ["tools", "cider", "bread", "fish"],
    opensWith: { port: "erzfoerde", level: 2 },
    gift: 800,
    unlocksKind: "fleute",
    perk: "convoy",
  },
};

export interface ShipKindDef {
  kind: ShipKind;
  cargo: number;
  speed: number;
  cost: ShipCost;
  /** Port whose level-2 relation shares the plans, or null when buildable from the start. */
  plansFrom: PortId | null;
}

export interface ShipCost {
  gold: number;
  wood: number;
  tools: number;
  cloth: number;
}

export const SHIP_KIND_IDS: readonly ShipKind[] = ["jolle", "kogge", "fleute"];

export const SHIP_KINDS: Readonly<Record<ShipKind, ShipKindDef>> = {
  jolle: { kind: "jolle", cargo: 12, speed: 1, cost: { gold: 300, wood: 30, tools: 6, cloth: 0 }, plansFrom: null },
  kogge: { kind: "kogge", cargo: 24, speed: 0.85, cost: { gold: 650, wood: 50, tools: 14, cloth: 8 }, plansFrom: "birkenholm" },
  fleute: { kind: "fleute", cargo: 36, speed: 1.2, cost: { gold: 1100, wood: 70, tools: 24, cloth: 18 }, plansFrom: "nebelmark" },
};

/** Relation points needed for levels 0..3 (Fremd, Bekannt, Vertraut, Verbündet). */
export const RELATION_LEVELS: readonly number[] = [0, 15, 50, 120];
export const MAX_RELATION = 160;
export const MAX_RELATION_LEVEL = 3;
/** Price bonus a port grants by relation level. */
export const RELATION_PRICE_BONUS: readonly number[] = [1, 1.05, 1.08, 1.12];
export const MAX_SHIP_LEVEL = 3;
export const BASE_FLEET = 2;
export const PORT_TICKS = 40;
export const PRESSURE_DECAY_TICKS = 120;
export const MAX_RESERVE = 999;
export const RESERVE_STEP = 5;
export const FAIR_BONUS = 1.3;
export const LOG_LIMIT = 12;
/** A port pays this share of the base value for goods it neither wants nor sells. */
const DEFAULT_WANT = 0.85;
/** A port buys back the goods it sells itself at this share of its own price (no arbitrage). */
const OFFERED_BUYBACK = 0.7;
const PERK_PILOT_SPEED = 0.85;
const PERK_SHIPWRIGHT = 0.75;
const PERK_FAVOR = 1.5;
const PERK_BROKERS = 1.08;
const PERK_CONVOY = 1.25;

const MAX_PRESSURE = 500;
const SHIP_STATUSES: readonly ShipStatus[] = ["docked", "outbound", "at_port", "inbound"];
const LOG_CODES: readonly ShippingLogCode[] = ["built", "upgraded", "sailed", "sold", "returned", "recalled", "storage", "level", "gift"];

// --- Small helpers -----------------------------------------------------------------------

/** The island's shipping state, if it has been created yet. */
export function shippingOf(state: GameState): ShippingState | undefined {
  return state.shipping;
}

const isGood = (v: unknown): v is GoodType => typeof v === "string" && (ALL_GOODS as readonly string[]).includes(v);
const isPort = (v: unknown): v is PortId => typeof v === "string" && (PORT_IDS as readonly string[]).includes(v);
const isKind = (v: unknown): v is ShipKind => typeof v === "string" && (SHIP_KIND_IDS as readonly string[]).includes(v);

function int(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(v)));
}

function num(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function record(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** Base value of a good: the middle of the free trader's buy and sell prices. */
export function baseValue(good: GoodType): number {
  const p = TRADER_PRICES[good];
  return (p.buy + p.sell) / 2;
}

function perPort<T>(make: (id: PortId) => T): Record<PortId, T> {
  return Object.fromEntries(PORT_IDS.map((id) => [id, make(id)])) as Record<PortId, T>;
}

function seasonIndex(tick: number): number {
  const t = islandTime(tick);
  return (t.year - 1) * (DAYS_PER_YEAR / DAYS_PER_SEASON) + t.season;
}

// --- Creation and normalization ----------------------------------------------------------

export function defaultRoute(): ShipRoute {
  return { port: "salzwiek", export: null, reserve: 10, back: "gold", auto: false };
}

export function createShipping(state: Pick<GameState, "seed" | "tick">): ShippingState {
  const s: ShippingState = {
    version: 1,
    rng: (Math.imul(state.seed | 0, 0x9e3779b1) ^ 0x5bd1e995) | 0,
    nextShipId: 1,
    ships: [],
    ports: perPort(() => ({ relation: 0, visits: 0, rewarded: 0 })),
    pressure: perPort(() => ({})),
    fairs: perPort((id) => PORTS[id].fairPool[0]!),
    fairSeason: -1,
    focus: null,
    voyages: 0,
    log: [],
  };
  rollFairs(s, state.tick);
  return s;
}

function normalizeGoodMap(v: unknown, min: number, max: number): Partial<Record<GoodType, number>> {
  const out: Partial<Record<GoodType, number>> = {};
  const obj = record(v);
  for (const good of ALL_GOODS) {
    const n = num(obj[good], min, max, 0);
    if (n !== 0) out[good] = n;
  }
  return out;
}

function normalizeRoute(v: unknown): ShipRoute {
  const obj = record(v);
  const route = defaultRoute();
  if (isPort(obj.port)) route.port = obj.port;
  route.export = isGood(obj.export) ? obj.export : null;
  route.reserve = int(obj.reserve, 0, MAX_RESERVE, route.reserve);
  route.back = isGood(obj.back) ? obj.back : "gold";
  route.auto = obj.auto === true;
  return sanitizeRoute(route);
}

/** Return goods must be sold by the destination and differ from the export good. */
function sanitizeRoute(route: ShipRoute): ShipRoute {
  if (route.back !== "gold" && (PORTS[route.port].offers[route.back] === undefined || route.back === route.export)) {
    route.back = "gold";
  }
  return route;
}

function normalizeShip(v: unknown): Ship | null {
  const obj = record(v);
  if (!isKind(obj.kind)) return null;
  const id = int(obj.id, 1, 1_000_000, 0);
  if (id === 0) return null;
  const status = SHIP_STATUSES.includes(obj.status as ShipStatus) ? (obj.status as ShipStatus) : "docked";
  const total = status === "docked" ? 0 : int(obj.total, 1, 100_000, 1);
  const ticks = status === "docked" ? 0 : int(obj.ticks, 1, total, total);
  const voyagePort = isPort(obj.voyagePort) ? obj.voyagePort : null;
  return {
    id,
    kind: obj.kind,
    level: int(obj.level, 1, MAX_SHIP_LEVEL, 1),
    status,
    ticks,
    total,
    route: normalizeRoute(obj.route),
    // A ship at the port or outbound always needs a port to sail home from.
    voyagePort: status === "outbound" || status === "at_port" ? (voyagePort ?? normalizeRoute(obj.route).port) : voyagePort,
    cargo: Object.fromEntries(
      Object.entries(normalizeGoodMap(obj.cargo, 0, 100_000)).map(([g, n]) => [g, Math.floor(n)]).filter(([, n]) => (n as number) > 0),
    ),
    purse: int(obj.purse, 0, 10_000_000, 0),
    voyages: int(obj.voyages, 0, 10_000_000, 0),
    earned: int(obj.earned, 0, 1_000_000_000, 0),
    blocked: obj.blocked === true,
  };
}

function normalizeLog(v: unknown): ShippingLogEntry | null {
  const obj = record(v);
  if (!LOG_CODES.includes(obj.code as ShippingLogCode)) return null;
  const entry: ShippingLogEntry = { tick: int(obj.tick, 0, Number.MAX_SAFE_INTEGER, 0), code: obj.code as ShippingLogCode };
  if (typeof obj.ship === "number") entry.ship = int(obj.ship, 0, 1_000_000, 0);
  if (isPort(obj.port)) entry.port = obj.port;
  if (isGood(obj.good)) entry.good = obj.good;
  if (typeof obj.amount === "number") entry.amount = int(obj.amount, 0, 10_000_000, 0);
  if (typeof obj.gold === "number") entry.gold = int(obj.gold, 0, 10_000_000, 0);
  if (typeof obj.level === "number") entry.level = int(obj.level, 0, MAX_RELATION_LEVEL, 0);
  return entry;
}

/** Accepts anything (such as a parsed save) and returns a clean shipping state, or undefined. */
export function normalizeShipping(value: unknown): ShippingState | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const obj = value as Record<string, unknown>;
  const ships: Ship[] = [];
  const seen = new Set<number>();
  for (const raw of Array.isArray(obj.ships) ? obj.ships : []) {
    const ship = normalizeShip(raw);
    if (ship && !seen.has(ship.id)) {
      seen.add(ship.id);
      ships.push(ship);
    }
  }
  const portsIn = record(obj.ports);
  const pressureIn = record(obj.pressure);
  const fairsIn = record(obj.fairs);
  const maxId = ships.reduce((m, s) => Math.max(m, s.id), 0);
  const focus = typeof obj.focus === "number" && seen.has(obj.focus) ? obj.focus : null;
  return {
    version: 1,
    rng: typeof obj.rng === "number" && Number.isFinite(obj.rng) ? obj.rng | 0 : 0x2545f491,
    nextShipId: Math.max(maxId + 1, int(obj.nextShipId, 1, 1_000_000, 1)),
    ships,
    ports: perPort((id) => {
      const p = record(portsIn[id]);
      const relation = int(p.relation, 0, MAX_RELATION, 0);
      return {
        relation,
        visits: int(p.visits, 0, 10_000_000, 0),
        rewarded: Math.min(relationLevel(relation), int(p.rewarded, 0, MAX_RELATION_LEVEL, 0)),
      };
    }),
    pressure: perPort((id) => normalizeGoodMap(pressureIn[id], -MAX_PRESSURE, MAX_PRESSURE)),
    fairs: perPort((id) => {
      const g = fairsIn[id];
      return isGood(g) && PORTS[id].fairPool.includes(g) ? g : PORTS[id].fairPool[0]!;
    }),
    fairSeason: int(obj.fairSeason, -1, 1_000_000, -1),
    focus,
    voyages: int(obj.voyages, 0, 10_000_000, 0),
    log: (Array.isArray(obj.log) ? obj.log : [])
      .map(normalizeLog)
      .filter((e): e is ShippingLogEntry => e !== null)
      .slice(0, LOG_LIMIT),
  };
}

// --- Relations, unlocks and perks --------------------------------------------------------

export function relationLevel(points: number): number {
  let level = 0;
  for (let i = 1; i < RELATION_LEVELS.length; i++) if (points >= RELATION_LEVELS[i]!) level = i;
  return level;
}

export function portLevel(s: ShippingState, port: PortId): number {
  return relationLevel(s.ports[port].relation);
}

/** Shipping starts after the first Hafenbuch step (woodcutter and fishery at work). */
export function shippingUnlocked(state: GameState): boolean {
  return getHarborStage(state) >= 1;
}

export function portOpen(s: ShippingState, port: PortId): boolean {
  const need = PORTS[port].opensWith;
  return need === null || portLevel(s, need.port) >= need.level;
}

export function kindUnlocked(s: ShippingState, kind: ShipKind): boolean {
  const from = SHIP_KINDS[kind].plansFrom;
  return from === null || portLevel(s, from) >= 2;
}

export function hasPerk(s: ShippingState, perk: PortPerk): boolean {
  return PORT_IDS.some((id) => PORTS[id].perk === perk && portLevel(s, id) >= MAX_RELATION_LEVEL);
}

/** Two berths, plus one for every port that trusts the island (level 2 or higher). */
export function fleetCapacity(s: ShippingState): number {
  return BASE_FLEET + PORT_IDS.filter((id) => portLevel(s, id) >= 2).length;
}

export function shipCapacity(s: ShippingState, ship: Pick<Ship, "kind" | "level">): number {
  const base = SHIP_KINDS[ship.kind].cargo * (1 + 0.35 * (ship.level - 1));
  return Math.round(base * (hasPerk(s, "convoy") ? PERK_CONVOY : 1));
}

export function shipSpeed(ship: Pick<Ship, "kind" | "level">): number {
  return SHIP_KINDS[ship.kind].speed * (1 + 0.1 * (ship.level - 1));
}

/** One-way sailing time in ticks. */
export function legTicks(s: ShippingState, ship: Pick<Ship, "kind" | "level">, port: PortId, state?: GameState): number {
  const speed = 1 + .08*(state?.story?.works?.quay??0) + (state?.neighborhood ? bonuses(state).shipSpeed : 0) + (state?.story?.honors.trade !== undefined ? 0.15 : 0);
  const pilot = hasPerk(s, "pilot") ? PERK_PILOT_SPEED : 1;
  return Math.max(1, Math.round((PORTS[port].distance / shipSpeed(ship)) * pilot / speed));
}

export function roundTripTicks(s: ShippingState, ship: Pick<Ship, "kind" | "level">, port: PortId, state?: GameState): number {
  return 2 * legTicks(s, ship, port, state) + PORT_TICKS;
}

function discounted(cost: ShipCost, shipwright: boolean): ShipCost {
  if (!shipwright) return { ...cost };
  return {
    gold: Math.round(cost.gold * PERK_SHIPWRIGHT),
    wood: Math.round(cost.wood * PERK_SHIPWRIGHT),
    tools: cost.tools,
    cloth: cost.cloth,
  };
}

export function buildCost(s: ShippingState, kind: ShipKind): ShipCost {
  return discounted(SHIP_KINDS[kind].cost, hasPerk(s, "shipwright"));
}

/** Cost to raise a ship from its level to the next, or null at the top level. */
export function upgradeCost(s: ShippingState, ship: Pick<Ship, "kind" | "level">): ShipCost | null {
  if (ship.level >= MAX_SHIP_LEVEL) return null;
  const base = SHIP_KINDS[ship.kind].cost;
  return discounted(
    {
      gold: Math.round(base.gold * 0.4 * ship.level),
      wood: 15 * ship.level,
      tools: 5 * ship.level,
      cloth: 4 * ship.level,
    },
    hasPerk(s, "shipwright"),
  );
}

export function canAfford(state: GameState, cost: ShipCost): boolean {
  return (
    state.gold >= cost.gold &&
    state.goods.wood >= cost.wood &&
    state.goods.tools >= cost.tools &&
    state.goods.cloth >= cost.cloth
  );
}

function pay(state: GameState, cost: ShipCost): void {
  state.gold -= cost.gold;
  for (const good of ["wood", "tools", "cloth"] as const) recordFlow(state, good, "used", cost[good]);
  state.goods.wood -= cost.wood;
  state.goods.tools -= cost.tools;
  state.goods.cloth -= cost.cloth;
}

export type BuildBlock = "locked" | "plans" | "fleet" | "cost" | null;

export function buildBlock(state: GameState, s: ShippingState, kind: ShipKind): BuildBlock {
  if (!shippingUnlocked(state)) return "locked";
  if (!kindUnlocked(s, kind)) return "plans";
  if (s.ships.length >= fleetCapacity(s)) return "fleet";
  if (!canAfford(state, buildCost(s, kind))) return "cost";
  return null;
}

// --- Prices ------------------------------------------------------------------------------

function pressureFactor(p: number): number {
  return p >= 0 ? Math.max(0.5, 1 / (1 + p / 60)) : Math.min(1.5, 1 + -p / 120);
}

function seasonFactor(port: PortId, good: GoodType, tick: number): number {
  const season = islandTime(tick).season;
  return PORTS[port].seasons[season]?.[good] ?? 1;
}

export function pressureOf(s: ShippingState, port: PortId, good: GoodType): number {
  return s.pressure[port][good] ?? 0;
}

/** Demand multiplier the port applies when buying `good` (before season, fair and pressure). */
export function demandOf(port: PortId, good: GoodType): number {
  const def = PORTS[port];
  const offered = def.offers[good];
  return def.wants[good] ?? (offered !== undefined ? offered * OFFERED_BUYBACK : DEFAULT_WANT);
}

/** Gold the port pays for one unit right now (or at a given pressure). */
export function sellPrice(state: GameState, s: ShippingState, port: PortId, good: GoodType, pressure = pressureOf(s, port, good)): number {
  const fair = s.fairs[port] === good ? FAIR_BONUS : 1;
  const bonus = RELATION_PRICE_BONUS[portLevel(s, port)] ?? 1;
  const brokers = hasPerk(s, "brokers") ? PERK_BROKERS : 1;
  // A local specialty earns its premium only abroad, in a port that wants it.
  const specialty = state.mode && PORTS[port].wants[good] !== undefined ? 1.25 : 1;
  const price = specialty * baseValue(good) * demandOf(port, good) * seasonFactor(port, good, state.tick) * fair * pressureFactor(pressure) * bonus * brokers;
  if (!state.neighborhood && specialty === 1) return price;
  // A port never pays more for its own goods than it charges for them.
  return Math.min(price * (1 + bonuses(state).tradeIncome), buyPrice(state, s, port, good, pressure) ?? Infinity);
}

/** Gold one unit of an import good costs at the port, or null when the port does not sell it. */
export function buyPrice(state: GameState, s: ShippingState, port: PortId, good: GoodType, pressure = pressureOf(s, port, good)): number | null {
  const offer = PORTS[port].offers[good];
  if (offer === undefined) return null;
  const bonus = RELATION_PRICE_BONUS[portLevel(s, port)] ?? 1;
  return (baseValue(good) * offer * seasonFactor(port, good, state.tick) * pressureFactor(pressure)) / bonus;
}

/** Whether the port currently pays clearly above the base value for a good. */
export function isWanted(state: GameState, s: ShippingState, port: PortId, good: GoodType): boolean {
  return sellPrice(state, s, port, good) >= baseValue(good) * 1.25;
}

// --- Trade quotes ------------------------------------------------------------------------

export interface TradeQuote {
  sold: number;
  revenue: number;
  imported: number;
  importCost: number;
  /** Gold carried home after any imports. */
  purse: number;
  relationGain: number;
}

function homeRoom(state: GameState, s: ShippingState, good: GoodType, exceptShip: number): number {
  let room = Math.floor(getStorageCapacity(state) - state.goods[good]);
  for (const other of s.ships) if (other.id !== exceptShip) room -= other.cargo[good] ?? 0;
  return Math.max(0, room);
}

/** Relation earned for one sale: steady base, value of the deal, wanted goods and fairs. */
export function relationGain(s: ShippingState, port: PortId, good: GoodType, revenue: number): number {
  let gain = 3 + Math.floor(revenue / 60);
  if (demandOf(port, good) >= 1.3) gain += 2;
  if (s.fairs[port] === good) gain += 2;
  return Math.round(gain * (hasPerk(s, "favor") ? PERK_FAVOR : 1));
}

/** What a ship would earn selling `qty` of `good` at `port` and buying its return cargo. Pure. */
export function quoteTrade(
  state: GameState,
  s: ShippingState,
  ship: Ship,
  port: PortId,
  good: GoodType,
  qty: number,
  back: RouteReturn,
): TradeQuote {
  let p = pressureOf(s, port, good);
  let revenue = 0;
  for (let i = 0; i < qty; i++) {
    revenue += sellPrice(state, s, port, good, p);
    p += 1;
  }
  revenue = Math.floor(revenue);
  let imported = 0;
  let importCost = 0;
  if (back !== "gold" && back !== good && PORTS[port].offers[back] !== undefined) {
    const limit = Math.min(shipCapacity(s, ship), homeRoom(state, s, back, ship.id));
    let q = pressureOf(s, port, back);
    while (imported < limit) {
      const price = buyPrice(state, s, port, back, q) ?? Infinity;
      if (importCost + price > revenue) break;
      importCost += price;
      imported += 1;
      q -= 1;
    }
  }
  const purse = Math.floor(revenue - importCost);
  return {
    sold: qty,
    revenue,
    imported,
    importCost: revenue - purse,
    purse,
    relationGain: qty > 0 ? relationGain(s, port, good, revenue) : 0,
  };
}

export interface RouteForecast {
  /** Units the ship would load right now. */
  load: number;
  /** Units it waits for before sailing (half a hold). */
  minLoad: number;
  quote: TradeQuote;
  roundTrip: number;
}

export function minLoad(s: ShippingState, ship: Ship): number {
  return Math.max(1, Math.ceil(shipCapacity(s, ship) / 2));
}

/** Loadable surplus above the reserve, capped by the hold. */
export function loadable(state: GameState, s: ShippingState, ship: Ship): number {
  const good = ship.route.export;
  if (good === null) return 0;
  return Math.max(0, Math.min(shipCapacity(s, ship), Math.floor(state.goods[good]) - ship.route.reserve));
}

/** Estimate for the route editor: a full hold, or what is there now if more. */
export function routeForecast(state: GameState, s: ShippingState, ship: Ship): RouteForecast | null {
  const good = ship.route.export;
  if (good === null) return null;
  const load = loadable(state, s, ship);
  const qty = Math.max(load, shipCapacity(s, ship));
  return {
    load,
    minLoad: minLoad(s, ship),
    quote: quoteTrade(state, s, ship, ship.route.port, good, qty, ship.route.back),
    roundTrip: roundTripTicks(s, ship, ship.route.port, state),
  };
}

/** Ticks until a ship at sea is back at the quay, or 0 at home. */
export function ticksUntilHome(state: GameState, s: ShippingState, ship: Ship): number {
  if (ship.status === "docked") return 0;
  if (ship.status === "inbound") return ship.ticks;
  const back = legTicks(s, ship, ship.voyagePort ?? ship.route.port, state);
  return ship.ticks + back + (ship.status === "outbound" ? PORT_TICKS : 0);
}

export interface TripIdea {
  port: PortId;
  good: GoodType;
  reserve: number;
  /** Units on board if the ship left now. */
  load: number;
  /** Enough above the reserve to cast off at once. */
  ready: boolean;
}

/** Short trips with goods a young town has to spare. The reserve covers building and meals. */
const TRIP_IDEAS: readonly Pick<TripIdea, "port" | "good" | "reserve">[] = [
  { port: "salzwiek", good: "wood", reserve: 15 },
  { port: "birkenholm", good: "fish", reserve: 20 },
  { port: "birkenholm", good: "cloth", reserve: 15 },
  { port: "birkenholm", good: "tools", reserve: 15 },
];

/** A sensible first trip: the first surplus that can leave now, or wood once there is enough. */
export function suggestTrip(state: GameState, s: ShippingState, ship: Ship): TripIdea {
  const ideas = TRIP_IDEAS.map((idea) => {
    const load = Math.max(0, Math.min(shipCapacity(s, ship), Math.floor(state.goods[idea.good]) - idea.reserve));
    return { ...idea, load, ready: load >= minLoad(s, ship) };
  });
  return ideas.find((idea) => idea.ready) ?? ideas[0]!;
}

// --- Simulation --------------------------------------------------------------------------

function log(s: ShippingState, entry: ShippingLogEntry): void {
  s.log.unshift(entry);
  if (s.log.length > LOG_LIMIT) s.log.length = LOG_LIMIT;
}

function rollFairs(s: ShippingState, tick: number): void {
  const index = seasonIndex(tick);
  if (index === s.fairSeason) return;
  s.fairSeason = index;
  for (const id of PORT_IDS) {
    const pool = PORTS[id].fairPool;
    const r = nextRandom(s.rng);
    s.rng = r.nextState;
    s.fairs[id] = pool[Math.floor(r.value * pool.length)] ?? pool[0]!;
  }
}

function decayPressure(s: ShippingState): void {
  for (const id of PORT_IDS) {
    const map = s.pressure[id];
    for (const good of ALL_GOODS) {
      const p = map[good];
      if (p === undefined) continue;
      const next = Math.trunc(p * 0.92);
      if (next === 0) delete map[good];
      else map[good] = next;
    }
  }
}

function addRelation(state: GameState, s: ShippingState, port: PortId, gain: number): void {
  const ledger = s.ports[port];
  const before = relationLevel(ledger.relation);
  ledger.relation = Math.min(MAX_RELATION, ledger.relation + gain);
  const after = relationLevel(ledger.relation);
  for (let level = before + 1; level <= after; level++) {
    log(s, { tick: state.tick, code: "level", port, level });
  }
  while (ledger.rewarded < after) {
    ledger.rewarded += 1;
    if (ledger.rewarded === 2) {
      state.gold += PORTS[port].gift;
      log(s, { tick: state.tick, code: "gift", port, gold: PORTS[port].gift });
    }
  }
}

/** Puts cargo and gold into the island store, as far as the warehouse has room. */
function unload(state: GameState, s: ShippingState, ship: Ship): void {
  const cap = getStorageCapacity(state);
  for (const good of ALL_GOODS) {
    const amount = ship.cargo[good];
    if (!amount) continue;
    const put = Math.max(0, Math.min(amount, Math.floor(cap - state.goods[good])));
    state.goods[good] += put;
    if (amount - put > 0) ship.cargo[good] = amount - put;
    else delete ship.cargo[good];
  }
  if (ship.purse > 0) {
    state.gold += ship.purse;
    ship.purse = 0;
  }
  const full = Object.keys(ship.cargo).length > 0;
  if (full && !ship.blocked) log(s, { tick: state.tick, code: "storage", ship: ship.id });
  ship.blocked = full;
}

// Match the save sanitizer, even when a fleet trades one good for many years.
function adjustPressure(s: ShippingState, port: PortId, good: GoodType, delta: number) {
  const value = pressureOf(s, port, good) + delta;
  if (!value) delete s.pressure[port][good];
  else s.pressure[port][good] = Math.max(-MAX_PRESSURE, Math.min(MAX_PRESSURE, value));
}

function trade(state: GameState, s: ShippingState, ship: Ship, port: PortId): void {
  const good = ALL_GOODS.find((g) => (ship.cargo[g] ?? 0) > 0);
  s.ports[port].visits += 1;
  if (!good) return;
  const qty = ship.cargo[good] ?? 0;
  const back = ship.route.port === port ? ship.route.back : "gold";
  const quote = quoteTrade(state, s, ship, port, good, qty, back);
  delete ship.cargo[good];
  adjustPressure(s, port, good, qty);
  if (quote.imported > 0 && back !== "gold") {
    ship.cargo[back] = (ship.cargo[back] ?? 0) + quote.imported;
    adjustPressure(s, port, back, -quote.imported);
  }
  ship.purse += quote.purse;
  ship.earned += quote.revenue;
  log(s, { tick: state.tick, code: "sold", ship: ship.id, port, good, amount: qty, gold: quote.revenue });
  addRelation(state, s, port, quote.relationGain);
}

function depart(state: GameState, s: ShippingState, ship: Ship): void {
  const route = ship.route;
  const good = route.export;
  if (!route.auto || good === null || !portOpen(s, route.port)) return;
  const load = loadable(state, s, ship);
  if (load < minLoad(s, ship)) return;
  state.goods[good] -= load;
  ship.cargo[good] = load;
  if (!s.voyages) remember(state, "sailing");
  ship.status = "outbound";
  ship.voyagePort = route.port;
  ship.total = ship.ticks = legTicks(s, ship, route.port, state);
  log(s, { tick: state.tick, code: "sailed", ship: ship.id, port: route.port, good, amount: load });
}

function stepShip(state: GameState, s: ShippingState, ship: Ship): void {
  if (ship.status === "docked") {
    if (ship.purse > 0 || Object.keys(ship.cargo).length > 0) {
      if (!ship.blocked || state.tick % 10 === 0) unload(state, s, ship);
      if (ship.blocked) return;
    }
    depart(state, s, ship);
    return;
  }
  ship.ticks -= 1;
  if (ship.ticks > 0) return;
  const port = ship.voyagePort ?? ship.route.port;
  if (ship.status === "outbound") {
    trade(state, s, ship, port);
    ship.status = "at_port";
    ship.total = ship.ticks = PORT_TICKS;
  } else if (ship.status === "at_port") {
    ship.status = "inbound";
    ship.total = ship.ticks = legTicks(s, ship, port, state);
  } else {
    ship.status = "docked";
    ship.total = ship.ticks = 0;
    if (ship.voyagePort !== null) {
      ship.voyages += 1;
      s.voyages += 1;
      log(s, { tick: state.tick, code: "returned", ship: ship.id, port: ship.voyagePort, gold: ship.purse });
    }
    ship.voyagePort = null;
    ship.blocked = false;
    unload(state, s, ship);
  }
}

/** Advances the fleet by one tick. Creates the shipping state on first call. */
export function updateShipping(state: GameState): void {
  const s = ensureShipping(state);
  rollFairs(s, state.tick);
  if (state.tick % PRESSURE_DECAY_TICKS === 0) decayPressure(s);
  for (const ship of s.ships) stepShip(state, s, ship);
}

/** Campaign metrics: ships owned, voyages completed, allied ports, ports visited. */
export function shippingSummary(state: GameState): { ships: number; voyages: number; allies: number; ports: number } {
  const s = shippingOf(state);
  return s ? summarizeShipping(s) : { ships: 0, voyages: 0, allies: 0, ports: 0 };
}

export function summarizeShipping(s: ShippingState): { ships: number; voyages: number; allies: number; ports: number } {
  return {
    ships: s.ships.length,
    voyages: s.voyages,
    allies: PORT_IDS.filter((id) => portLevel(s, id) >= MAX_RELATION_LEVEL).length,
    ports: PORT_IDS.filter((id) => s.ports[id].visits > 0).length,
  };
}

// --- Player actions ----------------------------------------------------------------------

export function ensureShipping(state: GameState): ShippingState {
  return state.shipping ??= createShipping(state);
}

function buildShip(state: GameState, s: ShippingState, kind: ShipKind): boolean {
  if (buildBlock(state, s, kind) !== null) return false;
  pay(state, buildCost(s, kind));
  const ship: Ship = {
    id: s.nextShipId++,
    kind,
    level: 1,
    status: "docked",
    ticks: 0,
    total: 0,
    route: defaultRoute(),
    voyagePort: null,
    cargo: {},
    purse: 0,
    voyages: 0,
    earned: 0,
    blocked: false,
  };
  s.ships.push(ship);
  s.focus = ship.id;
  log(s, { tick: state.tick, code: "built", ship: ship.id });
  return true;
}

function upgradeShip(state: GameState, s: ShippingState, ship: Ship): boolean {
  const cost = upgradeCost(s, ship);
  if (!cost || !canAfford(state, cost)) return false;
  pay(state, cost);
  ship.level += 1;
  log(s, { tick: state.tick, code: "upgraded", ship: ship.id, level: ship.level });
  return true;
}

function recall(state: GameState, s: ShippingState, ship: Ship): boolean {
  if (ship.status !== "outbound") return false;
  ship.status = "inbound";
  ship.ticks = Math.max(1, ship.total - ship.ticks);
  ship.voyagePort = null;
  ship.route.auto = false;
  log(s, { tick: state.tick, code: "recalled", ship: ship.id });
  return true;
}

function setRoute(ship: Ship, patch: Partial<ShipRoute>): boolean {
  const before = JSON.stringify(ship.route);
  ship.route = sanitizeRoute({ ...ship.route, ...patch });
  return JSON.stringify(ship.route) !== before;
}

/**
 * Applies one UI action. Ids: `build:<kind>`, `focus:<ship>`, `upgrade:<ship>`,
 * `recall:<ship>`, `port:<ship>:<port>`, `export:<ship>:<good|none>`,
 * `reserve:<ship>:<n>`, `back:<ship>:<gold|good>`, `auto:<ship>:<on|off>`,
 * `trip:<ship>` (sets and starts the suggested first trip).
 * Returns true when the state changed; invalid or impossible actions change nothing.
 */
export function shippingAction(state: GameState, id: string): boolean {
  if (typeof id !== "string" || id.length > 64 || !shippingUnlocked(state)) return false;
  const [verb, a, b, ...rest] = id.split(":");
  if (rest.length > 0 || !verb || a === undefined) return false;
  if (verb === "build") {
    if (b !== undefined || !isKind(a)) return false;
    const fleet = state.shipping ?? createShipping(state);
    if (!buildShip(state, fleet, a)) return false;
    state.shipping = fleet;
    return true;
  }
  const s = state.shipping;
  if (!s) return false;
  if (!/^\d{1,7}$/.test(a)) return false;
  const ship = s.ships.find((x) => x.id === Number(a));
  if (!ship) return false;
  switch (verb) {
    case "focus":
      if (b !== undefined || s.focus === ship.id) return false;
      s.focus = ship.id;
      return true;
    case "upgrade":
      return b === undefined && upgradeShip(state, s, ship);
    case "recall":
      return b === undefined && recall(state, s, ship);
    case "trip": {
      if (b !== undefined || ship.status !== "docked") return false;
      const { port, good, reserve } = suggestTrip(state, s, ship);
      return setRoute(ship, { port, export: good, reserve, back: "gold", auto: true });
    }
    case "port":
      return isPort(b) && portOpen(s, b) && setRoute(ship, { port: b });
    case "export":
      if (b === "none") return setRoute(ship, { export: null, auto: false });
      return isGood(b) && setRoute(ship, { export: b });
    case "reserve":
      return b !== undefined && /^\d{1,3}$/.test(b) && setRoute(ship, { reserve: Math.min(MAX_RESERVE, Number(b)) });
    case "back":
      if (b === "gold") return setRoute(ship, { back: "gold" });
      return isGood(b) && PORTS[ship.route.port].offers[b] !== undefined && b !== ship.route.export && setRoute(ship, { back: b });
    case "auto":
      if (b === "off") return setRoute(ship, { auto: false });
      return b === "on" && ship.route.export !== null && portOpen(s, ship.route.port) && setRoute(ship, { auto: true });
    default:
      return false;
  }
}
