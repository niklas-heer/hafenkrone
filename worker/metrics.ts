import type { D1Database } from "@cloudflare/workers-types";
import {
  audiences, gameEvents, gameOrigin, siteEvents,
  type CountedAudience, type CountReport, type DailyCount, type GameEvent, type SiteEvent,
} from "../src/site-events.ts";

export interface CounterBindings {
  APP_ORIGIN: string;
  DB: D1Database;
  COUNTERS?: { record(action: SiteEvent): Promise<boolean> };
  EVENT_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const DAY = 86_400_000;
const REPORT_DAYS = 90;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** `/_events/<action>` or `/_events/<action>/<audience>`. Versions before 1.4 send only the action. */
function parse(path: string): { action: GameEvent; who: CountedAudience } | null {
  const [, root, name, group, ...rest] = path.split("/");
  const action = gameEvents.find((known) => known === name);
  const who = group === undefined ? "unknown" : audiences.find((known) => known === group);
  return root === "_events" && action && who && !rest.length ? { action, who } : null;
}

export async function recordEvent(request: Request, env: CounterBindings): Promise<Response> {
  const url = new URL(request.url);
  const event = parse(url.pathname);
  if (!event || url.search || url.origin !== gameOrigin || env.APP_ORIGIN !== gameOrigin)
    return new Response(null, { status: 404 });
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const headers = request.headers;
  if (headers.get("Origin") !== gameOrigin || headers.get("Sec-Fetch-Site") !== "same-origin" ||
    headers.get("X-Site-Event") !== "1" || headers.get("DNT") === "1" || headers.get("Sec-GPC") === "1" ||
    /bot|crawler|spider|headless/i.test(headers.get("User-Agent") ?? "") ||
    (request.body && headers.get("Content-Length") !== "0"))
    return new Response(null, { status: 204 });

  try {
    // workerd can represent an empty POST as a zero-length stream.
    if (request.body && (await request.arrayBuffer()).byteLength)
      return new Response(null, { status: 204 });
    if (!env.EVENT_LIMIT) return new Response(null, { status: 503 });
    const { action, who } = event;
    if (!(await env.EVENT_LIMIT.limit({ key: action })).success) return new Response(null, { status: 429 });
    // The website totals know five names and no audience. A failure there must not lose the game's own count.
    const shared = siteEvents.find((name) => name === action);
    const [, forwarded] = await Promise.all([
      env.DB.prepare(
        `INSERT INTO play_counts(day,action,who,hits) VALUES(?,?,?,1)
         ON CONFLICT(day,action,who) DO UPDATE SET hits=hits+1`,
      ).bind(dayOf(Date.now()), action, who).run(),
      shared && env.COUNTERS ? env.COUNTERS.record(shared) : true,
    ]);
    if (forwarded) return new Response(null, { status: 204 });
  } catch {
    // Never log a request or retry a possibly successful count.
  }
  return new Response(null, { status: 503 });
}

export async function countReport(db: D1Database, now: number): Promise<CountReport> {
  const rows = await db
    .prepare("SELECT day,action,who,hits FROM play_counts WHERE day>? ORDER BY day,action,who")
    .bind(dayOf(now - REPORT_DAYS * DAY))
    .all<DailyCount>();
  return { now, counts: rows.results };
}
