import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RELATION_LEVELS,
  PORT_IDS,
  ensureShipping,
  roundTripTicks,
  shippingAction,
  shippingOf,
  suggestTrip,
  ticksUntilHome,
  updateShipping,
} from "../engine/shipping.ts";
import { createInitialState } from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { SHIP, SHIP_KIND_COPY, SHIP_PORTS, formatShippingLog, shipName } from "../i18n/shipping.ts";
import { renderShipping, shippingGuide } from "./shipping.ts";

function island(): GameState {
  const state = createInitialState(9);
  state.stats.harborStage = 1;
  state.gold = 5000;
  state.goods.wood = 100;
  state.goods.tools = 50;
  state.goods.cloth = 50;
  state.goods.fish = 40;
  return state;
}

interface Button {
  id: string;
  disabled: boolean;
  pressed: boolean;
}

function buttons(html: string): Button[] {
  return [...html.matchAll(/<button([^>]*)>/g)].map((m) => {
    const attrs = m[1]!;
    return {
      id: /data-id="([^"]*)"/.exec(attrs)?.[1] ?? "",
      disabled: /\sdisabled(\s|$)/.test(attrs),
      pressed: attrs.includes('aria-pressed="true"'),
    };
  });
}

function button(html: string, id: string): Button {
  const found = buttons(html).find((b) => b.id === id);
  expect(found, id).toBeDefined();
  return found!;
}

