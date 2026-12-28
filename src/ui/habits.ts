/** What one volunteer's sessions say about how they play. Pure calculations on the recorded events. */
import type { PlayEvent, SessionDetail } from "../recording/types.ts";

/** These open inside a dialog or the build dock and never send a close event of their own. */
const TABS = new Set(["goals", "treasury", "chronicle", "maps", "medals", "dock", "village", "craft", "learning", "gardens"]);
const TAP_GAP = 6000;

/** Parts of the game someone can find or miss. Any listed action or dialog counts as finding it. */
export const FEATURES = {
  ships: { actions: ["ship", "sail", "port", "export"], opens: [] },
  campaign: { actions: ["campaign"], opens: ["campaign"] },
  ambitions: { actions: ["ambition", "endow"], opens: [] },
  council: { actions: ["council", "project"], opens: [] },
  research: { actions: ["research"], opens: [] },
  market: { actions: ["stall"], opens: [] },
  tax: { actions: ["tax"], opens: [] },
  speed: { actions: ["speed"], opens: [] },
  follow: { actions: ["follow"], opens: [] },
  demolish: { actions: ["demolish", "move"], opens: [] },
} as const;
export type Feature = keyof typeof FEATURES;

export interface Habits {
  sessions: number;
  /** Sessions whose timeline lost events. Their totals count, their times do not. */
  partial: number;
  /** Time with a dialog open, out of the foreground time in complete sessions. The longest dialogs come first. */
  menus: { total: number; of: number; by: [dialog: string, ms: number][] };
  /** Taps rejected as occupied while the last placed building was still selected. */
  leftover: number;
  occupied: number;
  roads: { built: number; dropped: number };
  /** Runs of at least three equal trade taps, and the longest one. */
  trades: { taps: number; runs: number; longest: number; good?: string };
  /** Session time until the Harbour Charter was complete, for islands begun in a session, oldest first. */
  charter: number[];
  fresh: number;
  festivals: number;
  errors: number;
  unused: Feature[];
}

function dialogs(events: PlayEvent[], end: number, spent: Map<string, number>) {
  let open: PlayEvent | undefined;
  const finish = (at: number) => {
    if (open?.target) spent.set(open.target, (spent.get(open.target) ?? 0) + at - open.at);
    open = undefined;
  };
  for (const e of events) {
    if (e.action === "open" && e.target && !TABS.has(e.target)) {
      finish(e.at);
      open = e;
    } else if (e.action === "close" || e.action === "hidden" || e.action === "end") finish(e.at);
  }
  finish(end);
}

export function habits(details: SessionDetail[]): Habits {
  const found: Habits = {
    sessions: details.length, partial: 0, menus: { total: 0, of: 0, by: [] }, leftover: 0, occupied: 0,
    roads: { built: 0, dropped: 0 }, trades: { taps: 0, runs: 0, longest: 0 }, charter: [], fresh: 0,
    festivals: 0, errors: 0, unused: [],
  };
  const spent = new Map<string, number>();
  const used = new Set<string>();
  const opened = new Set<string>();

  for (const { session, events, breakAt } of [...details].sort((a, b) => a.session.started - b.session.started)) {
    // Totals include events the recording had to drop. The timeline only fills in the details.
    for (const [action, n] of Object.entries(session.counts)) if (n) used.add(action);
    found.festivals += session.counts.festival ?? 0;
    found.errors += session.counts.error ?? 0;
    const recorded = Object.values(session.counts).reduce((n, count) => n + count, 0);
    if (events.length < recorded * 0.95) found.partial++;
    else {
      found.menus.of += session.visible;
      dialogs(events, session.elapsed, spent);
    }

    let placed: string | undefined;
    let run: { event: PlayEvent; n: number } | undefined;
    const began = events[0]?.action === "start" && events[0].value === 0 && events[0].tick === 0;
    if (began) found.fresh++;
    events.forEach((e, i) => {
      if (i === breakAt) placed = run = undefined;
      if (e.action === "open" && e.target) opened.add(e.target);
      if (e.action === "place") placed = e.target;
      else if (e.action === "select" || (e.action === "cancel" && e.x === undefined)) placed = undefined;
      if (e.action === "reject" && e.target === "occupied") {
        found.occupied++;
        if (placed) found.leftover++;
      }
      if (e.action === "road") found.roads.built++;
      // Leaving the road tool has no tile. A cancelled route does.
      if (e.action === "cancel" && e.target === "road" && e.x !== undefined) found.roads.dropped++;
      if (e.action === "trade" && e.input !== "system") {
        found.trades.taps++;
        const same = run && run.event.target === e.target && Math.sign(run.event.value ?? 0) === Math.sign(e.value ?? 0) &&
          e.at - run.event.at <= TAP_GAP;
        run = { event: e, n: same ? run!.n + 1 : 1 };
        if (run.n === 3) found.trades.runs++;
        if (run.n > found.trades.longest) {
          found.trades.longest = run.n;
          found.trades.good = e.target;
        }
      }
    });
    const done = events.find((e) => e.action === "stage" && e.value === 5);
    if (began && done) found.charter.push(done.at);
  }
  found.menus.by = [...spent].sort((a, b) => b[1] - a[1]);
  found.menus.total = found.menus.by.reduce((n, [, ms]) => n + ms, 0);
  found.unused = (Object.keys(FEATURES) as Feature[]).filter((name) => {
    const { actions, opens } = FEATURES[name];
    return !actions.some((a) => used.has(a)) && !opens.some((o) => opened.has(o));
  });
  return found;
}
