import { gardenCoverage } from "./gardens.ts";
import { TRADER_PRICES } from "./buildings.ts";
import type { GameState, GoodType } from "./types.ts";
import { streetNetwork } from "./streetNetwork.ts";
import { shippingSummary } from "./shipping.ts";
import { getStorageCapacity } from "./common.ts";
import { CAMPAIGN_BASE, STAGES, missionIndex } from "./destinations.ts";

export type Expedition = {
  stage: number;
  // paid per stage, not total lifetime production
  paid: [number, number];
  automatic: boolean;
  charter: "sail" | "work" | null;
};

export function loadExpedition(seed: number, raw: unknown, regional=false): Expedition | undefined {
  if (missionIndex(seed) === null) return;
  const e = (raw && typeof raw === "object" ? raw : {}) as Partial<Expedition>;
  const clamp = (n: unknown, max: number) =>
    typeof n === "number" && Number.isInteger(n) && n > 0 ? Math.min(n, max) : 0;
  const stage = clamp(e.stage, STAGES);
  const charter = stage > 0 && (e.charter === "sail" || e.charter === "work") ? e.charter : null;
  const cargo = stage < STAGES ? stagePlan(seed - CAMPAIGN_BASE, stage, charter,regional).cargo : null;
  return {
    stage,
    paid: [clamp(e.paid?.[0], cargo?.[0]?.[1] ?? 0), clamp(e.paid?.[1], cargo?.[1]?.[1] ?? 0)],
    automatic: stage < STAGES && e.automatic === true,
    charter: stage > 1 ? (charter ?? "work") : charter,
  };
}

// A port has one local advantage and one scarcity. Trade and an extra workshop are both viable.
export const PROVINCES: readonly [GoodType, GoodType][] = [
  ["wood", "grain"],
  ["fish", "ore"],
  ["wool", "wood"],
  ["grain", "apples"],
  ["ore", "wool"],
  ["apples", "fish"],
  ["bread", "ore"],
  ["cloth", "fish"],
  ["tools", "grain"],
  ["cider", "wood"],
];

export function expeditionYield(state: GameState, good: GoodType): number {
  if (!state.expedition) return 1;
  const [plenty, scarce] = PROVINCES[(state.seed - CAMPAIGN_BASE) % 10]!;
  return (
    (good === plenty ? 1.4 : good === scarce ? 0.7 : 1) *
    (state.expedition.stage >= 2 &&
    state.expedition.charter === "work" &&
    ["bread", "cloth", "cider", "tools"].includes(good)
      ? 1.2
      : 1)
  );
}

export const GUILDS = ["wood", "cloth", "bread", "tools", "cider", "ore", "wool", "apples", "fish", "grain"] as const;
// A returning captain can load one gift before leaving. Additional seals from
// the same guild enlarge the gift, while a different guild unlocks a new good.
export function sailingGifts(seals: readonly number[]) {
  const unique = new Set(seals);
  return GUILDS.flatMap((good, guild) => {
    let count = 0;
    for (let i = 0; i < 10; i++) if (unique.has(guild * 10 + i)) count++;
    if (!count) return [];
    const amount = good === "wood" ? 11 + count : good === "tools" ? 4 + count : 10 + 2 * count;
    return [{ guild, good, amount }];
  });
}

type Metric =
  | "flowerHomes"
  | "allies"
  | "friends"
  | "people"
  | "settlers"
  | "citizens"
  | "markets"
  | "paved"
  | "halls"
  | "schools"
  | "observatories"
  | "ideas"
  | "feasts"
  | "taverns"
  | "ships"
  | "voyages"
  | "ports"
  | "lighthouse"
  | "bakers"
  | "mills"
  | "looms"
  | "foresters"
  | "harvest"
  | "smiths"
  | "presses"
  | "orders"
  | "delivery"
  | "bread"
  | "tools"
  | "cider";
type Goal = [Metric, number];
type Stage = { cargo: [GoodType, number][]; goals: Goal[]; gold: number };

