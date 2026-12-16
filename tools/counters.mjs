import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Keep the receiver's name private. The preview and local Workers use the
// original configuration and never get access to this service.
export function productionConfig(service) {
  if (!service || !/^[a-z0-9-]+$/.test(service) || service === "off")
    throw Error("Set COUNTER_SERVICE to the private counter Worker name.");
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  delete config.env;
  config.$schema = "../" + config.$schema;
  config.main = "../" + config.main;
  config.assets.directory = "../" + config.assets.directory;
  config.build.watch_dir = config.build.watch_dir.map((dir) => "../" + dir);
  config.assets.run_worker_first.push("/_events/*");
  config.ratelimits = [{ name: "EVENT_LIMIT", namespace_id: "16122061", simple: { limit: 120, period: 60 } }];
  config.services = [{ binding: "COUNTERS", service, entrypoint: "HafenkroneMetrics" }];
  return config;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const config = productionConfig(process.env.COUNTER_SERVICE);
  mkdirSync(".cloudflare", { recursive: true });
  writeFileSync(".cloudflare/production.json", JSON.stringify(config), { mode: 0o600 });
}
