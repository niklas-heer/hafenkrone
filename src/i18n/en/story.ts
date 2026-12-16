import type { Ambition, First } from "../../engine/story.ts";
import { formatNumber } from "./de.ts";

const coins = (n: number) => `${formatNumber(n)} ${Math.round(n) === 1 ? "coin" : "coins"}`;

export const MEMORY: Record<First, string> = {
  family: "There’s a light on in the first house. A family has moved in.",
  chain: "The workshop has turned its first delivery into something new.",
  upgrade: "The first neighbours are improving their house.",
  contract: "The first order is complete. Our harbour has a trading partner.",
  light: "Our lighthouse can now be seen from far out at sea.",
  sailing: "Cast off! Our first merchant ship is setting sail.",
  festival: "Today the neighbours are sharing bread and cider at the first Town Festival.",
};
export const TITLES: Record<Ambition, [string, string, string]> = {
  garden: [
    "City of Gardens",
    "Roses, lindens and fountains outside every front door.",
    "Every house gains 5 points of satisfaction.",
  ],
  trade: ["Gateway to the Sea", "Send your own ships to new trading partners.", "The fleet sails 15% faster."],
  craft: [
    "City of Master Craftspeople",
    "From grain to bread, everything you make yourself counts.",
    "Workshops that process goods work 7% faster.",
  ],
  study: [
    "City of Scholars",
    "Follow the knowledge tree from the school to the observatory.",
    "Two extra carts support the Trading Post.",
  ],
  island: [
    "By Our Own Hands",
    "Supply a large town with every production chain on the island.",
    "The warehouse has room for 50 more units of each good.",
  ],
};
export const TASKS: Record<string, string> = {
  parks: "Occupied houses with all three garden types",
  festivals: "Town Festivals",
  ports: "Harbours visited",
  voyages: "Trading voyages",
  allies: "Allied harbours",
  tools: "Tools forged",
  bread: "Loaves baked",
  cider: "Cider pressed",
  discoveries: "Discoveries",
  campus: "School, library and observatory in operation",
  people: "Residents",
  chains: "Different production buildings in operation",
  stores: "Fish, cloth, tools, bread and cider in storage, each",
};
export const STORY = {
  memories: "The first milestones",
  title: "Island Dreams",
  lead: "What should your town be famous for? All goals count at the same time, and you can switch whenever you like.",
  sellTools:
    "The tool store is full. Sell a few tools or use them for building, so the smithy can carry on working.",
  mark: "Keep in view",
  clear: "Set aside",
  honors: "Civic Honour",
  fund: "Endow Civic Honour",
  done: "Endowed",
  book: "Go to Island Dreams",
  replay: "Celebrate the lighthouse",
  then: "Lasting effect",
  endow: "Endow",
  expense: (n: number) => `Costs ${coins(n)}`,
  granted: (name: string) => `The town now bears the title “${name}”.`,
  price: (n: number) => coins(n),
  cost: (n: number) => `You still need ${coins(n)} for the endowment.`,
  confirm: (n: number) => `The endowment costs ${coins(n)}, paid once. The crest will stay on your island.`,
  readyLabel: "Civic Honours ready",
  readyTag: "Ready to endow",
  readyEyebrow: "Civic Honour ready!",
  readyCount: (n: number) => (n === 1 ? "1 Civic Honour ready" : `${formatNumber(n)} Civic Honours ready`),
  readyCountBang: (n: number) => `${formatNumber(n)} Civic ${n === 1 ? "Honour" : "Honours"} ready!`,
  readyBannerShort: (name: string) => `${name} ready`,
  readyOne: (cost: number) => `All goals complete · Endow for ${coins(cost)}`,
  readyMany: "The Harbour Book lists the benefits and costs.",
  readyAlso: (n: number) =>
    n === 1 ? "One more Civic Honour is ready." : `${formatNumber(n)} more Civic Honours are ready.`,
  readyCalloutOne: "Civic Honour ready to endow!",
  readyCalloutMany: (n: number) => `${formatNumber(n)} Civic ${n === 1 ? "Honour" : "Honours"} ready to endow!`,
  readyCalloutLeadOne: "Your town has met every goal. Check the cost and endow the crest.",
  readyCalloutLeadMany:
    "Your town has earned several titles. Choose a Civic Honour, check the cost and endow its crest.",
  confirmHeading: "Endow Civic Honour",
  confirmOpenAbove: "Confirmation open above",
  claimOne: (cost: number) => `Endow Civic Honour · ${coins(cost)}`,
  chooseHonor: "Choose a Civic Honour",
  readyOthersLabel: (names: string) => `Ready to endow: ${names}`,
  harborReadyTitle: (names: string, count: number) =>
    count === 1
      ? `Harbour Book · Civic Honour ready: ${names}`
      : `Harbour Book · ${formatNumber(count)} Civic Honours ready: ${names}`,
  later: "Dismiss notice",
  steps: [
    ["Supply routes", "Tap Wood at the top. The warehouse shows what’s ready and what the cart has yet to bring."],
    [
      "Neighbours",
      "At the Harbour Council, your first neighbours tell you about their plans. You decide when to help them.",
    ],
    [
      "Knowledge",
      "The town earns knowledge as it grows. You could discover better axles for faster carts, for example.",
    ],
    ["Trade", "The ship buys your surplus goods. If you can’t fill an order yet, you can wait for its next visit."],
    ["Town Festival", "Once you have four houses, the innkeepers set aside three loaves and three jugs of cider in the warehouse for the first festival."],
  ] as const,
  routes: "The bright trail shows the cart’s route.",
  review: "Review the first steps",
  progress: (n: number, m: number) => `${formatNumber(n)} of ${formatNumber(m)}`,
};
