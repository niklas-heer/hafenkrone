import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createInitialState, placeBuilding } from "../engine/simulation.ts";
import { TICK_MS } from "../engine/buildings.ts";
import { getTile } from "../engine/pathfinding.ts";
import { surveySites } from "../engine/sites.ts";
import { LIFE } from "../i18n/islandLife.ts";
import { renderCalendar } from "../ui/calendar.ts";
import { IslandLife } from "./threeIslandLife.ts";
import { places, stroll } from "./lifePlaces.ts";
import { TownVisit } from "./townVisit.ts";
import { ResidentSimulation } from "./threeResidentsSim.ts";

function town() {
  const s = createInitialState(1240001492);
  const p = surveySites(s, "house").best!;
  const r = placeBuilding(s, "house", p.x, p.y);
  if (!r.ok) throw Error(r.reason);
  const b = r.building;
  b.buildProgress = 100;
  b.residents = 5;
  s.story = { firsts: {}, honors: {}, neighbors: [{ home: b.id, path: 0, opened: 0 }] };
  const cam = { targetX: b.x, targetZ: b.y, pitchOffset: 0, yaw: 0, distance: 9 };
  return { s, b, cam };
}
describe("street life", () => {
  it("finds space even when the nearest ring is forest and avoids the stall and water", () => {
    const { s, b } = town();
    for (let x = b.x - 1; x <= b.x + 2; x++)
      for (let y = b.y - 1; y <= b.y + 2; y++) {
        const tile = getTile(s, x, y)!;
        if (!tile.buildingId) tile.terrain = "forest";
      }
    const { stage, stall, lane } = places(s, b);
    expect(lane.length).toBeGreaterThan(3);
    expect(stall).toBeDefined();
    expect(lane[0]).toEqual(stage);
    for (let i = 0; i < 200; i++) {
      const pos = stroll(lane, i * 0.13)!;
      const tile = getTile(s, Math.round(pos.x), Math.round(pos.y))!;
      expect(["grass", "sand"]).toContain(tile.terrain);
      expect({ x: Math.round(pos.x), y: Math.round(pos.y) }).not.toEqual(stall);
    }
  });

  it("turns strollers through corners and at the ends of their lane", () => {
    const lane = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 4, y: 3 }];
    let last = stroll(lane, 0)!;
    for (let d = 0.02; d < 13; d += 0.02) {
      const pos = stroll(lane, d)!;
      const turned = pos.yaw - last.yaw;
      expect(Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned)))).toBeLessThan(0.2);
      expect(Math.hypot(pos.x - last.x, pos.y - last.y)).toBeLessThan(0.021);
      last = pos;
    }
    // Between corners they face where they are going, on the way back as well.
    expect(Math.sin(stroll(lane, 0.5)!.yaw)).toBeCloseTo(1);
    expect(Math.sin(stroll(lane, 5.5)!.yaw)).toBeCloseTo(-1);
  });

  it("keeps the forecast, walk and household views in sync when paused", () => {
    const { s, b, cam } = town();
    const guide = {
      pedestrians: new ResidentSimulation().agents,
      carrierPosition: () => undefined,
      podPosition: () => ({ x: 0, z: 0 }),
    };
    const tour = new TownVisit("life", s, cam);
    s.speed = 0;
    expect(renderCalendar(s, true)).toContain(LIFE.paused);
    for (const [tick, label] of [
      [100, LIFE.events.market],
      [330, LIFE.rain],
      [386, LIFE.bow],
      [15000, LIFE.events.lanterns],
    ] as const) {
      s.tick = tick;
      tour.update(s, guide, cam, tick / 4);
      expect(tour.getView(true).title).toBe(label);
      const still = { ...cam };
      tour.update(s, guide, cam, tick / 4);
      expect(cam).toEqual(still);
    }
    const family = new TownVisit("life", s, cam, false, undefined, b.id);
    family.update(s, guide, cam, 3750);
    expect(family.getView(false).title).toBe(LIFE.keepsakes[0]);
    family.next();
    family.update(s, guide, cam, 3750);
    expect(family.getView(false).title).not.toBe(LIFE.keepsakes[0]);
  });

  it("freezes the same poses and uses bounded instanced art, without touching saves or random state", () => {
    const { s, b, cam } = town();
    const life = new IslandLife();
    const camera = new THREE.PerspectiveCamera(42, 1.4);
    const shapes = life.getObjectByName("island-miniatures")!.children as THREE.InstancedMesh[];
    expect(shapes.length).toBeLessThanOrEqual(6);
    const folk = life.getObjectByName("festival-folk")!;
    const paint = (reset = false) => {
      life.begin(s, (s.tick * TICK_MS) / 1000, cam, camera, () => 0.5, reset);
      life.yard(b, 0.5, 0, cam);
      life.finish();
      return shapes.map((m) => Array.from(m.instanceMatrix.array.slice(0, m.count * 16)));
    };
    for (const tick of [60, 330, 385, 2020, 6400, 10650, 15000, 53500]) {
      s.tick = tick;
      const before = JSON.stringify(s);
      // The people of a festival arrive one per frame.
      for (let i = 0; i < 14; i++) paint(i === 0);
      const first = paint(true);
      expect(first.flat().every(Number.isFinite)).toBe(true);
      expect(paint()).toEqual(first);
      expect(life.getObjectByName("fine-rain")!.visible).toBe(tick === 330);
      expect(life.getObjectByName("rainbow")!.visible).toBe(tick === 385);
      expect(JSON.stringify(s)).toEqual(before);
    }
    // Two musicians, two sellers, two children and eight lantern bearers at most
    expect(folk.children.length).toBeGreaterThan(4);
    expect(folk.children.length).toBeLessThanOrEqual(14);
    let people = 0;
    const clothes: THREE.Mesh[] = [];
    folk.traverse((o) => { if (o instanceof THREE.Mesh) clothes.push(o); });
    for (const m of clothes) m.geometry.addEventListener("dispose", () => people++);
    let disposed = 0;
    for (const m of shapes) m.geometry.addEventListener("dispose", () => disposed++);
    life.dispose();
    expect(disposed).toBe(shapes.length);
    expect(people).toBe(clothes.length);
  });
});
