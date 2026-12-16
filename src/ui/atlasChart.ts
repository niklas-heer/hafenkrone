/**
 * Hand-tinted SVG nautical chart generator derived from real `generateIsland(seed)` terrain.
 * Uses marching-squares contour tracing and quadratic Bézier smoothing, cached per seed.
 */
import { generateIsland, type GeneratedIsland } from "../engine/mapgen.ts";
import { nextRandom } from "../engine/rng.ts";
import type { TerrainType } from "../engine/types.ts";
import { ATLAS_DE } from "../i18n/atlas.ts";
import { escapeHtml } from "./format.ts";

const VIEW_W = 260;
const VIEW_H = 166;
const FRAME_X = 6;
const FRAME_Y = 6;
const FRAME_W = VIEW_W - 12;
const FRAME_H = VIEW_H - 12;
const COMPASS_X = 34;
const COMPASS_Y = 131;

interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface IslandChartMetrics {
  readonly width: number;
  readonly height: number;
  readonly landTiles: number;
  readonly meadowTiles: number;
  readonly forestTiles: number;
  readonly sandTiles: number;
  readonly coastTiles: number;
  readonly forestPct: number;
}

interface CachedChart {
  readonly baseLayers: string;
  readonly kontorX: number;
  readonly kontorY: number;
  readonly clipId: string;
  readonly metrics: IslandChartMetrics;
}

const MAX_CHART_CACHE = 64;
const chartCache = new Map<number, CachedChart>();

/** Marching-squares directed edge table (clockwise around filled region, 1..14). */
const MS_SEGMENTS: Readonly<Record<number, readonly [number, number][]>> = {
  1: [[2, 3]],
  2: [[1, 2]],
  3: [[1, 3]],
  4: [[0, 1]],
  5: [
    [0, 1],
    [2, 3],
  ],
  6: [[0, 2]],
  7: [[0, 3]],
  8: [[3, 0]],
  9: [[2, 0]],
  10: [
    [3, 0],
    [1, 2],
  ],
  11: [[1, 0]],
  12: [[3, 1]],
  13: [[2, 1]],
  14: [[3, 2]],
};

function edgePoint(x: number, y: number, edge: number): Pt {
  switch (edge) {
    case 0:
      return { x: x + 0.5, y };
    case 1:
      return { x: x + 1, y: y + 0.5 };
    case 2:
      return { x: x + 0.5, y: y + 1 };
    default:
      return { x, y: y + 0.5 };
  }
}

/** Traces smooth closed SVG contour loops around tiles matching `pred`. */
export function traceContours(
  width: number,
  height: number,
  pred: (x: number, y: number) => boolean,
  toSvg: (x: number, y: number) => Pt,
): string {
  const sample = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && pred(x, y);

  // Half-integer coordinates in [-0.5 .. width + 0.5] pack cleanly into non-negative integers.
  const stride = width * 2 + 16;
  const pack = (p: Pt): number => (Math.round(p.y * 2) + 4) * stride + (Math.round(p.x * 2) + 4);
  const unpack = (key: number): Pt => {
    const yi = Math.floor(key / stride) - 4;
    const xi = (key % stride) - 4;
    return { x: xi / 2, y: yi / 2 };
  };

  const adj = new Map<number, Pt[]>();
  const addSeg = (a: Pt, b: Pt): void => {
    const key = pack(a);
    const list = adj.get(key);
    if (list) list.push(b);
    else adj.set(key, [b]);
  };

  for (let y = -1; y < height; y++) {
    for (let x = -1; x < width; x++) {
      const code =
        (sample(x, y) ? 8 : 0) |
        (sample(x + 1, y) ? 4 : 0) |
        (sample(x + 1, y + 1) ? 2 : 0) |
        (sample(x, y + 1) ? 1 : 0);
      const segs = MS_SEGMENTS[code];
      if (!segs) continue;
      for (const [e0, e1] of segs) {
        addSeg(edgePoint(x + 0.5, y + 0.5, e0), edgePoint(x + 0.5, y + 0.5, e1));
      }
    }
  }

  const maxSteps = Math.max(4096, width * height);
  const loops: Pt[][] = [];
  for (const [startKey, nexts] of adj) {
    while (nexts.length > 0) {
      const first = nexts.pop()!;
      const startPt = unpack(startKey);
      const loop: Pt[] = [startPt, first];
      let cur = first;
      let guard = 0;
      while (pack(cur) !== startKey && guard < maxSteps) {
        guard++;
        const branch = adj.get(pack(cur));
        if (!branch || branch.length === 0) break;
        const next = branch.pop()!;
        loop.push(next);
        cur = next;
      }
      if (loop.length >= 4) {
        loop.pop(); // duplicate closing vertex
        loops.push(simplifyLoop(loop));
      }
    }
  }

  return loops
    .filter((loop) => loop.length >= 3)
    .map((loop) => smoothLoopPath(loop.map((p) => toSvg(p.x, p.y))))
    .join(" ");
}

