import type { Building, BuildingType, GameState } from "./types.ts";
export { PROJECTS, type Project, type Neighbor } from "./story.ts";
import { storyOf, PROJECTS, type Project, type Neighbor } from "./story.ts";
import { gardenCoverage } from "./gardens.ts";
import { shippingSummary } from "./shipping.ts";

export function residentHome(b: Building) {
  return b.type === "house" && b.buildProgress >= 100 && b.residents > 0;
}

// Existing towns get the same cast on their first visit. Only a vacancy
// can change the binding, so adding a house cannot reshuffle the album.
export function neighbors(s: GameState, homes = s.buildings.filter(residentHome)): Neighbor[] {
  const prior = s.story?.neighbors ?? [];
  const available = new Set(homes.map((b) => b.id));
  const result = prior
    .slice(0, PROJECTS.length)
    .map((n) => (n.home !== null && available.delete(n.home) ? n : { ...n, home: null }));
  for (const id of available) {
    const vacancy = result.findIndex((n) => n.home === null);
    if (vacancy >= 0) result[vacancy] = { ...result[vacancy]!, home: id };
    else if (result.length < PROJECTS.length) result.push({ home: id });
    else break;
  }
  return result;
}

export function settleNeighbors(s: GameState, homes: Building[]) {
  const prior = s.story?.neighbors;
  if (
    prior &&
    prior.length >= Math.min(homes.length, PROJECTS.length) &&
    prior.every((n) => n.home !== null && homes.some((h) => h.id === n.home))
  )
    return;
  if (!prior && !homes.length) return;
  const roster = neighbors(s, homes);
  if (prior && prior.length === roster.length && prior.every((n, i) => n.home === roster[i]?.home)) return;
  if (roster.length) storyOf(s).neighbors = roster;
}

export function projectProgress(s: GameState, home: Building, key: Project) {
  const built = (type: BuildingType) =>
    s.buildings.some((b) => b.type === type && !b.paused && b.buildProgress >= 100 && !b.onFire);
  const score = (value: number, target = 1) => ({ value, target, ready: value >= target });
  switch (key) {
    case "linden":
    case "rose_garden":
    case "fountain":
      return score(+gardenCoverage(s)(home).kinds.includes(key));
    case "weaver":
    case "sheep_farm":
    case "school":
      return score(+built(key));
    case "bakery":
      return score(s.stats.breadProduced ?? 0, 8);
    case "cider_press":
      return score(s.stats.ciderProduced ?? 0, 6);
    case "kontor":
      return score(shippingSummary(s).voyages, 3);
    case "market":
      return score(s.stats.contractsCompleted ?? 0, 2);
    case "library":
      return score(s.discoveries?.length ?? 0, 4);
    case "smithy":
      return score(s.stats.toolsProduced ?? 0, 25);
  }
}

export function hasPost(s: GameState) {
  return (
    s.story?.neighbors?.some((n, i) => {
      if (!n.home || n.path === undefined || n.opened !== undefined) return false;
      const home = s.buildings.find((b) => b.id === n.home);
      return home && residentHome(home) && !home.onFire && projectProgress(s, home, PROJECTS[i]![n.path]).ready;
    }) ?? false
  );
}

export function replyToNeighbor(s: GameState, index: number, homeId: number, choice: 0 | 1 | "open") {
  const roster = neighbors(s);
  const n = roster[index];
  const home = s.buildings.find((b) => b.id === homeId);
  if (!Number.isInteger(index) || !home || !n || n.home !== homeId || n.opened !== undefined || home.onFire)
    return false;
  if (choice === "open") {
    if (n.path === undefined || !projectProgress(s, home, PROJECTS[index]![n.path]).ready) return false;
    roster[index] = { ...n, opened: s.tick };
  } else {
    if ((choice !== 0 && choice !== 1) || choice === n.path) return false;
    roster[index] = { ...n, path: choice };
  }
  storyOf(s).neighbors = roster;
  return true;
}
