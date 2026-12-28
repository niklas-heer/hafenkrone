export const gameOrigin = "https://hafenkrone.heer.family";

/** The original five actions. The private website totals receive these names too. */
export const siteEvents = ["view", "start", "resume", "build", "guide"] as const;
export type SiteEvent = (typeof siteEvents)[number];

/** Extra totals for the Hafenamt. Each one describes a page load. None can name or follow a person. */
export const playEvents = [
  // Active play during this page load
  "minutes5", "minutes15", "minutes30", "minutes60",
  // Harbour Charter steps and town sizes reached during this page load
  "step1", "step2", "step3", "step4", "step5",
  "residents50", "residents100", "residents200",
  // Starts by itself once enough bread and cider are in stock
  "festival",
  // Parts of the game that got used
  "trade", "order", "ship", "council", "campaign", "honor",
  // What it runs on
  "phone", "portrait", "landscape", "desktop",
  "webgpu", "webgl", "installed", "error",
  "language-de", "language-en",
  // How it ran in the first three minutes of a running island, and again up to minute 20 when towns are heavier
  "pace-smooth", "pace-choppy", "pace-slow", "pace-clock",
  "later-smooth", "later-choppy", "later-slow", "later-clock",
  // An island continued at least one day or seven days after it was last played
  "return-day", "return-week",
  // The optional question on the start screen: shown, then at most one fixed answer
  "asked", "stop-time", "stop-lost", "stop-goal", "stop-slow", "stop-steps",
] as const;
export type PlayEventName = (typeof playEvents)[number];
export const stopReasons = ["time", "lost", "goal", "slow", "steps"] as const;
export type StopReason = (typeof stopReasons)[number];
export type GameEvent = SiteEvent | PlayEventName;
export const gameEvents: readonly GameEvent[] = [...siteEvents, ...playEvents];

/** Who played, in the coarsest useful terms. The owner's own test games stay separate. */
export const audiences = ["guest", "captain", "owner"] as const;
export type Audience = (typeof audiences)[number];
/** `unknown` covers page views before the account check and older installed versions. */
export type CountedAudience = Audience | "unknown";

export interface DailyCount {
  day: string; // UTC YYYY-MM-DD
  action: GameEvent;
  who: CountedAudience;
  hits: number;
}
export interface CountReport {
  now: number;
  counts: DailyCount[];
}
