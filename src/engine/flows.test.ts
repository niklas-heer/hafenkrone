import { describe, expect, it } from "vitest";
import { FLOW_WINDOW_TICKS, goodFlow, recordFlow, sampleStock, stockHistory } from "./flows.ts";
import { deserializeGameState } from "./save.ts";
import { createInitialState } from "./simulation.ts";
import type { GameState } from "./types.ts";

/** A town without any measurement yet, as after loading a save. */
const unmeasured = (): GameState => structuredClone(createInitialState(7));

const NOTHING = { made: 0, used: 0, delta: 0, ticks: 0 };

/** One simulation step: time moves first, then goods change, then the sample closes it. */
function step(state: GameState, change: () => void = () => {}): void {
  state.tick += 1;
  change();
  sampleStock(state);
}

describe("goods flow", () => {
  it("has nothing to say before the first sample", () => {
    const state = unmeasured();
    recordFlow(state, "fish", "made", 3);
    expect(goodFlow(state, "fish")).toEqual(NOTHING);
    expect(stockHistory(state, "fish")).toEqual([]);
    sampleStock(state);
    expect(goodFlow(state, "fish")).toEqual(NOTHING);
    expect(stockHistory(state, "fish")).toEqual([state.goods.fish]);
  });

  it("keeps made, used and stock change apart", () => {
    const state = unmeasured();
    const start = state.goods.fish;
    sampleStock(state);
    step(state, () => recordFlow(state, "fish", "made", 2)); // still at the hut
    step(state, () => {
      state.goods.fish -= 3;
      recordFlow(state, "fish", "used", 3);
    });
    step(state, () => (state.goods.fish += 10)); // bought: neither made nor used
    expect(goodFlow(state, "fish")).toEqual({ made: 2, used: 3, delta: 7, ticks: 3 });
    expect(goodFlow(state, "wood")).toEqual({ ...NOTHING, ticks: 3 });
    expect(stockHistory(state, "fish")).toEqual([start, start, start - 3, start + 7]);
  });

  it("forgets what is older than one minute", () => {
    const state = unmeasured();
    sampleStock(state);
    step(state, () => {
      state.goods.wood -= 5;
      recordFlow(state, "wood", "used", 5);
    });
    for (let i = 1; i < FLOW_WINDOW_TICKS; i++) step(state);
    expect(goodFlow(state, "wood")).toEqual({ made: 0, used: 5, delta: -5, ticks: FLOW_WINDOW_TICKS });
    step(state);
    expect(goodFlow(state, "wood")).toEqual({ ...NOTHING, ticks: FLOW_WINDOW_TICKS });
    expect(stockHistory(state, "wood")).toHaveLength(FLOW_WINDOW_TICKS + 1);
  });

  it("matches a full recount over many wraps of the ring", () => {
    const state = unmeasured();
    sampleStock(state);
    const log: Array<[made: number, used: number, stock: number]> = [[0, 0, state.goods.grain]];
    for (let i = 1; i <= FLOW_WINDOW_TICKS * 3 + 17; i++) {
      const made = i % 7 === 0 ? 2 : 0;
      const used = i % 11 === 0 ? 1 : 0;
      step(state, () => {
        recordFlow(state, "grain", "made", made);
        recordFlow(state, "grain", "used", used);
        state.goods.grain += made - used;
      });
      log.push([made, used, state.goods.grain]);
    }
    const recent = log.slice(-FLOW_WINDOW_TICKS);
    expect(goodFlow(state, "grain")).toEqual({
      made: recent.reduce((n, r) => n + r[0], 0),
      used: recent.reduce((n, r) => n + r[1], 0),
      delta: state.goods.grain - log.at(-FLOW_WINDOW_TICKS - 1)![2],
      ticks: FLOW_WINDOW_TICKS,
    });
    expect(stockHistory(state, "grain")).toEqual(log.slice(-FLOW_WINDOW_TICKS - 1).map((r) => r[2]));
  });

  it("shows player actions between two ticks at once and counts them only once", () => {
    const state = unmeasured();
    sampleStock(state);
    step(state);
    state.goods.wood -= 4;
    recordFlow(state, "wood", "used", 4);
    expect(goodFlow(state, "wood")).toEqual({ made: 0, used: 4, delta: -4, ticks: 1 });
    sampleStock(state); // a second sample for the same tick must not hide the purchase
    expect(goodFlow(state, "wood")).toMatchObject({ used: 4, delta: -4 });
    step(state);
    expect(goodFlow(state, "wood")).toEqual({ made: 0, used: 4, delta: -4, ticks: 2 });
  });

  it("never mixes towns, leaves saves alone and starts over after a load or a time jump", () => {
    const state = unmeasured();
    const before = JSON.stringify(state);
    sampleStock(state);
    expect(JSON.stringify(state)).toBe(before);
    step(state, () => recordFlow(state, "ore", "made", 1));
    expect(goodFlow(unmeasured(), "ore")).toEqual(NOTHING);

    const loaded = deserializeGameState(JSON.stringify(state))!;
    expect(goodFlow(loaded, "ore")).toEqual(NOTHING);

    state.tick += 50;
    expect(goodFlow(state, "ore")).toEqual(NOTHING);
    sampleStock(state);
    expect(goodFlow(state, "ore")).toEqual(NOTHING);
  });

  it("ignores amounts that moved nothing", () => {
    const state = unmeasured();
    sampleStock(state);
    for (const n of [0, -2, NaN, Infinity]) recordFlow(state, "fish", "used", n);
    expect(goodFlow(state, "fish").used).toBe(0);
  });
});
