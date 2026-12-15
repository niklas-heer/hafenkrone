import { createInitialState } from "../engine/simulation.ts";
import { mergeProgress } from "../engine/voyages.ts";
import { activeTown, startArchive, type Archive } from "./archive.ts";
import type { Profile } from "./profile.ts";
import type { SaveLibrary } from "./saves.ts";

export type GameChange =
  | { action: "begin"; seed: number; mode?: import("../engine/economyMode.ts").Mode }
  | { action: "restart" }
  | { action: "load" | "restartCopy"; entry: { id: string; backup: boolean } };

/** Progress belongs to the captain. Only towns rewind with a saved game. */
export function prepareGame(current: Archive, source: Archive, restart: boolean): Archive {
  const town = activeTown(source);
  return {
    active: source.active,
    towns: restart ? source.towns.map((t) => (t === town ? createInitialState(t.seed, t.mapWidth, t.mode) : t)) : source.towns,
    progress: mergeProgress(current.progress, source.progress),
    seals: [...new Set([...(current.seals ?? []), ...(source.seals ?? [])])],
  };
}

export async function changeGame(profile: Profile, library: SaveLibrary, change: GameChange): Promise<boolean> {
  const current = profile.archive;
  const source =
    "entry" in change
      ? await library.load(change.entry.id)
      : change.action === "begin"
        ? startArchive(createInitialState(change.seed, undefined, change.mode ?? "classic"))
        : current;
  const next = prepareGame(current, source, change.action === "restart" || change.action === "restartCopy");
  if (profile.status === "conflict" || current !== profile.archive) return false;
  // Keep the new copy plus two predecessors. Decide which ids can retire before
  // writing, so even a concurrent tab's newer save cannot be deleted here.
  const older = (await library.list()).filter((e) => e.backup).slice(2);
  const staged = await library.backup(current);
  const committed = current === profile.archive && profile.replaceArchive(next);
  // If cleanup fails, the extra copy is safe and the next switch retries it.
  await Promise.allSettled((committed ? older : [staged]).map((e) => library.remove(e.id)));
  return committed;
}
