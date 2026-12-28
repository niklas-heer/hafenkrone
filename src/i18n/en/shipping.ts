/** English copy for the merchant fleet and its five overseas ports. */
import type { PortId, PortPerk, ShipKind, ShippingLogEntry } from "../../engine/shipping.ts";
import { DE, formatNumber } from "./de.ts";

export interface PortCopy {
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
}

export interface ShipKindCopy {
  readonly name: string;
  readonly description: string;
}

export const SHIP_PORTS: Readonly<Record<PortId, PortCopy>> = {
  salzwiek: {
    name: "Salzwiek",
    tagline: "Salt boilers and shrimp fishers on the mudflats",
    description: "A low-lying village among tidal creeks and salt pans. Wood and grain are scarce here, while fish and wool are plentiful.",
  },
  birkenholm: {
    name: "Birkenholm",
    tagline: "Woodland island of carpenters",
    description: "Sawmills and boatbuilders beneath pale birches. They pay well for fish and cloth and gladly share their ship plans.",
  },
  sonnenkap: {
    name: "Sonnenkap",
    tagline: "Orchard slopes above warm waters",
    description: "Terraces full of apple trees and cider cellars. Wool and cloth are sought after for the cool nights.",
  },
  erzfoerde: {
    name: "Erzförde",
    tagline: "Mines along a deep fjord",
    description: "Hammers ring here day and night. Miners need bread, cider and warm clothing, and sell ore and tools cheaply.",
  },
  nebelmark: {
    name: "Nebelmark",
    tagline: "Guild city beyond the fog bank",
    description: "The wealthiest city on the sea chart. Its guilds pay top prices for tools and cider and trade in fine cloth and flour.",
  },
};

export const SHIP_KIND_COPY: Readonly<Record<ShipKind, ShipKindCopy>> = {
  jolle: { name: "Coastal Skiff", description: "Small, nimble and affordable. Ideal for early voyages." },
  kogge: { name: "Cargo Cog", description: "Broad-beamed and a little slower, with double the cargo hold." },
  fleute: { name: "Wind Fluyt", description: "Sleek and swift, with the largest cargo hold in the fleet." },
};

export const SHIP_PERKS: Readonly<Record<PortPerk, { name: string; effect: string }>> = {
  pilot: { name: "Pilots of Salzwiek", effect: "All ships sail 15% faster." },
  shipwright: { name: "Master Shipwrights of Birkenholm", effect: "Ships and upgrades cost 25% fewer coins and wood." },
  favor: { name: "Favour of Sonnenkap", effect: "Every voyage earns 50% more standing." },
  brokers: { name: "Brokers of Erzförde", effect: "All ports pay 8% more for your goods." },
  convoy: { name: "Convoy of Nebelmark", effect: "All ships carry 25% more cargo." },
};

/** Original ship names, handed out in order. */
export const SHIP_NAMES: readonly string[] = [
  "Möwe",
  "Seeschwalbe",
  "Abendstern",
  "Flinke Grete",
  "Kranich",
  "Morgenrot",
  "Bernstein",
  "Lotsenkind",
  "Sturmvogel",
  "Kompassrose",
  "Nordlicht",
  "Hafenkrone",
];

const ROMAN = ["", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];

export function shipName(id: number): string {
  const index = Math.max(0, id - 1);
  const base = SHIP_NAMES[index % SHIP_NAMES.length]!;
  return `${base}${ROMAN[Math.floor(index / SHIP_NAMES.length)] ?? ` ${Math.floor(index / SHIP_NAMES.length) + 1}`}`;
}

export function portName(id: PortId): string {
  return SHIP_PORTS[id].name;
}

const good = (g: string | undefined): string => (g ? (DE.goods as Record<string, string>)[g] ?? g : "");
const lower = (name: string): string => name.toLowerCase();
const unit = (n: number, name: string): string =>
  n === 1 ? lower(name).replace(/^(coin|tool|apple)s$/, "$1") : lower(name);

/** Island hours for a tick count (one tick is one island minute). */
export function formatVoyage(ticks: number): string {
  const hours = Math.round(ticks / 60);
  if (hours < 1) return "under 1 hour";
  return hours === 1 ? "about 1 hour" : `about ${formatNumber(hours)} hours`;
}

