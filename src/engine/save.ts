import { isMode } from "./economyMode.ts";
import { readStory } from "./story.ts";
import { normalizeNeighborhood } from "./neighborhood.ts";
import { normalizeShipping } from "./shipping.ts";
import { loadExpedition } from "./campaign.ts";
import { ALL_GOODS, BUILDING_DEFS } from "./buildings.ts";
import { normalizeDiscoveries } from "./discoveries.ts";
import { normalizeTradeRules } from "./trade.ts";
import { MAX_NOTICES } from "./common.ts";
import { TICKS_PER_DAY } from "./calendar.ts";
import type {
  AdvisorNotice,
  Building,
  BuildingType,
  Cart,
  GameState,
  GoodType,
  GridPos,
  HarborOrder,
  MobilityState,
  Tile,
} from "./types.ts";

export const SAVE_STORAGE_KEY = "hafenkrone.save.v3";

const MIN_MAP_SIZE = 8;
const MAX_MAP_SIZE = 256;
const MAX_CART_PATH = 4096;

const TERRAINS = new Set(["deep_water", "shallow_water", "sand", "grass", "forest"]);
const TRADER_PHASES = new Set(["approaching", "docked", "departing", "away"]);
const CART_ROLES = new Set(["collect", "supply", "deliver_house", "build"]);
const SEVERITIES = new Set(["info", "success", "warning", "danger"]);
const TAX_LEVELS = new Set(["low", "normal", "high"]);

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isInt(value: unknown): value is number {
  return Number.isInteger(value);
}

function num(value: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return isNum(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function isGood(value: unknown): value is GoodType {
  return typeof value === "string" && (ALL_GOODS as readonly string[]).includes(value);
}

function isBuildingType(value: unknown): value is BuildingType {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BUILDING_DEFS, value);
}

function maxOf(values: Iterable<number>): number {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  return max;
}

export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

/**
 * Parses a save (browser storage or an imported file) and repairs it into a state
 * the simulation can run. Valid saves, including older v3 saves without the harbor
 * charter fields or the later goods (grain, flour, bread, ore, apples, cider, which
 * start at 0), load unchanged; malformed or hostile input returns null or is
 * repaired field by field, so it can never crash or corrupt the simulation.
 */
export function deserializeGameState(raw: string): GameState | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return sanitizeGameState(parsed);
  } catch {
    return null;
  }
}

/**
 * Validates and repairs freshly parsed JSON in place. The caller must own the value
 * and discard it afterwards, since the returned state reuses its objects.
 * Hostile values may throw; both loaders treat that as an invalid save.
 */
