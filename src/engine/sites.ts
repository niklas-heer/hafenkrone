import { serviceCoverage, within } from "./coverage.ts";
import { streetNetwork, streetBonus } from "./streetNetwork.ts";
import { BUILDING_DEFS, FESTIVAL_MIN_HOUSES } from "./buildings.ts";
import { gardenGain, gardenPlanner, isGarden } from "./gardens.ts";
import { PATH_COST, buildingCenter, getBuildingAccessTiles, getTile, isLandTile } from "./pathfinding.ts";
import { canPlaceBuilding, territoryCoverage, woodcutterEfficiency } from "./simulation.ts";
import type { Building, BuildingType, GameState, GridPos } from "./types.ts";

export type SiteGrade = "prime" | "fair" | "poor" | "blocked";
export type SiteReason =
  | "trees"
  | "access"
  | "cuts_route"
  | "service"
  | "expansion"
  | "homes"
  | "coast"
  | "delivery"
  | "supply"
  | "blocked";
export interface Site extends GridPos {
  grade: SiteGrade;
  reason: SiteReason;
  value: number;
}
interface Survey {
  /** Unique to this survey. A new layout always gets a new one. */
  key: string;
  sites: Map<number, Site>;
  best: Site | null;
}

function working(b: Building) {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}

/** Cost of stepping onto each tile. Zero is closed to carts. */
function stepCosts(s: GameState): Uint8Array {
  const roads = new Map<number, number>();
  for (const b of s.buildings) if (b.type === "road") roads.set(b.id, PATH_COST[b.roadKind ?? "dirt"]);
  const steps = new Uint8Array(s.tiles.length);
  for (let i = 0; i < steps.length; i++) {
    const t = s.tiles[i]!;
    if (isLandTile(t)) steps[i] = t.buildingId === null ? PATH_COST.ground : (roads.get(t.buildingId) ?? 0);
  }
  return steps;
}

// Weighted distance from every working depot in one flood, including roads.
// A planning estimate: future buildings can still close off a street.
function haulDistances(s: GameState, steps: Uint8Array, hubs: Building[], avoid?: GridPos, size = 0) {
  const width = s.mapWidth;
  const dist = new Int32Array(steps.length).fill(10000);
  const queue: number[][] = [];
  const visit = (x: number, y: number, cost: number) => {
    if (avoid && x >= avoid.x && x < avoid.x + size && y >= avoid.y && y < avoid.y + size) return;
    if (x < 0 || y < 0 || x >= width || y >= s.mapHeight) return;
    const i = y * width + x;
    const step = steps[i]!;
    if (!step) return;
    const d = cost + step;
    if (dist[i]! <= d || d > 72 * PATH_COST.dirt) return;
    dist[i] = d;
    (queue[d] ??= []).push(i);
  };
  for (const hub of hubs) for (const p of getBuildingAccessTiles(s, hub)) visit(p.x, p.y, 0);
  for (let d = 0; d < queue.length; d++)
    for (const i of queue[d] ?? []) {
      if (dist[i] !== d) continue; // A cheaper way was found since.
      const x = i % width;
      const y = (i - x) / width;
      visit(x - 1, y, d);
      visit(x + 1, y, d);
      visit(x, y - 1, d);
      visit(x, y + 1, d);
    }
  return dist.map((d) => (d === 10000 ? d : Math.ceil(d / PATH_COST.dirt)));
}

// Everything a survey depends on, kept as plain numbers. The HUD and renderer
// ask again on every refresh, so checking them must not allocate.
interface Snapshot {
  type: BuildingType;
  movingId: number | null | undefined;
  gardenHome: number | undefined;
  festivals: boolean;
  discoveries: string[];
  layout: Float64Array;
  survey: Survey;
}
const cache = new WeakMap<GameState, Snapshot>();
let surveys = 0;

