import { deserializeGameState } from "../engine/save.ts";
import type { GameState, TerrainType, Tile } from "../engine/types.ts";
import { ISLANDS, emptyProgress, normalizeProgress, updateProgress, xpFor, type Progress } from "../engine/voyages.ts";

// Older clients drop unknown buildings. Isolate discovery-era archives from
// those clients while retaining the existing v3 island format.
export const ARCHIVE_VERSION = 3;

export interface Archive {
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

/** Keep all charted islands plus a separate slot for a random or imported map. */
export function selectTown(archive: Archive, state: GameState): Archive {
  const others = archive.towns.filter((s) => s.seed !== state.seed && (named(state.seed) || named(s.seed)));
  return { active: state.seed, towns: [state, ...others], progress: updateProgress(archive.progress, state) };
}

// Tile coordinates and occupancy are reconstructed by the v3 loader. A single
// character stores the terrain, variant and height, leaving room for six towns.
const terrains: TerrainType[] = ["deep_water", "shallow_water", "sand", "grass", "forest"];
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function encodeArchive(archive: Archive): string {
  const towns = archive.towns.map((s) => ({
    ...s,
    tiles: s.tiles
      .map((t) => alphabet[terrains.indexOf(t.terrain) * 12 + t.variant * 3 + Math.round(t.elevation)])
      .join(""),
  }));
  return JSON.stringify({ version: ARCHIVE_VERSION, active: archive.active, progress: archive.progress, towns });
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
    if ((data.version !== 1 && data.version !== 2 && data.version !== ARCHIVE_VERSION) || !Array.isArray(data.towns) || data.towns.length > ISLANDS.length + 1) return null;
    const towns: GameState[] = [];
    let progress = normalizeProgress(data.progress);
    for (const packed of data.towns) {
      if (typeof packed.tiles !== "string" || packed.tiles.length > 256 * 256) return null;
      const state = deserializeGameState(JSON.stringify({ ...packed, tiles: Array.from(packed.tiles, unpackTile) }));
      if (!state || towns.some((s) => s.seed === state.seed || (!named(s.seed) && !named(state.seed)))) return null;
      towns.push(state);
      progress = updateProgress(progress, state);
    }
    if (!towns.some((s) => s.seed === data.active)) return null;
    return { active: data.active, towns, progress };
  } catch {
    return null;
  }
}
