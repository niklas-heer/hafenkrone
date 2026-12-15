import { activeTown, decodeArchive, encodeArchive, startArchive, type Archive } from "../account/archive.ts";
import { createInitialState, stepSimulation, toggleBuildingPause } from "../engine/simulation.ts";
import { AMBITIONS } from "../engine/story.ts";
import { DISCOVERIES, research } from "../engine/discoveries.ts";
import { neighbors, replyToNeighbor } from "../engine/neighbors.ts";
import { contribute, finishStage, chooseCharter } from "../engine/campaign.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { islandTime } from "../engine/calendar.ts";
import type { GameState } from "../engine/types.ts";
import { buildBusyCity, buildDistrict } from "./city.ts";
import { dreamTurn } from "./dreamTurn.ts";

export const DEFAULT_SEED = 1_240_001_492;
export const scenarios = {
  fresh: "New captain",
  tutorial: "Tutorial after the woodcutter",
  settlement: "First occupied homes",
  lighthouse: "Harbor charter complete",
  festival: "First town festival",
  town: "Developed town",
  market: "Autumn market with neighbors",
  port: "Two ships on scheduled trade routes",
  merchant: "Merchant at the quay",
  crisis: "Shortages and halted production",
  research: "All discoveries",
  neighbors: "Six answered letters",
  winter: "Winter evening",
  night: "After dark",
  campaign: "Guild commission underway",
  honors: "All five honors",
  city: "160×160 rendering stress test",
  district: "10,000 residents with homes, workplaces and markets",
} as const;
export type Scenario = keyof typeof scenarios;
export function scenarioKind(id: Scenario) {
  return id === "city" || id === "district" ? "synthetic" : id === "crisis" ? "fault injection" : "simulated";
}

export function inject(s: GameState, event: string, building?: number) {
  const target = s.buildings.find((b) => b.id === building);
  switch (event) {
    case "crisis":
      s.goods.fish = s.goods.wood = s.goods.tools = 0;
      for (const b of s.buildings)
        if (["fishery", "woodcutter"].includes(b.type) && !b.paused) toggleBuildingPause(s, b.id);
      return;
    case "fire":
      if (!target || target.type === "road" || target.type === "kontor")
        throw Error("Select a workshop or house");
      target.onFire = true;
      target.fireTicks = 0;
      return;
    case "drought":
      s.droughtTicksRemaining = 100;
      return;
    case "merchant":
    case "festival": {
      const festivals = s.stats.festivals ?? 0;
      for (let i = 0; i < 2400; i++) {
        if (event === "merchant" ? s.trader.phase === "docked" : (s.stats.festivals ?? 0) > festivals) return;
        stepSimulation(s);
      }
      throw Error("No event within ten minutes. Check the town's supplies.");
    }
    default:
      throw Error("Unknown event");
  }
}

function reached(s: GameState, id: Scenario) {
  switch (id) {
    case "fresh":
      return true;
    case "tutorial":
      return s.buildings.some((b) => b.type === "woodcutter" && b.buildProgress >= 100);
    case "settlement":
      return s.buildings.some((b) => b.residents > 0);
    case "lighthouse":
      return s.stats.harborStage === 5;
    case "festival":
      return !!s.stats.festivals;
    case "merchant":
      return !!s.stats.festivals && s.trader.phase === "docked";
    case "port":
      return (
        (s.shipping?.ships.filter((b) => b.route.auto).length ?? 0) >= 2 && (s.shipping?.voyages ?? 0) >= 3
      );
    case "research":
      return s.discoveries?.length === DISCOVERIES.length;
    case "campaign":
      return (s.expedition?.stage ?? 0) >= 1;
    case "market":
      return s.tick>=10140 && (s.tick-10140)%10080===0 && !!s.stats.festivals;
    case "neighbors":
      return neighbors(s).filter((n) => n.opened !== undefined && s.tick - n.opened >= 1440).length === 6;
    case "honors":
      return AMBITIONS.every((k) => s.story?.honors[k] !== undefined);
    case "winter":
    case "night": {
      const { hour, season } = islandTime(s.tick);
      return !!s.stats.festivals && (id === "winter" ? season === 3 && hour === 19 : hour === 22);
    }
    default:
      return !!s.stats.festivals && s.tick >= 18 * 240;
  }
}

