import { scenarios, scenarioKind, scenarioFile, restore, snapshot } from "../src/dev/scenarios.ts";
import { activeTown } from "../src/account/archive.ts";
import { StreetRuntime } from "../src/mobility/runtime.ts";
import { stepSimulation } from "../src/engine/simulation.ts";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
const {
  positionals: [id],
  values: o,
} = parseArgs({
  allowPositionals: true,
  options: {
    verify: { type: "boolean" },
    seed: { type: "string" },
    out: { type: "string" },
    load: { type: "string" },
    ticks: { type: "string" },
  },
});
if (o.verify) {
  for (const name of Object.keys(scenarios)) {
    const t = performance.now();
    const s = activeTown(restore(scenarioFile(name)).archive);
    console.log(
      name,
      scenarioKind(name),
      s.seed,
      s.tick,
      s.buildings.length,
      "buildings",
      Math.round(performance.now() - t),
      "ms",
    );
  }
} else if (!id && !o.load) {
  for (const [name, note] of Object.entries(scenarios))
    console.log(name.padEnd(13), scenarioKind(name).padEnd(16), note);
} else {
  const { archive, meta } = restore(
    o.load
      ? readFileSync(o.load, "utf8")
      : scenarioFile(id, o.seed === undefined ? undefined : Number(o.seed)),
  );
  const s = activeTown(archive);
  const ticks = Number(o.ticks ?? 0);
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw Error("Invalid tick count");
  const streets = new StreetRuntime(() => {});
  for (let i = 0; i < ticks; i++) stepSimulation(s,streets.services(s));
  mkdirSync(".lab/scenarios", { recursive: true });
  const path =
    o.out ?? ".lab/scenarios/" + (id ?? "import") + "-" + s.seed + "-" + s.tick + "-" + Date.now() + ".json";
  writeFileSync(path, snapshot(archive, meta), { flag: "wx" });
  console.log(
    JSON.stringify({
      path,
      seed: s.seed,
      tick: s.tick,
      buildings: s.buildings.length,
      ships: s.shipping?.ships.length,
      letters: s.story?.neighbors?.filter((n) => n.opened !== undefined).length,
      stage: s.expedition?.stage,
    }),
  );
}
