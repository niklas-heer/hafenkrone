import { buildingCenter, getTile, isLandTile, isWaterTile } from "./pathfinding.ts";
import type { Building, GameState, GridPos } from "./types.ts";

type Phase = "approaching" | "departing";

/** Dock offset and horizon span match the Free Trader setup in simulation.ts. */
const DOCK_OFFSET_X = -1.5;
const DOCK_OFFSET_Y = 3.6;
const HORIZON_SPAN_X = 16;
const BASE_LANE_OFFSET_Y = 7.5;
const OFFSHORE_LAND_MARGIN = 2.8;
/** Inside this radius of the dock the hull may come close to the quay. */
const DOCK_RADIUS = 2.5;

/** Planned lighthouse east of the 3x3 Kontor quay, relative to the Kontor center. */
const LIGHTHOUSE = { minX: 1.5, maxX: 5.5, minY: -0.5, maxY: 4.2 };

/**
 * Clearance levels tried in order. `grid` is what every route cell must keep,
 * `line` the looser limit for straightened and rounded segments, so corners
 * have room to be cut without touching the shore.
 */
const LEVELS = [
  { grid: 3.2, line: 2.6, lighthouse: 2.5, lighthouseLine: 1.8 },
  { grid: 2.8, line: 2.2, lighthouse: 2.5, lighthouseLine: 1.8 },
  { grid: 2.2, line: 1.6, lighthouse: 2.0, lighthouseLine: 1.5 },
  { grid: 0, line: 0, lighthouse: 0, lighthouseLine: 0 },
];

const SAMPLE_STEP = 0.2;
const SMOOTHING_PASSES = 3;

interface Route {
  key: string;
  points: GridPos[];
  cumulative: number[];
}

const routeCache = new WeakMap<GameState, Partial<Record<Phase, Route>>>();

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const dist = (a: GridPos, b: GridPos): number => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: GridPos, b: GridPos, u: number): GridPos => ({
  x: a.x + (b.x - a.x) * u,
  y: a.y + (b.y - a.y) * u,
});

function inWater(state: GameState, p: GridPos): boolean {
  return isWaterTile(getTile(state, Math.round(p.x), Math.round(p.y)));
}

/** Distance from a point to the nearest land tile center, capped at 4 tiles. */
function landDistance(state: GameState, p: GridPos): number {
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  let bestSq = 16;
  for (let ty = cy - 4; ty <= cy + 4; ty++) {
    for (let tx = cx - 4; tx <= cx + 4; tx++) {
      if (isLandTile(getTile(state, tx, ty))) {
        bestSq = Math.min(bestSq, (p.x - tx) ** 2 + (p.y - ty) ** 2);
      }
    }
  }
  return Math.sqrt(bestSq);
}

/** Nearest water tile to `p` (within 6 tiles), or `p` itself when already afloat. */
function snapToWater(state: GameState, p: GridPos): GridPos {
  if (inWater(state, p)) return p;
  const rx = Math.round(p.x);
  const ry = Math.round(p.y);
  for (let r = 1; r <= 6; r++) {
    let best: GridPos | null = null;
    for (let y = ry - r; y <= ry + r; y++) {
      for (let x = rx - r; x <= rx + r; x++) {
        const c = { x, y };
        if (inWater(state, c) && (!best || dist(c, p) < dist(best, p))) best = c;
      }
    }
    if (best) return best;
  }
  return p;
}

/** Content key of everything the route reads, so in-place terrain edits reroute. */
function routeKey(state: GameState, kontor: Building): string {
  let h = 2166136261;
  for (let i = Math.max(0, kontor.y - 6) * state.mapWidth; i < state.tiles.length; i++) {
    h = Math.imul(h ^ (isWaterTile(state.tiles[i]) ? 1 : 2), 16777619);
  }
  return `${state.mapWidth}:${state.mapHeight}:${kontor.x}:${kontor.y}:${h >>> 0}`;
}

