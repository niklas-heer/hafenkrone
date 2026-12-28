import { beforeAll, describe, expect, it } from "vitest";
import { generate } from "../dev/scenarios.ts";
import { ENDOWMENT, followAmbition } from "../engine/ambitions.ts";
import { CAMPAIGN_BASE } from "../engine/destinations.ts";
import { research } from "../engine/discoveries.ts";
import { deserializeGameState, serializeGameState } from "../engine/save.ts";
import { shippingAction } from "../engine/shipping.ts";
import { computeEconomySummary, createInitialState, stepSimulation } from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { C } from "../i18n/campaign.ts";
import { PATH } from "../i18n/charterPath.ts";
import { SHIP } from "../i18n/shipping.ts";
import { DISC } from "../i18n/discoveries.ts";
import { NUDGES } from "../i18n/nudges.ts";
import { STORY, TITLES } from "../i18n/story.ts";
import { currentGoal, NudgeGuide, NUDGE_TIMING as T, nudges, type NudgeMemory } from "./advice.ts";
import { renderCampaign } from "./campaign.ts";
import { charterPath, nearestDream, type PathContext, type PathStep } from "./charterPath.ts";
import { renderDiscoveries } from "./discoveries.ts";
import { renderModal } from "./modals.ts";
import { renderGoalCard } from "./panels.ts";
import { renderNudge } from "./start.ts";

let lit: GameState;
beforeAll(() => {
  lit = generate("lighthouse");
}, 60_000);
const town = () => structuredClone(lit);

const context = (skipped: PathStep[] = [], seals = 0, voyage: number | null = null): PathContext => ({
  skipped: new Set(skipped),
  seals,
  voyage,
});
const pathOf = (s: GameState, c = context()) => charterPath(s, currentGoal(s).advice, c);
const card = (s: GameState, c = context(), collapsed: boolean | null = null) =>
  renderGoalCard(s, collapsed, undefined, currentGoal(s), pathOf(s, c));

function sailOnce(s: GameState) {
  expect(shippingAction(s, "build:jolle")).toBe(true);
  expect(shippingAction(s, "trip:1")).toBe(true);
  for (let i = 0; i < 1000 && !s.shipping!.voyages; i++) stepSimulation(s);
  expect(s.shipping!.voyages).toBe(1);
}

describe("order of the path", () => {
  it("waits for the charter, then leads from a discovery over a ship to the guild voyage and the dreams", () => {
    const young = town();
    young.stats.harborStage = 4;
    expect(pathOf(young)).toBeNull();

    const s = town();
    expect(pathOf(s)).toEqual({ open: ["discoveries", "shipping", "campaign"], done: [], voyage: null });
    expect(card(s)).toContain('data-path-step="discoveries"');
    expect(card(s)).toContain('data-action="open-modal" data-modal="discoveries"');
    expect(research(s, "forestry")).toBe(true);
    expect(card(s)).toContain('data-path-step="shipping"');
    sailOnce(s);
    expect(pathOf(s)).toMatchObject({ open: ["campaign"], done: ["discoveries", "shipping"] });
    expect(card(s)).toContain(PATH.shipping.returned("Möwe", s.shipping!.ships[0]!.earned));
    const done = card(s, context([], 1));
    expect(done).toContain(`data-nearest-dream="${nearestDream(s)!.kind}"`);
    expect(done).toContain('data-modal="harbor" data-tab="goals"');
  });

  it("needs no earlier step for a later one", () => {
    const s = town();
    sailOnce(s);
    expect(pathOf(s)!.open).toEqual(["discoveries", "campaign"]);
    expect(pathOf(town(), context([], 2))!.open).toEqual(["discoveries", "shipping"]);
  });

  it("says what the ship still costs, when it leaves and when it is back", () => {
    const s = town();
    research(s, "depots");
    s.goods.wood = 18;
    expect(card(s)).toContain("fehlt 12");
    s.goods.wood = 60;
    shippingAction(s, "build:jolle");
    expect(card(s)).toContain(PATH.shipping.plan("Möwe"));
    // With a plan of its own the office repeats that instead of a suggestion.
    const own = structuredClone(s);
    own.shipping!.ships[0]!.route.export = "wood";
    expect(card(own)).not.toContain(PATH.shipping.plan("Möwe"));
    expect(card(own)).toContain(SHIP.guide.start("Möwe"));
    shippingAction(s, "trip:1");
    expect(card(s)).toContain(PATH.shipping.leaving("Möwe"));
    s.goods.wood = 11;
    expect(card(s)).toContain(PATH.shipping.waiting("Möwe", 10, "Holz"));
    s.goods.wood = 40;
    stepSimulation(s);
    expect(card(s)).toContain(PATH.shipping.home("3:40"));
    expect(card(s, context(), true)).toContain("3:40");
  });

  it("offers to resume a voyage under way", () => {
    const c = context(["discoveries", "shipping"], 0, 3);
    expect(card(town(), c)).toContain(PATH.campaign.under(C.name(3)));
    expect(card(town(), c)).toContain(PATH.campaign.resume);
    expect(card(town(), context(["discoveries", "shipping"]))).toContain(PATH.campaign.text);
  });

  it("never spends anything from the card and keeps the next building within reach", () => {
    const html = card(town());
    const actions = [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(actions)).toEqual(new Set(["toggle-goal", "open-modal", "path-skip", "select-tool"]));
    expect(html).toContain('data-tool="iron_mine"');
  });
});

