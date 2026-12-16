import { describe, expect, it } from "vitest";
import { createInitialState, getKontor } from "../engine/simulation.ts";
import { clock, slots } from "../engine/traffic.ts";
import type { Building, MobilityState } from "../engine/types.ts";
import { HOUSEHOLD as H } from "../i18n/household.ts";
import { householdGroceries } from "./household.ts";
import { renderInspector } from "./inspector.ts";

function home(ledger: Partial<MobilityState> = {}) {
  const state = createInitialState(1_340_000_042);
  const depot = getKontor(state)!;
  const house: Building = { ...depot, id: 99, type: "house", x: depot.x - 4, y: depot.y - 5, buildProgress: 100, residents: 4 };
  state.buildings.push(house);
  state.mobility = { tick: state.tick, detours: 0, pauses: [], pantry: [], sales: [], ...ledger };
  const now = clock(state.tick);
  const person = (n: number, id = house.id) => id * 32 + n;
  return { state, house, now, person, html: () => renderInspector(state, house, false) };
}

describe("household shopping", () => {
  it("separates groceries on the way, at home and sold out, for this home only", () => {
    const { state, house, now, person, html } = home();
    state.mobility!.pantry = [[house.id, 2], [house.id + 1, 7]];
    state.mobility!.sales = [
      [person(0), 1, now + 4],
      [person(1), 2, now + 1],
      [person(2), 2, now],
      [person(3), 0, now + 3],
      [person(0, house.id + 1), 1, now + 4],
    ];
    expect(householdGroceries(state, house.id)).toEqual({ bread: 1, fish: 1, delivered: 1, pantry: 2, soldOut: 1 });
    for (const text of [H.onTheWay(1, "Brot"), H.onTheWay(1, "Fisch"), H.pantry(2), H.soldOut(1)]) expect(html()).toContain(text);
    expect(html()).not.toContain(H.none);
  });

  it("still credits a delivery after the household has eaten it", () => {
    const { state, now, person, html } = home();
    state.mobility!.sales = [[person(0), 2, now]];
    expect(html()).toContain(H.delivered(1));
    expect(html()).not.toContain(H.pantry(1));
  });

  it("settles a paused ledger without changing it", () => {
    const { state, house, now, person } = home();
    state.mobility!.sales = [[person(0), 1, now + 2], [person(1), 0, now + 2]];
    const saved = structuredClone(state.mobility);
    state.tick++;
    expect(householdGroceries(state, house.id)).toEqual({ bread: 0, fish: 0, delivered: 1, pantry: 1, soldOut: 1 });
    state.tick += slots / 2;
    expect(householdGroceries(state, house.id)).toEqual({ bread: 0, fish: 0, delivered: 0, pantry: 1, soldOut: 0 });
    expect(state.mobility).toEqual(saved);
  });

  it("offers one walk from an occupied home, including saves without a ledger", () => {
    const { state, house, html } = home();
    delete state.mobility;
    const button = `data-action="visit" data-id="routes" data-home="${house.id}"`;
    expect(html().split(button)).toHaveLength(2);
    expect(html()).toContain(H.none);
    for (const change of [{ residents: 0 }, { onFire: true }, { buildProgress: 40 }]) {
      expect(renderInspector(state, { ...house, ...change }, false)).not.toContain(button);
    }
  });
});