/** A* over 8-connected grid cells with a Euclidean lower bound; start and goal are always allowed. */
function gridPath(
  state: GameState,
  start: GridPos,
  goal: GridPos,
  minY: number,
  passable: (p: GridPos) => boolean,
): GridPos[] | null {
  const w = state.mapWidth;
  const n = w * (state.mapHeight - minY);
  const index = (x: number, y: number): number => (y - minY) * w + x;
  const ok = new Int8Array(n).fill(-1);
  const open = (x: number, y: number): boolean => {
    if (x < 0 || x >= w || y < minY || y >= state.mapHeight) return false;
    const i = index(x, y);
    if (ok[i] === -1) ok[i] = passable({ x, y }) ? 1 : 0;
    return ok[i] === 1;
  };

  const startI = index(start.x, start.y);
  const goalI = index(goal.x, goal.y);
  ok[startI] = 1;
  ok[goalI] = 1;
  const cost = new Float64Array(n).fill(Infinity);
  const est = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  // A lower cost for a queued cell must sift that entry up in place.
  // Nonnegative slots are in the heap, -1 is unseen and -2 is settled.
  const slot = new Int32Array(n).fill(-1);
  const heap: number[] = [];
  const push = (id: number) => {
    let i = slot[id]!;
    if (i === -1) i = heap.length;
    const f = est[id]!;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (est[heap[p]!]! <= f) break;
      heap[i] = heap[p]!;
      slot[heap[i]!] = i;
      i = p;
    }
    heap[i] = id;
    slot[id] = i;
  };
  const pop = (): number => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      const f = est[last]!;
      const len = heap.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        let sf = f;
        if (l < len && est[heap[l]!]! < sf) {
          smallest = l;
          sf = est[heap[l]!]!;
        }
        if (r < len && est[heap[r]!]! < sf) smallest = r;
        if (smallest === i) break;
        heap[i] = heap[smallest]!;
        slot[heap[i]!] = i;
        i = smallest;
      }
      heap[i] = last;
      slot[last] = i;
    }
    return top;
  };

  cost[startI] = 0;
  est[startI] = Math.hypot(goal.x - start.x, goal.y - start.y);
  push(startI);

  while (heap.length > 0) {
    const cur = pop();
    slot[cur] = -2;
    if (cur === goalI) break;

    const cx = cur % w;
    const cy = Math.floor(cur / w) + minY;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (!open(nx, ny)) continue;
        // Diagonal steps may not cut past a blocked corner
        if (dx !== 0 && dy !== 0 && !(open(nx, cy) && open(cx, ny))) continue;
        const next = index(nx, ny);
        if (slot[next] === -2) continue;
        const c = cost[cur]! + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
        if (c < cost[next]!) {
          cost[next] = c;
          est[next] = c + Math.hypot(goal.x - nx, goal.y - ny);
          prev[next] = cur;
          push(next);
        }
      }
    }
  }

  if (cost[goalI] === Infinity) return null;
  const path: GridPos[] = [];
  for (let i = goalI; i !== -1; i = prev[i]!) {
    path.push({ x: i % w, y: Math.floor(i / w) + minY });
  }
  return path.reverse();
}

