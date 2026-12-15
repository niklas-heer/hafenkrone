import { describe, it, expect } from "vitest";
import { createInitialState, getKontor } from "../engine/simulation.ts";
import { decide } from "../engine/neighborhood.ts";
import { VIEW } from "../i18n/islandView.ts";
import { chartPoint, concerns, renderIslandView } from "./islandView.ts";
import { renderCouncil, renderTownLinks } from "./council.ts";
import { TownVisit } from "../render/townVisit.ts";
import { ResidentSimulation } from "../render/threeResidentsSim.ts";

describe("island visits", () => {
  it("shows a real choice, waits for confirmation, then records its effect", () => {
    const s = createInitialState(1492);
    const wood = s.goods.wood;
    expect(renderTownLinks(s)).toContain('aria-keyshortcuts="m"');
    expect(renderCouncil(s, { thread: "garden", choice: null }).match(/data-action="council-pick"/g)).toHaveLength(
      2,
    );
    expect(renderCouncil(s, { thread: "sail", choice: 0 })).not.toContain("council-accept");
    const confirm = renderCouncil(s, { thread: "garden", choice: 1 });
    expect(confirm).toContain(VIEW.choice);
    expect(confirm).toContain(VIEW.landmarks.garden);
    expect(confirm).toContain("council-accept");
    expect(s.goods.wood).toBe(wood);
    expect(decide(s, "garden", 1)).toBe(true);
    expect(s.goods.wood).toBe(wood - 6);
    const after = renderCouncil(s, { thread: "garden", choice: null });
    expect(after).toContain("council-view");
    expect(after).toContain(VIEW.chronicle);
    expect(after).toContain("15 %");
  });
  it("converts chart edges, lists incidents and only enables available tours", () => {
    const s = createInitialState(1492);
    const k = getKontor(s)!;
    expect(chartPoint(s, -1, 1)).toEqual({ x: 0, y: s.mapHeight - 1 });
    expect(chartPoint(s, 0.5, 0.5)).toEqual({ x: 24, y: 24 });
    k.onFire = true;
    expect(concerns(s)[0]?.b).toBe(k);
    const html = renderIslandView(s, { x: 10, y: 15, distance: 20, yaw: 0, pedestrians: false });
    expect(html).toContain('data-action="chart-focus" data-id="' + k.id + '"');
    expect(html).toContain('data-id="walk" disabled');
    expect(html).toContain('data-id="cart" disabled');
    expect(html).toContain('class="map-incident"');
    expect(html).toContain('class="map-frame"');
    s.speed = 0;
    expect(renderIslandView(s, { x: 10, y: 15, distance: 20, yaw: 0, pedestrians: false })).toContain(VIEW.restart);
  });
  it("tracks a real resident slot and honors a frozen or reduced-motion orbit", () => {
    const s = createInitialState(1492);
    const k = getKontor(s)!;
    const guide = {
      pedestrians: new ResidentSimulation().agents,
      carrierPosition: () => undefined,
      podPosition: (time: number) => ({ x: time, z: 34 }),
    };
    const person = guide.pedestrians[2]!;
    Object.assign(person, { x: k.x, z: k.y - 1, active: true, activity: "walking", destCategory: "home" });
    const cam = { targetX: 0, targetZ: 0, pitchOffset: 0, yaw: 0, distance: 22 };
    const walker = new TownVisit("walk", s, cam);
    walker.update(s, guide, cam, 5);
    expect(cam.targetX).toBe(person.x);
    expect(walker.subject).toEqual({ mode: "walk", id: 2 });
    expect(walker.getView(false).title).toBe(VIEW.stroll.home);
    person.x += 0.2;
    walker.update(s, guide, cam, 5.1);
    expect(cam.targetX).toBe(person.x);
    expect(walker.origin.targetX).toBe(0);
    const bay = new TownVisit("bay", s, cam);
    bay.update(s, guide, cam, 13);
    expect(cam.targetX).toBe(13);
    const first = { ...cam };
    bay.update(s, guide, cam, 13);
    expect(cam).toEqual(first);
    bay.next();
    bay.update(s, guide, cam, 13);
    expect(cam.yaw).not.toBe(first.yaw);
    for (const reduced of [true, false]) {
      const tour = new TownVisit("orbit", s, cam, reduced);
      tour.update(s, guide, cam, 0);
      const still = { ...cam };
      tour.update(s, guide, cam, reduced ? 20 : 0);
      expect(cam).toEqual(still);
      tour.next();
      tour.update(s, guide, cam, 20);
      expect(cam.distance).toBeGreaterThan(still.distance);
    }
  });
});