export const SHIP = {
  title: "Merchant Fleet",
  intro:
    "Your ships sail fixed routes: they carry a surplus to an overseas port and return with coins or another good. A reserve always stays in storage.",
  locked: {
    title: "The shipyard awaits the first step in the Harbour Book",
    text: "Once your Woodcutter and Fishing Hut are working, the shipyard opens. Then you can build ships and plan routes overseas.",
  },
  stats: {
    ships: "Ships",
    voyages: "Voyages",
    allies: "Allies",
    ports: "Ports visited",
  },
  fleetOf: (n: number, cap: number) => `${n} of ${cap} berths filled`,
  guideTitle: "Next step",
  guide: {
    build: "Build your first Coastal Skiff in the shipyard below.",
    export: (ship: string) => `Choose a good for the ${ship} that you have enough of in stock.`,
    start: (ship: string) => `The ${ship}’s route is ready. Tap “Start route”.`,
    waiting: (ship: string, need: number, g: string) => `The ${ship} is waiting until you have ${formatNumber(need)} ${unit(need, g)} above the reserve in storage.`,
    storage: (ship: string) => `The ${ship} cannot unload because storage is full. Cargo stays aboard until room opens up.`,
    grow: "Another berth is free. A second ship doubles your trade.",
    befriend: (port: string, missing: number, level: string) => `${formatNumber(missing)} more standing to become “${level}” in ${port}.`,
    done: "All ports are allied. Your fleet sails under the finest colours.",
  },
  first: {
    title: "Your first ship",
    build: "The Coastal Skiff sails to foreign ports for you. It takes what you can spare and brings coins home.",
    missing: "You still need whatever is marked in red. The trader sells wood and tools too.",
    missingGold: "You still need more coins. Your town earns them by itself over time.",
    buildNow: "Build the skiff",
    trip: "A suggestion for the first voyage",
    idea: (n: number, g: string, port: string, keep: number) =>
      `Take ${formatNumber(n)} ${unit(n, g)} to ${port}. ${formatNumber(keep)} ${unit(keep, g)} always stay in storage.`,
    ideaLater: (g: string, port: string, need: number, keep: number) =>
      `Take ${lower(g)} to ${port} once you have ${formatNumber(need)} in storage. ${formatNumber(keep)} always stay at home.`,
    earns: (n: number) => `≈ ${formatNumber(n)} coins`,
    duration: (time: string) => `${time} minutes there and back`,
    go: "Start the voyage",
    again: "After that, the ship keeps sailing by itself. You can stop the route at any time or plan your own below.",
    leaving: (ship: string) => `All set. The ${ship} casts off as soon as you return to the island.`,
    waiting: (ship: string, n: number, g: string) => `The ${ship} is waiting for cargo. You still need ${formatNumber(n)} more ${unit(n, g)} in storage.`,
    pausedHint: "Time stands still while this window is open.",
    island: "To the island",
    home: (time: string) => `Back in ${time}`,
  },
  jump: { fleet: "Fleet", yard: "Shipyard", chart: "Sea chart", log: "Logbook" },
  sections: {
    fleet: "Your ships",
    route: "Plan route",
    ports: "Sea chart",
    yard: "Shipyard",
    log: "Logbook",
  },
  noShips: "No ship lies at the quay yet.",
  status: {
    docked: "Moored at quay",
    idle: "Awaiting a route",
    waiting: "Waiting for cargo",
    storage: "Storage full, waiting",
    outbound: (port: string) => `Sailing to ${port}`,
    at_port: (port: string) => `Trading in ${port}`,
    inbound: "Homeward bound",
    recalled: "Turning back",
  },
  level: (n: number) => `Level ${n}`,
  cargo: (n: number) => `${formatNumber(n)} cargo hold`,
  aboard: "Aboard",
  voyagesOf: (n: number) => (n === 1 ? "1 voyage" : `${formatNumber(n)} voyages`),
  earnedOf: (n: number) => `${formatNumber(n)} coins earned`,
  steps: {
    port: "1 · Destination port",
    export: "2 · Export",
    reserve: "3 · Storage reserve",
    back: "4 · Return cargo",
  },
  hints: {
    port: "Closer ports mean more voyages; distant ones often pay better.",
    export: "Highlighted green: the port is paying well for this right now.",
    reserve: "This amount always stays in storage so your Citizens and workshops remain supplied.",
    back: "Coins fill your treasury. A return good is bought from the proceeds, only up to what fits in storage.",
  },
  stock: (n: number) => `${formatNumber(n)} in storage`,
  perUnit: (n: string) => `${n} coins each`,
  gold: "Coins",
  keepGold: "Proceeds as coins",
  fair: "Market day",
  fairNote: (g: string) => `Market day: ${lower(g)} in demand`,
  wanted: "in demand",
  cheap: "bargain",
  reserveMinus: "Decrease reserve",
  reservePlus: "Increase reserve",
  noExport: "No export",
  forecastTitle: "Forecast for a full voyage",
  forecast: {
    load: (n: number, g: string) => `Load ${formatNumber(n)} ${unit(n, g)}`,
    revenue: (n: number) => `≈ ${formatNumber(n)} coins revenue`,
    imports: (n: number, g: string) => `≈ ${formatNumber(n)} ${unit(n, g)} back`,
    purse: (n: number) => `≈ ${formatNumber(n)} coins back`,
    time: (t: string) => `Round trip ${t}`,
    gain: (n: number) => `+${formatNumber(n)} standing`,
    ready: (n: number, g: string) => `Ready: ${formatNumber(n)} ${unit(n, g)} above reserve`,
    short: (have: number, need: number, g: string) => `Still short: ${formatNumber(have)} of ${formatNumber(need)} ${unit(need, g)} above reserve`,
  },
  start: "Start route",
  stop: "Stop after this voyage",
  stopNow: "Stop route",
  recall: "Recall",
  recallNote: "The ship turns back with its cargo. Nothing is lost.",
  upgrade: "Upgrade",
  upgradeTo: (n: number) => `Upgrade to level ${n}`,
  upgradeNote: "+35% cargo hold and +10% speed per level",
  maxLevel: "Fully upgraded",
  build: "Build",
  speed: (n: number) => `Speed ${formatNumber(Math.round(n * 100))}%`,
  block: {
    locked: "Shipyard still closed",
    plans: (port: string) => `Plans: “Trusted” with ${port}`,
    fleet: "All berths filled",
    cost: "Missing building materials",
  },
  relation: {
    levels: ["Stranger", "Acquainted", "Trusted", "Allied"] as const,
    points: (n: number, next: number | null) => (next === null ? `${formatNumber(n)} standing` : `${formatNumber(n)} / ${formatNumber(next)} standing`),
    visits: (n: number) => (n === 1 ? "1 visit" : `${formatNumber(n)} visits`),
  },
  rewardsTitle: "Rewards",
  rewards: {
    bonus: (pct: number) => `${pct}% better prices`,
    chart: (port: string) => `Sea chart to ${port}`,
    gift: (gold: number) => `Gift: ${formatNumber(gold)} coins`,
    berth: "One additional berth",
    plans: (kind: string) => `Blueprints: ${kind}`,
  },
  closed: (port: string, level: string) => `Sea chart missing: “${level}” with ${port}`,
  distance: (t: string) => `Voyage ${t}`,
  wants: "Buys eagerly",
  offers: "Sells",
  season: (name: string) => `Prices in ${name}`,
  logEmpty: "No entries yet. The first voyage lies ahead.",
} as const;

