import type { ProgressSample } from "../src/account/insights.ts";
import { isArchiveVersion } from "../src/account/rules.ts";

type Mode = ProgressSample["mode"];
type Shortage = ProgressSample["shortages"][number];

// Keep in sync with src/account/archive.ts and src/engine/* without importing engine code.
const MAX_TOWNS = 7;
const MAX_BUILDINGS = 256 * 256;
const MAX_HOMES = 128 * 128;
const MAX_POPULATION = MAX_HOMES * 24;
const MAX_TICK = 1_000_000_000;
const MAX_GOLD = 1_000_000_000;
const MAX_STAGE = 5;
const MAX_FESTIVALS = 1_000_000;
const MAX_VOYAGES = 10_000_000;
const MAX_NEIGHBORS = 6;
const MAX_SEALS_SCAN = 256;
const MAX_DISCOVERIES_SCAN = 64;
const CAMPAIGN_BASE = 2_010_000_000;
const DESTINATIONS = 100;
const CAMPAIGN_STAGES = 5;

const MODES = new Set<string>(["cozy", "classic", "challenge"]);
const AMBITIONS = ["garden", "trade", "craft", "study", "island"] as const;
const WORKS = ["garden", "quay", "academy"] as const;
const DISCOVERIES: ReadonlyArray<readonly [id: string, requires: string | null]> = [
  ["tutors", null],
  ["archives", "tutors"],
  ["stars", "archives"],
  ["depots", null],
  ["axles", "depots"],
  ["survey", "axles"],
  ["forestry", null],
  ["craft", "forestry"],
  ["markets", "craft"],
];
const DISCOVERY_IDS = new Set(DISCOVERIES.map(([id]) => id));
const BUILDINGS = new Set([
  "kontor",
  "woodcutter",
  "fishery",
  "sheep_farm",
  "weaver",
  "grain_farm",
  "windmill",
  "bakery",
  "iron_mine",
  "smithy",
  "orchard",
  "cider_press",
  "market",
  "chapel",
  "fire_station",
  "healer",
  "rose_garden",
  "linden",
  "fountain",
  "tavern",
  "guildhall",
  "school",
  "library",
  "observatory",
  "house",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clampInt(value: unknown, min: number, max: number): number {
  if (!isFiniteNum(value)) return min;
  const clamped = Math.max(min, Math.min(max, Math.floor(value)));
  return clamped === 0 ? 0 : clamped;
}

function readSeed(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || (value | 0) !== value) return null;
  return value === 0 ? 0 : value;
}

function readMode(value: unknown): Mode {
  return typeof value === "string" && MODES.has(value) ? (value as Mode) : "legacy";
}

function isValidTick(value: unknown, maxTick: number): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maxTick;
}

function countHonors(story: Record<string, unknown> | null, stage: number, tick: number): number {
  if (stage !== MAX_STAGE || !story) return 0;
  const raw = own(story, "honors");
  if (!isRecord(raw)) return 0;
  let count = 0;
  for (const key of AMBITIONS) {
    if (isValidTick(own(raw, key), tick)) count++;
  }
  return count;
}

function sumWorks(story: Record<string, unknown> | null): number {
  if (!story) return 0;
  const raw = own(story, "works");
  if (!isRecord(raw)) return 0;
  let sum = 0;
  for (const key of WORKS) {
    const level = own(raw, key);
    if (typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= 3) sum += level;
  }
  return sum;
}

function countLetters(story: Record<string, unknown> | null, tick: number): number {
  if (!story) return 0;
  const raw = own(story, "neighbors");
  if (!Array.isArray(raw)) return 0;
  let opened = 0;
  const limit = Math.min(raw.length, MAX_NEIGHBORS);
  for (let i = 0; i < limit; i++) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const path = own(entry, "path");
    if ((path === 0 || path === 1) && isValidTick(own(entry, "opened"), tick)) opened++;
  }
  return opened;
}

function countDiscoveries(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  const wanted = new Set<string>();
  const limit = Math.min(raw.length, MAX_DISCOVERIES_SCAN);
  for (let i = 0; i < limit; i++) {
    const id = raw[i];
    if (typeof id === "string" && DISCOVERY_IDS.has(id)) {
      wanted.add(id);
      if (wanted.size === DISCOVERY_IDS.size) break;
    }
  }
  const kept = new Set<string>();
  for (const [id, requires] of DISCOVERIES) {
    if (wanted.has(id) && (requires === null || kept.has(requires))) kept.add(id);
  }
  return kept.size;
}

function countSeals(rawSeals: unknown, towns: readonly Record<string, unknown>[]): number {
  const seals = new Set<number>();
  if (Array.isArray(rawSeals)) {
    const limit = Math.min(rawSeals.length, MAX_SEALS_SCAN);
    for (let i = 0; i < limit; i++) {
      const id = rawSeals[i];
      if (typeof id === "number" && Number.isInteger(id) && id >= 0 && id < DESTINATIONS) {
        seals.add(id);
        if (seals.size === DESTINATIONS) break;
      }
    }
  }
  for (const town of towns) {
    const seed = readSeed(own(town, "seed"));
    if (seed === null) continue;
    const mission = seed - CAMPAIGN_BASE;
    if (!Number.isInteger(mission) || mission < 0 || mission >= DESTINATIONS) continue;
    const exp = own(town, "expedition");
    if (isRecord(exp) && own(exp, "stage") === CAMPAIGN_STAGES) seals.add(mission);
  }
  return seals.size;
}