export function sanitizeGameState(parsed: unknown): GameState | null {
  if (!isObj(parsed) || parsed.version !== 3) return null;
  const { mapWidth, mapHeight } = parsed;
  if (!isInt(mapWidth) || !isInt(mapHeight)) return null;
  if (mapWidth < MIN_MAP_SIZE || mapHeight < MIN_MAP_SIZE) return null;
  if (mapWidth > MAX_MAP_SIZE || mapHeight > MAX_MAP_SIZE) return null;
  if (!Array.isArray(parsed.tiles) || parsed.tiles.length !== mapWidth * mapHeight) return null;
  if (!Array.isArray(parsed.buildings) || !Array.isArray(parsed.carts)) return null;
  if (!isObj(parsed.goods) || !isNum(parsed.gold)) return null;

  // Tiles: exact grid, valid terrain. Occupancy is rebuilt from buildings below.
  const tiles = parsed.tiles as unknown[];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (!isObj(t) || !TERRAINS.has(t.terrain as string)) return null;
    t.x = i % mapWidth;
    t.y = Math.floor(i / mapWidth);
    t.elevation = num(t.elevation, 0, 0, 2);
    t.variant = isInt(t.variant) ? Math.max(0, Math.min(3, t.variant)) : 0;
    t.buildingId = null;
  }
  const tileAt = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < mapWidth && y < mapHeight
      ? (tiles[y * mapWidth + x] as Tile)
      : undefined;

  // Buildings: known type, unique id, footprint fully on the map and not overlapping.
  const seenIds = new Set<number>();
  const buildings: Building[] = [];
  for (const b of parsed.buildings as unknown[]) {
    if (!isObj(b) || !isBuildingType(b.type) || !isInt(b.id) || b.id <= 0 || seenIds.has(b.id)) {
      continue;
    }
    if (!isInt(b.x) || !isInt(b.y)) continue;
    const fp = BUILDING_DEFS[b.type].footprint;
    let fits = true;
    for (let dy = 0; dy < fp && fits; dy++) {
      for (let dx = 0; dx < fp && fits; dx++) {
        const tile = tileAt(b.x + dx, b.y + dy);
        if (!tile || tile.buildingId !== null) fits = false;
      }
    }
    if (!fits) continue;
    if (b.type === "kontor" && buildings.some((item) => item.type === "kontor")) continue;

    b.buildProgress = num(b.buildProgress, 100, 0, 100);
    b.inputBuffer = num(b.inputBuffer, 0, 0, 64);
    b.outputBuffer = num(b.outputBuffer, 0, 0, 64);
    b.productionProgress = num(b.productionProgress, 0, 0, 1000);
    b.efficiency = num(b.efficiency, 1, 0, 2.5);
    // Any building but a road may keep a manual facing; older saves only had it on houses.
    if (b.type === "road" || !isInt(b.facing) || b.facing < 0 || b.facing > 3) delete b.facing;
    if (b.type !== "road" || (b.roadKind !== "stone" && b.roadKind !== "dirt")) delete b.roadKind;
    b.tier = b.tier === 2 || b.tier === 3 ? b.tier : 1;
    b.residents = num(b.residents, 0, 0, 24);
    b.satisfaction = num(b.satisfaction, 50, 0, 100);
    b.upgradeProgress = num(b.upgradeProgress, 0, 0, 1000);
    b.onFire = b.onFire === true;
    b.fireTicks = num(b.fireTicks, 0, 0, 10000);
    b.sick = b.sick === true;
    b.sickTicks = num(b.sickTicks, 0, 0, 10000);
    b.paused = b.paused === true;

    seenIds.add(b.id);
    for (let dy = 0; dy < fp; dy++) {
      for (let dx = 0; dx < fp; dx++) {
        tileAt(b.x + dx, b.y + dy)!.buildingId = b.id;
      }
    }
    buildings.push(b as unknown as Building);
  }
  if (!buildings.some((b) => b.type === "kontor")) return null;
  parsed.buildings = buildings;
  if (parsed.discoveries !== undefined) parsed.discoveries = normalizeDiscoveries(parsed.discoveries);
  const maxBuildingId = maxOf(seenIds);
  parsed.nextBuildingId =
    isInt(parsed.nextBuildingId) && parsed.nextBuildingId > maxBuildingId
      ? parsed.nextBuildingId
      : maxBuildingId + 1;

  // Carts: drop anything that does not describe a walkable trip between known buildings.
  const carts: Cart[] = [];
  const cartIds = new Set<number>();
  for (const c of parsed.carts as unknown[]) {
    if (!isObj(c) || !isInt(c.id) || c.id <= 0 || cartIds.has(c.id)) continue;
    if (!CART_ROLES.has(c.role as string) || !isGood(c.good)) continue;
    if (c.state !== "to_target" && c.state !== "to_home") continue;
    if (!isInt(c.homeBuildingId) || !seenIds.has(c.homeBuildingId)) continue;
    if (!isInt(c.targetBuildingId)) continue;
    if (!Array.isArray(c.path) || c.path.length < 2 || c.path.length > MAX_CART_PATH) continue;
    const pathOk = (c.path as unknown[]).every(
      (p) => isObj(p) && isInt(p.x) && isInt(p.y) && tileAt(p.x, p.y) !== undefined,
    );
    if (!pathOk) continue;
    if (!isInt(c.pathIndex) || c.pathIndex < 0 || c.pathIndex >= c.path.length - 1) continue;
    c.amount = num(c.amount, 0, 0, 64);
    c.stepProgress = isNum(c.stepProgress) && c.stepProgress >= 0 && c.stepProgress < 1 ? c.stepProgress : 0;
    const at = (c.path as GridPos[])[c.pathIndex]!;
    c.x = num(c.x, at.x, 0, mapWidth - 1);
    c.y = num(c.y, at.y, 0, mapHeight - 1);
    cartIds.add(c.id);
    carts.push(c as unknown as Cart);
  }
  parsed.carts = carts;
  const maxCartId = maxOf(cartIds);
  parsed.nextCartId =
    isInt(parsed.nextCartId) && parsed.nextCartId > maxCartId ? parsed.nextCartId : maxCartId + 1;

  // Economy
  const goods = parsed.goods;
  for (const good of ALL_GOODS) goods[good] = num(goods[good], 0, 0, 100000);
  parsed.gold = num(parsed.gold, 0, 0, 1e9);
  parsed.seed = isNum(parsed.seed) ? parsed.seed | 0 : 1492;
  parsed.rngState = isNum(parsed.rngState) ? parsed.rngState | 0 : parsed.seed;
  const tick = isInt(parsed.tick) && parsed.tick >= 0 ? parsed.tick : 0;
  parsed.tick = tick;
  const mobility = readMobility(parsed.mobility, tick, cartIds, buildings);
  if (mobility) parsed.mobility = mobility;
  else delete parsed.mobility;
  parsed.speed = [0, 1, 2, 3].includes(parsed.speed as number) ? parsed.speed : 1;
  parsed.taxLevel = TAX_LEVELS.has(parsed.taxLevel as string) ? parsed.taxLevel : "normal";
  parsed.droughtTicksRemaining = isInt(parsed.droughtTicksRemaining)
    ? Math.max(0, Math.min(1000, parsed.droughtTicksRemaining))
    : 0;
  parsed.lastIncidentTick = num(parsed.lastIncidentTick, 0, 0);

  // Merchant ship
  const trader = isObj(parsed.trader) ? parsed.trader : {};
  parsed.trader = trader;
  trader.phase = TRADER_PHASES.has(trader.phase as string) ? trader.phase : "away";
  trader.x = num(trader.x, 1, 0, mapWidth - 1);
  trader.y = num(trader.y, 1, 0, mapHeight - 1);
  trader.phaseTicks = isInt(trader.phaseTicks) ? Math.max(0, trader.phaseTicks) : 0;
  const stock = isObj(trader.stock) ? trader.stock : {};
  trader.stock = stock;
  for (const good of ALL_GOODS) stock[good] = num(stock[good], 0, 0, 100000);
  if (trader.visits !== undefined) {
    trader.visits = isInt(trader.visits) ? Math.max(0, trader.visits) : 0;
  }
  if (trader.order !== undefined) {
    const order = sanitizeOrder(trader.order);
    if (order && trader.phase === "docked") trader.order = order;
    else delete trader.order;
  }
  const rules = normalizeTradeRules(trader.rules);
  if (rules) trader.rules = rules;
  else delete trader.rules;

  // Advisor notices
  const notices: AdvisorNotice[] = [];
  if (Array.isArray(parsed.notices)) {
    for (const n of parsed.notices as unknown[]) {
      if (notices.length >= MAX_NOTICES) break;
      if (!isObj(n) || !isInt(n.id) || typeof n.code !== "string") continue;
      if (!SEVERITIES.has(n.severity as string)) continue;
      n.tick = num(n.tick, 0, 0);
      if (n.params !== undefined && !isObj(n.params)) delete n.params;
      if (n.focusPos !== undefined && !(isObj(n.focusPos) && isNum(n.focusPos.x) && isNum(n.focusPos.y))) {
        delete n.focusPos;
      }
      notices.push(n as unknown as AdvisorNotice);
    }
  }
  parsed.notices = notices;
  const maxNoticeId = maxOf(notices.map((n) => n.id));
  parsed.nextNoticeId =
    isInt(parsed.nextNoticeId) && parsed.nextNoticeId > maxNoticeId
      ? parsed.nextNoticeId
      : maxNoticeId + 1;

  // Stats (harbor charter fields are optional for older saves)
  const stats = isObj(parsed.stats) ? parsed.stats : {};
  parsed.stats = stats;
  for (const key of [
    "peakPopulation",
    "firesExtinguished",
    "upgradesCompleted",
    "tradesCompleted",
    "deliveriesCompleted",
  ]) {
    stats[key] = num(stats[key], 0, 0);
  }
  if (stats.harborStage !== undefined) {
    stats.harborStage = isNum(stats.harborStage)
      ? Math.max(0, Math.min(5, Math.floor(stats.harborStage)))
      : 0;
  }
  for (const key of ["contractsCompleted", "breadProduced", "toolsProduced", "ciderProduced", "festivals"]) {
    if (stats[key] === undefined) continue;
    stats[key] = isNum(stats[key]) ? Math.max(0, Math.floor(stats[key])) : 0;
  }

  const community = normalizeNeighborhood(parsed.neighborhood);
  if (community) parsed.neighborhood = community;
  else delete parsed.neighborhood;
  const shipping = normalizeShipping(parsed.shipping);
  if (shipping) parsed.shipping = shipping;
  else delete parsed.shipping;
  const expedition = loadExpedition(parsed.seed as number, parsed.expedition, isMode(parsed.mode));
  if (expedition) parsed.expedition = expedition;
  else delete parsed.expedition;
  const state = parsed as unknown as GameState;
  if (!isMode(state.mode)) delete state.mode;
  readStory(state);
  return state;
}