/** Removes strictly collinear points along horizontal/vertical runs for crisp compact curves. */
function simplifyLoop(pts: Pt[]): Pt[] {
  const n = pts.length;
  if (n < 5) return pts;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const cur = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const cross = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x);
    if (Math.abs(cross) > 1e-4) out.push(cur);
  }
  return out.length >= 3 ? out : pts;
}

function r1(n: number): string {
  return n.toFixed(1);
}

/** Quadratic midpoint Bézier smoothing produces an organic hand-inked coastline. */
function smoothLoopPath(pts: Pt[]): string {
  const n = pts.length;
  const last = pts[n - 1]!;
  const first = pts[0]!;
  const mx0 = (last.x + first.x) / 2;
  const my0 = (last.y + first.y) / 2;
  const parts: string[] = [`M${r1(mx0)} ${r1(my0)}`];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const mx = (p.x + next.x) / 2;
    const my = (p.y + next.y) / 2;
    parts.push(`Q${r1(p.x)} ${r1(p.y)} ${r1(mx)} ${r1(my)}`);
  }
  parts.push("Z");
  return parts.join("");
}

function isLandTerrain(terrain: TerrainType | undefined): boolean {
  return terrain === "sand" || terrain === "grass" || terrain === "forest";
}

function isMeadowTerrain(terrain: TerrainType | undefined): boolean {
  return terrain === "grass" || terrain === "forest";
}

function isWaterTerrain(terrain: TerrainType | undefined): boolean {
  return terrain === "deep_water" || terrain === "shallow_water";
}