export function generate(id: Scenario, seed = id === "campaign" ? CAMPAIGN_BASE + 20 : DEFAULT_SEED,
  mode: GameState["mode"] = id === "market" ? "classic" : undefined) {
  if (!Object.hasOwn(scenarios, id) || !Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647)
    throw Error("Unknown scenario or invalid seed: " + id + " / " + seed);
  if (id === "district") return buildDistrict();
  if (id === "city") return buildBusyCity(160, 350);
  let s = createInitialState(seed, undefined, mode);
  if (id === "campaign" && !s.expedition) throw Error("Campaign requires a destination seed");
  while (!reached(s, id)) {
    if (s.tick >= 150 * 240) throw Error(`Unreached scenario ${id} on seed ${seed} after ${s.tick} ticks`);
    if (s.tick % 60 === 0) {
      const count = Object.keys(s.story?.honors ?? {}).length;
      dreamTurn(s);
      if (Object.keys(s.story?.honors ?? {}).length > count)
        s = activeTown(decodeArchive(encodeArchive(startArchive(s)))!);
      if (id === "research" && s.stats.festivals) research(s, "survey");
      if (id === "campaign" && s.stats.festivals) {
        // Use the player's manual delivery. Growing towns can eat the bread
        // before a six-loaf surplus ever reaches the warehouse.
        contribute(s, 0);
        finishStage(s);
        chooseCharter(s, "work");
      }
      if (id === "neighbors" || id==="market") {
        for (const [i, n] of neighbors(s).entries()) {
          if (n.home === null || n.opened !== undefined) continue;
          if (n.path === undefined) replyToNeighbor(s, i, n.home, 0);
          replyToNeighbor(s, i, n.home, "open");
        }
      }
    }
    stepSimulation(s);
  }
  if (id === "crisis") inject(s, "crisis");
  return s;
}

export type Shot = {
  scenario: string;
  district?: unknown;
  tutorial: boolean;
  daylightOnly: boolean;
  camera?: { targetX: number; targetZ: number; distance: number; yaw: number; pitchOffset: number };
  selected?: number | null;
  history?: string[];
};
export function snapshot(archive: Archive, meta: Shot) {
  return JSON.stringify({ ...JSON.parse(encodeArchive(archive)), lab: meta });
}
export function restore(raw: string) {
  const archive = decodeArchive(raw);
  if (!archive) throw Error("Invalid Hafenkrone archive");
  const data = JSON.parse(raw).lab;
  const meta: Shot = {
    scenario: typeof data?.scenario === "string" ? data.scenario : "import",
    tutorial: data?.tutorial === true,
    daylightOnly: data?.daylightOnly === true,
  };
  if (meta.scenario === "district") meta.district = data?.district;
  const c = data?.camera;
  if (
    c &&
    [c.targetX, c.targetZ, c.distance, c.yaw, c.pitchOffset].every(Number.isFinite) &&
    c.distance >= 2 &&
    c.distance < 500
  ) {
    meta.camera = {
      targetX: c.targetX,
      targetZ: c.targetZ,
      distance: c.distance,
      yaw: c.yaw,
      pitchOffset: c.pitchOffset,
    };
  }
  if (Number.isInteger(data?.selected)) meta.selected = data.selected;
  if (Array.isArray(data?.history))
    meta.history = data.history.filter((v: unknown) => typeof v === "string").slice(-200);
  return { archive, meta };
}
export function scenarioFile(id: Scenario, seed?: number) {
  return snapshot(startArchive(generate(id, seed)), {
    scenario: id,
    tutorial: id === "tutorial",
    daylightOnly: false,
  });
}