function buildPolyline(state: GameState, kontor: Building, phase: Phase): GridPos[] {
  const w = state.mapWidth;
  const h = state.mapHeight;
  const kc = buildingCenter(kontor);
  const dock = { x: kc.x + DOCK_OFFSET_X, y: kc.y + DOCK_OFFSET_Y };
  const startX = clamp(kc.x - HORIZON_SPAN_X, 1, Math.max(1, w - 2));
  const endX = clamp(kc.x + HORIZON_SPAN_X, 1, Math.max(1, w - 2));
  const minY = Math.max(0, kontor.y - 1);

  // Run the offshore lane south of any headland within the route's span
  let southmostLand = -1;
  for (let y = minY; y < h; y++) {
    for (let x = Math.floor(startX) - 2; x <= Math.ceil(endX) + 2; x++) {
      if (isLandTile(getTile(state, x, y))) southmostLand = y;
    }
  }
  const baseLaneY = clamp(kc.y + BASE_LANE_OFFSET_Y, 1, Math.max(1, h - 2));
  const laneY =
    southmostLand < 0
      ? baseLaneY
      : clamp(
          Math.max(baseLaneY, southmostLand + OFFSHORE_LAND_MARGIN),
          1,
          Math.max(h - 2, Math.min(h - 1.25, southmostLand + 2)),
        );

  const lanePoint = snapToWater(state, { x: phase === "approaching" ? startX : endX, y: laneY });
  const from = phase === "approaching" ? lanePoint : dock;
  const to = phase === "approaching" ? dock : lanePoint;
  const cell = (p: GridPos): GridPos => {
    const s = snapToWater(state, p);
    return { x: clamp(Math.round(s.x), 0, w - 1), y: clamp(Math.round(s.y), minY, h - 1) };
  };

  const lighthouseDistance = (p: GridPos): number => {
    const dx = Math.max(kc.x + LIGHTHOUSE.minX - p.x, 0, p.x - kc.x - LIGHTHOUSE.maxX);
    const dy = Math.max(kc.y + LIGHTHOUSE.minY - p.y, 0, p.y - kc.y - LIGHTHOUSE.maxY);
    return Math.hypot(dx, dy);
  };
  const safe = (p: GridPos, land: number, lighthouse: number): boolean =>
    inWater(state, p) &&
    (dist(p, dock) < DOCK_RADIUS || landDistance(state, p) >= land) &&
    lighthouseDistance(p) >= lighthouse;

  for (const level of LEVELS) {
    const grid = gridPath(state, cell(from), cell(to), minY, (p) =>
      safe(p, level.grid, level.lighthouse),
    );
    if (!grid) continue;

    const lineSafe = (a: GridPos, b: GridPos): boolean => {
      const steps = Math.max(2, Math.ceil(dist(a, b) / SAMPLE_STEP));
      for (let s = 1; s < steps; s++) {
        if (!safe(lerp(a, b, s / steps), level.line, level.lighthouseLine)) return false;
      }
      return true;
    };

    // String-pull the grid steps into a few long, clear segments
    const full = [from, ...grid, to].filter((p, i, all) => i === 0 || dist(p, all[i - 1]!) > 1e-6);
    let points: GridPos[] = [full[0]!];
    for (let i = 0; i < full.length - 1; ) {
      let j = full.length - 1;
      while (j > i + 1 && !lineSafe(full[i]!, full[j]!)) j--;
      points.push(full[j]!);
      i = j;
    }

    // Chaikin corner rounding, skipping any cut that would leave clear water
    for (let pass = 0; pass < SMOOTHING_PASSES && points.length > 2; pass++) {
      const next: GridPos[] = [points[0]!];
      for (let k = 1; k < points.length - 1; k++) {
        const q = lerp(points[k]!, points[k - 1]!, 0.25);
        const r = lerp(points[k]!, points[k + 1]!, 0.25);
        if (safe(q, level.line, level.lighthouseLine) && safe(r, level.line, level.lighthouseLine) && lineSafe(q, r)) {
          next.push(q, r);
        } else {
          next.push(points[k]!);
        }
      }
      next.push(points[points.length - 1]!);
      points = next;
    }
    return points;
  }

  // No water route at all: a plain dog-leg through the offshore lane
  return [from, { x: from.x, y: laneY }, { x: to.x, y: laneY }, to];
}

function getRoute(state: GameState, phase: Phase): Route {
  const kontor = state.buildings.find((b) => b.type === "kontor");
  if (!kontor) {
    return { key: "", points: [{ x: state.trader.x, y: state.trader.y }], cumulative: [0] };
  }
  const key = routeKey(state, kontor);
  const entry = routeCache.get(state) ?? {};
  routeCache.set(state, entry);
  const cached = entry[phase];
  if (cached?.key === key) return cached;

  const points = buildPolyline(state, kontor, phase);
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1]! + dist(points[i - 1]!, points[i]!));
  }
  return (entry[phase] = { key, points, cumulative });
}

/**
 * The Free Trader's grid position along a deterministic, land-safe route:
 * from the western horizon to the Kontor dock when approaching, and from the
 * dock to the eastern horizon when departing. Progress is measured by arc
 * length so the ship glides at a steady speed.
 */
export function merchantPosition(state: GameState, phase: Phase, progress: number): GridPos {
  const { points, cumulative } = getRoute(state, phase);
  const total = cumulative[cumulative.length - 1]!;
  const t = Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
  const target = t * total;
  for (let i = 1; i < points.length; i++) {
    if (cumulative[i]! >= target) {
      const len = cumulative[i]! - cumulative[i - 1]!;
      const p = lerp(points[i - 1]!, points[i]!, len > 0 ? (target - cumulative[i - 1]!) / len : 0);
      return { x: p.x, y: p.y };
    }
  }
  const last = points[points.length - 1]!;
  return { x: last.x, y: last.y };
}
