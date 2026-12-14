import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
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
      // Changing only the worker must still install into a fresh cache.
      const hash = createHash("sha256").update(renderServiceWorker({ version: "", precachePaths }));
      for (const relPath of includedFiles) {
        const content = await readFile(path.join(outDir, relPath));
        hash.update(relPath);
        hash.update("\0");
        hash.update(content);
        hash.update("\0");
      }

      const version = hash.digest("hex").slice(0, 12);
      const swSource = renderServiceWorker({ version, precachePaths });

      await writeFile(path.join(outDir, "sw.js"), swSource, "utf8");
    },
  };
}

export default defineConfig({
  plugins: [hafenkronePwaPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      output: {
        // Cache the score, geometry and WebGL modules separately from game updates.
        manualChunks(id) {
          if (id.includes("/src/audio/")) return "coastal-audio";
          if (id.includes("/render/art/") || id.endsWith("/loaders/OBJLoader.js")) return "harbor";
          if (/\/src\/render\/three(Industries|IndustryGeo|Discoveries)\.ts$/.test(id)) return "civic-models";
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
