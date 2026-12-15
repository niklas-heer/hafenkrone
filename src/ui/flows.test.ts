import { describe, expect, it } from "vitest";
import { ALL_GOODS } from "../engine/buildings.ts";
import { FLOW_WINDOW_TICKS, recordFlow, sampleStock } from "../engine/flows.ts";
import { canPlaceBuilding, createInitialState, placeBuilding } from "../engine/simulation.ts";
import type { Building, BuildingType, Cart, GameState } from "../engine/types.ts";
import { FLOW } from "../i18n/flows.ts";
import { flowStatus, flowUses, isNeeded, outsideStore, renderFlows } from "./flows.ts";

/** A town without any measurement yet, as after loading a save. */
const unmeasured = (): GameState => structuredClone(createInitialState(7));

function build(state: GameState, type: BuildingType): Building {
  for (let y = 0; y < state.mapHeight; y++) {
    for (let x = 0; x < state.mapWidth; x++) {
      if (!canPlaceBuilding(state, type, x, y).ok) continue;
      const res = placeBuilding(state, type, x, y);
      if (!res.ok) throw new Error(res.reason);
      res.building.buildProgress = 100;
      return res.building;
    }
  }
  throw new Error(`no spot for ${type}`);
}

function run(state: GameState, ticks: number, change: (i: number) => void = () => {}): void {
  sampleStock(state);
  for (let i = 1; i <= ticks; i++) {
    state.tick += 1;
    change(i);
    sampleStock(state);
  }
}

const cart = (role: Cart["role"], amount: number): Cart => ({
  id: 1, role, homeBuildingId: 1, targetBuildingId: 1, good: "wood", amount, state: "to_target", path: [], pathIndex: 0, stepProgress: 0, x: 0, y: 0,
});

describe("flow status", () => {
  const flow = (delta: number, ticks = FLOW_WINDOW_TICKS) => ({ made: 0, used: 0, delta, ticks });
  it.each([
    [0, flow(-3), "empty"],
    [60, flow(5), "full"],
    [20, flow(0, 0), "waiting"],
    [20, flow(-9, 12), "collecting"],
    [9, flow(-9), "short"],
    [20, flow(-9), "falling"],
    [20, flow(4), "rising"],
    [20, flow(0), "steady"],
  ] as const)("reads stock %i with %o as %s", (have, f, expected) => {
    expect(flowStatus(have, 60, f)).toBe(expected);
  });
});

describe("goods outside the warehouse", () => {
  it("counts buffers, loaded carts and ships, but no carts that only act out a delivery", () => {
    const state = unmeasured();
    build(state, "woodcutter").outputBuffer = 3;
    state.carts = [cart("collect", 2), cart("supply", 1), cart("build", 1), cart("deliver_house", 1)];
    expect(outsideStore(state, "wood")).toEqual({ producers: 3, workshops: 0, carts: 3, ships: 0 });
    build(state, "weaver").inputBuffer = 2;
    expect(outsideStore(state, "wool")).toEqual({ producers: 0, workshops: 2, carts: 0, ships: 0 });
  });
});

describe("goods flow view", () => {
  it("offers every good and marks the chosen one", () => {
    const html = renderFlows(unmeasured(), "fish");
    for (const good of ALL_GOODS) expect(html).toContain(`data-action="flow-good" data-good="${good}"`);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/data-good="fish" aria-pressed="true"/);
  });

  it("shows no numbers as measured before there is a measurement", () => {
    const state = unmeasured();
    const html = renderFlows(state, "wood");
    expect(html).toContain(FLOW.begin);
    expect(html).toContain(FLOW.collecting(0));
    expect(html.match(/<dd class="num">–<\/dd>/g)).toHaveLength(3);
    expect(html).not.toContain("NaN");
    sampleStock(state); // a baseline alone is no measurement either
    expect(renderFlows(state, "wood").match(/<dd class="num">–<\/dd>/g)).toHaveLength(3);
  });

  it("says how far a partial measurement has come", () => {
    const state = unmeasured();
    run(state, 92);
    const html = renderFlows(state, "wood");
    expect(html).toContain(FLOW.collecting(23));
    expect(html).toContain("flow-gap");
    expect(html).not.toContain(FLOW.begin);
  });

  it("shows the measured minute with trend and true counts", () => {
    const state = unmeasured();
    state.goods.fish = 30;
    run(state, FLOW_WINDOW_TICKS, (i) => {
      if (i % 80 === 0) recordFlow(state, "fish", "made", 1);
      if (i % 32 !== 0) return;
      state.goods.fish -= 1;
      recordFlow(state, "fish", "used", 1);
    });
    const html = renderFlows(state, "fish");
    expect(html).toContain(FLOW.window);
    expect([...html.matchAll(/<dd class="num">(.*?)<\/dd>/g)].map((m) => m[1])).toEqual(["3", "7", "−7"]);
    expect(html).toContain(FLOW.reason.fallingUsed);
    expect(html).toContain(FLOW.chart("Fisch", 30, 23, 23, 30, 60));
    expect(html).not.toContain("flow-gap");
  });

  it("leads to the workshop that needs help first", () => {
    const state = unmeasured();
    state.gold = 9999;
    state.goods.wood = state.goods.tools = 60;
    build(state, "weaver").inputBuffer = 1;
    const stuck = build(state, "weaver");
    stuck.inputBuffer = 4;
    stuck.paused = true;
    const [weavers] = flowUses(state, "wool");
    expect(weavers).toMatchObject({ count: 2, blocked: true, detail: FLOW.issue.paused });
    expect(renderFlows(state, "wool")).toContain(`data-action="focus-building" data-id="${stuck.id}"`);
    expect(renderFlows(state, "ore")).toContain(FLOW.notBuilt);
  });

  it("warns only about goods that someone on the island uses", () => {
    const state = unmeasured();
    state.goods.fish = 0;
    expect(isNeeded(state, "fish")).toBe(false);
    expect(renderFlows(state, "wood")).not.toContain("is-alert");
    expect(renderFlows(state, "fish")).toContain(FLOW.reason.emptyIdle);
    build(state, "house");
    expect(renderFlows(state, "wood")).toMatch(/is-alert" data-action="flow-good" data-good="fish"/);
    expect(renderFlows(state, "fish")).toContain(FLOW.reason.emptyNeeded);
  });
});

it("recognizes direct deliveries even when the warehouse never sees the grain", () => {
  const s = unmeasured();
  const mill = build(s, "windmill");
  mill.inputBuffer = 1;
  expect(renderFlows(s, "grain")).toContain(FLOW.direct);
  expect(renderFlows(s, "grain")).not.toMatch(/is-alert" data-action="flow-good" data-good="grain"/);
  build(s, "windmill");
  expect(renderFlows(s, "grain")).toContain(FLOW.reason.emptyNeeded);
});
