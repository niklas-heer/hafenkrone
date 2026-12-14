import { describe, expect, it } from "vitest";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../account/archive.ts";
import { research } from "./discoveries.ts";
import { harborOrder } from "./harbor.ts";
import { moveHouse } from "./housing.ts";
import { buildRoad, planRoad } from "./roads.ts";
import {
  canPlaceBuilding,
  computeEconomySummary,
  createInitialState,
  getKontor,
  getStorageCapacity,
  placeBuilding,
  stepSimulation,
} from "./simulation.ts";
import { surveySites } from "./sites.ts";
import { streetNetwork } from "./streetNetwork.ts";
import type { BuildingType } from "./types.ts";

function town() {
  const s = createInitialState();
  const k = getKontor(s)!;
  for (const t of s.tiles) if (t.buildingId === null) t.terrain = "grass";
  s.gold = 20000;
  s.goods.wood = s.goods.tools = 80;
  Object.assign(s.stats, { peakPopulation: 200, upgradesCompleted: 12, harborStage: 5, contractsCompleted: 8 });
  function build(type: BuildingType, dx: number, dy: number) {
    const res = placeBuilding(s, type, k.x + dx, k.y + dy);
    if (!res.ok) throw new Error(type + " " + res.reason);
    res.building.buildProgress = 100;
    return res.building;
  }
  return { s, k, build };
}

describe("connected homes and discoveries in the simulation", () => {
  it("requires a complete link and rewards paving the entire route", () => {
    const { s, k, build } = town();
    const house = build("house", 8, -1);
    const a = { x: k.x + 3, y: k.y };
    const b = { x: k.x + 7, y: k.y };
    stepSimulation(s);
    const base = house.satisfaction;
    expect(buildRoad(s, planRoad(s, b, null, "stone"))).toBe(true);
    expect(streetNetwork(s)(house)).toBeNull();
    stepSimulation(s);
    expect(house.satisfaction).toBe(base);
    expect(buildRoad(s, planRoad(s, a, b))).toBe(true);
    stepSimulation(s);
    expect(house.satisfaction).toBe(base + 5);
    expect(buildRoad(s, planRoad(s, a, b, "stone"))).toBe(true);
    stepSimulation(s);
    expect(house.satisfaction).toBe(base + 10);
    expect(moveHouse(s, house.id, house.x, house.y - 3, 1)).toBe(true);
    expect(streetNetwork(s)(house)).toBeNull();
    const restored = activeTown(decodeArchive(encodeArchive(startArchive(s)))!);
    expect(restored.buildings.find((o) => o.id === house.id)).toMatchObject({ facing: 1, x: house.x, y: house.y });
    expect(restored.buildings.filter((o) => o.roadKind === "stone")).toHaveLength(5);
  });

  it("allows a one-tile house nudge in the survey without vacating its plot early", () => {
    const { s, build } = town();
    const h = build("house", 6, 0);
    const anchor = h.y * s.mapWidth + h.x - 1;
    expect(surveySites(s, "house").sites.get(anchor)?.grade).toBe("blocked");
    const site = surveySites(s, "house", h.id).sites.get(anchor);
    expect(site).toBeDefined();
    expect(site?.grade).not.toBe("blocked");
    expect(s.tiles[anchor + 1]?.buildingId).toBe(h.id);
    expect(moveHouse(s, h.id, h.x - 1, h.y)).toBe(true);
    expect(s.tiles[anchor]?.buildingId).toBe(h.id);
    expect(s.tiles[anchor + 2]?.buildingId).toBeNull();
  });

  it("applies school, library and observatory benefits to an existing town", () => {
    const { s, k, build } = town();
    const h = build("house", 7, -1);
    stepSimulation(s);
    const base = h.satisfaction;
    expect(canPlaceBuilding(s, "school", k.x + 5, k.y)).toEqual({ ok: false, reason: "research_required" });
    expect(surveySites(s, "school").best).toBeNull();
    expect(research(s, "tutors")).toBe(true);
    expect(surveySites(s, "school").best).not.toBeNull();
    const school = build("school", 5, 0);
    stepSimulation(s);
    expect(h.satisfaction).toBe(base + 8);
    school.paused = true;
    stepSimulation(s);
    expect(h.satisfaction).toBe(base);
    school.paused = false;
    expect(research(s, "archives")).toBe(true);
    const storage = getStorageCapacity(s);
    build("library", 5, -5);
    expect(getStorageCapacity(s)).toBe(storage + 25);
    expect(research(s, "stars")).toBe(true);
    const before = harborOrder(s).gold;
    const tower = build("observatory", 10, -5);
    expect(harborOrder(s).gold).toBe(Math.round(before * 1.25));
    tower.paused = true;
    expect(harborOrder(s).gold).toBe(before);
    const restored = activeTown(decodeArchive(encodeArchive(startArchive(s)))!);
    expect(restored.discoveries).toEqual(["tutors", "archives", "stars"]);
    expect(restored.buildings.map((b) => b.type)).toContain("observatory");
  });

  it("updates reachable construction, cart speed, output, storage and revenue", () => {
    const { s, k, build } = town();
    const start = { x: k.x, y: k.y - 17 },
      end = { x: k.x, y: k.y - 21 };
    expect(planRoad(s, start, end).path).toHaveLength(0);
    const cap = getStorageCapacity(s);
    for (const id of ["depots", "axles", "survey"]) expect(research(s, id)).toBe(true);
    expect(getStorageCapacity(s)).toBe(cap + 30);
    expect(buildRoad(s, planRoad(s, start, end))).toBe(true);
    const h = build("house", 7, -1);
    h.residents = 20;
    const wood = build("woodcutter", -5, -3);
    const press = build("cider_press", 4, -6);
    press.inputBuffer = 3;
    const tax = computeEconomySummary(s).taxIncomePerCycle;
    for (const id of ["forestry", "craft", "markets"]) expect(research(s, id)).toBe(true);
    expect(computeEconomySummary(s).taxIncomePerCycle).toBe(Math.round(tax * 1.15));
    s.carts.push({
      id: s.nextCartId++,
      role: "deliver_house",
      homeBuildingId: k.id,
      targetBuildingId: h.id,
      good: "fish",
      amount: 0,
      state: "to_target",
      path: [start, { x: start.x, y: start.y - 1 }],
      pathIndex: 0,
      stepProgress: 0,
      ...start,
    });
    stepSimulation(s);
    expect(s.carts[0]!.stepProgress).toBeCloseTo(0.68 * 1.25);
    expect(press.productionProgress).toBeCloseTo(1.2);
    expect(wood.productionProgress).toBeCloseTo(0.25 * 1.2);
  });
});
