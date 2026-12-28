/** The optional path after the Harbour Book goals: a first discovery, a first ship and a guild voyage. */
import { formatNumber } from "./de.ts";

const insights = (n: number) => (n === 1 ? "an insight" : `${formatNumber(n)} insights`);
const unit = (n: number, name: string) =>
  n === 1 ? name.toLowerCase().replace(/^(tool|apple)s$/, "$1") : name.toLowerCase();

export const PATH = {
  step: (n: number, total: number) => `Optional · ${n} of ${total}`,
  progress: (n: number, total: number) => `${n} of ${total}`,
  percent: (n: number) => `${n}%`,
  skip: "Skip",
  skipHint: "Leave this step out. You can always find it in the menu.",
  town: "For your town",
  discoveries: {
    title: "Your first discovery",
    text: (points: number, gold: number) =>
      `Your town has earned ${insights(points)}. ${points === 1 ? "With it" : "With one of them"} and ${formatNumber(gold)} coins you can make a discovery that helps the island for good.`,
    short: (gold: number) => `You still need ${formatNumber(gold)} coins for that.`,
    go: "Choose a discovery",
  },
  shipping: {
    title: "Your first ship",
    text: "A small skiff takes spare goods to a foreign port and comes back with coins.",
    go: "Go to the shipyard",
    trip: "The first voyage",
    plan: (ship: string) => `The ${ship} is at the quay. A suggestion for its first voyage is waiting at the shipping office.`,
    planGo: "See the voyage",
    waiting: (ship: string, n: number, good: string) =>
      `The ${ship} is waiting for cargo. It needs ${formatNumber(n)} more ${unit(n, good)} in storage to set sail.`,
    leaving: (ship: string) => `The ${ship} is loaded and about to set sail.`,
    sailing: (ship: string, port: string) => `The ${ship} is on its voyage to ${port}.`,
    returning: (ship: string) => `The ${ship} is on its way home.`,
    home: (time: string) => `Back in ${time}`,
    fleet: "Go to your fleet",
    returned: (ship: string, gold: number) => `The ${ship} is back and has earned ${formatNumber(gold)} coins.`,
  },
  campaign: {
    title: "The Great Harbour Voyage",
    text: "Found a second town with a festival hall for a guild on a distant island. Your island stays saved. The guild's seal brings you supplies for later voyages.",
    go: "Choose a voyage",
    under: (town: string) => `Your voyage town ${town} is waiting for you. This island stays saved while you build there.`,
    resume: "Go to your voyage town",
  },
  dreams: {
    text: "Your town is closest to this title.",
    gold: "Coins for the endowment",
  },
} as const;
