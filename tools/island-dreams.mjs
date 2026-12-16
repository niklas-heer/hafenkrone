// End-to-end playthrough. No gifts, unlocked buildings or edited counters.
// Run with mise exec -- node tools/island-dreams.mjs.
import assert from "node:assert/strict";
import { createInitialState, stepSimulation } from "../src/engine/simulation.ts";
import { StreetRuntime } from "../src/mobility/runtime.ts";
import { objectives } from "../src/engine/ambitions.ts";
import { AMBITIONS, FIRSTS } from "../src/engine/story.ts";
import { dreamTurn } from "../src/dev/dreamTurn.ts";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../src/account/archive.ts";

import { writeFileSync } from "node:fs";
import { runFolder, json } from "./runs.mjs";
import { DEFAULT_SEED } from "../src/dev/scenarios.ts";
const dir = runFolder("dreams");
let s = createInitialState(Number(process.argv[2] ?? DEFAULT_SEED));
const streets = new StreetRuntime(() => {});
while (s.tick < 150 * 240 && !AMBITIONS.every((k) => s.story?.honors[k] !== undefined)) {
  if (s.tick % 60 === 0) {
    const before = Object.keys(s.story?.honors ?? {}).length;
    dreamTurn(s);
    if (Object.keys(s.story?.honors ?? {}).length > before) {
      console.log(Object.keys(s.story.honors).at(-1), "at", s.tick / 4, "seconds,", s.gold, "Taler left");
      const previous = s.story;
      s = activeTown(decodeArchive(encodeArchive(startArchive(s))));
      assert.deepEqual(s.story, previous);
    }
  }
  const services = streets.services(s);
  assert(services, "missing street plan");
  stepSimulation(s, services);
}
writeFileSync(dir + "/island.json", encodeArchive(startArchive(s)), { flag: "wx" });
json(dir + "/results.json", { seed: s.seed, tick: s.tick, firsts: s.story.firsts, honors: s.story.honors });
for (const kind of AMBITIONS) {
  if (s.story?.honors[kind] === undefined) console.error(kind, objectives(s, kind));
}

assert.deepEqual(Object.keys(s.story.firsts).sort(), [...FIRSTS].sort());
assert.deepEqual(Object.keys(s.story.honors).sort(), [...AMBITIONS].sort());
