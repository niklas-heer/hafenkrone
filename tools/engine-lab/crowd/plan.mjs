import { BUILDING_DEFS } from "../../../src/engine/buildings.ts";
import { getBuildingAccessTiles } from "../../../src/engine/pathfinding.ts";

// Doors point from a building into a bordering road, in E, N, W, S order.
// Keep building IDs across the Wasm boundary for the lab inspector.
export function districtInput(state) {
  const roads = state.buildings.filter(b => b.type === "road" && b.buildProgress >= 100);
  const index = new Map(roads.map((b,i) => [b.y * state.mapWidth + b.x, i]));
  const places = [];
  for (const b of state.buildings) {
    if (b.buildProgress < 100 || b.onFire || b.paused) continue;
    const def = BUILDING_DEFS[b.type];
    const kind = b.type === "house" ? 0 : b.type === "market" ? 2 : def.category === "production" ? 1 : -1;
    if (kind < 0) continue;
    const doors = [];
    for (const {x,y} of getBuildingAccessTiles(state,b)) {
      const tile = index.get(y * state.mapWidth + x);
      if (tile === undefined) continue;
      const heading = x >= b.x+def.footprint ? 0 : y < b.y ? 1 : x < b.x ? 2 : 3;
      doors.push(tile * 4 + heading);
    }
    places.push([b.id, kind, kind === 0 ? Math.floor(b.residents) : 0, ...doors].join(" "));
  }
  return {
    roads: roads.map(b => b.x+" "+b.y).join("\n"),
    places: places.join("\n"),
    bread: Math.floor(state.goods.bread),
    fish: Math.floor(state.goods.fish),
  };
}
