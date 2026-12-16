import type { Example, ProgressSample } from "../../account/insights.ts";
import { formatNumber } from "./de.ts";

const captains = (n: number) => (n === 1 ? "1 captain" : `${formatNumber(n)} captains`);

export const ADMIN = {
  invites: "Invitations",
  views: "Choose view",
  report: "Report",
  islands: "Test islands",

  // Test islands
  testTitle: "Open a test island",
  testNote:
    "Each test island opens in its own tab. Nothing is saved. Use “Test island” to change stocks and coins. Reloading takes you back to the original example.",
  open: "Open",
  examples: {
    community: ["Thanking the neighbours", "All nine community projects are finished. You can give a family a gift in the Harbour Book."],
    settlement: ["First settlement", "The first families have moved in. Good for checking the opening of the game."],
    town: ["Established town", "Well-supplied districts after the first Town Festival. Good for building, roads and overview."],
    market: ["Autumn market", "Market day in autumn on “Classic”, with the neighbours’ stories."],
    port: ["Trading port", "Two ships of your own sail fixed routes."],
    crisis: ["Shortage", "Fish, wood and tools have run out. Fishers and woodcutters are at a standstill."],
    campaign: ["Guild Voyage", "The first stage of a guild commission is complete."],
    honors: ["All Civic Honours", "A late-game town with all five Civic Honours endowed."],
  } satisfies Record<Example, [string, string]>,

  // Overview
  overview: "At a glance",
  scope: (from: number, to: number, total: number) =>
    from === 1 && to === total
      ? `These figures cover all accounts (${formatNumber(total)}).`
      : `These figures cover this page only: accounts ${formatNumber(from)} to ${formatNumber(to)} of ${formatNumber(total)}.`,
  accounts: "Total accounts",
  accountsNote: "Guests without an account are not included",
  active: "Recently active",
  activeNote: "saved in the last 7 days",
  recording: "Playtest switched on",
  received: (n: number) => n ? `Sessions from ${captains(n)} in the last 28 days` : "No sessions in the last 28 days",
  sharing: "Sharing daily reports",
  returning: (n: number) => `Of these, ${captains(n)} ${n === 1 ? "has" : "have"} saved on at least 2 days.`,
  sharingNote: "separate opt-in in the Captain’s Account",
  recordingState: {
    off: "Playtest off",
    joined: "Playtest on, no session yet",
    received: "Playtest on, session received",
  },
  of: (n: number, total: number) => `${formatNumber(n)} of ${formatNumber(total)}`,

  daily: "Captains per day",
  dailyNote: "How many saved on each day? Last 28 days, shared daily reports only.",
  dailyAlt: (max: number) => `Bars for 28 days. Highest value: ${captains(max)} in one day.`,
  reached: "How far they get",
  reachedNote: (n: number) => `Harbour Charter steps completed on the most recently played island (${captains(n)}).`,
  stages: [
    "Woodcutter and fisher",
    "12 residents",
    "Sheep, weaver and cloth",
    "Tier 3 house",
    "First trade order",
  ],
  drop: (step: string, n: number) =>
    `${captains(n)} ${n === 1 ? "is" : "are"} currently stopped before “${step}”. This is the most common sticking point. Check whether the goal is clear and there are enough goods to reach it.`,
  noDrop: "Everyone has completed the Harbour Charter.",
  shortage: "Current shortages",
  shortageNote: "Out of stock at the last save. A delivery may already be on its way.",
  noShortage: "Nobody was short of fish, wood, tools or cloth on their last day of play.",
  few: "Limited data: with fewer than 5 captains, you are seeing individual cases, not a trend.",
  noShared: "Nobody on this page shares daily reports. You can find play times and actions under “Playtests”.",
  noDays: "There are no daily reports for these accounts from the last 28 days. You can find recordings under “Playtests”.",

  // Captains
  captains: "Captains",
  order: "Newest accounts first.",
  since: (date: string) => `Joined ${date}`,
  savedAt: (when: string) => `Last saved: ${when}`,
  neverSaved: "Nothing saved in the cloud yet",
  states: { active: "Active", resting: "On a break", new: "No saved game" },
  returned: "Returned",
  feedback: (date: string) => `Feedback from ${date}`,
  private: "Doesn’t share daily reports.",
  noHistory: "Daily reports are switched on. None have arrived in the last 28 days.",
  details: "Progress and history",
  asOf: (day: string) => `As of ${day}`,
  modes: {
    cozy: "Cosy",
    classic: "Classic",
    challenge: "Challenging",
    legacy: "Earlier game rules",
  } satisfies Record<ProgressSample["mode"], string>,
  clock: (year: number, day: number) => `Island year ${formatNumber(year)}, day ${day}`,
  charter: "Harbour Charter",
  charterOf: (n: number) => `${n} of 5 steps`,
  next: (step: string) => `Next: ${step}`,
  complete: "The Lighthouse is lit",
  town: "Town",
  journey: "Captain’s journey",
  facts: {
    population: "Residents",
    peak: "Peak",
    homes: "Houses",
    buildings: "Buildings",
    gold: "Coins",
    festivals: "Town Festivals",
    honors: "Civic Honours",
    works: "Community projects",
    islands: "Islands",
    voyages: "Trade voyages",
    discoveries: "Discoveries",
    seals: "Guild seals",
    letters: "Neighbourhood letters",
  },
  missing: (goods: string) => `Out of stock: ${goods}`,
  history: "Residents on days played",
  historyNote: "Each bar is a day of play. Gaps are days without a save.",
  historyAlt: (days: number, max: number) =>
    `${days} ${days === 1 ? "day" : "days"} of play in the last 28 days, with a peak of ${max === 1 ? "1 resident" : `${formatNumber(max)} residents`}.`,
  bar: (day: string, value: string) => `${day}: ${value}`,
  people: (n: number) => (n === 1 ? "1 resident" : `${formatNumber(n)} residents`),
  captainsOf: captains,
  today: "Today",
  days: (n: number) => (n === 1 ? "1 day of play as a table" : `${n} days of play as a table`),
  table: { day: "Day", island: "Island", population: "Residents", stage: "Steps", saves: "Saves", missing: "Missing" },
  nothing: "–",

  // Patterns: name, what it can mean
  patterns: "Patterns",
  noPattern: "No notable pattern yet. It usually takes several days of play.",
  explain: "What the patterns mean",
  pattern: {
    away: ["Away for a while", "The last shared game was at least 7 days ago. Look at where it ended: did something go wrong, or had they reached a satisfying goal?"],
    stuck: ["Not progressing", "Over 3 days of play in a row, there were no new buildings, population peaks or harbour steps. Perhaps there is no clear next goal. Some people also simply enjoy their town."],
    shortage: ["Persistent shortage", "The same goods were missing on at least 2 of the last 3 days of play. This suggests a supply chain that is hard to understand."],
    leaving: ["Residents moving away", "The town has lost at least a fifth of its peak population. Often goods are missing or satisfaction is falling."],
    growing: ["Town growing", "The island has gained residents since the first comparable day of play. The opening works well."],
    fresh: ["Changed island or started again", "The history shows a change of island or its time jumping back. This could be curiosity, or a fresh start after running into trouble."],
  },

  limits: "Limits of this data",
  limitList: [
    "Playtests and daily reports are independent of each other. The charts here are based only on the daily reports people choose to share.",
    "The history goes back 28 days and contains one snapshot per day. Days begin at midnight UTC.",
    "Saves show that someone played. They don’t show for how long.",
    "A pattern is a prompt to ask questions. Only the captain knows the reason.",
  ],
  empty: "Nobody has created an account yet.",
  emptyPage: "There are no more accounts on this page.",

  pages: "Pages",
  previous: "Previous",
  nextPage: "Next",
  range: (from: number, to: number, total: number) => `${formatNumber(from)} to ${formatNumber(to)} of ${formatNumber(total)}`,
};
