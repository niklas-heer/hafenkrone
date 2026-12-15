// Bundle private, reproducible examples with the Worker. Only plain archives go
// into the deployment, never the developer tools or player data.
import { mkdirSync, writeFileSync } from "node:fs";
import { examples } from "../src/account/insights.ts";
import { generate } from "../src/dev/scenarios.ts";
import { decodeArchive, startArchive, encodeArchive } from "../src/account/archive.ts";

import { communityPlan } from "../src/engine/works.ts";
const files = {};
for (const name of examples) {
  const town =
    name === "community"
      ? decodeArchive(files.market).towns[0]
      : generate(name, undefined, name === "honors" ? undefined : "classic");
  if (name === "community") {
    town.story.works = { garden: 3, academy: 3, quay: 3 };
    town.gold = 50000;
    Object.assign(town.goods, { wood: 50, bread: 40 });
    if (!communityPlan(town)?.ready) throw Error("Community example needs an eligible family");
  }
  town.speed = 0;
  files[name] = encodeArchive(startArchive(town));
  if (!decodeArchive(files[name])) throw Error("Invalid example: " + name);
}
mkdirSync(".lab", { recursive: true });
writeFileSync(".lab/examples.json", JSON.stringify(files));
