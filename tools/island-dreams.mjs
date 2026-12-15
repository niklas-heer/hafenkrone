// End-to-end playthrough. No gifts, unlocked buildings or edited counters.
// Run with mise exec -- node tools/island-dreams.mjs.
import assert from "node:assert/strict";
import {
  createInitialState,
  stepSimulation,
  placeBuilding,
  tradeWithMerchant,
  extinguishFire,
} from "../src/engine/simulation.ts";
import { currentGoal } from "../src/ui/advice.ts";
import { surveySites } from "../src/engine/sites.ts";
import { fulfillHarborOrder } from "../src/engine/harbor.ts";
import { research, unlockedBuilding } from "../src/engine/discoveries.ts";
import { shippingAction, portOpen } from "../src/engine/shipping.ts";
import { endow, objectives } from "../src/engine/ambitions.ts";
import { AMBITIONS, FIRSTS } from "../src/engine/story.ts";
import { activeTown, decodeArchive, encodeArchive, startArchive } from "../src/account/archive.ts";

let s = createInitialState(1_240_001_492);
const count = (type) => s.buildings.filter((b) => b.type === type).length;
function build(type) {
  const pos = surveySites(s, type).best;
  return !!pos && placeBuilding(s, type, pos.x, pos.y).ok;
}

function play() {
  const fire = s.buildings.find((b) => b.onFire);
  if (fire && extinguishFire(s, fire.id).ok) return;
  const { code, action } = currentGoal(s).advice;
  if (code === "deliver_order") return fulfillHarborOrder(s);
  if (action?.kind === "tool" && build(action.tool)) return;
  if (!s.stats.festivals) return;
  for (const kind of AMBITIONS) {
    if (!endow(s, kind)) continue;
    console.log(kind, "at", s.tick / 4, "seconds,", s.gold, "Taler left");
    const previous = s.story;
    s = activeTown(decodeArchive(encodeArchive(startArchive(s))));
    assert.deepEqual(s.story, previous);
    return;
  }
  for (const id of ["tutors", "archives", "stars", "depots", "axles", "forestry", "craft", "markets"]) {
    if (research(s, id)) return;
  }
  for (const type of ["school", "library", "observatory"]) {
    if (!count(type) && unlockedBuilding(s, type) && build(type)) return;
  }
  for (const type of ["fountain", "rose_garden", "linden"]) {
    if (surveySites(s, type).best?.value && build(type)) return;
  }
  if (!s.story.honors.garden && count("house") < 12 && build("house")) return;
  // Expand the two food chains when extra neighbors are eating all the surplus.
  for (const [good, chain] of [
    ["bread", ["grain_farm", "windmill", "bakery"]],
    ["cider", ["orchard", "cider_press"]],
  ]) {
    if (s.goods[good] < 12 && s.tick % 240 === 0) {
      const t = chain.sort((a, b) => count(a) - count(b))[0];
      if (count(t) < 3 && build(t)) return;
    }
  }
  const ships = s.shipping?.ships ?? [];
  if (ships.length < 2 && shippingAction(s, "build:jolle")) return;
  for (const [i, ship] of ships.entries()) {
    if (ship.status !== "docked") continue;
    const port = i ? "birkenholm" : portOpen(s.shipping, "sonnenkap") ? "sonnenkap" : "salzwiek";
    const good = i ? "tools" : "wood";
    if (ship.route.port !== port) return shippingAction(s, "port:" + ship.id + ":" + port);
    if (ship.route.export !== good) return shippingAction(s, "export:" + ship.id + ":" + good);
    if (ship.route.reserve !== 12) return shippingAction(s, "reserve:" + ship.id + ":12");
    if (!ship.route.auto) return shippingAction(s, "auto:" + ship.id + ":on");
  }
  if (s.goods.tools > 35 && !s.story.honors.craft) tradeWithMerchant(s, "sell", "tools", 5);
}

while (s.tick < 150 * 240 && !AMBITIONS.every((k) => s.story?.honors[k] !== undefined)) {
  if (s.tick % 60 === 0) play();
  stepSimulation(s);
}
for (const kind of AMBITIONS) {
  if (s.story?.honors[kind] === undefined) console.error(kind, objectives(s, kind));
}

assert.deepEqual(Object.keys(s.story.firsts).sort(), [...FIRSTS].sort());
assert.deepEqual(Object.keys(s.story.honors).sort(), [...AMBITIONS].sort());
