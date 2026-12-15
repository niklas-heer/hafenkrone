import { BUILDING_DEFS } from "./buildings.ts";
import type { Building, GameState, GridPos, RoadKind } from "./types.ts";

// A cul-de-sac is useful if it reaches a depot. Paving only the last tile
// earns the same benefit as the weakest stretch on the best available route.
// Positions are house plots unless another footprint is given.
type Access = (plot: GridPos, footprint?: number) => RoadKind | null;
const networks = new WeakMap<GameState, { layout: number[]; access: Access }>();

export const isRoadHub = (b: Building) => b.type === "market" || b.type === "kontor";
export const meetsStreetGrade = (access: RoadKind | null, kind: RoadKind) => access === "stone" || access === kind;
export const isWorkingHub = (b: Building) => isRoadHub(b) && b.buildProgress >= 100 && !b.onFire && !b.paused;

// Rebuild the map-sized buffers only when a street or a working hub changes.
// Houses are queried at their current coordinates, including just after a move.
export function streetNetwork(state: GameState): Access {
  const cached = networks.get(state);
  if (cached && sameLayout(state, cached.layout)) return cached.access;
  const access = buildNetwork(state);
  const layout = [state.mapWidth, state.mapHeight];
  for (const b of state.buildings) {
    const part = networkPart(b);
    if (part) layout.push(part, b.x, b.y);
  }
  networks.set(state, { layout, access });
  return access;
}

/** What a building adds to the network, or 0 for houses, workshops and closed hubs. */
function networkPart(b: Building): number {
  if (b.type === "road") return b.roadKind === "stone" ? 2 : 1;
  return isWorkingHub(b) ? (b.type === "market" ? 3 : 4) : 0;
}

// Runs every tick, so compare in place instead of building a key.
function sameLayout(state: GameState, layout: number[]): boolean {
  if (layout[0] !== state.mapWidth || layout[1] !== state.mapHeight) return false;
  let i = 2;
  for (const b of state.buildings) {
    const part = networkPart(b);
    if (!part) continue;
    if (layout[i] !== part || layout[i + 1] !== b.x || layout[i + 2] !== b.y) return false;
    i += 3;
  }
  return i === layout.length;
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
    if (isWorkingHub(hub)) perimeter(hub, BUILDING_DEFS[hub.type].footprint, (i) => connect(i, 2));
  }
  for (const i of queue) {
    perimeter({ x: i % width, y: Math.floor(i / width) }, 1, (n) => connect(n, served[i]!));
  }
  return (plot, footprint = BUILDING_DEFS.house.footprint) => {
    let best = 0;
    perimeter(plot, footprint, (i) => {
      best = Math.max(best, served[i]!);
    });
    return best === 2 ? "stone" : best === 1 ? "dirt" : null;
  };
}

export function streetBonus(kind: RoadKind | null) {
  return kind === "stone" ? 10 : kind === "dirt" ? 5 : 0;
}
