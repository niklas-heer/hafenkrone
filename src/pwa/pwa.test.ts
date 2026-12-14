import { afterEach, describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "./register.ts";
import {
  CACHE_PREFIX,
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

describe("PWA precache filtering and Service Worker behavior", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("includes game shell, assets, and WebP sprites while excluding sourcemaps and sw.js", () => {
    expect(shouldPrecacheAsset("index.html")).toBe(true);
    expect(shouldPrecacheAsset("manifest.webmanifest")).toBe(true);
    expect(shouldPrecacheAsset("icon.svg")).toBe(true);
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
      "icon.svg",
    ]);

    expect(normalized).toEqual([
      "./",
      "./assets/index-abc.js",
      "./icon.svg",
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
        "./icon.svg",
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

  it("registers service worker only in production builds", () => {
    const registerMock = vi.fn(async () => ({ update: vi.fn(async () => {}) }));
    const originalWindow = globalThis.window;
    const originalNavigator = globalThis.navigator;
    const originalDocument = globalThis.document;

    try {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: {
          location: { href: "https://hafenkrone.example/" },
          addEventListener: vi.fn(),
        },
      });
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: {
          onLine: true,
          serviceWorker: { register: registerMock },
        },
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: {
          readyState: "complete",
          visibilityState: "visible",
          addEventListener: vi.fn(),
        },
      });

      registerServiceWorker({ isProd: false });
      expect(registerMock).not.toHaveBeenCalled();

      registerServiceWorker({ isProd: true, baseUrl: "/" });
      expect(registerMock).toHaveBeenCalledWith("https://hafenkrone.example/sw.js", {
        scope: "https://hafenkrone.example/",
        updateViaCache: "none",
      });
    } finally {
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
