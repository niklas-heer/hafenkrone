import type { PlacementError } from "../../engine/types.ts";
import type { Site, SiteReason } from "../../engine/sites.ts";
import { formatNumber } from "./de.ts";
export const PLAN = {
  village: "Village",
  craft: "Trades",
  goods: "Storage and production chains",
  dirt: "Dirt road · 4",
  stone: "Paving · 12",
  upgrade: "Pave",
  tilesNew: "New",
  tilesReused: "Existing",
  tilesPaved: "Upgraded",
  suggestRoad: "Plan road",
  suggestPaving: "Plan paving",
  noConnection: "No clear route to a market or the Trading Post. Check whether an access point is blocked.",
  changed: "The road network has changed. Please plan the route again.",
  linked: "The road to a market or the Trading Post is ready.",
  paved: "The whole route is now paved.",
  connection: (name: string, bonus: number, upgrade: boolean) =>
    bonus
      ? `${name} · +${bonus} satisfaction${upgrade ? " (+10 in total)" : ""}`
      : `${name} · Faster trips for the carts`,
  dirtLink: "Connected by dirt road",
  stoneLink: "Paved all the way",
  missingLink: "No road connection",
  start: "Choose a start",
  end: "Choose a destination",
  stoneHint: "Upgrade for 8 coins. All the way to a market or the Trading Post · +10 satisfaction.",
  mix: (fresh: number, upgrades: number, gold: number) =>
    `${fresh ? fresh + " new · " : ""}${upgrades} to pave · ${gold} coins`,
  single: "Build one tile",
  build: "Build road",
  roadIntro: "Tap a start and a destination. All the way to a market or the Trading Post · +5 satisfaction.",
  roadEnd: "Tap a tile or building. Only new road and paving cost coins.",
  route: (n: number, gold: number) => `${n === 1 ? "1 new tile" : n + " new tiles"} · ${gold} coins`,
  moveEnd: "Drag the start or the destination, or tap one and then its new tile.",
  pickedStart: "Tap the new tile for the start.",
  pickedEnd: "Tap the new tile for the destination.",
  blocked: "No route possible. Choose another destination or set a new start.",
  badStart: "Choose a free tile, a road or an accessible building in your territory.",
  startIssue: {
    water: "The start is in the water.",
    territory: "The start is outside your territory.",
    bounds: "The start is outside the map.",
  },
  already: "This road already exists.",
  funds: "You don't have enough coins for this.",
  again: "Road finished. Choose the next start.",
  grade: { prime: "Very good", fair: "Suitable", poor: "Poor", blocked: "Blocked" },
  title: "Location",
  suggest: "Show a spot",
  mapOn: "Map on",
  mapOff: "Map off",
  noSpace: "No free building spot in your territory.",
  reason: {
    trees: "Woods in range",
    access: "No short access for carts",
    cuts_route: "Building here would cut off a delivery route.",
    service: "Additional houses served",
    expansion: "The edge of town gains you the most building land.",
    homes: "Market, Chapel, Fire Station and Physician",
    coast: "Shore with a short transport route",
    delivery: "Short route to the Trading Post or a market",
    supply: "Close to the supplier and storage",
    blocked: "The building doesn't fit here.",
  } satisfies Record<SiteReason, string>,
  details: (s: Site) => {
    switch (s.reason) {
      case "trees":
        return `${s.value}% wood yield`;
      case "homes":
        return `${s.value} of 4 services in range`;
      case "service":
        return s.value === 1 ? "1 house newly served" : `${s.value} houses newly served`;
      case "coast":
      case "delivery":
        return s.grade === "prime"
          ? "Short route to storage"
          : s.grade === "fair"
            ? "Medium route to storage"
            : "Long route to storage";
      case "supply":
        return s.value === 1 ? "Supplier 1 tile away" : `Supplier ${s.value} tiles away`;
      default:
        return PLAN.reason[s.reason];
    }
  },
  /** Concise corrective hints when a building placement is blocked or unaffordable. */
  placeHint: {
    occupied: (blocker?: string) =>
      blocker
        ? `“${blocker}” already stands here. Tap a free area or use “Show a spot”.`
        : "Tap a free area or use “Show a spot”.",
    occupiedRoad: "There is already a road here. Tap free land beside it or use “Show a spot”.",
    invalid_terrain: "This is water. Tap green land or use “Show a spot”.",
    fisheryWater: "Tap the green shore right beside the water, not the water itself.",
    needs_coast: "Tap a land tile right by the water or use “Show a spot”.",
    outside_territory: "Tap closer to the Trading Post or a market, or build a Marketplace first.",
    out_of_bounds: "Tap further inland on your island.",
    not_enough_gold: "Collect more coins through taxes or trade first. You can't build this until then.",
    not_enough_wood: "Let the Woodcutter work or buy wood from the trader.",
    not_enough_tools: "Buy tools from the trader or forge them in the Smithy.",
    research_required: "Open “Knowledge” at the top to unlock this building.",
    cannot_build_type: "Choose another building from the build menu.",
  } satisfies Record<Exclude<PlacementError, "occupied">, string> & {
    occupied: (blocker?: string) => string;
    occupiedRoad: string;
    fisheryWater: string;
  },
  move: {
    pick: "Move house",
    ready: (name: string) => `Move ${name} here?`,
    sameSpot: "The house is already here. Tap another tile or confirm the rotation.",
    noMarket: "No market in range. Residents won't want to move in here.",
    blockedOccupied: (blocker?: string) =>
      blocker
        ? `“${blocker}” already stands here. Tap a free area.`
        : "Tap a free area in your territory.",
    blockedWater: "This is water. Tap green land.",
    blockedTerritory: "Outside your territory. Stay within range of the Trading Post or a market.",
    blockedBounds: "Tap further inland on your island.",
    blockedUnavailable: "This house can't be moved right now (for example, during a fire or construction).",
  },
  roadIssue: {
    waterTitle: "Destination is in the water.",
    waterHint: "Tap green land, a road or a building on the shore.",
    territoryTitle: "Destination is outside your territory.",
    territoryHint: "Choose a tile near a market or build a Marketplace first.",
    boundsTitle: "Destination is outside the map.",
    boundsHint: "Tap further inland on your island.",
    buildingBlockedTitle: (name: string) => `No clear access to “${name}”.`,
    buildingBlockedHint: "Leave at least one neighbouring tile free or choose another destination.",
    corridorHint: "Buildings or water block the way. Move the start or the destination.",
    alreadyCanPave: "This dirt road already exists. Tap “Paving” to upgrade it or choose another destination.",
    alreadyPaved: "This route is already paved. Move the start or the destination.",
    fundsShort: (missing: number, canUseDirt: boolean) =>
      canUseDirt
        ? `You are ${formatNumber(missing)} ${missing === 1 ? "coin" : "coins"} short. Choose a shorter route or switch to dirt road.`
        : `You are ${formatNumber(missing)} ${missing === 1 ? "coin" : "coins"} short. Choose a closer destination or collect more coins first.`,
  },
  demolishHint: {
    empty: "Tap directly on a building or road on the island.",
    kontor: "Choose another building or tap “Cancel”.",
    moveInstead: "Tip: you can move a house for free in the inspector instead.",
  },
};
