import { BUILDING_DEFS } from "./buildings.ts";
import { fisheryCoastFacing } from "./coast.ts";
import {
  buildingById,
  buildingCenter,
  findTilePath,
  getBuildingAccessTiles,
  getTile,
  isLandTile,
  markPathsChanged,
  roadKindOf,
} from "./pathfinding.ts";
import { getKontor, isWithinTerritory } from "./simulation.ts";
import type {
  Building,
  BuildingType,
  Cart,
  Facing,
  GameState,
  GridPos,
  PlacementError,
  RoadKind,
} from "./types.ts";

/** Facing 0 = south (+y), 1 = east (+x), 2 = north (-y), 3 = west (-x). */
const FACING_STEP: readonly GridPos[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];
const FACINGS: readonly Facing[] = [0, 1, 2, 3];
const HOUSE_FOOTPRINT = BUILDING_DEFS.house.footprint;

export function isFacing(value: unknown): value is Facing {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

/** The next facing a quarter turn on: south, east, north, west, south. */
export function turnFacing(facing: Facing, direction: "left" | "right" = "left"): Facing {
  return ((facing + (direction === "left" ? 1 : 3)) % 4) as Facing;
}

function sideTiles(x: number, y: number, facing: Facing): GridPos[] {
  const fp = HOUSE_FOOTPRINT;
  const tiles: GridPos[] = [];
  for (let i = 0; i < fp; i++) {
    if (facing === 0) tiles.push({ x: x + i, y: y + fp });
    else if (facing === 1) tiles.push({ x: x + fp, y: y + i });
    else if (facing === 2) tiles.push({ x: x + i, y: y - 1 });
    else tiles.push({ x: x - 1, y: y + i });
  }
  return tiles;
}

/** Best street directly along one side of a house footprint. */
function sideStreet(state: GameState, x: number, y: number, facing: Facing): RoadKind | null {
  let best: RoadKind | null = null;
  for (const p of sideTiles(x, y, facing)) {
    const id = getTile(state, p.x, p.y)?.buildingId ?? null;
    const b = id === null ? undefined : buildingById(state, id);
    if (b?.type !== "road") continue;
    best = roadKindOf(b);
    if (best === "stone") return best;
  }
  return best;
}

/** The best street touching the house on any side: stone, then Feldweg, else null. */
export function houseStreet(state: GameState, house: { x: number; y: number }): RoadKind | null {
  let best: RoadKind | null = null;
  for (const f of FACINGS) {
    const kind = sideStreet(state, house.x, house.y, f);
    if (kind === "stone") return kind;
    best ??= kind;
  }
  return best;
}

/**
 * The way a house's front door looks. A set facing wins; otherwise the house faces the
 * best adjacent street (stone first, then the side turned towards the Kontor), and with
 * no street it simply faces the Kontor.
 */
export function houseFacing(state: GameState, house: { x: number; y: number; facing?: Facing }): Facing {
  if (isFacing(house.facing)) return house.facing;
  const kontor = getKontor(state);
  const half = (HOUSE_FOOTPRINT - 1) / 2;
  const to = kontor ? buildingCenter(kontor) : null;
  const towards = (f: Facing) =>
    to ? FACING_STEP[f]!.x * (to.x - house.x - half) + FACING_STEP[f]!.y * (to.y - house.y - half) : 0;
  const rank = (kind: RoadKind | null) => (kind === "stone" ? 2 : kind === "dirt" ? 1 : 0);
  let best: Facing = 0;
  let bestRank = -1;
  let bestTowards = -Infinity;
  for (const f of FACINGS) {
    const r = rank(sideStreet(state, house.x, house.y, f));
    const t = towards(f);
    if (r > bestRank || (r === bestRank && t > bestTowards)) {
      best = f;
      bestRank = r;
      bestTowards = t;
    }
  }
  return best;
}

function movableHouse(state: GameState, id: number): Building | undefined {
  const b = state.buildings.find((item) => item.id === id);
  return b?.type === "house" && b.buildProgress >= 100 && !b.onFire ? b : undefined;
}

/** Why a finished house cannot move to (x, y), or null when it can. Moving is free. */
export function previewHouseMove(state: GameState, id: number, x: number, y: number): PlacementError | null {
  const house = movableHouse(state, id);
  if (!house) return "cannot_build_type";
  if (!Number.isInteger(x) || !Number.isInteger(y)) return "out_of_bounds";
  for (let dy = 0; dy < HOUSE_FOOTPRINT; dy++) {
    for (let dx = 0; dx < HOUSE_FOOTPRINT; dx++) {
      const tile = getTile(state, x + dx, y + dy);
      if (!tile) return "out_of_bounds";
      if (!isLandTile(tile)) return "invalid_terrain";
      if (tile.buildingId !== null && tile.buildingId !== id) return "occupied";
    }
  }
  if (!isWithinTerritory(state, x, y, HOUSE_FOOTPRINT)) return "outside_territory";
  return null;
}

/**
 * Moves a finished, non-burning house at no cost. The house keeps its id, tier,
 * residents and upgrade progress. Without a facing it turns to face its new street.
 */
export function moveHouse(state: GameState, id: number, x: number, y: number, facing?: Facing): boolean {
  if (facing !== undefined && !isFacing(facing)) return false;
  if (previewHouseMove(state, id, x, y) !== null) return false;
  const house = movableHouse(state, id)!;
  for (let dy = 0; dy < HOUSE_FOOTPRINT; dy++) {
    for (let dx = 0; dx < HOUSE_FOOTPRINT; dx++) {
      const tile = getTile(state, house.x + dx, house.y + dy);
      if (tile?.buildingId === id) tile.buildingId = null;
    }
  }
  const covered = new Set<number>();
  for (let dy = 0; dy < HOUSE_FOOTPRINT; dy++) {
    for (let dx = 0; dx < HOUSE_FOOTPRINT; dx++) {
      const tile = getTile(state, x + dx, y + dy)!;
      tile.buildingId = id;
      if (tile.terrain === "forest") tile.terrain = "grass";
      covered.add(tile.y * state.mapWidth + tile.x);
    }
  }
  house.x = x;
  house.y = y;
  if (facing === undefined) delete house.facing;
  else house.facing = facing;
  // Reroute against the new footprint, even if a cart searched the old grid this tick.
  markPathsChanged(state);
  for (const cart of state.carts) {
    const involved = cart.homeBuildingId === id || cart.targetBuildingId === id;
    const blocked = cart.path
      .slice(cart.pathIndex + 1)
      .some((p) => covered.has(p.y * state.mapWidth + p.x));
    if (involved || blocked) reroute(state, cart);
  }
  return true;
}

/**
 * The way any building looks. A set facing wins. Otherwise houses face their street,
 * fisheries face the open water, and everything else faces south. Roads never turn.
 */
export function buildingFacing(state: GameState, type: BuildingType, pos: GridPos, facing?: Facing): Facing {
  if (type === "road") return 0;
  if (isFacing(facing)) return facing;
  if (type === "house") return houseFacing(state, pos);
  if (type === "fishery") return fisheryCoastFacing(state, pos.x, pos.y);
  return 0;
}

/**
 * Turning a building or construction site leaves production and paths unchanged.
 * Omit the facing to restore automatic alignment.
 */
export function rotateBuilding(state: GameState, id: number, facing?: Facing): boolean {
  const b = state.buildings.find((item) => item.id === id);
  if (!b || b.type === "road") return false;
  if (facing === undefined) delete b.facing;
  else if (isFacing(facing)) b.facing = facing;
  else return false;
  return true;
}

/** Sets a house's facing, or returns it to automatic when none is given. */
export function rotateHouse(state: GameState, id: number, facing?: Facing): boolean {
  return buildingById(state, id)?.type === "house" && rotateBuilding(state, id, facing);
}

/** A walk into a building that always has a next step, so a cart never stalls on arrival. */
function walkInto(state: GameState, from: GridPos, b: Building): GridPos[] | null {
  const path = findTilePath(state, [from], getBuildingAccessTiles(state, b), Infinity);
  if (path?.length === 1) {
    const c = buildingCenter(b);
    path.push({ x: Math.round(c.x), y: Math.round(c.y) });
  }
  return path;
}

/**
 * Gives a cart a fresh route from where it stands. Its cargo, role and destination stay
 * the same. An outbound cart keeps a full route from home so its return trip is whole.
 * When no route exists the cart keeps its old path; carts can always finish it.
 */
function reroute(state: GameState, cart: Cart): void {
  const next = cart.path[cart.pathIndex + 1];
  const here = next && cart.stepProgress >= 0.5 ? next : cart.path[cart.pathIndex];
  if (!here) return;
  const home = buildingById(state, cart.homeBuildingId);
  const dest = cart.state === "to_target" ? buildingById(state, cart.targetBuildingId) : home;
  if (!dest) return;
  const ahead = walkInto(state, here, dest);
  if (!ahead) return;
  const behind =
    cart.state === "to_target" && home
      ? findTilePath(state, getBuildingAccessTiles(state, home), [here], Infinity)
      : null;
  if (behind) {
    cart.path = [...behind, ...ahead.slice(1)];
    cart.pathIndex = behind.length - 1;
  } else {
    cart.path = ahead;
    cart.pathIndex = 0;
  }
  cart.stepProgress = 0;
  cart.x = here.x;
  cart.y = here.y;
}
