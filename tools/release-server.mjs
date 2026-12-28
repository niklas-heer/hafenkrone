// Serve dist/ like the static host, and switch between releases while a browser stays open.
import { preview } from "vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const access = () => ({ allowed: true, closed: false, guest: false, account: false, until: Date.now() + 86400000 });

/**
 * `release("previous-")` serves the build in `previous`, or this build under another cache name.
 * `release("")` serves this build.
 */
export async function serveReleases(previous) {
  const sw = readFileSync("dist/sw.js", "utf8");
  // Match the static host for both the page and the planner worker.
  const csp = readFileSync("dist/_headers", "utf8").match(/Content-Security-Policy: (.+)/)[1];
  let prefix = "", prior;
  if (previous) {
    const outDir = resolve(previous);
    assert.notEqual(readFileSync(resolve(outDir, "sw.js"), "utf8"), sw, "Use a different release for --previous");
    // Serve both builds at one browser origin, through the same access
    // stub. The old worker must see the real new files on reconnect.
    prior = await preview({
      configFile: false, build: { outDir }, preview: { host: "127.0.0.1", port: 0, open: false },
    });
  }
  const server = await preview({
    preview: { host: "127.0.0.1", port: 0, open: false },
    plugins: [
      {
        name: "simulate-previous-release",
        configurePreviewServer(s) {
          s.middlewares.use((req, res, next) => {
            res.setHeader("Content-Security-Policy", csp);
            // Vite preview has no Worker or D1. Exercise an open first visit.
            const reply = req.url === "/api/access" ? access() : req.url === "/api/session" ? { user: null } : null;
            if (reply) {
              res.setHeader("Content-Type", "application/json");
              res.setHeader("Cache-Control", "no-store");
              return res.end(JSON.stringify(reply));
            }
            if (prior && prefix === "previous-") return prior.middlewares(req, res);
            if (req.url !== "/sw.js" || !prefix) return next();
            res.setHeader("Content-Type", "text/javascript");
            res.end(sw.replace(
              'const CACHE_NAME = "hafenkrone-precache-',
              'const CACHE_NAME = "hafenkrone-precache-' + prefix,
            ));
          });
        },
      },
    ],
  });
  return {
    url: server.resolvedUrls.local[0],
    release(next) { prefix = next; },
    async close() {
      await server.close();
      await prior?.close();
    },
  };
}
