import { describe, expect, it } from "vitest";
import { currentGoal } from "../ui/advice.ts";
import { BUILDING_DEFS } from "./buildings.ts";
import { fulfillHarborOrder, getHarborStage, HARBOR_STAGE_COUNT } from "./harbor.ts";
import { generateIsland } from "./mapgen.ts";
import { merchantPosition } from "./merchantRoute.ts";
import { buildingCenter, getTile, isWaterTile } from "./pathfinding.ts";
import { deserializeGameState, serializeGameState } from "./save.ts";
import {
  canPlaceBuilding,
  createInitialState,
  extinguishFire,
  getKontor,
  isCoveredBy,
  isCoveredByMarketOrKontor,
  placeBuilding,
  setTaxLevel,
  stepSimulation,
  tradeWithMerchant,
  woodcutterEfficiency,
} from "./simulation.ts";
import type { BuildingType, GameState, GridPos, TerrainType } from "./types.ts";
import {
  ACHIEVEMENTS,
  achievementValue,
  emptyProgress,
  ISLANDS,
  mergeProgress,
  normalizeProgress,
  RANKS,
  rankFor,
  updateProgress,
  xpFor,
  type Progress,
} from "./voyages.ts";

function fnv(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

function terrainShare(seed: number): Record<TerrainType, number> {
  const island = generateIsland(seed);
  const counts: Record<TerrainType, number> = { deep_water: 0, shallow_water: 0, sand: 0, grass: 0, forest: 0 };
  for (const t of island.tiles) counts[t.terrain]++;
  const land = counts.sand + counts.grass + counts.forest;
  for (const k of Object.keys(counts) as TerrainType[]) counts[k] /= land;
  return counts;
}

/** Bounding box of land tiles: [width, height]. */
function landExtent(seed: number): [number, number] {
  const island = generateIsland(seed);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const t of island.tiles) {
    if (t.terrain === "deep_water" || t.terrain === "shallow_water") continue;
    minX = Math.min(minX, t.x);
    maxX = Math.max(maxX, t.x);
    minY = Math.min(minY, t.y);
    maxY = Math.max(maxY, t.y);
  }
  return [maxX - minX + 1, maxY - minY + 1];
}

// --- An advice-led player -------------------------------------------------------

const BUILD_CAP: Partial<Record<BuildingType, number>> = {
  woodcutter: 3,
  fishery: 3,
  sheep_farm: 3,
  weaver: 2,
  market: 3,
  chapel: 2,
  house: 30,
};

function spotsNearKontor(state: GameState, type: BuildingType): GridPos[] {
  const kontor = getKontor(state)!;
  const spots: GridPos[] = [];
  for (let radius = 1; radius <= 18; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const x = kontor.x + dx;
        const y = kontor.y + dy;
        if (canPlaceBuilding(state, type, x, y).ok) spots.push({ x, y });
      }
    }
  }
  return spots;
}

function bestSpot(state: GameState, type: BuildingType): GridPos | undefined {
  const spots = spotsNearKontor(state, type);
  const fp = BUILDING_DEFS[type].footprint;
  const center = (s: GridPos): GridPos => ({ x: s.x + (fp - 1) / 2, y: s.y + (fp - 1) / 2 });
  const score = (s: GridPos): number => {
    if (type === "woodcutter") return woodcutterEfficiency(state, s.x, s.y);
    if (type === "house") return isCoveredByMarketOrKontor(state, center(s).x, center(s).y) ? 1 : 0;
    if (type === "market" || type === "chapel") {
      const radius = BUILDING_DEFS[type].serviceRadius ?? 0;
      return state.buildings.filter((h) => {
        if (h.type !== "house") return false;
        const c = buildingCenter(h);
        const unserved = !isCoveredBy(state, c.x, c.y, type);
        return unserved && Math.hypot(c.x - center(s).x, c.y - center(s).y) <= radius;
      }).length;
    }
    return 0;
  };
  let best: GridPos | undefined;
  let bestScore = -Infinity;
  for (const s of spots) {
    const v = score(s);
    if (v > bestScore) {
      best = s;
      bestScore = v;
    }
  }
  return best;
}

