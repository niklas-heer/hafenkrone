/** English copy for the maritime atlas, islands, ranks and achievements. */
import { ISLANDS } from "../../engine/voyages.ts";
import { formatNumber } from "./de.ts";

export interface IslandCopy {
  readonly name: string;
  readonly subtitle: string;
  readonly coords: string;
  readonly desc: string;
}

export interface AchievementCopy {
  readonly name: string;
  readonly desc: string;
}

export interface RankCopy {
  readonly name: string;
  readonly motto: string;
}

export const ATLAS_ISLANDS: Readonly<Record<string, IslandCopy>> = {
  heimat: {
    name: "Heimatküste",
    subtitle: "Sheltered Home Harbour",
    coords: "54° 18′ N · 10° 08′ E",
    desc: "Gentle meadows, calm waters and a safe anchorage – this is where your voyage begins.",
  },
  bucht: {
    name: "Silberbucht",
    subtitle: "Sheltered Harbour Bay",
    coords: "54° 32′ N · 11° 14′ E",
    desc: "Broad meadows embrace a calm southern bay with pale sandy shores and rich fishing grounds.",
  },
  wald: {
    name: "Tanneneiland",
    subtitle: "Timber-Rich Woodland Isle",
    coords: "55° 04′ N · 12° 41′ E",
    desc: "Dense forests blanket the ridges around sunlit clearings – a paradise for carpenters.",
  },
  riff: {
    name: "Bernsteinriff",
    subtitle: "Sandbank & Islets",
    coords: "55° 46′ N · 13° 52′ E",
    desc: "A narrow sandbank between reefs and small islets – rich in coastline, sparse in timber.",
  },
  krone: {
    name: "Kroneneiland",
    subtitle: "Jewel of the Open Sea",
    coords: "56° 22′ N · 15° 19′ E",
    desc: "Three wooded peaks crown the northern shore: only proven captains carry the light this far.",
  },
};

export const ATLAS_ACHIEVEMENTS: Readonly<Record<string, AchievementCopy>> = {
  timber: {
    name: "First Timber Felling",
    desc: "Put your first Woodcutter to work.",
  },
  fish: {
    name: "Fresh Catch",
    desc: "Run a Fishing Hut along the shore.",
  },
  village: {
    name: "Growing Village",
    desc: "Grow your village to 12 residents.",
  },
  cloth: {
    name: "Fine Cloth",
    desc: "Store your first bale of cloth in the Trading Post.",
  },
  citizens: {
    name: "Proud Citizens",
    desc: "Raise a house to the Citizen tier.",
  },
  order: {
    name: "Handshake on the Quay",
    desc: "Fulfil your first delivery order for the trader.",
  },
  light: {
    name: "First Lighthouse",
    desc: "Light the Lighthouse of a harbour town.",
  },
  city: {
    name: "Thriving Harbour Town",
    desc: "Grow a settlement to 100 residents.",
  },
  trade: {
    name: "Master of Trade",
    desc: "Fulfil 5 delivery orders on the same island.",
  },
  carriers: {
    name: "Industrious Carriers",
    desc: "Have your market carts complete 250 deliveries.",
  },
  fleet: {
    name: "Two Beacons on the Horizon",
    desc: "Light the Lighthouse on 2 islands of the Atlas.",
  },
  baker: { name: "Bread for the Town", desc: "Bake 12 loaves of bread on one island from local or traded flour." },
  forge: { name: "Master of the Forge", desc: "Forge 10 tools on one island." },
  vintage: { name: "Golden Autumn", desc: "Press 12 barrels of cider on one island." },
  gardener: { name: "Garden Town", desc: "Provide four houses at once with a Rose Garden, Village Linden and Village Fountain." },
  guild: { name: "Free Hanseatic Town", desc: "Reach 75 residents and run a Guildhall and a Tavern on the same island." },
  crown: {
    name: "Crown of the Seas",
    desc: "Light the Lighthouse on all 5 islands of the Atlas.",
  },
};

