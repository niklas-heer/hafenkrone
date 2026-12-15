import { BUILDING_DEFS } from "./buildings.ts";
import type { GameState, GridPos, RoadKind } from "./types.ts";

// A cul-de-sac is useful if it reaches a depot. Paving only the last tile
// earns the same benefit as the weakest stretch on the best available route.
type Access = (house: GridPos) => RoadKind | null;
const networks = new WeakMap<GameState, { key: string; access: Access }>();

// Rebuild the map-sized buffers only when a street or a working hub changes.
// Houses are queried at their current coordinates, including just after a move.
export function streetNetwork(state: GameState): Access {
  let key = state.mapWidth + "/" + state.mapHeight;
  for (const b of state.buildings) {
    if (b.type === "road") key += (b.roadKind === "stone" ? "s" : "d") + b.x + "," + b.y;
    else if ((b.type === "market" || b.type === "kontor") && b.buildProgress >= 100 && !b.onFire && !b.paused)
      key += b.type + b.x + "," + b.y;
  }
  const cached = networks.get(state);
  if (cached?.key === key) return cached.access;
  const access = buildNetwork(state);
  networks.set(state, { key, access });
  return access;
}

function buildNetwork(state: GameState): Access {
  if (!state.buildings.some((b) => b.type === "road")) return () => null;
  const width = state.mapWidth;
  const grade = new Uint8Array(state.tiles.length);
  const served = new Uint8Array(grade.length);
  for (const b of state.buildings) {
    if (b.type === "road") grade[b.y * width + b.x] = b.roadKind === "stone" ? 2 : 1;
  }
  function perimeter(p: GridPos, size: number, visit: (i: number) => void) {
    const index = p.y * width + p.x;
    for (let k = 0; k < size; k++) {
      if (p.x > 0) visit(index - 1 + width * k);
      if (p.x + size < width) visit(index + size + width * k);
      if (p.y > 0) visit(index - width + k);
      if (p.y + size < state.mapHeight) visit(index + width * size + k);
    }
  }
  const queue: number[] = [];
  function connect(i: number, level: number) {
    const next = Math.min(grade[i]!, level);
    if (served[i]! >= next) return;
    served[i] = next;
    queue.push(i);
  }
  for (const hub of state.buildings) {
    if ((hub.type === "market" || hub.type === "kontor") && hub.buildProgress >= 100 && !hub.onFire && !hub.paused)
      perimeter(hub, BUILDING_DEFS[hub.type].footprint, (i) => connect(i, 2));
  }
  for (const i of queue) {
    perimeter({ x: i % width, y: Math.floor(i / width) }, 1, (n) => connect(n, served[i]!));
  }
  return (house: GridPos): RoadKind | null => {
    let best = 0;
    perimeter(house, BUILDING_DEFS.house.footprint, (i) => {
      best = Math.max(best, served[i]!);
    });
    return best === 2 ? "stone" : best === 1 ? "dirt" : null;
  };
}

export function streetBonus(kind: RoadKind | null) {
  return kind === "stone" ? 10 : kind === "dirt" ? 5 : 0;
}
