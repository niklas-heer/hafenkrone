import { TIER_CONFIGS } from "../engine/buildings.ts";
import { buildingCenter } from "../engine/pathfinding.ts";
import { canPlaceBuilding, createInitialState, getKontor, getStorageCapacity, placeBuilding } from "../engine/simulation.ts";
import type { BuildingType, GameState } from "../engine/types.ts";

function marketTown(size: 128 | 160) {
  const state = createInitialState(1492, size);
  state.gold = 9_999_999;
  state.goods.wood = 99_999;
  state.goods.tools = 99_999;
  state.goods.cloth = 99_999;
  state.goods.bread = 99_999;
  state.goods.cider = 99_999;
  state.goods.fish = 99_999;
  state.stats.harborStage = 5;

  const kontor = getKontor(state)!;
  const kc = buildingCenter(kontor);

  for (let wave = 0; wave < 4; wave++) {
    for (let dy = -48; dy <= 48; dy += 10) {
      for (let dx = -48; dx <= 48; dx += 10) {
        const x = Math.round(kc.x + dx);
        const y = Math.round(kc.y + dy);
        if (canPlaceBuilding(state, "market", x, y).ok) {
          const res = placeBuilding(state, "market", x, y);
          if (res.ok) res.building.buildProgress = 100;
        }
      }
    }
  }

  return { state, kontor, kc };
}

// Synthetic GPU workload. Buildings and cargo are staged, never used for balance.
export function buildBusyCity(size: 128 | 160, maxBuildings = size === 160 ? 200 : 150): GameState {
  const { state, kontor, kc } = marketTown(size);
  let roadCount = 0;
  for (let y = 10; y < size - 10; y++) {
    for (let x = 10; x < size - 10; x++) {
      if ((x % 7 === 0 || y % 7 === 0) && roadCount < 450) {
        if (canPlaceBuilding(state, "road", x, y).ok) {
          const res = placeBuilding(state, "road", x, y);
          if (res.ok) {
            res.building.buildProgress = 100;
            res.building.roadKind = (x + y) % 3 === 0 ? "dirt" : "stone";
            roadCount++;
          }
        }
      }
    }
  }

  let fisheries = 0;
  for (let y = 2; y < size - 3 && fisheries < 8; y++) {
    for (let x = 2; x < size - 3 && fisheries < 8; x++) {
      if (canPlaceBuilding(state, "fishery", x, y).ok) {
        const res = placeBuilding(state, "fishery", x, y);
        if (res.ok) {
          res.building.buildProgress = 100;
          fisheries++;
        }
      }
    }
  }

  const mix: BuildingType[] = [
    "house",
    "house",
    "house",
    "house",
    "house",
    "house",
    "house",
    "house",
    "bakery",
    "windmill",
    "grain_farm",
    "sheep_farm",
    "weaver",
    "woodcutter",
    "smithy",
    "orchard",
    "cider_press",
    "chapel",
    "fire_station",
    "healer",
    "rose_garden",
    "linden",
    "fountain",
    "tavern",
    "school",
    "library",
  ];

  let placed = 0;
  for (let y = 8; y < size - 8 && placed < maxBuildings; y += 2) {
    for (let x = 8; x < size - 8 && placed < maxBuildings; x += 2) {
      let type = mix[placed % mix.length]!;
      if (!canPlaceBuilding(state, type, x, y).ok) {
        type = "house";
      }
      if (canPlaceBuilding(state, type, x, y).ok) {
        const res = placeBuilding(state, type, x, y);
        if (res.ok) {
          res.building.buildProgress = 100;
          if (type === "house") {
            res.building.tier = ((placed % 3) + 1) as 1 | 2 | 3;
          }
          placed++;
        }
      }
    }
  }

  const roads = state.buildings.filter((b) => b.type === "road");
  for (let i = 0; i < Math.min(30, roads.length - 1); i++) {
    const r0 = roads[i]!;
    const r1 = roads[(i + 1) % roads.length]!;
    state.carts.push({
      id: state.nextCartId++,
      role: i % 2 === 0 ? "collect" : "supply",
      homeBuildingId: kontor.id,
      targetBuildingId: kontor.id,
      good: "wood",
      amount: 2,
      state: "to_home",
      path: [
        { x: r0.x, y: r0.y },
        { x: r1.x, y: r1.y },
      ],
      pathIndex: 0,
      stepProgress: 0,
      x: r0.x,
      y: r0.y,
    });
  }

  state.trader.phase = "approaching";
  state.trader.x = kc.x - 3;
  state.trader.y = kc.y + 5;

  return state;
}

// Full apartment houses along parallel streets, with cross streets at markets.
// Keep the original city intact for renderer comparisons.
export function buildDistrict(): GameState {
  const { state } = marketTown(160);
  for (let y = 122; y >= 62; y -= 10) {
    for (let x = 22; x < 140; x += 10) {
      const result = placeBuilding(state, "market", x, y);
      if (result.ok) result.building.buildProgress = 100;
    }
  }
  const roads = new Set<number>();
  for (let y = 60; y <= 135; y++) {
    for (let x = 20; x <= 140; x++) {
      if (x % 10 !== 1 && y % 5 !== 1) continue;
      const result = placeBuilding(state, "road", x, y);
      if (result.ok) roads.add(y * 160 + x);
    }
  }

  // Give mills real freight and leave room for bakeries to replenish the market.
  state.goods.grain = getStorageCapacity(state);
  state.goods.bread = 60;
  const jobs = ["bakery", "weaver", "smithy", "windmill", "cider_press"] as const;
  let homes = 0, workshops = 0;
  for (let y = 62; y <= 134; y += 5) {
    for (const z of [y, y + 2]) {
      for (let x = 22; x < 140; x += 2) {
        const street = (z === y ? y - 1 : y + 4) * 160 + x;
        if (!roads.has(street) || !roads.has(street + 1)) continue;
        const work = (homes + workshops) % 4 === 1;
        const result = placeBuilding(state, work ? jobs[workshops % jobs.length]! : "house", x, z);
        if (!result.ok) continue;
        const b = result.building;
        b.buildProgress = 100;
        if (work) {
          workshops++;
          continue;
        }
        b.tier = homes < 416 ? 3 : 1;
        b.residents = TIER_CONFIGS[b.tier].maxResidents;
        if (++homes === 418) return state;
      }
    }
  }
  throw Error("Insufficient homes: " + homes);
}
