import { streetNetwork, streetBonus } from "./streetNetwork.ts";
import { BUILDING_DEFS, FESTIVAL_MIN_HOUSES } from "./buildings.ts";
import { gardenGain, gardenPlanner, isGarden } from "./gardens.ts";
import { PATH_COST, buildingCenter, getBuildingAccessTiles, getTile, isLandTile } from "./pathfinding.ts";
import { canPlaceBuilding, isCoveredBy, isCoveredByMarketOrKontor, woodcutterEfficiency } from "./simulation.ts";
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
  key: string;
  sites: Map<number, Site>;
  best: Site | null;
}

function working(b: Building) {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}

// Weighted distance from every working depot in one flood, including roads.
// A planning estimate: future buildings can still close off a street.
function haulDistances(s: GameState, hubs: Building[], avoid?: GridPos, size = 0) {
  const dist = new Int32Array(s.tiles.length).fill(10000);
  const roads = new Map(
    s.buildings.filter((b) => b.type === "road").map((b) => [b.id, PATH_COST[b.roadKind ?? "dirt"]]),
  );
  const queue: number[][] = [];
  const visit = (x: number, y: number, cost: number) => {
    if (avoid && x >= avoid.x && x < avoid.x + size && y >= avoid.y && y < avoid.y + size) return;
    const t = getTile(s, x, y);
    if (!t || !isLandTile(t) || (t.buildingId !== null && !roads.has(t.buildingId))) return;
    const i = y * s.mapWidth + x;
    const d = cost + (t.buildingId === null ? PATH_COST.ground : roads.get(t.buildingId)!);
    if (dist[i]! <= d || d > 72 * PATH_COST.dirt) return;
    dist[i] = d;
    (queue[d] ??= []).push(i);
  };
  for (const hub of hubs) for (const p of getBuildingAccessTiles(s, hub)) visit(p.x, p.y, 0);
  for (let d = 0; d < queue.length; d++)
    for (const i of queue[d] ?? []) {
      const { x, y } = s.tiles[i]!;
      visit(x - 1, y, d);
      visit(x + 1, y, d);
      visit(x, y - 1, d);
      visit(x, y + 1, d);
    }
  return dist.map((d) => (d === 10000 ? d : Math.ceil(d / PATH_COST.dirt)));
}

const cache = new WeakMap<GameState, Survey>();

/** One rating per possible footprint anchor. Money never changes the map. */
export function surveySites(s: GameState, type: BuildingType, movingId?: number | null, gardenHome?: number): Survey {
  const key = [
    type,
    movingId,
    gardenHome,
    type === "house" && !!s.stats.festivals,
    s.discoveries?.join(),
    ...s.buildings.map((b) => `${b.id}:${b.x},${b.y}:${Number(working(b))}${b.roadKind === "stone" ? "s" : ""}`),
  ].join("|");
  const previous = cache.get(s);
  if (previous?.key === key) return previous;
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
  const uncovered = houses.filter((p) => !isCoveredBy(s, p.x, p.y, type));
  const hubs = s.buildings.filter((b) => working(b) && BUILDING_DEFS[b.type].maxCarts);
  const suppliers = s.buildings.filter(
    (b) => working(b) && def.consumes && BUILDING_DEFS[b.type].produces === def.consumes,
  );
  const fromSupplier = suppliers.length ? haulDistances(s, suppliers) : null;
  const amenities = (["tavern", "guildhall"] as const).filter(
    (service) => type === "house" && s.buildings.some((b) => b.type === service && working(b)),
  );
  const unserved = amenities.filter((service) => !houses.some((h) => isCoveredBy(s, h.x, h.y, service)));
  const nearFestival = amenities.length > 0 && !s.stats.festivals && houses.filter(h => amenities.some(a=>isCoveredBy(s,h.x,h.y,a))).length < FESTIVAL_MIN_HOUSES;
  const connection = type === "house" ? streetNetwork(s) : null;
  const planGarden = isGarden(type) ? gardenPlanner(s, type) : null;
  const gardenScores = new Map<Site, number>();
  let bestGain = 0;
  const distances = haulDistances(s, hubs);
  // Leave room for a street between neighbouring plots. Otherwise a sequence
  // of individually good suggestions can wall off the entire harbour.
  const buildings = new Set(s.buildings.filter((b) => b.type !== "road").map((b) => b.id));
  const sites = new Map<number, Site>();
  const candidates: { site: Site; score: number }[] = [];
  for (const tile of s.tiles) {
    if (!isLandTile(tile) || tile.buildingId !== null) continue;
    const { x, y } = tile;
    const check = canPlaceBuilding(s, type, x, y);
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
      value =
        Number(isCoveredByMarketOrKontor(s, cx, cy)) +
        Number(isCoveredBy(s, cx, cy, "chapel")) +
        Number(isCoveredBy(s, cx, cy, "fire_station")) +
        Number(isCoveredBy(s, cx, cy, "healer"));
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
      value = uncovered.filter((p) => distance(p) <= def.serviceRadius!).length;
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
    const nearby = (unserved.length ? unserved : amenities).some((service) => isCoveredBy(s, cx, cy, service));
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
      const after = haulDistances(s, hubs, site, fp);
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
  const survey = { key, sites, best: best ?? fallback };
  cache.set(original, survey);
  return survey;
}