const hadFestival = (s: GameState, type: BuildingType) => type === "house" && !!s.stats.festivals;
// Completion is separate: a burning market keeps its territory, a rebuilding one does not.
const condition = (b: Building) =>
  (working(b) ? 1 : 0) + (b.buildProgress >= 100 ? 2 : 0) + (b.roadKind === "stone" ? 4 : 0);

function layoutOf(s: GameState): Float64Array {
  const layout = new Float64Array(s.buildings.length * 4);
  let i = 0;
  for (const b of s.buildings) {
    layout[i++] = b.id;
    layout[i++] = b.x;
    layout[i++] = b.y;
    layout[i++] = condition(b);
  }
  return layout;
}

function unchanged(s: GameState, { discoveries, layout }: Snapshot): boolean {
  if (layout.length !== s.buildings.length * 4 || discoveries.length !== (s.discoveries?.length ?? 0)) return false;
  for (let i = 0; i < discoveries.length; i++) if (discoveries[i] !== s.discoveries![i]) return false;
  let i = 0;
  for (const b of s.buildings) {
    if (layout[i] !== b.id || layout[i + 1] !== b.x || layout[i + 2] !== b.y || layout[i + 3] !== condition(b))
      return false;
    i += 4;
  }
  return true;
}

/** One rating per possible footprint anchor. Money never changes the map. */
export function surveySites(s: GameState, type: BuildingType, movingId?: number | null, gardenHome?: number): Survey {
  const previous = cache.get(s);
  if (
    previous &&
    previous.type === type &&
    previous.movingId === movingId &&
    previous.gardenHome === gardenHome &&
    previous.festivals === hadFestival(s, type) &&
    unchanged(s, previous)
  )
    return previous.survey;
  const source =
    type === "house" && movingId != null ? s.buildings.find((b) => b.id === movingId && b.type === "house") : null;
  const original = s;
  if (source) {
    // Evaluate the vacated plot as well, including one-tile nudges.
    s = {
      ...s,
      buildings: s.buildings.filter((b) => b !== source),
      tiles: s.tiles.map((t) => (t.buildingId === movingId ? { ...t, buildingId: null } : t)),
    };
  }
  const def = BUILDING_DEFS[type];
  const fp = def.footprint;
  const houses = s.buildings.filter((b) => b.type === "house").map(buildingCenter);
  const served = serviceCoverage(s, type);
  const uncovered = houses.filter((p) => !served(p.x, p.y));
  const territory = territoryCoverage(s);
  const comforts =
    type === "house"
      ? [
          serviceCoverage(s, "market", "kontor"),
          serviceCoverage(s, "chapel"),
          serviceCoverage(s, "fire_station"),
          serviceCoverage(s, "healer"),
        ]
      : [];
  const steps = stepCosts(s);
  const hubs = s.buildings.filter((b) => working(b) && BUILDING_DEFS[b.type].maxCarts);
  const suppliers = s.buildings.filter(
    (b) => working(b) && def.consumes && BUILDING_DEFS[b.type].produces === def.consumes,
  );
  const fromSupplier = suppliers.length ? haulDistances(s, steps, suppliers) : null;
  const amenities = (["tavern", "guildhall"] as const).filter(
    (service) => type === "house" && s.buildings.some((b) => b.type === service && working(b)),
  ).map((service) => serviceCoverage(s, service));
  const unserved = amenities.filter((reaches) => !houses.some((h) => reaches(h.x, h.y)));
  const guests = unserved.length ? unserved : amenities;
  const nearFestival = amenities.length > 0 && !s.stats.festivals && houses.filter(h => amenities.some((reaches) => reaches(h.x, h.y))).length < FESTIVAL_MIN_HOUSES;
  const connection = type === "house" ? streetNetwork(s) : null;
  const planGarden = isGarden(type) ? gardenPlanner(s, type) : null;
  const gardenScores = new Map<Site, number>();
  let bestGain = 0;
  const distances = haulDistances(s, steps, hubs);
  // Leave room for a street between neighbouring plots. Otherwise a sequence
  // of individually good suggestions can wall off the entire harbour.
  const buildings = new Set(s.buildings.filter((b) => b.type !== "road").map((b) => b.id));
  const sites = new Map<number, Site>();
  const candidates: { site: Site; score: number }[] = [];
  for (const tile of s.tiles) {
    if (!isLandTile(tile) || tile.buildingId !== null) continue;
    const { x, y } = tile;
    const check = canPlaceBuilding(s, type, x, y, territory);
    const i = y * s.mapWidth + x;
    if (!check.ok && !check.reason.startsWith("not_enough_")) {
      sites.set(i, { x, y, grade: "blocked", reason: "blocked", value: 0 });
      continue;
    }
    const cx = x + (fp - 1) / 2,
      cy = y + (fp - 1) / 2;
    const distance = (p: GridPos) => Math.hypot(p.x - cx, p.y - cy);
    let cost = 10000;
    let inputCost = 10000;
    for (let n = 0; n < fp; n++) {
      for (const t of [
        getTile(s, x - 1, y + n),
        getTile(s, x + fp, y + n),
        getTile(s, x + n, y - 1),
        getTile(s, x + n, y + fp),
      ]) {
        if (t) {
          const index = t.y * s.mapWidth + t.x;
          cost = Math.min(cost, distances[index]!);
          if (fromSupplier) inputCost = Math.min(inputCost, fromSupplier[index]!);
        }
      }
    }
    let grade: SiteGrade = cost <= 18 ? "prime" : cost <= 36 ? "fair" : "poor";
    let reason: SiteReason = "delivery";
    let value = cost;
    let gain = 0;
    if (type === "woodcutter") {
      value = Math.round(woodcutterEfficiency(s, x, y) * 100);
      reason = "trees";
      grade = value >= 75 ? "prime" : value >= 45 ? "fair" : "poor";
    } else if (type === "house") {
      reason = "homes";
      value = 0;
      for (const reaches of comforts) if (reaches(cx, cy)) value++;
      grade = value >= 2 ? "prime" : value ? "fair" : "poor";
    } else if (type === "market" || type === "observatory") {
      reason = "expansion";
      value = Math.round(Math.min(99, ...hubs.map((b) => distance(buildingCenter(b)))));
      grade = value >= 11 ? "prime" : value >= 6 ? "fair" : "poor";
    } else if (planGarden) {
      // Parks only reach a few homes, so rate the boost itself, not a share of the town.
      const impact = planGarden(tile);
      if (gardenHome !== undefined && !impact.ids.includes(gardenHome)) continue;
      reason = "service";
      value = impact.improved;
      gain = gardenGain(impact);
      grade = value ? "fair" : "poor";
    } else if (def.serviceRadius) {
      reason = "service";
      value = 0;
      for (const p of uncovered) if (within(p.x - cx, p.y - cy, def.serviceRadius)) value++;
      grade = value >= Math.max(1, Math.ceil(uncovered.length * 0.65)) ? "prime" : value ? "fair" : "poor";
    } else if (type === "fishery") {
      reason = "coast";
      grade = cost <= 21 ? "prime" : cost <= 42 ? "fair" : "poor";
    } else if (def.consumes && suppliers.length) {
      reason = "supply";
      value = Math.round(Math.min(...suppliers.map((b) => distance(buildingCenter(b)))));
      grade = value <= 7 && cost <= 30 ? "prime" : value <= 14 && cost <= 45 ? "fair" : "poor";
    }
    if (cost === 10000 && (def.produces || type === "house")) {
      grade = "poor";
      reason = "access";
      value = 0;
    }
    const site = { x, y, grade, reason, value };
    sites.set(i, site);
    if (gain) {
      gardenScores.set(site, gain);
      if (cost < 10000) bestGain = Math.max(bestGain, gain);
    }
    const merit =
      reason === "trees" || reason === "homes" || reason === "service" || reason === "expansion" ? value : -value;
    let adjoining = false;
    for (let dy = -1; dy <= fp && !adjoining; dy++)
      for (let dx = -1; dx <= fp; dx++) {
        if (buildings.has(getTile(s, x + dx, y + dy)?.buildingId ?? -1)) {
          adjoining = true;
          break;
        }
      }
    // When a service has no neighbours yet, suggest the first home in its catchment.
    const nearby = guests.some((reaches) => reaches(cx, cy));
    const serviceBonus = nearby && cost < 10000 ? (unserved.length || nearFestival ? 2200 : 180) : 0;
    const score =
      (connection ? streetBonus(connection(tile)) * 10 : 0) +
      serviceBonus +
      (grade === "prime" ? 2000 : grade === "fair" ? 1000 : 0) +
      merit +
      // Two more homes outweigh the penalty for touching a neighbour.
      gain * 40 -
      (fromSupplier ? Math.min(inputCost, 72) * 0.7 : 0) -
      cost * 0.08 -
      (adjoining ? 160 : 0);
    if ((cost < 10000 || def.influenceRadius) && (x !== source?.x || y !== source?.y))
      candidates.push({ site, score });
  }

  // Compare reachable plots by actual satisfaction gained. A single completed
  // trio can be the best spot in a hamlet, but only a fringe plot in a city.
  if (bestGain > 0) {
    for (const [site, gain] of gardenScores) {
      if (gain >= bestGain * 0.75) site.grade = "prime";
    }
    for (const candidate of candidates) if (candidate.site.grade === "prime") candidate.score += 1000;
  }

  // On narrow headlands a single building can isolate a whole district. Test
  // ranked suggestions with their footprint removed from the walkable grid.
  const deliveries = s.buildings
    .filter((b) => BUILDING_DEFS[b.type].produces || b.type === "house")
    .map((b) => getBuildingAccessTiles(s, b).map((p) => p.y * s.mapWidth + p.x))
    .filter((tiles) => tiles.some((i) => distances[i]! < 10000));
  let best: Site | null = null;
  let fallback: Site | null = null;
  // In dense towns the nearest 32 candidates can all block the same alley.
  // Sample the rest too, keeping the worst case bounded on large maps.
  candidates.sort((a,b) => b.score - a.score);
  const stride = Math.max(1, Math.ceil((candidates.length - 32) / 16));
  for (let rank = 0; rank < candidates.length; rank += rank < 32 ? 1 : stride) {
    const {site} = candidates[rank]!;
    if (type !== "road") {
      const after = haulDistances(s, steps, hubs, site, fp);
      // A headland can be reached through the proposed footprint alone.
      // Check the future entrance and the actual service radius as well.
      const stranded = def.produces && (
        !hubs.some(hub => {
          const c = buildingCenter(hub);
          return Math.hypot(site.x + (fp-1)/2 - c.x, site.y + (fp-1)/2 - c.y)
            <= (BUILDING_DEFS[hub.type].serviceRadius ?? 16);
        }) ||
        !getBuildingAccessTiles(s, {type, x:site.x, y:site.y})
          .some(p => after[p.y * s.mapWidth + p.x]! < 10000)
      );
      if (stranded || deliveries.some((tiles) => !tiles.some((i) => after[i]! < 10000))) {
        site.grade = "poor";
        site.reason = stranded ? "access" : "cuts_route";
        continue;
      }
      // Preserve room for later plots. A peninsula may have only a single exit.
      let lost = 0;
      for (let i = 0; i < after.length; i++) if (after[i] === 10000 && distances[i]! <= 54) lost++;
      if (lost > fp * fp + (planGarden ? 0 : 6)) {
        fallback ??= site;
        continue;
      }
    }
    best = site;
    break;
  }
  const survey = { key: `${type}#${++surveys}`, sites, best: best ?? fallback };
  cache.set(original, {
    type,
    movingId,
    gardenHome,
    festivals: hadFestival(original, type),
    discoveries: [...(original.discoveries ?? [])],
    layout: layoutOf(original),
    survey,
  });
  return survey;
}