describe("shipping modal", () => {
  it("explains how to open the shipyard while it is closed", () => {
    const html = renderShipping(createInitialState(9));
    expect(html).toContain(SHIP.locked.title);
    expect(buttons(html)).toHaveLength(0);
  });

  it("guides a new captain to the first ship and shows the whole sea chart", () => {
    const state = island();
    const html = renderShipping(state);
    expect(html).toContain(SHIP.first.build);
    for (const id of PORT_IDS) expect(html).toContain(SHIP_PORTS[id].name);
    for (const kind of Object.values(SHIP_KIND_COPY)) expect(html).toContain(kind.name);
    expect(button(html, "build:jolle").disabled).toBe(false);
    expect(button(html, "build:kogge").disabled).toBe(true);
    expect(html).toContain("<svg class=\"shp-port-art");
    expect(html).toContain("<svg class=\"shp-ship-art");
    expect(shippingOf(state)).toBeUndefined();
  });

  it("walks through building a ship and planning its route", () => {
    const state = island();
    expect(shippingAction(state, "build:jolle")).toBe(true);
    let html = renderShipping(state);
    expect(html).toContain(shipName(1));
    expect(html).toContain(SHIP.first.idea(12, "Holz", SHIP_PORTS.salzwiek.name, 15));
    expect(button(html, "auto:1:on").disabled).toBe(true);
    expect(button(html, "port:1:salzwiek").pressed).toBe(true);
    expect(button(html, "port:1:sonnenkap").disabled).toBe(true);

    expect(shippingAction(state, "export:1:fish")).toBe(true);
    html = renderShipping(state);
    expect(html).toContain(SHIP.forecastTitle);
    expect(html).toContain(SHIP.guide.start(shipName(1)));
    expect(button(html, "auto:1:on").disabled).toBe(false);
    expect(button(html, "back:1:wool").disabled).toBe(false);
    expect(buttons(html).some((b) => b.id === "back:1:fish")).toBe(false);

    expect(shippingAction(state, "auto:1:on")).toBe(true);
    state.tick += 1;
    updateShipping(state);
    html = renderShipping(state);
    expect(html).toContain(SHIP.status.outbound(SHIP_PORTS.salzwiek.name));
    expect(button(html, "recall:1").disabled).toBe(false);
    expect(html).toContain(formatShippingLog(shippingOf(state)!.log[0]!));
  });

  it("offers a first trip in one tap and says when the ship is back", () => {
    const state = island();
    shippingAction(state, "build:jolle");
    expect(button(renderShipping(state), "trip:1").disabled).toBe(false);
    expect(shippingAction(state, "trip:1")).toBe(true);
    const s = shippingOf(state)!;
    expect(s.ships[0]!.route).toEqual({ port: "salzwiek", export: "wood", reserve: 15, back: "gold", auto: true });
    expect(renderShipping(state)).toContain(SHIP.first.leaving(shipName(1)));
    state.tick++;
    updateShipping(state);
    expect(state.goods.wood).toBe(70 - 12);
    const ship = s.ships[0]!;
    const promised = ticksUntilHome(state, s, ship);
    expect(promised).toBe(roundTripTicks(s, ship, "salzwiek", state));
    expect(renderShipping(state)).toContain(SHIP.first.home("3:40"));
    // The promise holds in every phase of the trip.
    for (let left = promised; left > 0; left--) {
      expect(ticksUntilHome(state, s, ship)).toBe(left);
      state.tick++;
      updateShipping(state);
    }
    expect(s.voyages).toBe(1);
    expect(renderShipping(state)).toContain(SHIP.stats.voyages);
  });

  it("names what is missing for the first ship and points to the trader", () => {
    const state = island();
    state.goods.wood = 18;
    const html = renderShipping(state);
    expect(button(html, "build:jolle").disabled).toBe(true);
    expect(html).toContain(SHIP.first.missing);
    expect(html).toContain('data-modal="trader"');
    state.goods.wood = 40;
    state.gold = 100;
    expect(renderShipping(state)).toContain(SHIP.first.missingGold);
  });

  it("suggests another surplus while wood is short and leaves an own plan alone", () => {
    const state = island();
    shippingAction(state, "build:jolle");
    const s = shippingOf(state)!;
    state.goods.wood = 20;
    expect(suggestTrip(state, s, s.ships[0]!)).toMatchObject({ port: "birkenholm", good: "fish", load: 12, ready: true });
    Object.assign(state.goods, { fish: 0, cloth: 0, tools: 0 });
    expect(suggestTrip(state, s, s.ships[0]!)).toMatchObject({ good: "wood", ready: false });
    expect(shippingAction(state, "trip:1")).toBe(true);
    expect(renderShipping(state)).toContain(SHIP.first.waiting(shipName(1), 1, "Holz"));
    shippingAction(state, "auto:1:off");
    expect(buttons(renderShipping(state)).some((b) => b.id === "trip:1")).toBe(false);
  });

  it("only offers buttons whose ids the engine accepts", () => {
    const state = island();
    shippingAction(state, "build:jolle");
    shippingAction(state, "export:1:fish");
    ensureShipping(state).ports.salzwiek.relation = RELATION_LEVELS[1]!;
    const html = renderShipping(state);
    const live = buttons(html).filter((b) => !b.disabled && !b.pressed);
    expect(live.length).toBeGreaterThan(20);
    for (const b of live) {
      const copy = structuredClone(state);
      expect(shippingAction(copy, b.id), b.id).toBe(true);
    }
    for (const b of buttons(html).filter((x) => x.disabled)) {
      expect(shippingAction(structuredClone(state), b.id), b.id).toBe(false);
    }
  });

  it("points at the next relation goal once the fleet is busy", () => {
    const state = island();
    state.goods.wood = 30;
    shippingAction(state, "build:jolle");
    shippingAction(state, "export:1:fish");
    shippingAction(state, "auto:1:on");
    state.tick += 1;
    updateShipping(state);
    expect(shippingGuide(state, shippingOf(state)!)).toBe(SHIP.guide.befriend(SHIP_PORTS.salzwiek.name, 15, "Bekannt"));
  });

  it("keeps every shipping button at least 44 px tall", () => {
    const css = readFileSync(new URL("../styles/shipping.css", import.meta.url), "utf8");
    for (const cls of [".shp-choice", ".shp-ship-card"]) {
      const block = css.slice(css.indexOf(`${cls} {`), css.indexOf("}", css.indexOf(`${cls} {`)));
      const height = Number(/min-height:\s*(\d+)px/.exec(block)?.[1]);
      expect(height, cls).toBeGreaterThanOrEqual(44);
    }
    expect(css).toContain(".shp-stepper {\n  width: 48px;");
  });
});
