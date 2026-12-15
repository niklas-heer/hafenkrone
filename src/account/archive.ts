import { DESTINATIONS, STAGES, missionIndex } from "../engine/destinations.ts";
import { deserializeGameState } from "../engine/save.ts";
import type { Building, GameState, TerrainType, Tile } from "../engine/types.ts";
import { ISLANDS, emptyProgress, normalizeProgress, updateProgress, xpFor, type Progress } from "../engine/voyages.ts";
import { ARCHIVE_VERSION, isArchiveVersion } from "./rules.ts";

export { ARCHIVE_VERSION };

export interface Archive {
  /** One permanent seal per completed commission, even after founding the next town. */
  seals?: number[];
  active: number;
  towns: GameState[];
  progress: Progress;
}

export function startArchive(state: GameState): Archive {
  return { active: state.seed, towns: [state], progress: updateProgress(emptyProgress(), state) };
}

export function activeTown(archive: Archive): GameState {
  return archive.towns.find((s) => s.seed === archive.active)!;
}

export function canVisit(archive: Archive, seed: number): boolean {
  return (
    archive.towns.some((s) => s.seed === seed) ||
    ISLANDS.some((s) => s.seed === seed && s.unlockAt <= xpFor(archive.progress))
  );
}

function named(seed: number): boolean {
  return ISLANDS.some((s) => s.seed === seed);
}

function slot(seed: number): number | "free" | "campaign" {
  return named(seed) ? seed : missionIndex(seed) === null ? "free" : "campaign";
}

export function recordVictory(archive: Archive, town: GameState): void {
  const id = missionIndex(town.seed);
  if (id === null || town.expedition?.stage !== STAGES) return;
  const seals = (archive.seals ??= []);
  if (!seals.includes(id)) seals.push(id);
}

/** Keep named islands, one free island and one separate campaign town. */
export function selectTown(archive: Archive, state: GameState): Archive {
  recordVictory(archive, activeTown(archive));
  recordVictory(archive, state);
  const others = archive.towns.filter((s) => slot(s.seed) !== slot(state.seed));
  return {
    ...archive,
    active: state.seed,
    towns: [state, ...others],
    progress: updateProgress(archive.progress, state),
  };
}

// Dense towns have thousands of identical road tiles. Leave out only values
// the game loader reconstructs exactly. Keep every non-default field.
const implicit: Partial<Building> = {
  buildProgress: 100,
  inputBuffer: 0,
  outputBuffer: 0,
  productionProgress: 0,
  efficiency: 1,
  tier: 1,
  residents: 0,
  satisfaction: 50,
  upgradeProgress: 0,
  onFire: false,
  fireTicks: 0,
  sick: false,
  sickTicks: 0,
  paused: false,
};
const implicitKeys = Object.keys(implicit) as (keyof Building)[];
function packBuilding(b: Building) {
  const packed: Partial<Building> = { ...b };
  for (const key of implicitKeys) {
    if (b[key] === implicit[key]) delete packed[key];
  }
  // Common road segments need only their identity, position and optional grade.
  if (
    b.type === "road" &&
    b.satisfaction === 75 &&
    Object.keys(packed).every((k) => ["id", "type", "x", "y", "roadKind", "satisfaction"].includes(k))
  ) {
    return b.roadKind ? [b.id, b.x, b.y, b.roadKind] : [b.id, b.x, b.y];
  }
  return packed;
}

function unpackBuilding(b: unknown) {
  if (!Array.isArray(b)) return b;
  const [id, x, y, roadKind] = b;
  return { id, x, y, roadKind, type: "road", satisfaction: 75 };
}

// Tile coordinates and occupancy are reconstructed by the v3 loader. A single
// character stores the terrain, variant and height, leaving room for seven towns.
const terrains: TerrainType[] = ["deep_water", "shallow_water", "sand", "grass", "forest"];
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function encodeArchive(archive: Archive): string {
  const towns = archive.towns.map((s) => ({
    ...s,
    buildings: s.buildings.map(packBuilding),
    tiles: s.tiles
      .map((t) => alphabet[terrains.indexOf(t.terrain) * 12 + t.variant * 3 + Math.round(t.elevation)])
      .join(""),
  }));
  return JSON.stringify({
    version: ARCHIVE_VERSION,
    seals: archive.seals,
    active: archive.active,
    progress: archive.progress,
    towns,
  });
}

function unpackTile(c: string): Pick<Tile, "terrain" | "variant" | "elevation"> {
  const n = alphabet.indexOf(c);
  const terrain = terrains[Math.floor(n / 12)];
  if (!terrain) throw new Error("tile");
  return { terrain, variant: Math.floor((n % 12) / 3), elevation: n % 3 };
}

export function decodeArchive(raw: string): Archive | null {
  try {
    const data = JSON.parse(raw);
    if (!isArchiveVersion(data.version) || !Array.isArray(data.towns) || data.towns.length > ISLANDS.length + 2)
      return null;
    const towns: GameState[] = [];
    let progress = normalizeProgress(data.progress);
    for (const packed of data.towns) {
      if (typeof packed.tiles !== "string" || packed.tiles.length > 256 * 256) return null;
      const state = deserializeGameState(
        JSON.stringify({
          ...packed,
          buildings: packed.buildings.map(unpackBuilding),
          tiles: Array.from(packed.tiles, unpackTile),
        }),
      );
      if (!state || towns.some((s) => slot(s.seed) === slot(state.seed))) return null;
      towns.push(state);
      progress = updateProgress(progress, state);
    }
    if (!towns.some((s) => s.seed === data.active)) return null;
    const archive: Archive = { active: data.active, towns, progress };
    if (Array.isArray(data.seals)) {
      archive.seals = [
        ...new Set<number>(data.seals.filter((n: number) => Number.isInteger(n) && n >= 0 && n < DESTINATIONS)),
      ];
    }
    for (const town of towns) recordVictory(archive, town);
    return archive;
  } catch {
    return null;
  }
}