describe("skipping", () => {
  const storage = () => {
    const saved = new Map<number, string[]>();
    const memory: NudgeMemory = {
      read: (seed) => saved.get(seed) ?? [],
      write: (seed, keys) => void saved.set(seed, keys),
    };
    return memory;
  };

  it("moves on to the next step and is remembered for this town only", () => {
    const memory = storage();
    const s = town();
    const guide = new NudgeGuide(memory);
    guide.skip(s, "discoveries");
    guide.skip(s, "campaign");
    const again = new NudgeGuide(memory).skipped(structuredClone(s));
    expect([...again]).toEqual(["discoveries", "campaign"]);
    expect(pathOf(s, { ...context(), skipped: again })!.open).toEqual(["shipping"]);
    expect(new NudgeGuide(memory).skipped({ ...s, seed: s.seed + 1 }).size).toBe(0);
    // A skipped step never counts as done.
    expect(pathOf(s, { ...context(), skipped: again })!.done).toEqual([]);
  });

  it("starts afresh with a restarted island", () => {
    const memory = storage();
    const s = town();
    new NudgeGuide(memory).skip(s, "shipping");
    expect(new NudgeGuide(memory).skipped(createInitialState(s.seed)).size).toBe(0);
  });

  it("does not mistake an answered suggestion for a skipped step", () => {
    const memory = storage();
    memory.write(lit.seed, ["discoveries", "shipping", "campaign"]);
    expect(new NudgeGuide(memory).skipped(town()).size).toBe(0);
  });

  it("leads to the nearest dream once everything is skipped", () => {
    const html = card(town(), context(["discoveries", "shipping", "campaign"]));
    expect(html).toContain("data-nearest-dream");
    expect(html).toContain(STORY.book);
  });
});

describe("existing towns", () => {
  it("reads progress from a save that has never heard of the path", () => {
    const s = town();
    research(s, "tutors");
    sailOnce(s);
    const old = deserializeGameState(serializeGameState(s))!;
    expect(pathOf(old)).toMatchObject({ open: ["campaign"], done: ["discoveries", "shipping"] });
    const bare = town();
    delete bare.shipping;
    delete bare.discoveries;
    expect(pathOf(deserializeGameState(serializeGameState(bare))!)!.open).toHaveLength(3);
  });

  it("steps aside for a shortage, a followed dream, a ready honor and a voyage town", () => {
    const s = town();
    expect(pathOf(s)).not.toBeNull();
    for (const code of ["capacity", "blocked_pickup", "blocked_supply", "unpause", "build_woodcutter"] as const)
      expect(charterPath(s, { code }, context())).toBeNull();
    // Saving up for an optional building is no emergency.
    expect(charterPath(s, { code: "wait_material" }, context())).not.toBeNull();

    const dreamer = town();
    followAmbition(dreamer, "garden");
    expect(pathOf(dreamer)).toBeNull();
    expect(card(dreamer)).toContain(TITLES.garden[0]);

    const rich = town();
    Object.assign(rich.stats, { toolsProduced: 180, breadProduced: 120, ciderProduced: 100 });
    rich.gold = ENDOWMENT.craft;
    expect(pathOf(rich)).toBeNull();
    expect(card(rich)).toContain("has-ready-honor");

    const away = createInitialState(CAMPAIGN_BASE + 4);
    away.stats.harborStage = 5;
    expect(pathOf(away)).toBeNull();
    delete away.expedition;
    expect(pathOf(away)).toBeNull();
  });
});

describe("goal card", () => {
  it("stays open after the charter and names the next step when the player closes it", () => {
    const s = town();
    expect(card(s)).toContain('aria-expanded="true"');
    const closed = card(s, context(), true);
    expect(closed).toContain("is-collapsed");
    expect(closed).toContain(PATH.discoveries.title);
    expect(card(s, context(["discoveries"]), true)).toContain(PATH.shipping.title);
    const done = card(s, context(["discoveries", "shipping", "campaign"]), true);
    expect(done).toContain(TITLES[nearestDream(s)!.kind][0]);
    expect(done).not.toContain(STORY.title);
  });

  it("picks the dream with the most progress and counts the endowment", () => {
    const s = town();
    s.gold = 0;
    Object.assign(s.stats, { toolsProduced: 170, breadProduced: 110, ciderProduced: 90 });
    const near = nearestDream(s)!;
    expect(near.kind).toBe("craft");
    expect(near.goals.at(-1)).toEqual({ key: "gold", value: 0, target: ENDOWMENT.craft });
    s.story!.honors.craft = 1;
    expect(nearestDream(s)!.kind).not.toBe("craft");
    for (const kind of ["garden", "trade", "study", "island"] as const) s.story!.honors[kind] = 1;
    expect(nearestDream(s)).toBeNull();
    expect(card(s, context(["discoveries", "shipping", "campaign"]))).not.toContain("data-nearest-dream");
  });
});

