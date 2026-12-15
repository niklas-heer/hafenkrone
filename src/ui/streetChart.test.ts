import { describe, expect, it } from "vitest";
import { buildingAccess, planConnection } from "../engine/connections.ts";
import { buildRoad } from "../engine/roads.ts";
import { createInitialState, getKontor, placeBuilding } from "../engine/simulation.ts";
import { PLAN } from "../i18n/planning.ts";
import { VIEW } from "../i18n/islandView.ts";
import { renderInspector } from "./inspector.ts";
import { concerns, renderIslandView } from "./islandView.ts";
import { roadPanel } from "./planning.ts";
import { streetBounds, streetGuide, streetHit, streetPoint } from "./streetChart.ts";

const point = { x: 30, y: 30, distance: 18, yaw: 0.65, pedestrians: false };
function settlement() {
  const town = createInitialState(1_340_000_042);
  const k = getKontor(town)!;
  const r = placeBuilding(town, "house", k.x - 4, k.y - 5);
  if (!r.ok) throw Error(r.reason);
  return { town, k, house: r.building };
}

describe("street map", () => {
  it("finds small plots on the largest island and clamps taps to the crop", () => {
    const { town, k, house } = settlement();
    const { x, y, span } = streetBounds(town);
    expect(span).toBeLessThan(town.mapWidth / 3);
    expect(streetPoint(town, -0.01, 1)).toEqual({ x, y: y + span - 1 });
    for (const b of [house, k]) {
      expect(streetPoint(town, (b.x + 0.5 - x) / span, (b.y + 0.5 - y) / span)).toEqual({ x: b.x, y: b.y });
    }
    const empty = renderIslandView(createInitialState(), point, true);
    expect(empty).toContain(VIEW.noAddresses);
    expect(empty).toContain('data-tool="house"');
  });

  it("snaps a near miss, honors hits on the Kontor, and ignores far-away taps", () => {
    const { town, k, house } = settlement();
    const { x, y, span } = streetBounds(town);
    const tap = (tx: number, ty: number) => streetHit(town, (tx - x) / span, (ty - y) / span, 240);
    expect(tap(house.x - 0.2, house.y + 1)).toBe(house);
    expect(tap(k.x + 0.05, k.y + 0.05)).toBe(k);
    expect(tap(x, y)).toBeUndefined();
    expect(streetGuide(town)).toContain('data-action="chart-locate"');
    expect(streetGuide(town)).not.toContain(`${house.x} / ${house.y}`);
  });

  it("previews, connects, then paves the same home and only quotes the extra bonus", () => {
    const { town, house, k } = settlement();
    expect(renderInspector(town, k, false)).not.toContain("plan-connection");
    expect(renderInspector(town, house, true)).not.toContain("plan-connection");
    expect(streetGuide(town)).toContain(VIEW.network(0, 1));
    expect(renderInspector(town, house, false)).toContain(PLAN.suggestRoad);
    const start = town.gold;
    const dirt = planConnection(town, house.id, "dirt")!;
    const stone = planConnection(town, house.id, "stone")!;
    expect(roadPanel(town, stone, "", false, "stone")).toContain("+10");
    expect(roadPanel(town, dirt, "", false)).toContain("+5");
    expect(town.gold).toBe(start);
    expect(buildRoad(town, dirt)).toBe(true);
    expect(buildingAccess(town, house)).toBe("dirt");
    const expired = roadPanel(town, dirt, "cancel", false);
    expect(expired).toContain(PLAN.already);
    expect(expired).not.toContain("confirm-placement");
    expect(streetGuide(town)).toContain(VIEW.network(1, 1));
    expect(renderInspector(town, house, false)).toContain(PLAN.suggestPaving);
    const upgrade = planConnection(town, house.id, "stone")!;
    const panel = roadPanel(town, upgrade, "", false, "stone");
    expect(panel).toContain("+5");
    expect(panel).toMatch(/data-kind="dirt"\s+disabled/);
    expect(roadPanel({ ...town, gold: 0 }, upgrade, "", false, "stone")).not.toContain("confirm-placement");
    expect(buildRoad(town, upgrade)).toBe(true);
    expect(town.gold).toBe(start - dirt.gold - upgrade.gold);
    expect(renderInspector(town, house, false)).not.toContain("plan-connection");
    expect(roadPanel(town, dirt, "cancel", false)).not.toContain("+-5");
    expect(streetGuide(town)).toContain(VIEW.noGaps);
  });

  it("distinguishes a warehouse surplus from an emergency", () => {
    const { town, k } = settlement();
    const r = placeBuilding(town, "woodcutter", k.x + 3, k.y - 6);
    if (!r.ok) throw Error(r.reason);
    Object.assign(r.building, { buildProgress: 100, outputBuffer: 100 });
    town.goods.wood = 999;
    expect(renderInspector(town, r.building, false)).toContain(PLAN.suggestRoad);
    expect(concerns(town)[0]?.surplus).toBe(true);
    expect(renderIslandView(town, point)).not.toContain(VIEW.trouble);
    r.building.onFire = true;
    expect(concerns(town)[0]?.surplus).toBe(false);
    expect(renderIslandView(town, point)).toContain(VIEW.trouble);
    expect(renderInspector(town, r.building, false)).not.toContain("plan-connection");
  });
});