function buildChart(seed: number): CachedChart {
  const island: GeneratedIsland = generateIsland(seed);
  const { width, height, tiles, kontorPos } = island;
  const terrainAt = (x: number, y: number): TerrainType | undefined =>
    x >= 0 && y >= 0 && x < width && y < height ? tiles[y * width + x]?.terrain : undefined;

  // Frame the actual island + shoals cleanly within the chart viewport and tally survey metrics in one pass.
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  let landTiles = 0;
  let meadowTiles = 0;
  let forestTiles = 0;
  let sandTiles = 0;
  let coastTiles = 0;
  for (const t of tiles) {
    if (t.terrain !== "deep_water") {
      if (t.x < minX) minX = t.x;
      if (t.x > maxX) maxX = t.x;
      if (t.y < minY) minY = t.y;
      if (t.y > maxY) maxY = t.y;
    }
    if (t.terrain === "sand" || t.terrain === "grass" || t.terrain === "forest") {
      landTiles++;
      if (t.terrain === "grass") meadowTiles++;
      else if (t.terrain === "forest") forestTiles++;
      else sandTiles++;
      if (
        isWaterTerrain(terrainAt(t.x - 1, t.y)) ||
        isWaterTerrain(terrainAt(t.x + 1, t.y)) ||
        isWaterTerrain(terrainAt(t.x, t.y - 1)) ||
        isWaterTerrain(terrainAt(t.x, t.y + 1))
      ) {
        coastTiles++;
      }
    }
  }
  if (minX > maxX) {
    minX = 0;
    maxX = width - 1;
    minY = 0;
    maxY = height - 1;
  }
  const metrics: IslandChartMetrics = {
    width,
    height,
    landTiles,
    meadowTiles,
    forestTiles,
    sandTiles,
    coastTiles,
    forestPct: landTiles > 0 ? Math.round((forestTiles / landTiles) * 100) : 0,
  };

  const spanX = Math.max(12, maxX - minX + 1);
  const spanY = Math.max(12, maxY - minY + 1);
  const scale = Math.min(168 / spanX, 122 / spanY);
  const midX = (minX + maxX + 1) / 2;
  const midY = (minY + maxY + 1) / 2;
  const centerSvgX = 140;
  const centerSvgY = 78;

  const toSvg = (tx: number, ty: number): Pt => ({
    x: centerSvgX + (tx - midX) * scale,
    y: centerSvgY + (ty - midY) * scale,
  });

  const shoalPath = traceContours(
    width,
    height,
    (x, y) => terrainAt(x, y) !== "deep_water",
    toSvg,
  );
  const landPath = traceContours(
    width,
    height,
    (x, y) => isLandTerrain(terrainAt(x, y)),
    toSvg,
  );
  const meadowPath = traceContours(
    width,
    height,
    (x, y) => isMeadowTerrain(terrainAt(x, y)),
    toSvg,
  );
  const forestPath = traceContours(
    width,
    height,
    (x, y) => terrainAt(x, y) === "forest",
    toSvg,
  );

  // Deterministic, evenly distributed pine tree clusters across all forest groves.
  let rng = (seed ^ 0x51a7c3) | 0;
  const rand = (): number => {
    const r = nextRandom(rng);
    rng = r.nextState;
    return r.value;
  };

  const forestCandidates: Pt[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (terrainAt(x, y) === "forest") forestCandidates.push({ x, y });
    }
  }
  for (let i = forestCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = forestCandidates[i]!;
    forestCandidates[i] = forestCandidates[j]!;
    forestCandidates[j] = tmp;
  }

  const trees: string[] = [];
  const placedTrees: Pt[] = [];
  for (const tile of forestCandidates) {
    if (placedTrees.length >= 28) break;
    const p = toSvg(tile.x + 0.5 + (rand() - 0.5) * 0.45, tile.y + 0.5 + (rand() - 0.5) * 0.45);
    if (placedTrees.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 7.2)) continue;
    placedTrees.push(p);
    const h = 4.6 + rand() * 1.4;
    const w = 2.3 + rand() * 0.5;
    trees.push(
      `<path d="M${r1(p.x)} ${r1(p.y - h)} L${r1(p.x - w)} ${r1(p.y)} L${r1(p.x + w)} ${r1(p.y)} Z" fill="#4f6c43" fill-opacity="0.72"/>`,
    );
  }

  // Engraved deep-water wave strokes away from shoals and compass rose.
  const waves: string[] = [];
  const placedWaves: Pt[] = [];
  for (let i = 0; i < 65 && placedWaves.length < 11; i++) {
    const tx = Math.floor(rand() * width);
    const ty = Math.floor(rand() * height);
    if (terrainAt(tx, ty) !== "deep_water") continue;
    if (
      terrainAt(tx - 1, ty) !== "deep_water" ||
      terrainAt(tx + 1, ty) !== "deep_water" ||
      terrainAt(tx, ty - 1) !== "deep_water" ||
      terrainAt(tx, ty + 1) !== "deep_water"
    ) {
      continue;
    }
    const p = toSvg(tx + 0.5, ty + 0.5);
    if (p.x < 16 || p.x > VIEW_W - 18 || p.y < 16 || p.y > VIEW_H - 18) continue;
    if (Math.hypot(p.x - COMPASS_X, p.y - COMPASS_Y) < 28) continue;
    if (p.x > 188 && p.y > 136) continue; // scale bar area
    if (placedWaves.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 22)) continue;
    placedWaves.push(p);
    waves.push(
      `<path d="M${r1(p.x - 6)} ${r1(p.y)} q3-2.2 6 0 t6 0" fill="none" stroke="#2f6670" stroke-width="0.9" stroke-linecap="round" stroke-opacity="0.34"/>`,
    );
  }

  // Exact Kontor harbor anchor point and approaching trade lane from the nearer open sea edge.
  const kontorSvg = toSvg(kontorPos.x + 1.5, kontorPos.y + 1.6);
  const routeStartX = Math.max(66, Math.min(VIEW_W - 36, kontorSvg.x + (kontorSvg.x < 140 ? 22 : -22)));
  const approachFromNorth = kontorSvg.y < centerSvgY - 12;
  const routePath = approachFromNorth
    ? `M${r1(routeStartX)} ${FRAME_Y} Q${r1((routeStartX + kontorSvg.x) / 2)} ${r1(
        kontorSvg.y - 22,
      )} ${r1(kontorSvg.x)} ${r1(kontorSvg.y - 4.5)}`
    : `M${r1(routeStartX)} ${FRAME_Y + FRAME_H} Q${r1((routeStartX + kontorSvg.x) / 2)} ${r1(
        kontorSvg.y + 22,
      )} ${r1(kontorSvg.x)} ${r1(kontorSvg.y + 4.5)}`;

  // Faint portolan rhumb lines radiating from the compass rose.
  const rhumbAngles = [-75, -52, -30, -10, 12];
  const rhumbs = rhumbAngles
    .map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const x2 = COMPASS_X + Math.cos(rad) * 260;
      const y2 = COMPASS_Y + Math.sin(rad) * 260;
      return `<line x1="${COMPASS_X}" y1="${COMPASS_Y}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="#5c4932" stroke-width="0.55" stroke-opacity="0.18"/>`;
    })
    .join("");

  // Cartographic border ticks.
  const ticks: string[] = [];
  for (let x = 30; x < VIEW_W - 20; x += 26) {
    ticks.push(
      `<line x1="${x}" y1="${FRAME_Y}" x2="${x}" y2="${FRAME_Y + 3.5}" stroke="#5b4528" stroke-width="0.8" stroke-opacity="0.55"/>`,
      `<line x1="${x}" y1="${FRAME_Y + FRAME_H}" x2="${x}" y2="${FRAME_Y + FRAME_H - 3.5}" stroke="#5b4528" stroke-width="0.8" stroke-opacity="0.55"/>`,
    );
  }
  for (let y = 28; y < VIEW_H - 20; y += 26) {
    ticks.push(
      `<line x1="${FRAME_X}" y1="${y}" x2="${FRAME_X + 3.5}" y2="${y}" stroke="#5b4528" stroke-width="0.8" stroke-opacity="0.55"/>`,
      `<line x1="${FRAME_X + FRAME_W}" y1="${y}" x2="${FRAME_X + FRAME_W - 3.5}" y2="${y}" stroke="#5b4528" stroke-width="0.8" stroke-opacity="0.55"/>`,
    );
  }

  const clipId = `hk-atlas-clip-${Math.abs(seed)}`;
  const baseLayers = `
    <defs>
      <clipPath id="${clipId}"><rect x="${FRAME_X + 2}" y="${FRAME_Y + 2}" width="${FRAME_W - 4}" height="${FRAME_H - 4}" rx="4"/></clipPath>
    </defs>
    <rect x="0" y="0" width="${VIEW_W}" height="${VIEW_H}" fill="#cfe0dc"/>
    <g clip-path="url(#${clipId})">
      <rect x="${FRAME_X}" y="${FRAME_Y}" width="${FRAME_W}" height="${FRAME_H}" fill="#d6e5e0"/>
      <ellipse cx="140" cy="78" rx="116" ry="74" fill="#e5efe9" fill-opacity="0.48"/>
      <g stroke="#245f69" stroke-width="0.5" stroke-opacity="0.16">
        <line x1="92" y1="${FRAME_Y}" x2="92" y2="${FRAME_Y + FRAME_H}"/>
        <line x1="184" y1="${FRAME_Y}" x2="184" y2="${FRAME_Y + FRAME_H}"/>
        <line x1="${FRAME_X}" y1="58" x2="${FRAME_X + FRAME_W}" y2="58"/>
        <line x1="${FRAME_X}" y1="112" x2="${FRAME_X + FRAME_W}" y2="112"/>
      </g>
      ${rhumbs}
      ${waves.join("")}
      ${shoalPath ? `<path d="${shoalPath}" fill="#97beb9" fill-opacity="0.42" fill-rule="evenodd" stroke="#265f69" stroke-width="0.85" stroke-dasharray="3.2 2.4" stroke-opacity="0.62"/>` : ""}
      ${landPath ? `<path d="${landPath}" fill="none" stroke="#1f5862" stroke-width="3.6" stroke-opacity="0.14"/>` : ""}
      ${landPath ? `<path d="${landPath}" fill="#ebd9af" fill-rule="evenodd" stroke="#4d3720" stroke-width="1.35" stroke-linejoin="round"/>` : ""}
      ${meadowPath ? `<path d="${meadowPath}" fill="#c1cc95" fill-rule="evenodd" stroke="#7d8952" stroke-width="0.7" stroke-opacity="0.65"/>` : ""}
      ${forestPath ? `<path d="${forestPath}" fill="#7c9868" fill-opacity="0.72" fill-rule="evenodd"/>` : ""}
      ${trees.join("")}
      <path d="${routePath}" fill="none" stroke="#5a3f1d" stroke-width="1.15" stroke-dasharray="2.6 2.8" stroke-linecap="round" stroke-opacity="0.72"/>
      ${renderCompassRose()}
      ${renderScaleBar(scale)}
    </g>
    <rect x="${FRAME_X}" y="${FRAME_Y}" width="${FRAME_W}" height="${FRAME_H}" rx="5" fill="none" stroke="#6c5230" stroke-width="1.2"/>
    <rect x="${FRAME_X + 2.5}" y="${FRAME_Y + 2.5}" width="${FRAME_W - 5}" height="${FRAME_H - 5}" rx="3.5" fill="none" stroke="#a87b32" stroke-width="0.65" stroke-opacity="0.7"/>
    ${ticks.join("")}
  `;

  return { baseLayers, kontorX: kontorSvg.x, kontorY: kontorSvg.y, clipId, metrics };
}