export const ATLAS_RANKS: readonly RankCopy[] = [
  { name: "Coastal Sailor", motto: "First voyages in familiar waters" },
  { name: "Harbour Master", motto: "Skilled builder of sheltered harbours" },
  { name: "Sea Captain", motto: "Seasoned navigator of well-charted trade routes" },
  { name: "Merchant Admiral", motto: "Keeper of thriving islands and full Trading Posts" },
  { name: "Crown Admiral", motto: "Guardian of the great sea lanes" },
];

export const ATLAS_DE = {
  nauticalMiles: (miles: number) => `${miles} nmi`,
  fileName: "hafenkrone-island-atlas.json",
  title: "Maritime Atlas",
  subtitle: "Sea Charts & Medals",
  tabs: {
    maps: "Sea Charts",
    medals: "Medals",
  },
  rankLabel: "Seafarer Rank",
  xpValue: (xp: number) => `${formatNumber(xp)} Renown`,
  xpReward: (xp: number) => `+${formatNumber(xp)} Renown`,
  nextRank: (nextTitle: string, missing: number) =>
    `${formatNumber(missing)} Renown to ${nextTitle}`,
  maxRank: "Highest seafaring rank achieved",
  statLighthouses: "Lighthouses",
  statMedals: "Medals",
  mapsIntro:
    "Choose a sea chart to settle new shores or continue building on your saved islands.",
  medalsIntro:
    "Every medal increases your renown and unlocks more distant sea charts in the Atlas.",
  statusCurrent: "Anchored here",
  statusLit: "Lighthouse lit",
  statusSaved: "Saved",
  statusLocked: (xp: number) => `From ${formatNumber(xp)} Renown`,
  actionCurrent: "Current island",
  actionResume: "Continue building",
  actionSail: "Set sail",
  actionLocked: (missing: number) => `${formatNumber(missing)} Renown needed`,
  medalEarned: "Earned",
  medalProgress: (current: number, target: number) =>
    `${formatNumber(current)} / ${formatNumber(target)}`,
  chartAlt: (name: string) => `Sea chart of ${name}`,
  footerNote: (lit: number, total: number) =>
    `${lit} of ${total} Lighthouses lit`,
  unknownIsland: (seed: number) => `Free Island #${seed}`,
  unknownIslandSubtitle: "Uncharted Coast",
  unknownIslandCoords: "Open Sea",
  unknownIslandDesc: "A freely discovered island beyond the recorded sea charts.",
};

/** Display name for an island seed (used by Atlas cards and voyage toasts). */
export function islandName(seed: number): string {
  const island = ISLANDS.find((entry) => entry.seed === seed);
  if (island) {
    return ATLAS_ISLANDS[island.id]?.name ?? ATLAS_DE.unknownIsland(seed);
  }
  return ATLAS_DE.unknownIsland(seed);
}

/** Display name for an achievement id (used by Atlas medals and toasts). */
export function achievementName(id: string): string {
  return ATLAS_ACHIEVEMENTS[id]?.name ?? id;
}

/** Rank title for a zero-based rank index (used by Atlas banner and toasts). */
export function rankName(index: number): string {
  const clamped = Math.max(0, Math.min(ATLAS_RANKS.length - 1, Math.floor(index)));
  return ATLAS_RANKS[clamped]?.name ?? ATLAS_RANKS[0]?.name ?? "";
}

/** Full rank metadata for a zero-based rank index. */
export function rankCopy(index: number): RankCopy {
  const clamped = Math.max(0, Math.min(ATLAS_RANKS.length - 1, Math.floor(index)));
  return ATLAS_RANKS[clamped] ?? { name: "", motto: "" };
}

/** Full island metadata for an island id and seed. */
export function islandCopy(id: string, seed: number): IslandCopy {
  return (
    ATLAS_ISLANDS[id] ?? {
      name: ATLAS_DE.unknownIsland(seed),
      subtitle: ATLAS_DE.unknownIslandSubtitle,
      coords: ATLAS_DE.unknownIslandCoords,
      desc: ATLAS_DE.unknownIslandDesc,
    }
  );
}

/** Full achievement metadata for an achievement id. */
export function achievementCopy(id: string): AchievementCopy {
  return ATLAS_ACHIEVEMENTS[id] ?? { name: id, desc: "" };
}
