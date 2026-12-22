import { buildingCenter, getTile, isLandTile, isWaterTile } from "../engine/pathfinding.ts";
import { BUILDING_DEFS } from "../engine/buildings.ts";
import type { Building, GameState, GridPos } from "../engine/types.ts";

export interface Places {
  stage: GridPos;
  yaw: number;
  lane: GridPos[];
  stall?: GridPos;
  second?: GridPos;
}

const offsets = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
] as const;

/** A short connected promenade with a curb for the musicians. Never use
 * the cart pathfinder here, since it can take a shortcut through a market. */
export function places(s: GameState, venue: Building): Places {
  const center = buildingCenter(venue);
  const road = new Set(s.buildings.filter((b) => b.type === "road").map((b) => b.id));
  const open = (x: number, y: number) => {
    const t = getTile(s, x, y);
    return t && isLandTile(t) && t.terrain !== "forest" && (t.buildingId === null || road.has(t.buildingId));
  };
  const n = BUILDING_DEFS[venue.type].footprint;
  // Look for a pair of curbs, with room in front to stop and listen.
  // On a tightly built square the first open corner can be a few tiles away.
  let score = -Infinity,
    yaw = 0;
  let stage: GridPos | undefined, stall: GridPos | undefined;
  const free = (x: number, y: number) => open(x, y) && getTile(s, x, y)?.buildingId === null;
  for (let x = venue.x - 3; x < venue.x + n + 3; x++)
    for (let y = venue.y - 3; y < venue.y + n + 3; y++) {
      if (!open(x, y)) continue;
      const dist =
        Math.max(0, venue.x - x, x - venue.x - n + 1) + Math.max(0, venue.y - y, y - venue.y - n + 1);
      if (dist > 3) continue;
      for (const [dx, dy] of offsets) {
        if (!open(x + dx, y + dy)) continue;
        for (const sign of [-1, 1]) {
          const sx = x + dy * sign,
            sy = y - dx * sign;
          const beside = free(sx, sy);
          const value =
            (beside ? 7 : 0) +
            (free(x, y) ? 5 : 0) -
            4 * dist +
            (open(x + dx * 2, y + dy * 2) ? 3 : 0) +
            (open(x + dx * 3, y + dy * 3) ? 2 : 0) +
            (open(sx + dx, sy + dy) ? 2 : 0) +
            (open(sx + dx * 2, sy + dy * 2) ? 2 : 0) +
            ((x - center.x) * dx + (y - center.y) * dy > 0 ? 1 : 0);
          if (value <= score) continue;
          score = value;
          stage = { x, y };
          yaw = Math.atan2(dx, dy);
          stall = beside ? { x: sx, y: sy } : undefined;
        }
      }
    }
  if (!stage) return { stage: center, lane: [], yaw };
  // Face the band from both sides without taking the lane in front of it.
  const second = stall && { x: 2 * stage.x - stall.x, y: 2 * stage.y - stall.y };
  const booths = second && free(second.x, second.y) ? second : undefined;
  const seen = new Set([stage.y * s.mapWidth + stage.x]);
  if(booths)seen.add(booths.y * s.mapWidth + booths.x);
  const queue = [[stage]];
  let lane = [stage];
  let bestView = -Infinity;
  // Children follow the water's edge. The lantern procession favors a
  // paved street when two walks are the same length.
  const coast = venue.type === "kontor";
  const appeal = (p: GridPos) => {
    if (!coast) return getTile(s, p.x, p.y)?.buildingId !== null ? 2 : 0;
    for (const [dx, dy] of offsets) {
      if (isWaterTile(getTile(s, p.x + dx, p.y + dy))) return 3;
      if (isWaterTile(getTile(s, p.x + dx * 2, p.y + dy * 2))) return 1;
    }
    return 0;
  };
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i]!;
    if (path.length >= lane.length) {
      const view = path.reduce((sum, p) => sum + appeal(p), 0);
      if (path.length > lane.length || view > bestView) {
        bestView = view;
        lane = path;
      }
    }
    if (path.length === 9) continue;
    const end = path[path.length - 1]!;
    for (const [dx, dy] of offsets) {
      const x = end.x + dx,
        y = end.y + dy,
        key = y * s.mapWidth + x;
      if (seen.has(key) || !open(x, y) || (x === stall?.x && y === stall.y)) continue;
      seen.add(key);
      queue.push([...path, { x, y }]);
    }
  }
  return { stage, lane, stall, second:booths, yaw };
}

/** Stretch of path, in tiles, over which a stroller swings round a corner. */
const BEND = 0.5;

/** How far a turn has come, 0 to 1, at a signed distance past its corner. */
export function swing(past: number): number {
  const u = Math.min(1, Math.max(0, past / BEND + 0.5));
  return u * u * (3 - 2 * u);
}

/** Position and heading on a path walked up and down without end. */
export function stroll(path: GridPos[], distance: number) {
  const end = path.length - 1;
  if (end < 1) return;
  const lap = end * 2;
  const t = ((distance % lap) + lap) % lap;
  const at = (n: number) => path[n % lap > end ? lap - (n % lap) : n % lap]!;
  const heading = (n: number) => Math.atan2(at(n + 1).x - at(n).x, at(n + 1).y - at(n).y);
  const i = Math.min(lap - 1, Math.floor(t));
  const a = at(i),
    b = at(i + 1);
  const corner = Math.round(t);
  const from = heading((corner + lap - 1) % lap);
  const left = heading(corner % lap) - from;
  return {
    x: a.x + (b.x - a.x) * (t - i),
    y: a.y + (b.y - a.y) * (t - i),
    yaw: from + Math.atan2(Math.sin(left), Math.cos(left)) * swing(t - corner),
  };
}
