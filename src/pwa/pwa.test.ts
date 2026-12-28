import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "./register.ts";
import {
  CACHE_PREFIX,
  PRECACHE_CONCURRENCY,
  normalizePrecachePaths,
  renderServiceWorker,
  shouldPrecacheAsset,
} from "./swTemplate.ts";

class FakeCache {
  public entries = new Map<string, Response>();

  async put(request: RequestInfo | URL, response: Response): Promise<void> {
    const key = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
    this.entries.set(key, response);
  }

  async match(request: RequestInfo | URL): Promise<Response | undefined> {
    const key = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
    const hit = this.entries.get(key);
    return hit ? hit.clone() : undefined;
  }
}

class FakeCacheStorage {
  public stores = new Map<string, FakeCache>();

  async open(name: string): Promise<FakeCache> {
    let cache = this.stores.get(name);
    if (!cache) {
      cache = new FakeCache();
      this.stores.set(name, cache);
    }
    return cache;
  }

  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }

  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }
}

interface SwHarness {
  listeners: Map<string, Array<(event: unknown) => void>>;
  caches: FakeCacheStorage;
  claimMock: ReturnType<typeof vi.fn>;
  skipWaitingMock: ReturnType<typeof vi.fn>;
  fetchMock: ReturnType<typeof vi.fn>;
  dispatchLifecycle: (type: "install" | "activate") => Promise<void>;
  dispatchFetch: (request: {
    url: string;
    method?: string;
    mode?: string;
    cache?: string;
  }) => { responded: boolean; responsePromise: Promise<Response> | null };
}

function createSwHarness(
  swCode: string,
  options: {
    scope?: string;
    swUrl?: string;
    caches?: FakeCacheStorage;
    fetchImpl?: (input: RequestInfo | URL) => Promise<Response>;
  } = {},
): SwHarness {
  const scope = options.scope ?? "https://hafenkrone.example/";
  const swUrl = options.swUrl ?? `${scope}sw.js`;
  const caches = options.caches ?? new FakeCacheStorage();
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  const claimMock = vi.fn(async () => {});
  const skipWaitingMock = vi.fn(async () => {});
  const fetchMock = vi.fn(
    options.fetchImpl ??
      (async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        return new Response(`body:${url}`, { status: 200 });
      }),
  );

  const selfObj = {
    location: new URL(swUrl),
    registration: { scope },
    clients: { claim: claimMock },
    skipWaiting: skipWaitingMock,
    addEventListener(type: string, cb: (event: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    },
  };

  const factory = new Function("self", "caches", "fetch", "Request", "Response", "URL", swCode);
  factory(selfObj, caches, fetchMock, Request, Response, URL);

  return {
    listeners,
    caches,
    claimMock,
    skipWaitingMock,
    fetchMock,
    async dispatchLifecycle(type) {
      const promises: Array<Promise<unknown>> = [];
      for (const cb of listeners.get(type) ?? []) {
        cb({
          waitUntil(p: Promise<unknown>) {
            promises.push(p);
          },
        });
      }
      await Promise.all(promises);
    },
    dispatchFetch(req) {
      let responded = false;
      let responsePromise: Promise<Response> | null = null;
      const requestObj = {
        url: req.url,
        method: req.method ?? "GET",
        mode: req.mode ?? "cors",
        cache: req.cache ?? "default",
      };
      for (const cb of listeners.get("fetch") ?? []) {
        cb({
          request: requestObj,
          respondWith(p: Promise<Response>) {
            responded = true;
            responsePromise = p;
          },
        });
      }
      return { responded, responsePromise };
    },
  };
}

const ORIGIN = "https://hafenkrone.example/";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

/** A worker for one release whose network serves exactly `files` (precache path -> body). */
function release(version: string, files: Record<string, string>, caches: FakeCacheStorage) {
  return createSwHarness(
    renderServiceWorker({
      version,
      precachePaths: Object.keys(files),
      contentHashes: Object.fromEntries(Object.entries(files).map(([path, body]) => [path, sha256(body)])),
    }),
    {
      caches,
      fetchImpl: async (input) => {
        const body = files["./" + urlOf(input).slice(ORIGIN.length)];
        return body === undefined ? new Response("", { status: 404 }) : new Response(body);
      },
    },
  );
}

