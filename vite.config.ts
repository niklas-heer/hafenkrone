import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defaultClientConditions, defineConfig, type Plugin, type ResolvedConfig } from "vite";
import { languageCodes, pagePath } from "./src/i18n/locale.ts";
import { launchImages } from "./src/pwa/ipad.ts";
import { fillPage, translatePage } from "./src/pwa/page.ts";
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
      name: "island-reference",
      apply: "serve",
      config(_, { mode }) {
        if (mode === "lab" || mode === "test") {
          return { resolve: { conditions: ["island-reference", ...defaultClientConditions] } };
        }
      },
    },
    {
      name: "island-runtime-boundary",
      apply: "build",
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue;
          for (const id of Object.keys(chunk.modules)) {
            if (id.includes("/node_modules/three/") || id.endsWith("/render/reference.ts")) {
              this.error(`Development renderer in ${chunk.fileName}: ${id}`);
            }
          }
        }
      },
    },
    {
      name: "hafenkrone-launch",
      transformIndexHtml(html) {
        return {
          html: fillPage(html),
          tags: launchImages.map(({ href, media }) => ({
            tag: "link",
            injectTo: "head" as const,
            attrs: { rel: "apple-touch-startup-image", href, media },
          })),
        };
      },
      // Give every other language its own address with readable text and link previews.
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          const page = bundle["index.html"];
          if (page?.type !== "asset") return this.error("Missing index.html");
          for (const code of languageCodes) {
            if (code === "de") continue;
            this.emitFile({
              type: "asset",
              fileName: pagePath(code).slice(1) + "index.html",
              source: translatePage(String(page.source), code),
            });
          }
        },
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
        // Cache the score, geometry and scene modules separately from game updates.
        manualChunks(id) {
          // Separate language data from the runtime and keep the pre-login
          // vocabulary independent of the much larger game catalogues.
          const pack = id.match(/\/src\/i18n\/([^/]+)\/([^/]+)\.ts$/);
          if (pack && !["language", "entrance", "recording"].includes(pack[2]!)) return "messages-" + pack[1];
          if (id.includes("/src/audio/")) return "coastal-audio";
          if (id.includes("/render/art/") || id.endsWith("/src/render/threeHarbor.ts")) return "harbor";
          if (/\/src\/render\/three(Industries|IndustryGeo|Discoveries)\.ts$/.test(id)) return "civic-models";
          if (id.includes("/src/simulation/generated/")) return "simulation-wasm";
          if (id.includes("/src/engine/")) return "simulation";
          // Terrain and models share the batcher and texture library. Keep those
          // below both chunks to avoid a cycle when one of the two changes.
          if (/\/src\/render\/(instanceUpdates|three(Batch|Textures|LimbPool))\.ts$/.test(id)) return "render-base";
          if (/\/src\/render\/three(Terrain|Woodland|CanopyWind|Ocean|Bay|Seasons|Daylight|Waves)/.test(id)) return "landscape";
          if (id.includes("/src/render/native/")) return "scene";
          if (id.includes("/src/render/three")) return "island";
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
