import { getSimulationBackend } from "./backend.ts";
import type { Cart, GameState, GridPos } from "./types.ts";
import { buildingById, findTilePath, getBuildingAccessTiles, isLandTile, pathRevision } from "./pathfinding.ts";

// Keep engine dispatch, cargo and destination. After a failed reservation,
// look for another street or entrance, using the same weighted route search.
export class FreightNetwork {
  readonly width: number;
  private readonly state: GameState;
  private readonly cost: Uint8Array;
  private readonly ground: Uint8Array;
  private readonly doors = new Map<number, GridPos[]>();
  constructor(state: GameState) {
    this.state = state;
    this.width = state.mapWidth;
    // 255 exceeds the search budget even on a paved route. Keep street
    // traffic on streets. Remote workshops can also use empty land.
    this.cost = new Uint8Array(state.mapWidth * state.mapHeight).fill(255);
    for (const b of state.buildings) {
      if (b.type === "road" && b.buildProgress >= 100) this.cost[this.tile(b)] = 0;
    }
    this.ground = this.cost.slice();
    for (const tile of state.tiles) {
      if (tile.buildingId === null && isLandTile(tile)) this.ground[this.tile(tile)] = 0;
    }
  }

  private tile(p: GridPos) {
    return p.y * this.width + p.x;
  }

  private entrances(id: number) {
    if (!this.doors.has(id)) {
      const building = buildingById(this.state, id);
      const doors = building ? getBuildingAccessTiles(this.state, building) : [];
      this.doors.set(
        id,
        doors.filter((p) => this.ground[this.tile(p)] !== 255),
      );
    }
    return this.doors.get(id)!;
  }

  detour(cart: Cart, blocked: number) {
    const backend = getSimulationBackend();
    if (backend) {
      return backend.freightDetour(this.state, cart, blocked, pathRevision(this.state));
    }
    const outbound = cart.state === "to_target";
    const offRoad = cart.path.some((p) => this.cost[this.tile(p)] === 255);
    const cost = offRoad ? this.ground : this.cost;
    const doors = (id: number) => this.entrances(id).filter((p) => cost[this.tile(p)] === 0);
    const starts = doors(outbound ? cart.homeBuildingId : cart.targetBuildingId);
    const goals = doors(outbound ? cart.targetBuildingId : cart.homeBuildingId);
    if (!starts.length || !goals.length) return null;
    const touched = [];
    for (const p of cart.path) {
      const n = this.tile(p);
      if (cost[n] === 255) continue;
      touched.push(n);
      cost[n] = n === blocked ? 16 : 1;
    }
    const other = starts.filter((p) => this.tile(p) !== blocked);
    const budget = Math.min(72, cart.path.length * (offRoad ? 4 : 2) + 4);
    const path = findTilePath(this.state, other.length ? other : starts, goals, budget, cost);
    for (const n of touched) cost[n] = 0;
    if (!path || path.length < 2 || path.length > budget) return null;
    if (path.length === cart.path.length && path.every((p, i) => this.tile(p) === this.tile(cart.path[i]!)))
      return null;
    return path;
  }
}