const fetched = (sw: SwHarness) =>
  sw.fetchMock.mock.calls.map(([input]) => "./" + urlOf(input as RequestInfo).slice(ORIGIN.length)).sort();

async function cachedBodies(caches: FakeCacheStorage, version: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [url, response] of caches.stores.get(CACHE_PREFIX + version)!.entries)
    out["./" + url.slice(ORIGIN.length)] = await response.clone().text();
  return out;
}

describe("PWA precache filtering and Service Worker behavior", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("includes game shell, assets, and WebP sprites while excluding sourcemaps and sw.js", () => {
    expect(shouldPrecacheAsset("index.html")).toBe(true);
    expect(shouldPrecacheAsset("manifest.webmanifest")).toBe(true);
    expect(shouldPrecacheAsset("launch/lighthouse-192.png")).toBe(true);
    expect(shouldPrecacheAsset("launch/harbor.webp")).toBe(true);
    expect(shouldPrecacheAsset("launch/harbor-tall.webp")).toBe(true);
    expect(shouldPrecacheAsset("launch/ipad/1640x2360.jpg")).toBe(false);
    for (const online of ["share/de.jpg", "en/index.html", "robots.txt", "sitemap.xml"])
      expect(shouldPrecacheAsset(online)).toBe(false);
    expect(shouldPrecacheAsset("index.html")).toBe(true);
    expect(shouldPrecacheAsset("assets/index-abc123.js")).toBe(true);
    expect(shouldPrecacheAsset("assets/index-abc123.css")).toBe(true);
    expect(shouldPrecacheAsset("sprites/kontor.webp")).toBe(true);

    expect(shouldPrecacheAsset("assets/index-abc123.js.map")).toBe(false);
    expect(shouldPrecacheAsset("sw.js")).toBe(false);
    expect(shouldPrecacheAsset(".DS_Store")).toBe(false);
    expect(shouldPrecacheAsset(".well-known/security.txt")).toBe(false);
    expect(shouldPrecacheAsset("_headers")).toBe(false);

    const normalized = normalizePrecachePaths([
      "sprites/kontor.webp",
      "assets/index-abc.js",
      "assets/index-abc.js.map",
      "index.html",
      "sw.js",
      "launch/lighthouse-192.png",
    ]);

    expect(normalized).toEqual([
      "./",
      "./assets/index-abc.js",
      "./launch/lighthouse-192.png",
      "./sprites/kontor.webp",
    ]);
  });

  it("precaches all build assets offline, restricts to own scope/assets, and never caches maps", async () => {
    const swCode = renderServiceWorker({
      version: "v1build",
      precachePaths: [
        "./",
        "./assets/index-aaa.js",
        "./assets/index-aaa.css",
        "./launch/lighthouse-192.png",
        "./manifest.webmanifest",
        "./sprites/kontor.webp",
      ],
    });

    const harness = createSwHarness(swCode, {
      scope: "https://hafenkrone.example/game/",
      swUrl: "https://hafenkrone.example/game/sw.js",
    });

    await harness.dispatchLifecycle("install");
    expect(harness.skipWaitingMock).not.toHaveBeenCalled();

    const cache = harness.caches.stores.get(`${CACHE_PREFIX}v1build`);
    expect(cache).toBeDefined();
    expect(cache!.entries.has("https://hafenkrone.example/game/")).toBe(true);
    expect(cache!.entries.has("https://hafenkrone.example/game/sprites/kontor.webp")).toBe(true);

    // Go offline: network throws
    harness.fetchMock.mockRejectedValue(new Error("offline"));

    // Navigation to root, index.html, and query URL all serve cached shell
    for (const navUrl of [
      "https://hafenkrone.example/game/",
      "https://hafenkrone.example/game/index.html",
      "https://hafenkrone.example/game/?seed=42",
    ]) {
      const nav = harness.dispatchFetch({ url: navUrl, mode: "navigate" });
      expect(nav.responded).toBe(true);
      const res = await nav.responsePromise!;
      expect(await res.text()).toBe("body:https://hafenkrone.example/game/");
    }

    // Cached WebP sprite is served offline
    const sprite = harness.dispatchFetch({
      url: "https://hafenkrone.example/game/sprites/kontor.webp",
    });
    expect(sprite.responded).toBe(true);
    expect(await (await sprite.responsePromise!).text()).toBe(
      "body:https://hafenkrone.example/game/sprites/kontor.webp",
    );

    // Sourcemap is NOT intercepted
    expect(
      harness.dispatchFetch({ url: "https://hafenkrone.example/game/assets/index-aaa.js.map" })
        .responded,
    ).toBe(false);

    // sw.js itself is NOT intercepted
    expect(
      harness.dispatchFetch({ url: "https://hafenkrone.example/game/sw.js" }).responded,
    ).toBe(false);

    // Cross-origin request is NOT intercepted
    expect(
      harness.dispatchFetch({ url: "https://other.example/game/sprites/kontor.webp" }).responded,
    ).toBe(false);

    // Out-of-scope same-origin request is NOT intercepted
    expect(
      harness.dispatchFetch({ url: "https://hafenkrone.example/other/index.html", mode: "navigate" })
        .responded,
    ).toBe(false);

    // POST request is NOT intercepted
    expect(
      harness.dispatchFetch({ url: "https://hafenkrone.example/game/", method: "POST" }).responded,
    ).toBe(false);
  });

  it("upgrades gracefully without deleting unrelated caches or mixing build snapshots", async () => {
    const sharedCaches = new FakeCacheStorage();
    const unrelated = await sharedCaches.open("unrelated-app-cache-v9");
    await unrelated.put("https://hafenkrone.example/keep", new Response("keep-me"));

    const swV1 = createSwHarness(
      renderServiceWorker({
        version: "aaaa1111",
        precachePaths: ["./", "./assets/index-v1.js"],
      }),
      {
        caches: sharedCaches,
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          return new Response(`v1:${url}`, { status: 200 });
        },
      },
    );
    await swV1.dispatchLifecycle("install");
    await swV1.dispatchLifecycle("activate");

    // V2 installs while V1 is still active: must not touch V1 cache or call skipWaiting
    const swV2 = createSwHarness(
      renderServiceWorker({
        version: "bbbb2222",
        precachePaths: ["./", "./assets/index-v2.js"],
      }),
      {
        caches: sharedCaches,
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          return new Response(`v2:${url}`, { status: 200 });
        },
      },
    );
    await swV2.dispatchLifecycle("install");
    expect(swV2.skipWaitingMock).not.toHaveBeenCalled();

    // Both version caches coexist cleanly while V1 still controls open tabs
    expect(sharedCaches.stores.has(`${CACHE_PREFIX}aaaa1111`)).toBe(true);
    expect(sharedCaches.stores.has(`${CACHE_PREFIX}bbbb2222`)).toBe(true);
    const v1Shell = await swV1.dispatchFetch({
      url: "https://hafenkrone.example/",
      mode: "navigate",
    }).responsePromise!;
    expect(await v1Shell.text()).toBe("v1:https://hafenkrone.example/");

    // Once V2 activates after old clients close, V1 cache is removed, V2 and unrelated caches remain
    await swV2.dispatchLifecycle("activate");
    expect(sharedCaches.stores.has(`${CACHE_PREFIX}aaaa1111`)).toBe(false);
    expect(sharedCaches.stores.has(`${CACHE_PREFIX}bbbb2222`)).toBe(true);
    expect(sharedCaches.stores.has("unrelated-app-cache-v9")).toBe(true);
    expect(swV2.claimMock).toHaveBeenCalledTimes(1);

    const v2Shell = await swV2.dispatchFetch({
      url: "https://hafenkrone.example/",
      mode: "navigate",
    }).responsePromise!;
    expect(await v2Shell.text()).toBe("v2:https://hafenkrone.example/");
  });

  it("upgrades an old install to the closed entrance and caches the game after admission", async () => {
    const path = "./play/main-abc.js";
    const url = "https://hafenkrone.example/play/main-abc.js";
    const sw = createSwHarness(renderServiceWorker({version:"locked",precachePaths:[path]}), {
      fetchImpl: async () => new Response("blocked", {status:403,headers:{"X-Hafenkrone-Access":"required"}}),
    });
    await sw.dispatchLifecycle("install");
    expect(sw.caches.stores.get(CACHE_PREFIX+"locked")!.entries.size).toBe(0);
    sw.fetchMock.mockResolvedValue(new Response("game", {headers:{"Content-Type":"text/javascript"}}));
    expect(await (await sw.dispatchFetch({url}).responsePromise!).text()).toBe("game");
    sw.fetchMock.mockRejectedValue(new Error("offline"));
    expect(await (await sw.dispatchFetch({url}).responsePromise!).text()).toBe("game");
  });

  it("rejects HTML served in place of a missing asset", async () => {
    const sw = createSwHarness(renderServiceWorker({version:"wrong",precachePaths:["./assets/game.js"]}), {
      fetchImpl: async () => new Response("<html>", {headers:{"Content-Type":"text/html; charset=utf-8"}})
    });
    await expect(sw.dispatchLifecycle("install")).rejects.toThrow(/Missing offline asset/);
  });

  it("cleans up partial cache if precache fails during install", async () => {
    const sharedCaches = new FakeCacheStorage();
    const sw = createSwHarness(
      renderServiceWorker({
        version: "broken01",
        precachePaths: ["./", "./sprites/missing.webp"],
      }),
      {
        caches: sharedCaches,
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          if (url.includes("missing.webp")) {
            return new Response("Not Found", { status: 404 });
          }
          return new Response("ok", { status: 200 });
        },
      },
    );

    await expect(sw.dispatchLifecycle("install")).rejects.toThrow(/Precache fetch failed/);
    expect(sharedCaches.stores.has(`${CACHE_PREFIX}broken01`)).toBe(false);
  });

  it("bounds install concurrency while still precaching every file", async () => {
    const paths = ["./", ...Array.from({ length: 30 }, (_, i) => `./sprites/s${i}.webp`)];
    let active = 0;
    let peak = 0;
    const sw = createSwHarness(renderServiceWorker({ version: "many", precachePaths: paths }), {
      fetchImpl: async () => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active--;
        return new Response("ok");
      },
    });
    await sw.dispatchLifecycle("install");
    expect(peak).toBe(PRECACHE_CONCURRENCY);
    expect(sw.caches.stores.get(`${CACHE_PREFIX}many`)!.entries.size).toBe(paths.length);
  });

  it("stops queued downloads after a failure and settles before cleaning up", async () => {
    const paths = Array.from({ length: 30 }, (_, i) => `./sprites/s${i}.webp`);
    const sw = createSwHarness(renderServiceWorker({ version: "halt", precachePaths: paths }), {
      fetchImpl: async (input) => {
        if (urlOf(input).endsWith("/s0.webp")) return new Response("", { status: 500 });
        await new Promise((resolve) => setTimeout(resolve, 5));
        return new Response("ok");
      },
    });
    await expect(sw.dispatchLifecycle("install")).rejects.toThrow(/Precache fetch failed/);
    expect(sw.fetchMock.mock.calls.length).toBe(PRECACHE_CONCURRENCY);
    expect(sw.caches.stores.size).toBe(0);
  });

  it("reuses identical files on upgrade, refetches changed ones and the shell, and works offline", async () => {
    const caches = new FakeCacheStorage();
    const v1 = release(
      "one",
      { "./": "shell", "./voice/a.mp3": "same", "./sprites/b.webp": "old", "./gone.webp": "gone" },
      caches,
    );
    await v1.dispatchLifecycle("install");
    await v1.dispatchLifecycle("activate");

    const files = { "./": "shell", "./voice/a.mp3": "same", "./sprites/b.webp": "new", "./c.webp": "added" };
    const v2 = release("two", files, caches);
    await v2.dispatchLifecycle("install");
    // The shell always comes from the network: its cached headers carry the CSP.
    expect(fetched(v2)).toEqual(["./", "./c.webp", "./sprites/b.webp"]);
    expect((await cachedBodies(caches, "one"))["./sprites/b.webp"]).toBe("old");

    await v2.dispatchLifecycle("activate");
    expect([...caches.stores.keys()]).toEqual([`${CACHE_PREFIX}two`]);
    expect(await cachedBodies(caches, "two")).toEqual(files);

    v2.fetchMock.mockRejectedValue(new Error("offline"));
    const voice = v2.dispatchFetch({ url: `${ORIGIN}voice/a.mp3` });
    expect(await (await voice.responsePromise!).text()).toBe("same");
  });

  it("refetches cached files whose bytes do not match, and never reads unrelated caches", async () => {
    const caches = new FakeCacheStorage();
    await (await caches.open(`${CACHE_PREFIX}old`)).put(`${ORIGIN}a.webp`, new Response("<html>"));
    await (await caches.open("unrelated")).put(`${ORIGIN}a.webp`, new Response("good"));
    const sw = release("new", { "./a.webp": "good" }, caches);
    await sw.dispatchLifecycle("install");
    expect(fetched(sw)).toEqual(["./a.webp"]);
    expect(await cachedBodies(caches, "new")).toEqual({ "./a.webp": "good" });
  });

  it("keeps the active cache when reinstalling the same release fails after a rollback", async () => {
    const caches = new FakeCacheStorage();
    const files = { "./": "shell", "./a.webp": "a" };
    await release("same", files, caches).dispatchLifecycle("install");
    const again = release("same", files, caches);
    again.fetchMock.mockRejectedValue(new Error("offline"));
    await expect(again.dispatchLifecycle("install")).rejects.toThrow("offline");
    expect(await cachedBodies(caches, "same")).toEqual(files);
  });

  it("fails the install if another worker's activation removed its cache meanwhile", async () => {
    const caches = new FakeCacheStorage();
    const sw = createSwHarness(renderServiceWorker({ version: "late", precachePaths: ["./"] }), {
      caches,
      fetchImpl: async () => {
        await caches.delete(`${CACHE_PREFIX}late`);
        return new Response("ok");
      },
    });
    await expect(sw.dispatchLifecycle("install")).rejects.toThrow(/removed during install/);
  });

  it("never precaches, intercepts or stores API calls", async () => {
    expect(shouldPrecacheAsset("api/session")).toBe(false);
    expect(shouldPrecacheAsset("api/data.json")).toBe(false);
    const caches = new FakeCacheStorage();
    const sw = release("api", { "./": "shell" }, caches);
    await sw.dispatchLifecycle("install");
    for (const path of ["api", "api/session", "api/data.json", "api/voyage?x=1"])
      for (const mode of ["cors", "navigate"])
        expect(sw.dispatchFetch({ url: ORIGIN + path, mode }).responded).toBe(false);
    expect(sw.dispatchFetch({ url: `${ORIGIN}apiary`, mode: "navigate" }).responded).toBe(true);
    expect(await cachedBodies(caches, "api")).toEqual({ "./": "shell" });
  });

  it("registers only in production and checks on reconnect, foreground and during long sessions", async () => {
    vi.useFakeTimers();
    const update = vi.fn(async () => {});
    const registerMock = vi.fn(async () => ({ update, active: {}, addEventListener: vi.fn() }));
    const events = new EventTarget();
    const connection = { onLine: true, serviceWorker: { register: registerMock, addEventListener: vi.fn() } };
    const page = Object.assign(new EventTarget(), { hidden: false });
    const originalWindow = globalThis.window;
    const originalNavigator = globalThis.navigator;
    const originalDocument = globalThis.document;

    try {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: {
          location: { href: "https://hafenkrone.example/" },
          addEventListener: events.addEventListener.bind(events),
          setInterval,
        },
      });
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: connection,
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: page,
      });

      registerServiceWorker({ isProd: false });
      expect(registerMock).not.toHaveBeenCalled();

      registerServiceWorker({ isProd: true, baseUrl: "/" });
      expect(registerMock).toHaveBeenCalledWith("https://hafenkrone.example/sw.js", {
        scope: "https://hafenkrone.example/",
        updateViaCache: "none",
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(update).toHaveBeenCalledTimes(1);
      page.hidden = true;
      page.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(16 * 60_000);
      expect(update).toHaveBeenCalledTimes(1);
      page.hidden = false;
      page.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
      expect(update).toHaveBeenCalledTimes(2);
      connection.onLine = false;
      await vi.advanceTimersByTimeAsync(16 * 60_000);
      expect(update).toHaveBeenCalledTimes(2);
      connection.onLine = true;
      events.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
      expect(update).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(15 * 60_000);
      expect(update).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: originalNavigator,
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: originalDocument,
      });
    }
  });
});