function renderCompassRose(): string {
  return `
    <g transform="translate(${COMPASS_X} ${COMPASS_Y})" opacity="0.85">
      <circle r="13.5" fill="#f7eed8" fill-opacity="0.72" stroke="#6d5231" stroke-width="0.85"/>
      <circle r="10.8" fill="none" stroke="#a87b32" stroke-width="0.55" stroke-dasharray="1.6 1.6"/>
      <polygon points="0,-10.5 2,-2 10.5,0 2,2 0,10.5 -2,2 -10.5,0 -2,-2" fill="#e6cfa0" stroke="#4e381f" stroke-width="0.6"/>
      <polygon points="0,-10.5 2,-2 0,0" fill="#1b4b54"/>
      <polygon points="0,10.5 -2,2 0,0" fill="#4e381f"/>
      <polygon points="10.5,0 2,2 0,0" fill="#4e381f"/>
      <polygon points="-10.5,0 -2,-2 0,0" fill="#1b4b54"/>
      <polygon points="6,-6 1.2,0 0,-1.2" fill="#8b6226"/>
      <polygon points="-6,6 -1.2,0 0,1.2" fill="#8b6226"/>
      <polygon points="6,6 0,1.2 1.2,0" fill="#8b6226"/>
      <polygon points="-6,-6 0,-1.2 -1.2,0" fill="#8b6226"/>
      <circle r="1.7" fill="#c0913f" stroke="#4e381f" stroke-width="0.5"/>
      <text x="0" y="-15.2" text-anchor="middle" font-family="Georgia, serif" font-size="6.8" font-weight="700" fill="#3a2a17">N</text>
    </g>`;
}

