import { describe, expect, it } from "vitest";
import { getTile, isLandTile } from "../engine/pathfinding.ts";
import { planRoad, roadAccess } from "../engine/roads.ts";
import { createInitialState, getKontor } from "../engine/simulation.ts";
import { surveySites } from "../engine/sites.ts";
import { PLAN } from "../i18n/planning.ts";
import { groundToScreen, groundWorld } from "../render/cameraNavigation.ts";
import type { GridPos } from "../engine/types.ts";
import { renderPlacementBar } from "./panels.ts";
import { moveRoadEnd, nearestRoadStart, roadEndAt } from "./roadEnds.ts";

const state = createInitialState(1_340_000_042);
const from = surveySites(state, "house").best!;
const to = state.tiles.find((t) => Math.abs(t.x - from.x) + Math.abs(t.y - from.y) === 4 && planRoad(state, from, t).path.length === 5)!;
const plan = planRoad(state, from, { x: to.x, y: to.y });
const camera = (distance: number, target: GridPos = from) => ({ targetX: target.x, targetZ: target.y, distance, yaw: 0.7, pitchOffset: 0 });
const at = (cam: ReturnType<typeof camera>, tile: GridPos, dx = 0) => {
  const p = groundToScreen(cam, tile.x, tile.y, 1180, 820)!;
  return { x: p.x + dx, y: p.y, w: 1180, h: 820 };
};

describe("ends of a planned road", () => {
  it("projects the ground to the point it was picked from", () => {
    for (const distance of [8, 22, 110]) {
      const cam = camera(distance);
      const ground = groundWorld(cam, 700, 500, 1180, 820);
      const p = groundToScreen(cam, ground.x, ground.z, 1180, 820)!;
      expect(p.x).toBeCloseTo(700, 5);
      expect(p.y).toBeCloseTo(500, 5);
    }
  });

  it("can be grabbed 22 px away at every zoom, but not from open ground", () => {
    for (const distance of [12, 40, 110]) {
      const cam = camera(distance);
      expect(roadEndAt(plan, cam, at(cam, from, -22), true)).toBe("from");
      expect(roadEndAt(plan, cam, at(cam, from, -60), true)).toBeNull();
    }
    // Zoomed out, both targets overlap. The closer end wins.
    const far = camera(110);
    expect(roadEndAt(plan, far, at(far, from), true)).toBe("from");
    expect(roadEndAt(plan, far, at(far, to), true)).toBe("to");
  });

  it("leaves a marker beyond the screen edge alone", () => {
    // Pan until the marker sits just left of the picture.
    const pans = Array.from({ length: 400 }, (_, i) => ({ ...camera(22), targetX: from.x + i * 0.1, targetZ: from.y - i * 0.1 }));
    const x = (cam: (typeof pans)[number]) => groundToScreen(cam, from.x, from.y, 1180, 820)!.x;
    const outside = pans.find((cam) => x(cam) < 0 && x(cam) > -20)!;
    const inside = pans.find((cam) => x(cam) >= 0 && x(cam) < 20)!;
    const y = groundToScreen(outside, from.x, from.y, 1180, 820)!.y;
    expect(roadEndAt(plan, outside, { x: 2, y, w: 1180, h: 820 }, true)).toBeNull();
    expect(roadEndAt(plan, inside, at(inside, from), true)).toBe("from");
  });

  it("stays fixed on a suggested connection and before the route has a destination", () => {
    const cam = camera(22);
    expect(roadEndAt({ ...plan, connection: true }, cam, at(cam, from), true)).toBeNull();
    expect(roadEndAt(planRoad(state, from, null), cam, at(cam, from), true)).toBeNull();
    expect(roadEndAt(null, cam, at(cam, from), true)).toBeNull();
  });

  it("moves one end, keeps the other and prices the new route", () => {
    const next = plan.path[1]!;
    const start = moveRoadEnd(state, plan, "from", next, "dirt");
    expect([start.from, start.to]).toEqual([next, plan.to]);
    expect(start.gold).toBe(plan.gold - 4);
    const end = moveRoadEnd(state, plan, "to", next, "stone");
    expect([end.from, end.to]).toEqual([plan.from, next]);
    expect(end.gold).toBe(24);
  });

  it("asks for the new tile once an end is picked and still needs the confirmation", () => {
    const bar = (pick: "from" | "to" | null) =>
      renderPlacementBar(state, "road", plan.to, null, false, plan, "dirt", null, undefined, undefined, pick);
    expect(bar(null)).toContain(PLAN.moveEnd);
    expect(bar("from")).toContain(PLAN.pickedStart);
    expect(bar("to")).toContain(PLAN.pickedEnd);
    expect(bar("from")).toContain('data-action="confirm-placement"');
  });

  it("explains a start that was moved into the water", () => {
    const water = state.tiles.find((t) => !isLandTile(t))!;
    const wet = moveRoadEnd(state, plan, "from", { x: water.x, y: water.y }, "dirt");
    const html = renderPlacementBar(state, "road", wet.from, null, false, wet, "dirt");
    expect(html).toContain(PLAN.startIssue.water);
    expect(html).not.toContain('data-action="confirm-placement"');
  });
});

it("starts at the nearest usable tile when the first tap lands just beside the shore", () => {
  const kontor = getKontor(state)!;
  const open = (x: number, y: number) => roadAccess(state, { x, y }).length > 0;
  // Two tiles off the land, where the four direct neighbours do not help.
  const miss = state.tiles.find((t) => !isLandTile(t) && Math.hypot(t.x - kontor.x, t.y - kontor.y) < 14 &&
    ![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => open(t.x + x!, t.y + y!)) &&
    [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([x, y]) => open(t.x + x!, t.y + y!)))!;
  const cam = camera(60, miss);
  const start = nearestRoadStart(state, cam, at(cam, miss), { x: miss.x, z: miss.y })!;
  expect(open(start.x, start.y)).toBe(true);
  expect(Math.hypot(start.x - miss.x, start.y - miss.y)).toBeLessThanOrEqual(2);
  // Close up, two tiles are far more than a fingertip.
  const close = camera(9, miss);
  const reached = nearestRoadStart(state, close, at(close, miss), { x: miss.x, z: miss.y });
  expect(!reached || Math.hypot(reached.x - miss.x, reached.y - miss.y) <= 1.5).toBe(true);
  expect(getTile(state, miss.x, miss.y)).toBeTruthy();
});
