import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { productionConfig } from "./counters.mjs";

test("the production counter configuration preserves the game and excludes the preview", () => {
  const base = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  const config = productionConfig("example-service");
  assert.deepEqual(config.services, [{ binding: "COUNTERS", service: "example-service", entrypoint: "HafenkroneMetrics" }]);
  assert.equal(config.ratelimits[0].name, "EVENT_LIMIT");
  assert.equal(config.env, undefined);
  assert.equal(base.env.next.services, undefined);
  for (const key of ["name", "routes", "vars", "d1_databases", "triggers", "workers_dev"])
    assert.deepEqual(config[key], base[key]);
  assert.equal(config.main, "../worker/production.ts");
  assert.equal(config.assets.binding, "ASSETS");
  assert.deepEqual(config.assets.run_worker_first, ["/api/*", "/play/*", "/_events/*"]);
  for (const missing of [undefined, "", "off", "not a service"]) assert.throws(() => productionConfig(missing));
});
