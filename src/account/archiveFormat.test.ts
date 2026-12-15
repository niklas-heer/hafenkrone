import { describe, expect, it } from "vitest";
import { deserializeGameState, serializeGameState } from "../engine/save.ts";
import { createInitialState, stepSimulation } from "../engine/simulation.ts";
import type { GameState } from "../engine/types.ts";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "./archive.ts";

function packedTown(state: GameState) {
  return JSON.parse(encodeArchive(startArchive(state))).towns[0];
}

describe("archive format", () => {
  it("writes the same compact tiles, roads and buildings as earlier releases", () => {
    const s = createInitialState(1492);
    Object.assign(s.tiles[0]!, { terrain: "deep_water", variant: 0, elevation: 0 });
    Object.assign(s.tiles[1]!, { terrain: "sand", variant: 1, elevation: 1 });
    Object.assign(s.tiles[2]!, { terrain: "forest", variant: 3, elevation: 2 });
    const road = s.buildings.find((b) => b.type === "road")!;
    Object.assign(road, { satisfaction: 75, roadKind: "stone" });
    s.buildings.push({ ...road, id: 9001, roadKind: undefined }, { ...road, id: 9002, buildProgress: 40 });

    const { tiles, buildings } = packedTown(s);
    expect(tiles.slice(0, 3)).toBe("Ac7");
    expect(tiles).toHaveLength(s.tiles.length);
    expect(buildings).toContainEqual([road.id, road.x, road.y, "stone"]);
    expect(buildings).toContainEqual([9001, road.x, road.y]);
    expect(JSON.stringify(buildings.at(-1))).toBe(
      JSON.stringify({ id: 9002, type: "road", x: road.x, y: road.y, buildProgress: 40, satisfaction: 75, roadKind: "stone" }),
    );
  });

  it("saves a tile or building changed in place since the last save", () => {
    const archive = startArchive(createInitialState(1492));
    encodeArchive(archive);
    const town = activeTown(archive);
    town.tiles[0]!.terrain = "sand";
    const road = town.buildings.find((b) => b.type === "road")!;
    road.paused = true;
    const loaded = activeTown(decodeArchive(encodeArchive(archive))!);
    expect(loaded.tiles[0]!.terrain).toBe("sand");
    expect(loaded.buildings.find((b) => b.id === road.id)!.paused).toBe(true);
  });

  it("repairs an archived town exactly like a plain save", () => {
    const s = createInitialState(1492);
    for (let i = 0; i < 150; i++) stepSimulation(s);
    const damage = (town: any) => {
      town.buildings.find((b: any) => b.type === "kontor").efficiency = "fast";
      town.buildings.push({ id: -1, type: "house", x: 0, y: 0 }, { id: 9000, type: "castle", x: 1, y: 1 });
      town.carts = [{ id: 1, role: "collect" }, null];
      town.goods.wood = -5;
      town.gold = 1e12;
      town.trader = null;
      town.notices = [{ id: "x" }];
      return town;
    };
    const data = JSON.parse(encodeArchive(startArchive(s)));
    damage(data.towns[0]);
    const loaded = activeTown(decodeArchive(JSON.stringify(data))!);
    expect(loaded).toEqual(deserializeGameState(JSON.stringify(damage(JSON.parse(serializeGameState(s))))));
    expect(loaded.gold).toBe(1e9);
  });

  it("never lets an overflowing number into a town", () => {
    const data = JSON.parse(encodeArchive(startArchive(createInitialState(1492))));
    data.towns[0].goods.wood = "@";
    data.towns[0].notices[0].params = { gold: "@", list: ["@"] };
    const loaded = activeTown(decodeArchive(JSON.stringify(data).replaceAll('"@"', "1e999"))!);
    expect(loaded.goods.wood).toBe(0);
    expect(loaded.notices[0]!.params).toEqual({ gold: null, list: [null] });
  });
});