describe("suggestions for the path", () => {
  const keys = (s: GameState, open: boolean, c = context()) =>
    nudges(s, currentGoal(s), pathOf(s, c), open).map((n) => n.key);
  const quiet = () => ({ read: () => ["market", "meet", "stall", "garden", "council", "walk"], write: () => {} });

  it("offers all open steps before a dream, but only while the card is closed", () => {
    const s = town();
    const found = keys(s, false);
    expect(found.filter((k) => ["discoveries", "shipping", "campaign", "dream"].includes(k))).toEqual([
      "discoveries",
      "shipping",
      "campaign",
      "dream",
    ]);
    for (const key of ["discoveries", "shipping", "campaign", "dream"]) expect(keys(s, true)).not.toContain(key);
    expect(keys(s, false, context(["shipping"]))).not.toContain("shipping");
  });

  it("only suggests what the player can do right now", () => {
    const s = town();
    s.gold = 100;
    expect(keys(s, false)).not.toContain("discoveries");
    expect(keys(s, false)).not.toContain("shipping");
    s.gold = 4000;
    shippingAction(s, "build:jolle");
    expect(keys(s, false)).toContain("shipping");
    shippingAction(s, "trip:1");
    expect(keys(s, false)).not.toContain("shipping");
  });

  it("keeps the usual pauses between the steps", () => {
    const s = town();
    const guide = new NudgeGuide(quiet());
    const tick = () => {
      s.tick++;
      return guide.update(s, true, false, currentGoal(s), pathOf(s));
    };
    // The greeting names the step on the card.
    const back = guide.update(s, true, false, currentGoal(s), pathOf(s))!;
    expect(back).toMatchObject({ code: "resume", action: { modal: "discoveries" } });
    expect(renderNudge(s, back)).toContain(PATH.discoveries.title);
    guide.settle(false);
    const starts: [string, number][] = [];
    for (let i = 0; i < T.afterDismiss + 3 * (T.afterUse + T.settle + 2); i++) {
      const shown = tick();
      if (!shown) continue;
      starts.push([shown.key, s.tick]);
      guide.settle(true);
    }
    expect(starts.map(([key]) => key)).toEqual(["discoveries", "shipping", "campaign"]);
    starts.slice(1).forEach(([, at], i) => expect(at - starts[i]![1]).toBeGreaterThanOrEqual(T.afterUse));
  });

  it("opens the matching dialog", () => {
    const s = town();
    const list = nudges(s, currentGoal(s), pathOf(s), false);
    for (const key of ["discoveries", "shipping", "campaign"] as const) {
      const html = renderNudge(s, list.find((n) => n.key === key)!);
      expect(html).toContain(`data-modal="${key}"`);
      expect(html).toContain(NUDGES[key][0]);
    }
  });
});

describe("dialogs on the way", () => {
  it("suggests a first discovery that helps now and leaves the choice open", () => {
    const s = town();
    s.goods.wood = 60;
    expect(renderDiscoveries(s)).toContain(DISC.tip.depots);
    s.goods.wood = 20;
    const html = renderDiscoveries(s);
    expect(html).toContain('data-action="discovery-show" data-id="forestry"');
    expect(html).toContain('data-action="research" data-id="tutors">');
    research(s, "tutors");
    expect(renderDiscoveries(s)).not.toContain("discovery-show");
  });

  it("explains the guild voyage to newcomers and keeps the confirmation", () => {
    const s = town();
    const view = { id: 0, browse: true, confirm: false, saved: null, seals: [] };
    expect(renderCampaign(s, view)).toContain(C.newcomer);
    expect(renderCampaign(s, view)).not.toContain('data-id="start"');
    expect(renderCampaign(s, { ...view, seals: [1] })).not.toContain(C.newcomer);
    expect(renderCampaign(s, { ...view, saved: 4 })).toContain('data-id="resume"');
  });

  it("shows the guild voyage when the lighthouse is celebrated", () => {
    const s = town();
    const html = renderModal(s, computeEconomySummary(s), "celebration", { bookTab: "goals", confirmNewIsland: false });
    expect(html).toContain('data-modal="campaign"');
    expect(html).toContain(C.title);
  });
});