function summarizeTown(
  archive: Record<string, unknown>,
  towns: readonly Record<string, unknown>[],
  town: Record<string, unknown>,
  seed: number,
): ProgressSample | null {
  const rawBuildings = own(town, "buildings");
  const rawGoods = own(town, "goods");
  const rawGold = own(town, "gold");
  if (!Array.isArray(rawBuildings) || rawBuildings.length > MAX_BUILDINGS || !isRecord(rawGoods) || !isFiniteNum(rawGold)) {
    return null;
  }

  const tick = clampInt(own(town, "tick"), 0, MAX_TICK);
  const gold = clampInt(rawGold, 0, MAX_GOLD);
  const mode = readMode(own(town, "mode"));

  const seenIds = new Set<number>();
  let hasKontor = false;
  let buildings = 0;
  let homes = 0;
  let clothHomes = 0;
  let population = 0;

  for (let i = 0; i < rawBuildings.length; i++) {
    const entry = rawBuildings[i];
    // Packed road segments are compact arrays [id, x, y, roadKind?]; never count roads as buildings.
    if (Array.isArray(entry) || !isRecord(entry)) continue;
    const type = own(entry, "type");
    if (typeof type !== "string" || !BUILDINGS.has(type)) continue;
    const id = own(entry, "id");
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || seenIds.has(id)) continue;
    if (type === "kontor") {
      if (hasKontor) continue;
      hasKontor = true;
    }
    seenIds.add(id);
    buildings++;

    if (type === "house") {
      const rawProgress = own(entry, "buildProgress");
      // Packed buildings omit implicit defaults (buildProgress=100, tier=1, onFire=false, residents=0).
      const progress = isFiniteNum(rawProgress) ? Math.max(0, Math.min(100, rawProgress)) : 100;
      if (progress < 100) continue;
      homes++;
      const tier = own(entry, "tier");
      if (tier === 2 || tier === 3) clothHomes++;
      if (own(entry, "onFire") !== true) {
        population += clampInt(own(entry, "residents"), 0, 24);
      }
    }
  }

  buildings = Math.min(buildings, MAX_BUILDINGS);
  homes = Math.min(homes, MAX_HOMES);
  population = Math.min(population, MAX_POPULATION);

  const rawStats = own(town, "stats");
  const stats = isRecord(rawStats) ? rawStats : null;
  const peak = Math.max(population, stats ? clampInt(own(stats, "peakPopulation"), 0, MAX_POPULATION) : 0);
  const stage = stats ? clampInt(own(stats, "harborStage"), 0, MAX_STAGE) : 0;
  const festivals = stats ? clampInt(own(stats, "festivals"), 0, MAX_FESTIVALS) : 0;

  const rawStory = own(town, "story");
  const story = isRecord(rawStory) ? rawStory : null;
  const honors = countHonors(story, stage, tick);
  const works = sumWorks(story);
  const letters = countLetters(story, tick);

  const rawShipping = own(town, "shipping");
  const voyages = isRecord(rawShipping) ? clampInt(own(rawShipping, "voyages"), 0, MAX_VOYAGES) : 0;
  const discoveries = countDiscoveries(own(town, "discoveries"));
  const seals = countSeals(own(archive, "seals"), towns);

  const hasStock = (good: Shortage): boolean => {
    const amount = own(rawGoods, good);
    return isFiniteNum(amount) && amount > 0;
  };
  const shortages: Shortage[] = [];
  if (homes > 0 && !hasStock("fish")) shortages.push("fish");
  if (!hasStock("wood")) shortages.push("wood");
  if (!hasStock("tools")) shortages.push("tools");
  if (clothHomes > 0 && !hasStock("cloth")) shortages.push("cloth");

  return {
    seed,
    mode,
    tick,
    islands: towns.length,
    population,
    peak,
    homes,
    buildings,
    gold,
    stage,
    festivals,
    honors,
    works,
    voyages,
    discoveries,
    seals,
    letters,
    shortages,
  };
}

/**
 * Projects an untrusted parsed packed archive (see `src/account/archive.ts`) into a
 * bounded, allowlisted `ProgressSample` for the active town, or `null` when invalid.
 * Runs without engine imports or tile unpacking and never throws.
 */
export function summarize(data: unknown): ProgressSample | null {
  try {
    if (!isRecord(data) || !isArchiveVersion(own(data, "version"))) return null;
    const active = readSeed(own(data, "active"));
    if (active === null) return null;

    const rawTowns = own(data, "towns");
    if (!Array.isArray(rawTowns) || rawTowns.length === 0 || rawTowns.length > MAX_TOWNS) return null;

    const towns: Record<string, unknown>[] = [];
    const seenSeeds = new Set<number>();
    let activeTown: Record<string, unknown> | null = null;

    for (let i = 0; i < rawTowns.length; i++) {
      const town = rawTowns[i];
      if (!isRecord(town) || own(town, "version") !== 3) return null;
      const seed = readSeed(own(town, "seed"));
      if (seed === null || seenSeeds.has(seed)) return null;
      const rawBuildings = own(town, "buildings");
      if (
        !Array.isArray(rawBuildings) ||
        rawBuildings.length > MAX_BUILDINGS ||
        !isRecord(own(town, "goods")) ||
        !isFiniteNum(own(town, "gold"))
      ) {
        return null;
      }
      seenSeeds.add(seed);
      towns.push(town);
      if (seed === active) activeTown = town;
    }

    if (!activeTown) return null;
    return summarizeTown(data, towns, activeTown, active);
  } catch {
    return null;
  }
}