// The home guild defines a town plan. The host sets a second, independent set of requirements.
const guildGoals: Goal[][] = [
  [
    ["foresters", 2],
    ["delivery", 150],
    ["markets", 3],
    ["ships", 2],
    ["paved", 14],
  ],
  [
    ["looms", 1],
    ["settlers", 5],
    ["looms", 3],
    ["citizens", 9],
    ["orders", 8],
  ],
  [
    ["mills", 1],
    ["bakers", 2],
    ["bread", 120],
    ["taverns", 3],
    ["bread", 550],
  ],
  [
    ["smiths", 1],
    ["tools", 40],
    ["smiths", 3],
    ["paved", 12],
    ["tools", 500],
  ],
  [
    ["presses", 1],
    ["harvest", 3],
    ["cider", 140],
    ["feasts", 5],
    ["cider", 550],
  ],
  [
    ["paved", 3],
    ["markets", 2],
    ["paved", 10],
    ["delivery", 1250],
    ["paved", 24],
  ],
  [
    ["ideas", 1],
    ["schools", 2],
    ["ideas", 5],
    ["observatories", 1],
    ["ideas", 9],
  ],
  [
    ["settlers", 3],
    ["taverns", 1],
    ["feasts", 3],
    ["halls", 2],
    ["feasts", 18],
  ],
  [
    ["ships", 1],
    ["ports", 2],
    ["orders", 5],
    ["voyages", 35],
    ["ports", 5],
  ],
  [
    ["people", 35],
    ["markets", 3],
    ["citizens", 8],
    ["paved", 16],
    ["people", 280],
  ],
];
const hostGoals: Goal[][] = [
  [
    ["people", 16],
    ["delivery", 80],
    ["orders", 2],
    ["tools", 80],
    ["people", 125],
  ],
  [
    ["foresters", 1],
    ["ships", 1],
    ["markets", 2],
    ["voyages", 12],
    ["ports", 4],
  ],
  [
    ["settlers", 2],
    ["ideas", 2],
    ["schools", 1],
    ["looms", 3],
    ["citizens", 12],
  ],
  [
    ["people", 20],
    ["mills", 1],
    ["paved", 6],
    ["bread", 150],
    ["feasts", 10],
  ],
  [
    ["markets", 1],
    ["smiths", 1],
    ["ideas", 4],
    ["tools", 140],
    ["ships", 3],
  ],
  [
    ["orders", 1],
    ["presses", 1],
    ["taverns", 2],
    ["cider", 150],
    ["paved", 16],
  ],
  [
    ["delivery", 45],
    ["markets", 2],
    ["ports", 2],
    ["halls", 2],
    ["orders", 12],
  ],
  [
    ["paved", 2],
    ["looms", 2],
    ["settlers", 9],
    ["schools", 3],
    ["observatories", 2],
  ],
  [
    ["people", 32],
    ["ships", 1],
    ["paved", 8],
    ["ideas", 6],
    ["voyages", 60],
  ],
  [
    ["settlers", 3],
    ["orders", 3],
    ["feasts", 3],
    ["citizens", 12],
    ["people", 240],
  ],
];

// The first three host commissions and their matching guild counterparts.
// Keep legacy cargo identities intact, including partially delivered stages.
export function commissionTheme(id: number) {
  switch (id) {
    case 2:
    case 12:
      return "weavers";
    case 4:
    case 34:
      return "fleet";
    case 5:
    case 45:
      return "orchard";
  }
}
const commissions: Record<
  NonNullable<ReturnType<typeof commissionTheme>>,
  {
    supplies: [GoodType, GoodType];
    tests: [Goal, Goal][];
  }