/** Map tiles per chart sea mile; the scale bar always spans whole sea miles. */
const TILES_PER_SEA_MILE = 12;
const SCALE_BAR_MIN = 24;
const SCALE_BAR_RIGHT = 236;

/**
 * True scale bar: charts are framed to fit the island, so a larger island draws each
 * tile smaller and the bar needs more sea miles to stay readable.
 */
function renderScaleBar(pxPerTile: number): string {
  const mile = TILES_PER_SEA_MILE * pxPerTile;
  const miles = Math.max(1, Math.ceil(SCALE_BAR_MIN / mile));
  const length = miles * mile;
  const third = length / 3;
  return `
    <g transform="translate(${r1(SCALE_BAR_RIGHT - length)} 144)" opacity="0.78">
      <rect x="0" y="0" width="${r1(third)}" height="3.2" fill="#4e381f"/>
      <rect x="${r1(third)}" y="0" width="${r1(third)}" height="3.2" fill="#f8efdc" stroke="#4e381f" stroke-width="0.55"/>
      <rect x="${r1(2 * third)}" y="0" width="${r1(third)}" height="3.2" fill="#4e381f"/>
      <text x="${r1(length / 2)}" y="-2.2" text-anchor="middle" font-family="Georgia, serif" font-size="5.6" fill="#4e381f">${ATLAS_DE.nauticalMiles(miles)}</text>
    </g>`;
}

