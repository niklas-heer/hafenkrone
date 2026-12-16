import { expect, it, vi } from "vitest";
import { gameOrigin, siteEvents } from "../src/site-events.ts";
import { recordEvent } from "./metrics.ts";

function bindings() {
  return {
    APP_ORIGIN: gameOrigin,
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

it("passes just the action name to the private binding", async () => {
  const env = bindings();
  for (const action of siteEvents) {
    const response = await recordEvent(request(action, { Cookie: "token=ignored", Referer: "https://example.org/" }), env);
    expect(response.status).toBe(204);
  }
  expect(env.EVENT_LIMIT.limit.mock.calls).toEqual(siteEvents.map(key => [{ key }]));
  expect(env.COUNTERS.record.mock.calls).toEqual(siteEvents.map(name => [name]));
});

it("rejects foreign origins, other routes, bodies and opt-outs before touching the binding", async () => {
  const env = bindings();
  for (const path of ["account", "view/", "view?id=1", "view/guest"])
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
  expect((await recordEvent(request("start"), { APP_ORIGIN: gameOrigin })).status).toBe(503);
  env.COUNTERS.record.mockRejectedValueOnce(Error("offline"));
  expect((await recordEvent(request("start"), env)).status).toBe(503);
  expect(env.COUNTERS.record).toHaveBeenCalledOnce();
});
