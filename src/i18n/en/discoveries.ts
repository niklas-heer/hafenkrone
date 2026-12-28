import type { DiscoveryBranch, DiscoveryId, MilestoneKind } from "../../engine/discoveries.ts";

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export const DISC = {
  title: "Discoveries",
  open: "Discoveries",
  intro:
    "Every milestone earns you an insight. Spend it with some coins on a discovery. After that, every remaining discovery costs 40 coins more.",
  root: "Trading Post",
  rootNote: "Every route begins here",
  points: (n: number) => (n === 1 ? "1 insight available" : `${n} insights available`),
  pointsLabel: (n:number) => n === 1 ? "Insight available" : "Insights available",
  pointsShort: "Insight",
  earned: (earned: number, total: number) => `${earned} of ${total} milestones reached`,
  made: (n: number, total: number) => `${n} of ${total} discoveries made`,
  noPoints: "Reach another milestone to earn your next insight.",
  tip: {
    label: "Suggestion",
    depots: "Your wood store is full. Storehouses make room for more.",
    forestry: "Forestry brings more wood into storage. That helps with building and with your first ship.",
    free: "You can choose any other first discovery instead.",
    show: (name: string) => `See ${name}`,
  },
  tier: ["I", "II", "III"] as const,
  effect: "Effect",
  requires: "Requirements",
  cost: "Cost",
  onePoint: "1 insight",
  gold: (n: string) => `${n} coins`,
  research: "Research",
  researched: "Researched",
  build: (name: string) => `Build ${name}`,
  previous: (name: string) => `${name} researched`,
  building: (name: string) => `A working ${name}`,
  pointFree: "An available insight",
  goldHave: (n: string) => `${n} coins in the treasury`,
  block: {
    previous: (name: string) => `Research ${name} first`,
    building: (name: string) => `Get a ${name} working first`,
    points: "No insight available",
    gold: (n: string) => `You need ${n} more coins`,
  },
  branches: {
    learning: { name: "Scholars", tagline: "School, Library and Observatory" },
    logistics: { name: "Harbour Routes", tagline: "Storage, carts and land" },
    commerce: { name: "Trades", tagline: "Wood, workshops and taxes" },
  } satisfies Record<DiscoveryBranch, { name: string; tagline: string }>,
  nodes: {
    tutors: {
      name: "Tutors",
      effect: "Unlocks the School (2×2). Houses up to 12 tiles away gain +8 satisfaction.",
    },
    archives: {
      name: "Archives",
      effect:
        "Unlocks the Library (3×3). Each Library adds room for 25 units of every good. The first active Library gives the Trading Post an extra cart.",
    },
    stars: {
      name: "Astronomy",
      effect:
        "Unlocks the Observatory (3×3). Like a market, it extends your territory, by 20 tiles. While one is working, delivery orders pay 25% more coins.",
    },
    depots: { name: "Storehouses", effect: "Your storage holds 30 more of every good." },
    axles: { name: "Oiled Axles", effect: "All carts travel 25% faster." },
    survey: {
      name: "Land Surveying",
      effect: "The Trading Post and every Marketplace extend your territory by 4 more tiles each.",
    },
    forestry: { name: "Forestry", effect: "Woodcutters produce 20% more wood." },
    craft: {
      name: "Guild Knowledge",
      effect: "Workshops that process a raw material make 20% more. These are the Weaver, Windmill, Bakery, Smithy and Cider Press.",
    },
    markets: { name: "Market Charter", effect: "Your taxes bring in 15% more coins." },
  } satisfies Record<DiscoveryId, { name: string; effect: string }>,
  milestonesTitle: "Milestones",
  milestonesNote: "Every milestone you reach earns you one insight for good.",
  milestoneReward: "+1 insight",
  milestoneDone: "Reached",
  groups: {
    citizens: "Residents",
    harbor: "Harbour and trade",
    industry: "Trades",
  },
  milestone: {
    population: (n: number) => `${n} residents at once`,
    upgrades: (n: number) => plural(n, "house upgrade", "house upgrades"),
    festivals: (n: number) => plural(n, "Town Festival celebrated", "Town Festivals celebrated"),
    charter: (n: number) => plural(n, "harbour goal completed", "harbour goals completed"),
    contracts: (n: number) => plural(n, "delivery order completed", "delivery orders completed"),
    tools: (n: number) => `${plural(n, "tool", "tools")} forged`,
    bread: (n: number) => `${plural(n, "loaf", "loaves")} of bread baked`,
    cider: (n: number) => `${plural(n, "jug", "jugs")} of cider pressed`,
  } satisfies Record<MilestoneKind, (n: number) => string>,
  progress: (current: string, target: string) => `${current} / ${target}`,
};
