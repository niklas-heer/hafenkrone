/** Wire and export format. No free text, pointer traces, account identifiers or DOM content. */
export const actions = [
  "start",
  "continue",
  "tutorial",
  "lesson",
  "skip",
  "finish",
  "stage",
  "festival",
  "open",
  "close",
  "speed",
  "select",
  "inspect",
  "ground",
  "pan",
  "zoom",
  "turn",
  "preview",
  "reject",
  "cancel",
  "place",
  "road",
  "move",
  "demolish",
  "pause",
  "resume",
  "tax",
  "trade",
  "order",
  "letter",
  "council",
  "research",
  "project",
  "stall",
  "sail",
  "ship",
  "port",
  "export",
  "back",
  "campaign",
  "ambition",
  "endow",
  "follow",
  "hint",
  "dismiss",
  "repeat",
  "undo",
  "error",
  "hidden",
  "return",
  "end",
] as const;
export type Action = (typeof actions)[number];
export type Input = "touch" | "mouse" | "keyboard" | "pen" | "system";
export interface PlayEvent {
  at: number; // elapsed milliseconds from session start
  tick: number;
  action: Action;
  target?: string; // allowlisted action details only
  input?: Input;
  x?: number; // whole island tile
  y?: number;
  value?: number;
}
/** Sums over the time the island was visible and running. Rates follow from them. */
export interface SessionPace {
  time: number; // ms
  frames: number; // pictures drawn in that time
  slow: number; // ms spent waiting more than 50 ms for a picture
  clock: number; // ms the island clock advanced, at the chosen speed
  dpr: number; // device pixel ratio in percent
  drawn?: number; // resolution of the island picture per CSS pixel in percent, when the renderer reports one
  quality?: number; // steps of detail the renderer has taken away for speed, 0 to 5
  graphics: "webgpu" | "webgl";
}
export interface SessionStats {
  id: string; // random UUID for this session
  elapsed: number; // ms
  visible: number; // foreground ms
  active: number; // foreground ms within 60s of input
  playing: number; // foreground ms with simulation running
  stage: number; // 0..5
  tick: number;
  population: number;
  layout: "phone" | "portrait" | "landscape" | "desktop";
  mode: "cozy" | "classic" | "challenge" | "legacy";
  counts: Partial<Record<Action, number>>;
  last: Action; // last meaningful action
  lastTarget?: string;
  build: string; // app bundle hash
  pace?: SessionPace; // missing before version 1.5 and until the island has run
}
export interface SessionRow extends SessionStats {
  player: string; // public random participant alias
  name: string | null; // guest = null
  started: number; // server time UTC ms
  updated: number;
  snapshot: number | null; // UTC ms if this session has a shared world
  recorded: number; // number of events available
  owner?: true; // the owner's own games
}
export interface SessionReport {
  version: 1;
  sessions: SessionRow[]; // newest first
  truncated: boolean;
  since: number;
  now: number;
}
export interface SessionDetail {
  version: 1;
  session: SessionRow;
  events: PlayEvent[];
  /** Index of the first retained event after a trimmed middle. */
  breakAt?: number;
}
/** One volunteer's newest sessions with their events, newest first. */
export interface PlayerSessions {
  version: 1;
  sessions: SessionDetail[];
}
export interface Packet {
  version: 1;
  seq: number;
  stats: SessionStats;
  events: PlayEvent[];
}