export function relationLevelName(level: number): string {
  return SHIP.relation.levels[Math.max(0, Math.min(3, level))]!;
}

/** One line in the fleet logbook. */
export function formatShippingLog(entry: ShippingLogEntry): string {
  const ship = entry.ship ? shipName(entry.ship) : "";
  const port = entry.port ? portName(entry.port) : "";
  const amount = formatNumber(entry.amount ?? 0);
  const gold = formatNumber(entry.gold ?? 0);
  switch (entry.code) {
    case "built":
      return `The ${ship} slides down the slipway.`;
    case "upgraded":
      return `The ${ship} is now upgraded to level ${entry.level ?? 1}.`;
    case "sailed":
      return `The ${ship} sails to ${port} with ${amount} ${unit(entry.amount ?? 0, good(entry.good))}.`;
    case "sold":
      return `The ${ship} sells ${amount} ${unit(entry.amount ?? 0, good(entry.good))} in ${port} for ${gold} coins.`;
    case "returned":
      return `The ${ship} has returned from ${port}.`;
    case "recalled":
      return `The ${ship} was recalled.`;
    case "storage":
      return `The ${ship} waits at the quay with cargo until room opens in storage.`;
    case "level":
      return `${port} now counts you as “${relationLevelName(entry.level ?? 0)}”.`;
    case "gift":
      return `${port} gifts you ${gold} coins.`;
  }
}
