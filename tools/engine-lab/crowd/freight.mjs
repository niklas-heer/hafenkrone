import { buildingById, findTilePath, getBuildingAccessTiles } from "../../../src/engine/pathfinding.ts";

// Keep engine dispatch, cargo and destination. After a failed reservation,
// look for another street or entrance, using the same weighted route search.
export class FreightNetwork {
  constructor(state) {
    this.state = state;
    this.width = state.mapWidth;
    this.doors = new Map();
    // 255 exceeds the search budget even on a paved route. Only completed
    // streets participate in detours. The original delivery can go off-road.
    this.cost = new Uint8Array(state.mapWidth*state.mapHeight).fill(255);
    for (const b of state.buildings) {
      if (b.type==="road" && b.buildProgress>=100) this.cost[this.tile(b)]=0;
    }
  }

  tile(p) {
    return p.y*this.width+p.x;
  }

  entrances(id) {
    if (!this.doors.has(id)) {
      const building = buildingById(this.state,id);
      const doors = building ? getBuildingAccessTiles(this.state,building) : [];
      this.doors.set(id,doors.filter(p=>this.cost[this.tile(p)]!==255));
    }
    return this.doors.get(id);
  }

  detour(cart,blocked) {
    const outbound = cart.state==="to_target";
    const starts = this.entrances(outbound ? cart.homeBuildingId : cart.targetBuildingId);
    const goals = this.entrances(outbound ? cart.targetBuildingId : cart.homeBuildingId);
    if (!starts.length || !goals.length) return null;
    const cost = this.cost;
    const touched = [];
    for (const p of cart.path) {
      const n = this.tile(p);
      if (cost[n]===255) continue;
      touched.push(n);
      cost[n]=n===blocked ? 16 : 1;
    }
    const other = starts.filter(p=>this.tile(p)!==blocked);
    const budget = Math.min(72,cart.path.length*2+4);
    const path = findTilePath(this.state,other.length ? other : starts,goals,budget,cost);
    for (const n of touched) cost[n]=0;
    if (!path || path.length<2 || path.length>budget) return null;
    if (path.length===cart.path.length && path.every((p,i)=>this.tile(p)===this.tile(cart.path[i]))) return null;
    return path;
  }
}