function renderHarborMarker(x: number, y: number, lit: boolean, current: boolean): string {
  const rx = r1(x);
  const ry = r1(y);
  if (lit) {
    return `
      <g transform="translate(${rx} ${ry})">
        <circle r="14" fill="#f6d887" fill-opacity="0.32"/>
        <circle r="8.5" fill="#f2c45a" fill-opacity="0.48"/>
        <g stroke="#b87614" stroke-width="1.15" stroke-linecap="round">
          <line x1="0" y1="-11" x2="0" y2="-7.2"/>
          <line x1="0" y1="7.2" x2="0" y2="11"/>
          <line x1="-11" y1="0" x2="-7.2" y2="0"/>
          <line x1="7.2" y1="0" x2="11" y2="0"/>
          <line x1="-7.6" y1="-7.6" x2="-5" y2="-5"/>
          <line x1="5" y1="5" x2="7.6" y2="7.6"/>
          <line x1="7.6" y1="-7.6" x2="5" y2="-5"/>
          <line x1="-5" y1="5" x2="-7.6" y2="7.6"/>
        </g>
        <circle r="4.8" fill="#fff7da" stroke="#9e620c" stroke-width="1.3"/>
        <circle r="2.2" fill="#d98c1c"/>
      </g>`;
  }
  const fill = current ? "#1b4b54" : "#8b3f2b";
  const ring = current ? "#e8c77d" : "#fdf8ec";
  return `
    <g transform="translate(${rx} ${ry})">
      <circle r="6.8" fill="${fill}" fill-opacity="0.22"/>
      <circle r="4.2" fill="${fill}" stroke="${ring}" stroke-width="1.35"/>
      <circle r="1.4" fill="${ring}"/>
    </g>`;
}

function getCachedChart(seed: number): CachedChart {
  let cached = chartCache.get(seed);
  if (cached) {
    // Refresh recency for LRU eviction so repeatedly previewed seeds stay warm.
    chartCache.delete(seed);
    chartCache.set(seed, cached);
    return cached;
  }
  cached = buildChart(seed);
  chartCache.set(seed, cached);
  if (chartCache.size > MAX_CHART_CACHE) {
    const oldest = chartCache.keys().next().value;
    if (oldest !== undefined) chartCache.delete(oldest);
  }
  return cached;
}

export interface IslandChartOptions {
  readonly lit: boolean;
  readonly locked: boolean;
  readonly current: boolean;
  readonly alt: string;
  readonly className?: string;
}

/** Returns cached terrain survey metrics derived from `generateIsland(seed)` without regenerating. */
export function getIslandChartMetrics(seed: number): IslandChartMetrics {
  return getCachedChart(seed).metrics;
}

/** Renders a cached hand-drawn SVG nautical chart for the given island seed. */
export function renderIslandChart(seed: number, opts: IslandChartOptions): string {
  const chart = getCachedChart(seed);
  const marker = opts.locked ? "" : renderHarborMarker(chart.kontorX, chart.kontorY, opts.lit, opts.current);
  const veil = opts.locked
    ? `<rect x="${FRAME_X + 2}" y="${FRAME_Y + 2}" width="${FRAME_W - 4}" height="${FRAME_H - 4}" rx="4" fill="#d7ceb9" fill-opacity="0.46"/>`
    : "";
  const cls = opts.className ? `atlas-chart-svg ${opts.className}` : "atlas-chart-svg";
  return `<svg class="${escapeHtml(cls)}" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="img" aria-label="${escapeHtml(
    opts.alt,
  )}" focusable="false">${chart.baseLayers}${marker}${veil}</svg>`;
}
