import { gameOrigin, siteEvents, type SiteEvent } from "../src/site-events.ts";

export interface CounterBindings {
  APP_ORIGIN: string;
  COUNTERS?: { record(action: SiteEvent): Promise<boolean> };
  EVENT_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export async function recordEvent(request: Request, env: CounterBindings): Promise<Response> {
  const url = new URL(request.url);
  const action = siteEvents.find((name) => url.pathname === "/_events/" + name);
  if (!action || url.search || url.origin !== gameOrigin || env.APP_ORIGIN !== gameOrigin)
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
    if (!env.EVENT_LIMIT || !env.COUNTERS) return new Response(null, { status: 503 });
    if (!(await env.EVENT_LIMIT.limit({ key: action })).success) return new Response(null, { status: 429 });
    if (await env.COUNTERS.record(action)) return new Response(null, { status: 204 });
  } catch {
    // Never log a request or retry a possibly successful count.
  }
  return new Response(null, { status: 503 });
}