function build(state: GameState, type: BuildingType): void {
  const same = state.buildings.filter((b) => b.type === type);
  if (same.some((b) => b.buildProgress < 100)) return;
  if (same.length >= (BUILD_CAP[type] ?? 1)) return;
  const spot = bestSpot(state, type);
  if (spot) placeBuilding(state, type, spot.x, spot.y);
}

/** Does exactly what the town advice suggests, like a newcomer following the Hafenbuch. */
function followAdvice(state: GameState): void {
  for (const b of state.buildings) if (b.onFire) extinguishFire(state, b.id);
  const advice = currentGoal(state).advice;
  const action = advice.action;
  if (action?.kind === "tool") build(state, action.tool);
  if (advice.code === "raise_satisfaction") setTaxLevel(state, "low");
  if (state.trader.phase === "docked") {
    if (advice.code === "need_tools") tradeWithMerchant(state, "buy", "tools", 5);
    if (advice.code === "deliver_order") fulfillHarborOrder(state);
  }
}

/** After the lighthouse: keep the town growing, serve every house and fill every order. */
function growTown(state: GameState): void {
  for (const b of state.buildings) if (b.onFire) extinguishFire(state, b.id);
  if (state.trader.phase === "docked") fulfillHarborOrder(state);
  const houses = state.buildings.filter((h) => h.type === "house" && h.buildProgress >= 100);
  for (const service of ["market", "chapel"] as const) {
    if (houses.some((h) => !isCoveredBy(state, buildingCenter(h).x, buildingCenter(h).y, service))) {
      build(state, service);
    }
  }
  const pop = state.stats.peakPopulation;
  for (const type of ["fishery", "sheep_farm", "weaver", "woodcutter"] as const) {
    if (state.buildings.filter((b) => b.type === type).length < 1 + Math.floor(pop / 40)) build(state, type);
  }
  build(state, "house");
}

function playToLighthouse(
  seed: number,
  progress: Progress,
  maxTicks = 9000,
): { state: GameState; progress: Progress } {
  const state = createInitialState(seed);
  let p = progress;
  for (let i = 0; i < maxTicks && getHarborStage(state) < HARBOR_STAGE_COUNT; i++) {
    followAdvice(state);
    stepSimulation(state);
    if (i % 40 === 0) p = updateProgress(p, state);
  }
  return { state, progress: updateProgress(p, state) };
}

// --- Tests ----------------------------------------------------------------------

