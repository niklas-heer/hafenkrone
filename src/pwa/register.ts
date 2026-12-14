/// <reference types="vite/client" />

const UPDATE_CHECK_MIN_INTERVAL_MS = 30 * 60 * 1000;

export interface RegisterServiceWorkerOptions {
  isProd?: boolean;
  baseUrl?: string;
}

/**
 * Registers the generated production Service Worker (`sw.js`) strictly within the
 * app's base scope. No-ops cleanly in dev, tests, or unsupported browsers.
 */
export function registerServiceWorker(options: RegisterServiceWorkerOptions = {}): void {
  const isProd = options.isProd ?? import.meta.env.PROD;
  if (!isProd) return;
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (!("serviceWorker" in navigator) || !navigator.serviceWorker) return;

  const baseUrl = options.baseUrl ?? import.meta.env.BASE_URL ?? "/";

  const register = (): void => {
    try {
      const scopeUrl = new URL(baseUrl, window.location.href);
      const swUrl = new URL("sw.js", scopeUrl);
      let lastUpdateCheck = Date.now();

      void navigator.serviceWorker
        .register(swUrl.href, {
          scope: scopeUrl.href,
          updateViaCache: "none",
        })
        .then((registration) => {
          if (typeof document === "undefined") return;
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState !== "visible") return;
            if (navigator.onLine === false) return;
            const now = Date.now();
            if (now - lastUpdateCheck < UPDATE_CHECK_MIN_INTERVAL_MS) return;
            lastUpdateCheck = now;
            void registration.update().catch(() => {
              // Ignore offline or transient update check errors
            });
          });
        })
        .catch(() => {
          // Never interrupt gameplay if SW registration is unavailable (e.g. HTTP LAN dev preview)
        });
    } catch {
      // Ignore invalid URL or restricted browser environments
    }
  };

  if (typeof document !== "undefined" && document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }
}

// Auto-register when loaded as a browser module in production builds only.
registerServiceWorker();