> = {
  weavers: {
    supplies: ["wool", "cloth"],
    tests: [
      [
        ["looms", 2],
        ["flowerHomes", 2],
      ],
      [
        ["settlers", 5],
        ["flowerHomes", 4],
      ],
      [
        ["looms", 3],
        ["flowerHomes", 8],
      ],
    ],
  },
  fleet: {
    supplies: ["ore", "tools"],
    tests: [
      [
        ["smiths", 1],
        ["ports", 2],
      ],
      [
        ["tools", 90],
        ["voyages", 15],
      ],
      [
        ["ports", 3],
        ["allies", 1],
      ],
    ],
  },
  orchard: {
    supplies: ["apples", "cider"],
    tests: [
      [
        ["presses", 1],
        ["friends", 1],
      ],
      [
        ["feasts", 3],
        ["friends", 2],
      ],
      [
        ["friends", 4],
        ["feasts", 6],
      ],
    ],
  },
};
export function stagePlan(
  id: number,
  stage: number,
  charter: Expedition["charter"],
  regional = false,
): Stage {
  const guild = Math.floor(id / 10),
    port = id % 10;
  const first = GUILDS[guild]!;
  const second = GUILDS[(guild + 1 + ((port + stage * 3) % 9)) % 10]!;
  const scale = 1 + port * 0.095;
  const cargo: Stage["cargo"] = [
    [first, Math.ceil([10, 25, 55, 90, 150][stage]! * scale)],
    [second, Math.ceil([6, 14, 30, 55, 85][stage]! * scale)],
  ];
  let goals = [guildGoals[guild]![stage]!, hostGoals[port]![stage]!];
  const theme = regional && stage >= 2 && commissionTheme(id);
  if (theme) {
    const { supplies, tests } = commissions[theme];
    goals = tests[stage - 2]!.slice();
    const [local, finished] = supplies;
    // The sea charter accepts raw local goods. Workshops deliver refined products in smaller lots.
    const preferred = charter === "sail" ? local : finished;
    const good = preferred === first ? (preferred === local ? finished : local) : preferred;
    cargo[1] = [good, Math.ceil(cargo[1]![1] * (good === finished ? 0.55 : 1))];
  }
  if (stage === 4) goals.push(["lighthouse", 1]);
  if (stage >= 2 && charter)
    goals.push(
      charter === "sail"
        ? ["voyages", [0, 0, 4, 14, 30][stage]!]
        : ["delivery", [0, 0, 400, 1000, 2200][stage]!],
    );
  const unique = new Map<Metric, number>();
  for (const [metric, n] of goals) unique.set(metric, Math.max(n, unique.get(metric) ?? 0));
  return { cargo, goals: [...unique], gold: Math.round([200, 600, 1500, 3500, 8000][stage]! * scale) };
}

const sites = {
  markets: "market",
  halls: "guildhall",
  schools: "school",
  observatories: "observatory",
  taverns: "tavern",
  bakers: "bakery",
  mills: "windmill",
  looms: "weaver",
  foresters: "woodcutter",
  harvest: "orchard",
  smiths: "smithy",
  presses: "cider_press",
} as const;
export function metricValue(s: GameState, key: Metric): number {
  const stat = s.stats;
  switch (key) {
    case "friends":return s.story?.neighbors?.filter(n=>n.opened!==undefined).length??0;
    case "allies":return shippingSummary(s).allies;
    case "flowerHomes":{
      const coverage=gardenCoverage(s);
      return s.buildings.filter(b=>b.type==="house" && b.residents>0 && !b.onFire && coverage(b).kinds.length>=2).length;
    }
    case "people":
      return stat.peakPopulation;
    case "bread":
      return stat.breadProduced ?? 0;
    case "tools":
      return stat.toolsProduced ?? 0;
    case "cider":
      return stat.ciderProduced ?? 0;
    case "ideas":
      return s.discoveries?.length ?? 0;
    case "lighthouse":
      return (stat.harborStage ?? 0) >= 5 ? 1 : 0;
    case "feasts":
      return stat.festivals ?? 0;
    case "delivery":
      return stat.deliveriesCompleted;
    case "orders":
      return stat.contractsCompleted ?? 0;
    case "ships":
    case "voyages":
    case "ports":
      return shippingSummary(s)[key];
  }
  const access = key === "paved" ? streetNetwork(s) : null;
  return s.buildings.filter((b) => {
    if (b.paused || b.onFire || b.buildProgress < 100) return false;
    if (key === "paved") return b.type === "house" && access!(b) === "stone";
    if (key === "settlers" || key === "citizens") return b.type === "house" && b.tier >= (key === "settlers" ? 2 : 3);
    return b.type === sites[key];
  }).length;
}

