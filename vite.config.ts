import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import { ENTRANCE } from "./src/i18n/entrance.ts";
import { launchImages } from "./src/pwa/ipad.ts";
import {
  normalizePrecachePaths,
  renderServiceWorker,
  shouldPrecacheAsset,
} from "./src/pwa/swTemplate.ts";

async function collectRelativeFiles(rootDir: string, currentDir = rootDir): Promise<string[]> {
  const entries = await readdir(currentDir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectRelativeFiles(rootDir, fullPath)));
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join("/");
      files.push(rel);
    }
  }

  return files;
}

function hafenkronePwaPlugin(): Plugin {
  let outDir = "";

  return {
    name: "hafenkrone-pwa-sw",
    apply: "build",
    configResolved(config: ResolvedConfig) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      if (!outDir) return;

      const allFiles = await collectRelativeFiles(outDir);
      const includedFiles = allFiles.filter(shouldPrecacheAsset).sort((a, b) => a.localeCompare(b));

      const precachePaths = normalizePrecachePaths(includedFiles);
      const contentHashes: Record<string, string> = {};
      for (const relPath of includedFiles) {
        const [precachePath] = normalizePrecachePaths([relPath]);
        const content = await readFile(path.join(outDir, relPath));
        contentHashes[precachePath] = createHash("sha256").update(content).digest("hex");
      }

      // Covers every path, every file's content and the worker code itself, so changing
      // only the worker still installs into a fresh cache.
      const version = createHash("sha256")
        .update(renderServiceWorker({ version: "", precachePaths, contentHashes }))
        .digest("hex")
        .slice(0, 12);
      const swSource = renderServiceWorker({ version, precachePaths, contentHashes });

      await writeFile(path.join(outDir, "sw.js"), swSource, "utf8");
    },
  };
}

export default defineConfig({
  plugins: [
    {
      name: "hafenkrone-launch",
      transformIndexHtml(html) {
        return {
          html: html.replace("{{launchTitle}}", ENTRANCE.game).replace("{{launchStatus}}", ENTRANCE.loading),
          tags: launchImages.map(({ href, media }) => ({
            tag: "link",
            injectTo: "head" as const,
            attrs: { rel: "apple-touch-startup-image", href, media },
          })),
        };
      },
    },
    hafenkronePwaPlugin(),
  ],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) => chunk.facadeModuleId?.endsWith("/src/main.ts")
          ? "play/main-[hash].js" : "assets/[name]-[hash].js",
        // Cache the score, geometry and WebGL modules separately from game updates.
        manualChunks(id) {
          if (id.endsWith("/src/i18n/releases.ts")) return "release-notes";
          if (id.includes("/src/audio/")) return "coastal-audio";
          if (id.includes("/render/art/") || id.endsWith("/loaders/OBJLoader.js")) return "harbor";
          if (/\/src\/render\/three(Industries|IndustryGeo|Discoveries)\.ts$/.test(id)) return "civic-models";
          if (id.includes("/src/engine/")) return "simulation";
          // Terrain and models share the batcher and texture library. Keep those
          // below both chunks to avoid a cycle when one of the two changes.
          if (/\/src\/render\/(instanceUpdates|three(Batch|Textures|LimbPool))\.ts$/.test(id)) return "render-base";
          if (/\/src\/render\/three(Terrain|Woodland|Bay|Seasons|Daylight|Waves)/.test(id)) return "landscape";
          if (id.includes("/src/render/three")) return "island";
          if (id.endsWith("/three/build/three.core.js")) return "three-core";
          if (id.endsWith("/three/build/three.module.js")) return "three-webgl";
        },
      },
    },
  },
  test: {
    environment: "node",
    // CPU-heavy terrain, geometry, audio and route tests share the machine with the build.
    minWorkers: 1,
    maxWorkers: 4,
    // The full multi-island playthroughs can take over 5 s during a concurrent build.
    testTimeout: 20_000,
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
  },
});