/** No worker output, cached paths or arbitrary text crosses the archive boundary. */
function readMobility(
  value: unknown,
  tick: number,
  carts: Set<number>,
  buildings: Building[],
): MobilityState | undefined {
  if (!isObj(value) || !isInt(value.tick) || value.tick < 0 || value.tick > tick) return;
  const result: MobilityState = {
    tick: value.tick,
    detours: isInt(value.detours) && value.detours >= 0 ? value.detours : 0,
    pauses: [],
    pantry: [],
    sales: [],
  };
  const homes = new Set(buildings.filter((b) => b.type === "house").map((b) => b.id));
  const seen = new Set<number>();
  for (const row of Array.isArray(value.pauses) ? value.pauses : []) {
    if (!Array.isArray(row)) continue;
    const [id, stops] = row;
    if (!carts.has(id) || seen.has(id) || !Array.isArray(stops) || stops.length > 6 ||
        !stops.every((t) => isInt(t) && t > tick)) continue;
    seen.add(id);
    result.pauses.push([id, stops]);
  }
  seen.clear();
  for (const row of Array.isArray(value.pantry) ? value.pantry : []) {
    if (!Array.isArray(row)) continue;
    const [home, meals] = row;
    if (!homes.has(home) || seen.has(home) || !isInt(meals) || meals < 1 || meals > 65535) continue;
    seen.add(home);
    result.pantry.push([home, meals]);
  }
  seen.clear();
  for (const row of Array.isArray(value.sales) ? value.sales : []) {
    if (!Array.isArray(row)) continue;
    const [person, item, due] = row;
    if (!Number.isSafeInteger(person) || person % 32 >= 24 || !homes.has(Math.floor(person / 32)) ||
        seen.has(person) || (item !== 0 && item !== 1 && item !== 2) ||
        !isInt(due) || due < 0 || due >= 2 * TICKS_PER_DAY) continue;
    seen.add(person);
    result.sales.push([person, item, due]);
  }
  return result;
}

function sanitizeOrder(value: unknown): HarborOrder | null {
  if (!isObj(value) || !isGood(value.good)) return null;
  if (!isNum(value.amount) || value.amount < 1 || !isNum(value.gold) || value.gold < 0) return null;
  value.amount = Math.floor(value.amount);
  value.gold = Math.floor(value.gold);
  value.fulfilled = value.fulfilled === true;
  return value as unknown as HarborOrder;
}

export function saveToBrowserStorage(state: GameState): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(SAVE_STORAGE_KEY, serializeGameState(state));
    return true;
  } catch {
    return false;
  }
}

export function loadFromBrowserStorage(): GameState | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return deserializeGameState(raw);
  } catch {
    return null;
  }
}

export function clearBrowserStorage(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(SAVE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in private browsing modes
  }
}