export function currentStage(s: GameState) {
  const e = s.expedition;
  if (!e || e.stage >= STAGES) return;
  return stagePlan(s.seed - CAMPAIGN_BASE, e.stage, e.charter, !!s.mode);
}

// The docked trader can deliver directly to the exhibition. This keeps mills
// from taking scarce grain before it reaches the warehouse.
export function exhibitionOffers(s: GameState) {
  const stage = currentStage(s);
  const e = s.expedition;
  if (!stage || !e || s.trader.phase !== "docked") return [];
  return stage.cargo.flatMap(([good, needed], i) => {
    const amount = Math.min(needed - e.paid[i]!, s.trader.stock[good], 12);
    if (!(amount > 0)) return [];
    const price = amount * TRADER_PRICES[good].buy;
    const id = ["supply", e.stage, good, e.paid[i], amount, price].join("-");
    return [{ id, i, good, amount, price }];
  });
}

export function purchaseForExhibition(s: GameState, id: string): boolean {
  const offer = exhibitionOffers(s).find(o => o.id === id);
  if (!offer || !s.expedition || s.gold < offer.price) return false;
  s.gold -= offer.price;
  s.trader.stock[offer.good] -= offer.amount;
  s.expedition.paid[offer.i]! += offer.amount;
  s.stats.tradesCompleted++;
  return true;
}

// The player can divert only surplus, or explicitly contribute the whole available stock.
export function contribute(s: GameState, reserve: number): boolean {
  const e = s.expedition,
    stage = currentStage(s);
  if (!e || !stage || !Number.isSafeInteger(reserve) || reserve < 0) return false;
  let changed = false;
  stage.cargo.forEach(([good, need], i) => {
    const n = Math.min(need - e.paid[i]!, Math.floor(s.goods[good]) - reserve);
    if (n <= 0) return;
    s.goods[good] -= n;
    e.paid[i]! += n;
    changed = true;
  });
  return changed;
}

export function ready(s: GameState, stage = currentStage(s)): boolean {
  const e = s.expedition;
  return (
    !!stage &&
    !!e &&
    s.gold >= stage.gold &&
    (e.stage !== 1 || !!e.charter) &&
    stage.cargo.every(([, n], i) => e.paid[i]! >= n) &&
    stage.goals.every(([key, n]) => metricValue(s, key) >= n)
  );
}

export function finishStage(s: GameState): boolean {
  const e = s.expedition,
    stage = currentStage(s);
  if (!e || !stage || !ready(s, stage)) return false;
  s.gold -= stage.gold;
  e.stage++;
  e.paid = [0, 0];
  e.automatic = false;
  const capacity = getStorageCapacity(s);
  for (const good of ["wood", "tools"] as const) {
    s.goods[good] += Math.max(0, Math.min(capacity - s.goods[good], good === "wood" ? 12 : 6));
  }
  return true;
}

export function chooseCharter(s: GameState, path: Expedition["charter"]): boolean {
  const e = s.expedition;
  if (!e || e.stage !== 1 || (path !== "sail" && path !== "work") || e.charter === path) return false;
  e.charter = path;
  return true;
}

// The alliance with the shipowners pays a dividend on each completed voyage.
export function routeDividend(s: GameState, previous: number) {
  if (s.expedition?.charter === "sail" && s.expedition.stage >= 2)
    s.gold += Math.max(0, shippingSummary(s).voyages - previous) * 120;
}