describe("voyage islands", () => {
  it("lists five islands with fixed unique seeds and rising unlock costs", () => {
    expect(ISLANDS.map((i) => i.id)).toEqual(["heimat", "bucht", "wald", "riff", "krone"]);
    expect(ISLANDS.map((i) => i.unlockAt)).toEqual([0, 0, 50, 130, 240]);
    expect(ISLANDS[0]!.seed).toBe(1492);
    expect(new Set(ISLANDS.map((i) => i.seed)).size).toBe(ISLANDS.length);
    for (const island of ISLANDS.slice(1)) expect(island.seed).toBeGreaterThan(100000);
  });

  it("keeps the classic generator byte for byte", () => {
    const seeds = [0, 1, 2, 3, 7, 15, 28, 43, 255, 1492, 99999, -5];
    const dump = seeds.map((s) => JSON.stringify(generateIsland(s))).join("\n");
    expect(fnv(dump)).toBe("7f8c914a");
  });

  it("gives every named island its own silhouette and resources", () => {
    const [heimat, bucht, wald, riff, krone] = ISLANDS.map((i) => terrainShare(i.seed));
    const dumps = ISLANDS.map((i) => JSON.stringify(generateIsland(i.seed).tiles.map((t) => t.terrain)));
    expect(new Set(dumps).size).toBe(ISLANDS.length);

    // Wald is the woodland, Riff the sandy reef with little timber.
    for (const other of [heimat, bucht, riff, krone]) expect(wald!.forest).toBeGreaterThan(other!.forest);
    for (const other of [heimat, bucht, wald, krone]) {
      expect(riff!.forest).toBeLessThan(other!.forest);
      expect(riff!.sand).toBeGreaterThan(other!.sand);
    }
    // Bucht has the most open meadow for building.
    for (const other of [heimat, wald, riff, krone]) expect(bucht!.grass).toBeGreaterThan(other!.grass);

    // Riff is a long, low bank; Krone rises to three separate northern peaks.
    const [riffW, riffH] = landExtent(ISLANDS[3]!.seed);
    expect(riffW / riffH).toBeGreaterThan(1.5);
    const peakRows = (seed: number): number => {
      const island = generateIsland(seed);
      const land = (x: number, y: number): boolean => {
        const t = x >= 0 ? island.tiles[y * island.width + x] : undefined;
        return !!t && t.terrain !== "deep_water" && t.terrain !== "shallow_water";
      };
      let rows = 0;
      for (let y = 0; y < island.height / 2; y++) {
        let runs = 0;
        for (let x = 0; x < island.width; x++) if (land(x, y) && !land(x - 1, y)) runs++;
        if (runs >= 3) rows++;
      }
      return rows;
    };
    expect(peakRows(ISLANDS[4]!.seed)).toBeGreaterThanOrEqual(2);
    expect(peakRows(ISLANDS[0]!.seed)).toBe(0);
  });

  it("opens the Bucht harbor onto a sheltered bay with land on both sides", () => {
    const state = createInitialState(ISLANDS[1]!.seed);
    const kontor = getKontor(state)!;
    const y = kontor.y + 4;
    const row = (x: number): TerrainType | undefined => getTile(state, x, y)?.terrain;
    let west = false;
    let east = false;
    for (let d = 3; d <= 16; d++) {
      const w = row(kontor.x + 1 - d);
      const e = row(kontor.x + 1 + d);
      if (w === "grass" || w === "forest") west = true;
      if (e === "grass" || e === "forest") east = true;
    }
    expect(isWaterTile(getTile(state, kontor.x + 1, y))).toBe(true);
    expect(west && east).toBe(true);
  });

  for (const island of ISLANDS) {
    it(`gives ${island.id} a good start: woods, coast and a clear sea lane`, () => {
      const state = createInitialState(island.seed);
      const kontor = getKontor(state)!;
      expect(state.buildings.filter((b) => b.type === "road")).toHaveLength(4);

      const woodSpots = spotsNearKontor(state, "woodcutter");
      const bestWood = Math.max(...woodSpots.map((s) => woodcutterEfficiency(state, s.x, s.y)));
      expect(bestWood, "a full-speed woodcutter site").toBe(1);
      expect(spotsNearKontor(state, "fishery").length).toBeGreaterThan(3);
      expect(spotsNearKontor(state, "house").length).toBeGreaterThan(20);

      for (const phase of ["approaching", "departing"] as const) {
        for (let tick = 0; tick <= 48; tick++) {
          const p = merchantPosition(state, phase, tick / 48);
          const tile = getTile(state, Math.round(p.x), Math.round(p.y));
          expect(isWaterTile(tile), `${island.id} ${phase} tick ${tick} on ${tile?.terrain}`).toBe(true);
        }
      }
      // The ship docks south of the Kontor quay.
      const dock = merchantPosition(state, "approaching", 1);
      expect(dock.y).toBeGreaterThan(kontor.y + 2);
    });
  }

  it("lets an advice-led player light every lighthouse in unlock order and earn every rank's way", () => {
    let progress = emptyProgress();
    const report: string[] = [];
    for (const island of ISLANDS) {
      const xp = xpFor(progress);
      expect(xp, `${island.id} is unlocked when its turn comes`).toBeGreaterThanOrEqual(island.unlockAt);
      const run = playToLighthouse(island.seed, progress);
      report.push(`${island.id}@${run.state.tick}`);
      expect(getHarborStage(run.state), `${island.id} reached the lighthouse (${report.join(" ")})`).toBe(5);
      expect(run.progress.lit).toContain(island.id);
      // Advice never leaves the player broke.
      expect(run.state.gold, `${island.id} gold`).toBeGreaterThan(0);
      progress = run.progress;
    }

    expect(progress.lit).toEqual(ISLANDS.map((i) => i.id));
    for (const id of ["timber", "fish", "village", "cloth", "citizens", "order", "light", "fleet", "crown"]) {
      expect(progress.earned).toContain(id);
    }
    expect(xpFor(progress)).toBeGreaterThanOrEqual(ISLANDS[4]!.unlockAt);
    expect(rankFor(progress)).toBeGreaterThanOrEqual(3);
  });

  it("unlocks Krone after two lighthouses without grinding", () => {
    let progress = emptyProgress();
    progress = playToLighthouse(ISLANDS[0]!.seed, progress).progress;
    expect(xpFor(progress)).toBeGreaterThanOrEqual(ISLANDS[3]!.unlockAt);
    expect(xpFor(progress)).toBeLessThan(ISLANDS[4]!.unlockAt);
    progress = playToLighthouse(ISLANDS[1]!.seed, progress).progress;
    expect(progress.earned).toContain("fleet");
    expect(xpFor(progress)).toBeGreaterThanOrEqual(ISLANDS[4]!.unlockAt);
  });

  it("replays a voyage identically across a save and reload", () => {
    const seed = ISLANDS[3]!.seed;
    const a = createInitialState(seed);
    for (let i = 0; i < 500; i++) {
      followAdvice(a);
      stepSimulation(a);
    }
    const b = deserializeGameState(serializeGameState(a))!;
    expect(b.seed).toBe(seed);
    for (let i = 0; i < 1500; i++) {
      followAdvice(a);
      stepSimulation(a);
      followAdvice(b);
      stepSimulation(b);
    }
    expect(serializeGameState(b)).toBe(serializeGameState(a));
    expect(updateProgress(emptyProgress(), b)).toEqual(updateProgress(emptyProgress(), a));
  });
});

