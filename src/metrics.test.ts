import { afterEach, describe, expect, it, vi } from "vitest";
import { gameEvents, gameOrigin } from "./site-events.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function browser() {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("location", new URL(gameOrigin + "/?lang=de#invite=private"));
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", send);
  return send;
}

describe("daily website totals", () => {
  it("counts a visible load and each action once without any player data", async () => {
    const send = browser();
    const doc = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    vi.stubGlobal("document", doc);
    const { countVisiblePage, count } = await import("./metrics.ts");
    countVisiblePage();
    expect(send).not.toHaveBeenCalled();
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(send).toHaveBeenCalledOnce();
    for (const action of gameEvents) {
      await count(action, "guest");
      await count(action, "captain");
    }
    expect(send.mock.calls).toEqual(gameEvents.map(action => ["/_events/" + action + (action === "view" ? "" : "/guest"), {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "X-Site-Event": "1" }, redirect: "error", keepalive: true,
    }]));
  });

  it("skips previews, trials, automation, offline play and privacy signals", async () => {
    const send = browser();
    const { count } = await import("./metrics.ts");
    for (const url of ["https://hafenkrone-next.heer.family", "http://localhost:5173", gameOrigin + "/?spielprobe=town"]) {
      vi.stubGlobal("location", new URL(url));
      await count("build");
    }
    vi.stubGlobal("location", new URL(gameOrigin));
    for (const flags of [{ webdriver: true }, { onLine: false }, { globalPrivacyControl: true }, { doNotTrack: "1" }]) {
      vi.stubGlobal("navigator", { onLine: true, ...flags });
      await count("build");
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("never interrupts play or retries a failed POST", async () => {
    const send = browser();
    const { count } = await import("./metrics.ts");
    send.mockRejectedValueOnce(new TypeError("disconnected"));
    await count("start");
    await count("start");
    expect(send).toHaveBeenCalledOnce();
  });
});
