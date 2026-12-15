/// <reference types="vite/client" />

const CHECK_INTERVAL = 15 * 60_000;

interface UpdateHooks {
  atMenu(): boolean;
  save(): boolean;
  available(): void;
  busy(updating: boolean): void;
}

export interface RegisterServiceWorkerOptions {
  isProd?: boolean;
  baseUrl?: string;
  game?: UpdateHooks;
}

// A waiting worker can see all windows, including ones controlled by the
// previous release. Never leave the menu locked if a worker goes away.
function ask(worker: ServiceWorker, type: string): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      port1.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 5000);
    port1.onmessage = (event) => finish(event.data === true);
    try {
      worker.postMessage({ type }, [port2]);
    } catch {
      finish(false);
    }
  });
}

/** Register after admission. The returned function also runs on return to the title. */
export function registerServiceWorker(options: RegisterServiceWorkerOptions = {}): () => void {
  if (!(options.isProd ?? import.meta.env.PROD) || typeof window === "undefined" ||
      typeof navigator === "undefined" || !navigator.serviceWorker) return () => {};

  const { game } = options;
  const workers = navigator.serviceWorker;
  const online = () => !document.hidden && navigator.onLine !== false;
  const scope = new URL(options.baseUrl ?? import.meta.env.BASE_URL, window.location.href);
  let registration: ServiceWorkerRegistration | undefined;
  let checking = false;
  let lastCheck = 0;
  let announced: ServiceWorker | undefined;
  let preparing = false;
  let activating: ServiceWorker | undefined;
  let timeout: ReturnType<typeof setTimeout>;

  const unlock = () => {
    clearTimeout(timeout);
    activating = undefined;
    game?.busy(false);
  };
  workers.addEventListener("controllerchange", () => {
    // First install also claims its page. Only reload for our own handoff.
    if (!activating || workers.controller !== activating) return;
    clearTimeout(timeout);
    activating = undefined;
    location.reload();
  });

  async function apply() {
    const worker = registration?.waiting;
    if (!worker || !game || !workers.controller || preparing || activating || !online()) return;
    if (worker !== announced) {
      announced = worker;
      game.available();
    }
    if (!game.atMenu()) return;
    preparing = true;
    try {
      // Check for other windows before writing a potentially stale local save.
      if (!(await ask(worker, "hk:alone")) || worker !== registration?.waiting ||
          !online() || !game.atMenu() || !game.save()) return;
      activating = worker;
      game.busy(true);
      timeout = setTimeout(unlock, 8000);
      if (!(await ask(worker, "hk:activate")) && activating === worker) unlock();
    } finally {
      preparing = false;
    }
  }

  function watchInstall() {
    const installing = registration?.installing;
    installing?.addEventListener("statechange", () => {
      if (installing.state === "installed") void apply();
    });
    void apply();
  }

  async function check(force = false) {
    if (checking || activating || !online()) return;
    void apply();
    if (!force && registration && Date.now() - lastCheck < CHECK_INTERVAL) return;
    checking = true;
    try {
      if (!registration) {
        registration = await workers.register(new URL("sw.js", scope).href, {
          scope: scope.href, updateViaCache: "none",
        });
        registration.addEventListener("updatefound", watchInstall);
        watchInstall();
      }
      if (registration.active && !registration.installing) await registration.update();
      lastCheck = Date.now();
    } catch {
      // Offline launches and transient failures keep the current release.
    } finally {
      checking = false;
    }
  }

  window.addEventListener("online", () => void check(true));
  document.addEventListener("visibilitychange", () => void check(true));
  window.addEventListener("pageshow", (event) => { if (event.persisted) void check(true); });
  window.addEventListener("focus", () => void apply());
  // Retry a deferred activation after another window closes, even on a tablet
  // which never emits focus. Only a due check contacts the server.
  window.setInterval(() => void check(), 60_000);
  void check();
  return () => void apply();
}