describe("achievements and ranks", () => {
  it("keeps rewarding a settled island with city, carriers and trade goals", () => {
    const run = playToLighthouse(1492, emptyProgress());
    const { state } = run;
    let progress = run.progress;
    const lighthouseTick = state.tick;
    const goals = ["city", "carriers", "trade"];
    for (let i = 0; i < 8000 && !goals.every((id) => progress.earned.includes(id)); i++) {
      growTown(state);
      stepSimulation(state);
      if (i % 40 === 0) progress = updateProgress(progress, state);
    }
    const singleIsland = ["timber","fish","village","cloth","citizens","order","light","city","trade","carriers"];
    expect(progress.earned, `after ${state.tick - lighthouseTick} more ticks`).toEqual(singleIsland);
    expect(rankFor(progress)).toBe(3);
  });

  it("rewards 20 to 100 XP each with unique ids and five rising ranks", () => {
    expect(ACHIEVEMENTS.map((a) => a.id)).toEqual([
      "timber",
      "fish",
      "village",
      "cloth",
      "citizens",
      "order",
      "light",
      "city",
      "trade",
      "carriers",
      "fleet",
      "crown", "baker", "forge", "vintage", "guild", "gardener",
    ]);
    for (const a of ACHIEVEMENTS) {
      expect(a.xp).toBeGreaterThanOrEqual(20);
      expect(a.xp).toBeLessThanOrEqual(100);
      expect(a.target).toBeGreaterThan(0);
    }
    expect(RANKS).toHaveLength(5);
    expect(RANKS[0]).toBe(0);
    for (let i = 1; i < RANKS.length; i++) expect(RANKS[i]!).toBeGreaterThan(RANKS[i - 1]!);
    const total = ACHIEVEMENTS.reduce((s, a) => s + a.xp, 0);
    expect(total).toBeGreaterThanOrEqual(RANKS[4]!);
  });

  it("normalizes stored progress from anything", () => {
    expect(normalizeProgress(null)).toEqual(emptyProgress());
    expect(normalizeProgress("x")).toEqual(emptyProgress());
    expect(normalizeProgress({ earned: "light", lit: 3 })).toEqual(emptyProgress());
    expect(
      normalizeProgress({ earned: ["light", "bogus", 7, "timber", "light"], lit: ["krone", "atlantis", "heimat"] }),
    ).toEqual({ earned: ["timber", "light"], lit: ["heimat", "krone"] });
  });

  it("merges progress as a union in canonical order", () => {
    const a: Progress = { earned: ["light", "timber"], lit: ["wald"] };
    const b: Progress = { earned: ["fish", "timber"], lit: ["heimat"] };
    expect(mergeProgress(a, b)).toEqual({ earned: ["timber", "fish", "light"], lit: ["heimat", "wald"] });
    expect(mergeProgress(b, a)).toEqual(mergeProgress(a, b));
    expect(mergeProgress(a, emptyProgress())).toEqual(normalizeProgress(a));
  });

  it("updates immutably and idempotently, keeping what was earned", () => {
    const state = createInitialState(1492);
    const earned = Object.freeze(["city"]) as unknown as string[];
    const start: Progress = Object.freeze({ earned, lit: [] });
    state.stats.peakPopulation = 14;
    state.goods.cloth = 2;
    const once = updateProgress(start, state);
    expect(once).toEqual({ earned: ["village", "cloth", "city"], lit: [] });
    expect(updateProgress(once, state)).toEqual(once);
    expect(start.earned).toEqual(["city"]);

    // Losing goods later never takes an achievement back.
    state.goods.cloth = 0;
    expect(updateProgress(once, state)).toEqual(once);
    expect(achievementValue("cloth", once, state)).toBe(1);
  });

  it("lights only named islands and counts them toward the fleet", () => {
    const named = createInitialState(ISLANDS[2]!.seed);
    named.stats.harborStage = 5;
    const p = updateProgress({ earned: [], lit: ["heimat"] }, named);
    expect(p.lit).toEqual(["heimat", "wald"]);
    expect(p.earned).toEqual(["light", "fleet"]);

    const random = createInitialState(7);
    random.stats.harborStage = 5;
    const q = updateProgress(emptyProgress(), random);
    expect(q.lit).toEqual([]);
    expect(q.earned).toEqual(["light"]);
    expect(achievementValue("fleet", q, random)).toBe(0);
  });

  it("reports clamped progress values toward each goal", () => {
    const state = createInitialState(1492);
    state.stats.deliveriesCompleted = 120;
    state.stats.contractsCompleted = 9;
    state.stats.peakPopulation = 40;
    const p = emptyProgress();
    expect(achievementValue("carriers", p, state)).toBe(120);
    expect(achievementValue("trade", p, state)).toBe(5);
    expect(achievementValue("city", p, state)).toBe(40);
    expect(achievementValue("timber", p, state)).toBe(0);
    expect(achievementValue("unknown", p, state)).toBe(0);
    state.stats.harborStage = 3;
    expect(achievementValue("light", p, state)).toBe(3);
  });

  it("sums XP of known achievements and maps it to a zero-based rank", () => {
    expect(xpFor(emptyProgress())).toBe(0);
    expect(rankFor(emptyProgress())).toBe(0);
    expect(xpFor({ earned: ["timber", "fish", "timber", "nope"], lit: [] })).toBe(40);
    const all: Progress = { earned: ACHIEVEMENTS.map((a) => a.id), lit: [] };
    expect(rankFor(all)).toBe(RANKS.length - 1);
    const justBelow = ACHIEVEMENTS.filter((a) => a.id !== "crown").map((a) => a.id);
    expect(xpFor({ earned: justBelow, lit: [] })).toBe(xpFor(all) - 100);
    expect(rankFor({ earned: ["timber", "fish", "village"], lit: [] })).toBe(1);
  });
});
