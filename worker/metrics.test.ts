import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import { expect, it, vi } from "vitest";
import { gameEvents, gameOrigin, siteEvents } from "../src/site-events.ts";
import { countReport, recordEvent } from "./metrics.ts";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0005_counts.sql", import.meta.url), "utf8"));
  const prepare = (sql: string) => ({
    bind: (...values: never[]) => ({
      run: async () => db.prepare(sql).run(...values),
      all: async () => ({ results: db.prepare(sql).all(...values).map((row) => ({ ...row })) }),
    }),
  });
  return { prepare } as unknown as D1Database;
}

function bindings() {
  return {
    APP_ORIGIN: gameOrigin,
    DB: database(),
    COUNTERS: { record: vi.fn().mockResolvedValue(true) },
    EVENT_LIMIT: { limit: vi.fn().mockResolvedValue({ success: true }) },
  };
}
function request(path: string, extra: Record<string, string> = {}, body?: string, origin = gameOrigin) {
  return new Request(origin + "/_events/" + path, {
    method: "POST",
    headers: { Origin: gameOrigin, "Sec-Fetch-Site": "same-origin", "X-Site-Event": "1", ...extra },
    body,
  });
}

it("counts every action and passes just the five site names to the private binding", async () => {
  const env = bindings();
  for (const action of gameEvents) {
    const response = await recordEvent(request(action, { Cookie: "token=ignored", Referer: "https://example.org/" }), env);
    expect(response.status).toBe(204);
  }
  expect(env.EVENT_LIMIT.limit.mock.calls).toEqual(gameEvents.map(key => [{ key }]));
  expect(env.COUNTERS.record.mock.calls).toEqual(siteEvents.map(name => [name]));
  const { counts } = await countReport(env.DB, Date.now());
  expect(counts.map((c) => c.action).sort()).toEqual([...gameEvents].sort());
  // Installed versions before 1.4 name no audience.
  expect(new Set(counts.map((c) => c.who + c.hits))).toEqual(new Set(["unknown1"]));
});

it("adds up guests, captains and the owner separately and reports 90 days", async () => {
  const env = bindings();
  for (const path of ["start/guest", "start/guest", "start/captain", "start/owner", "start"])
    expect((await recordEvent(request(path), env)).status).toBe(204);
  const day = new Date().toISOString().slice(0, 10);
  expect((await countReport(env.DB, Date.now())).counts).toEqual([
    { day, action: "start", who: "captain", hits: 1 },
    { day, action: "start", who: "guest", hits: 2 },
    { day, action: "start", who: "owner", hits: 1 },
    { day, action: "start", who: "unknown", hits: 1 },
  ]);
  expect((await countReport(env.DB, Date.now() + 89 * 86_400_000)).counts).toHaveLength(4);
  expect((await countReport(env.DB, Date.now() + 91 * 86_400_000)).counts).toEqual([]);
  expect(env.COUNTERS.record).toHaveBeenCalledTimes(5);
});

it("rejects foreign origins, other routes, bodies and opt-outs before touching the binding", async () => {
  const env = bindings();
  for (const path of ["account", "view/", "view?id=1", "view/unknown", "view/Klara", "view/guest/1", "minutes7/guest"])
    expect((await recordEvent(request(path), env)).status).toBe(404);
  expect((await recordEvent(new Request(gameOrigin + "/_events/start"), env)).status).toBe(405);
  const preview = "https://hafenkrone-next.heer.family";
  expect((await recordEvent(request("view", {}, undefined, preview), env)).status).toBe(404);
  expect((await recordEvent(request("view"), { ...env, APP_ORIGIN: preview })).status).toBe(404);
  for (const req of [
    request("build", { Origin: preview }), request("guide", { "X-Site-Event": "" }),
    request("resume", { "Sec-Fetch-Site": "cross-site" }), request("view", { DNT: "1" }),
    request("view", { "Sec-GPC": "1" }), request("view", { "User-Agent": "HeadlessChrome" }),
    request("build", {}, "private"), request("build", { "Content-Length": "0" }, "private"),
  ]) expect((await recordEvent(req, env)).status).toBe(204);
  expect(env.EVENT_LIMIT.limit).not.toHaveBeenCalled();
  expect(env.COUNTERS.record).not.toHaveBeenCalled();
});

it("limits writes by action and handles unavailable bindings", async () => {
  const env = bindings();
  env.EVENT_LIMIT.limit.mockResolvedValueOnce({ success: false });
  expect((await recordEvent(request("start"), env)).status).toBe(429);
  expect(env.COUNTERS.record).not.toHaveBeenCalled();
  expect((await recordEvent(request("start"), { APP_ORIGIN: gameOrigin, DB: env.DB })).status).toBe(503);
  env.COUNTERS.record.mockRejectedValueOnce(Error("offline"));
  expect((await recordEvent(request("start/guest"), env)).status).toBe(503);
  // The game keeps its own count when the website totals are away.
  expect((await countReport(env.DB, Date.now())).counts).toMatchObject([{ who: "guest", hits: 1 }]);
  expect(env.COUNTERS.record).toHaveBeenCalledOnce();
});
