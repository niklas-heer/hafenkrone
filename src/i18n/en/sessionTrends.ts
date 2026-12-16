import { formatNumber } from "./de.ts";

const people = (n: number) => `${formatNumber(n)} ${n === 1 ? "participant" : "participants"}`;
const decimal = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });

export const TRENDS = {
  title: "Day-by-day history",
  note: "The period applies to everything in this section. Each session counts towards the day it began (UTC).",
  range: "Period",
  days: (n: number) => `${n} ${n === 1 ? "day" : "days"}`,
  empty: (n: number) => `No sessions began in the last ${n} days. Choose a longer period.`,

  players: "Active participants",
  sessions: "Sessions",
  active: "Active time",
  before: (value: string, n: number) => `${value} in the previous ${n} days`,
  noBefore: "There isn’t enough complete data for a comparison with the previous days.",
  beforeNote: "The comparison period is the same length and ends at the same time of day.",

  playersChart: "Active participants per day",
  activeChart: "Active time per day",
  activeNote: "All participants combined.",
  playersNote: "Anyone who plays several times in a day counts once.",
  slider: (name: string) => `${name}. Use the arrow keys to choose a day.`,
  today: "today",
  legendPartial: "Light bar: values may still rise or are incomplete.",
  legendUnknown: "Grey area: values unknown.",
  unknown: "Unknown",

  day: "Selected day",
  earlier: "Previous day",
  later: "Next day",
  state: {
    full: "",
    today: "This day isn’t over yet.",
    cut: "The report has been shortened. Sessions may be missing for this day.",
    before: "This day is before the first session in the report. It isn’t possible to tell here whether recording was already running.",
  },
  quiet: "No recorded sessions began on this day.",
  facts: {
    players: "Participants",
    sessions: "Sessions",
    active: "Active time",
    median: "Median session",
    steps: "Harbour steps",
    rejects: "Rejected attempts",
    errors: "Errors",
  },
  daySessions: "Sessions on this day",
  table: "All days as a table",
  date: "Day",

  compare: "Where do they progress, and where do they get stuck?",
  compareNote: "Counted by participant. Anyone who uses several views or game versions appears in each of them.",
  by: "Compare by",
  bys: { layout: "View", build: "Game version" },
  build: (name: string) => `Version ${name}`,
  groupNote: (players: number, sessions: string, time: string) => `${people(players)} · ${sessions} · ${time} active`,
  since: (date: string) => `First played in the selected period on ${date}`,
  progress: "Harbour step completed",
  stuck: "At least 3 rejections in one session",
  allDone: "Harbour Charter already complete",
  fewGroup: "Individual cases: fewer than 5 participants",
  worst: (n: number) => `Open session with ${formatNumber(n)} ${n === 1 ? "rejection" : "rejections"}`,
  moreGroups: (n: number) => `${formatNumber(n)} older in the table`,
  groupTable: "Comparison as a table",
  group: "Group",
  rate: "Rejections per 10 active minutes",
  withErrors: "With errors",
  decimal: (n: number) => decimal.format(n),
  short: "Too short",
  shortNote: "“Too short” means that fewer than 10 active minutes were recorded for the group.",
  compareCaveat:
    "For harbour steps, only participants whose Harbour Charter was still in progress are counted. Switching to another island can also appear as a step. The groups also differ in their participants and days of play. A difference therefore doesn’t prove that the view or version caused it.",

  readings: "What stands out",
  fewReading: (n: number) => `There ${n === 1 ? "is only one participant" : `are only ${formatNumber(n)} participants`} in this period. Open individual sessions. This isn’t enough for a trend yet.`,
  dominant: (percent: number) => `${percent}% of active time comes from a single participant. When looking at play time, check the number of participants too.`,
  friction: (worst: string, a: string, best: string, b: string) =>
    `${worst}: ${a} participants had a session with at least 3 rejections. ${best}: ${b}. Start with the sessions that stand out under ${worst}.`,
  errors: (n: number, total: number) => `An error was recorded for ${formatNumber(n)} of ${formatNumber(total)} participants. Check the “With errors” column in the comparison table.`,
  nothing: "No group with at least 5 participants clearly stands out.",

  whole: "All sessions in detail",
  wholeNote: "From here on, the whole report counts, regardless of the selected period.",
};
