import type { BuildingType, GameState } from "./types.ts";
import { gardenCoverage } from "./gardens.ts";
import { shippingSummary } from "./shipping.ts";
import { AMBITIONS, storyOf, type Ambition } from "./story.ts";
import { getHarborStage, HARBOR_STAGE_COUNT } from "./harbor.ts";

// Once endowed, a town keeps its privileges even if its layout or trade routes change.
export const ENDOWMENT = { garden: 4500, trade: 22000, craft: 9500, study: 12500, island: 15000 };
const landmarks: Record<Ambition, BuildingType[]> = {
  garden: ["fountain", "linden", "rose_garden"],
  trade: ["market", "kontor"],
  craft: ["smithy", "bakery", "weaver"],
  study: ["observatory", "library", "school"],
  island: ["guildhall", "tavern", "kontor"],
};

export function honorSite(s: GameState, kind: Ambition) {
  for (const type of landmarks[kind]) {
    const b = s.buildings.find((b) => b.type === type && b.buildProgress >= 100);
    if (b) return b;
  }
  return s.buildings.find((b) => b.type === "kontor");
}

export const INDUSTRY = [
  "woodcutter",
  "fishery",
  "sheep_farm",
  "weaver",
  "iron_mine",
  "smithy",
  "grain_farm",
  "windmill",
  "bakery",
  "orchard",
  "cider_press",
] as const;
export const CAMPUS = ["school", "library", "observatory"] as const;

export function objectives(s: GameState, kind: Ambition) {
  let builtTypes: Set<BuildingType> | undefined;
  const built = (type: BuildingType) => {
    if (!builtTypes) {
      builtTypes = new Set();
      for (let i = 0; i < s.buildings.length; i++) {
        const b = s.buildings[i]!;
        if (b.buildProgress >= 100 && !b.onFire && !b.paused) builtTypes.add(b.type);
      }
    }
    return builtTypes.has(type);
  };
  const homes = () =>
    s.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100 && b.residents && !b.onFire);
  const goal = (key: string, value: number, target: number) => ({ key, value, target });
  switch (kind) {
    case "garden": {
      const covered = gardenCoverage(s);
      return [
        goal("parks", homes().filter((h) => covered(h).kinds.length === 3).length, 8),
        goal("festivals", s.stats.festivals ?? 0, 3),
      ];
    }
    case "trade": {
      const fleet = shippingSummary(s);
      return [goal("ports", fleet.ports, 3), goal("voyages", fleet.voyages, 30), goal("allies", fleet.allies, 1)];
    }
    case "craft":
      return [
        goal("tools", s.stats.toolsProduced ?? 0, 180),
        goal("bread", s.stats.breadProduced ?? 0, 120),
        goal("cider", s.stats.ciderProduced ?? 0, 100),
      ];
    case "study":
      return [goal("discoveries", s.discoveries?.length ?? 0, 6), goal("campus", CAMPUS.filter(built).length, 3)];
    case "island": {
      return [
        goal(
          "people",
          homes().reduce((n, b) => n + b.residents, 0),
          80,
        ),
        goal("chains", INDUSTRY.filter(built).length, INDUSTRY.length),
        goal("stores", Math.min(s.goods.fish, s.goods.cloth, s.goods.tools, s.goods.bread, s.goods.cider), 12),
      ];
    }
  }
}

export function isAmbition(value: unknown): value is Ambition {
  return AMBITIONS.some((key) => key === value);
}

export function ambitionReady(s: GameState, kind: Ambition) {
  return (
    isAmbition(kind) &&
    getHarborStage(s) >= HARBOR_STAGE_COUNT &&
    s.story?.honors[kind] === undefined &&
    s.gold >= ENDOWMENT[kind] &&
    objectives(s, kind).every((g) => g.value >= g.target)
  );
}

export function endow(s: GameState, kind: Ambition): boolean {
  if (!ambitionReady(s, kind)) return false;
  const story = storyOf(s);
  s.gold -= ENDOWMENT[kind];
  story.honors[kind] = s.tick;
  if (story.focus === kind) delete story.focus;
  return true;
}

export function followAmbition(s: GameState, kind: Ambition) {
  if (!isAmbition(kind) || getHarborStage(s) < HARBOR_STAGE_COUNT || s.story?.honors[kind] !== undefined) return false;
  const story = storyOf(s);
  if (story.focus === kind) delete story.focus;
  else story.focus = kind;
  return true;
}
