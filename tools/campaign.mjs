import assert from "node:assert/strict";
import { StreetRuntime } from "../src/mobility/runtime.ts";
// Run from the repository root with Node 24. Without arguments, cover all maps.
// Separate processes may split the run with optional zero-based shard and count.
const load = (p) => import("../src/" + p + ".ts");
const { createInitialState, stepSimulation, placeBuilding, toggleBuildingPause, tradeWithMerchant } = await load("engine/simulation");
const { fulfillHarborOrder } = await load("engine/harbor");
const { currentGoal } = await load("ui/advice");
const { surveySites } = await load("engine/sites");
const { PORT_IDS, shippingAction, shippingSummary } = await load("engine/shipping");
const { exhibitionOffers, purchaseForExhibition, contribute, currentStage, ready, finishStage, chooseCharter } =
  await load("engine/campaign");
const { DESTINATIONS, CAMPAIGN_BASE, STAGES } = await load("engine/destinations");
const { encodeArchive, decodeArchive, startArchive, activeTown } = await load("account/archive");
const { THREADS, decide, chapter } = await load("engine/neighborhood");
const council = process.argv.includes("--council");
import {writeFileSync} from "node:fs";
import {runFolder,json} from "./runs.mjs";
const dir=runFolder("campaign");
const snapshots=process.argv.includes("--snapshots");
const args = process.argv.slice(2).filter((arg) => !["--council","--snapshots"].includes(arg));
const shard = Number(args[0] ?? 0),
  count = Number(args[1] ?? 1);
assert(Number.isInteger(count) && Number.isInteger(shard) && shard >= 0 && shard < count);
let simulatedHours = 0,
  voyages = 0,
  stages = 0,
  reloads = 0,
  maps = 0;
for (let i = shard; i < DESTINATIONS; i += count) {
  const streets = new StreetRuntime(() => {});
  let s = createInitialState(CAMPAIGN_BASE + i);
  if (council) assert(decide(s, "garden", i % 2));
  const bakers = i === 20;
  const shipowners = i === 89;
  const hours = shipowners ? 4 : 1;
  maps++;
  function build(type, n = 1) {
    if (s.buildings.filter((b) => b.type === type).length >= n) return;
    const p = surveySites(s, type).best;
    if (p) placeBuilding(s, type, p.x, p.y);
  }
  for (let tick = 0; tick < hours * 14400; tick++) {
    if (tick % 32 === 0) {
      const action = currentGoal(s).advice.action;
      if (action?.kind === "tool" && tick < 5800)
        build(action.tool, action.tool === "house" ? 6 : currentGoal(s).advice.code === "sparse_wool" ? 2 : 1);
      if (s.trader.phase === "docked") {
        fulfillHarborOrder(s);
        if (council && bakers && s.gold > 8000) {
          for (const offer of exhibitionOffers(s)) assert(purchaseForExhibition(s, offer.id));
        }
        if (shipowners && s.gold > 8000 && currentStage(s)) {
          for (const [good] of currentStage(s).cargo) tradeWithMerchant(s, "buy", good, 12);
          if (currentStage(s).goals.some(([goal]) => goal === "feasts")) {
            for (const good of ["bread", "cider"]) {
              if (s.goods[good] < 12) tradeWithMerchant(s, "buy", good, 8);
            }
          }
          contribute(s, 0);
        }
        for (const g of ["tools", "wood"]) if (s.goods[g] < 14 && s.gold > 480) tradeWithMerchant(s, "buy", g, 5);
      }
      if ((s.stats.harborStage ?? 0) === 5 && tick % 160 === 0) {
        if (!s.shipping?.ships.length && shippingAction(s, "build:jolle")) {
          shippingAction(s, "export:1:wood");
          shippingAction(s, "auto:1:on");
        }
        for (const kind of ["market", "woodcutter", "fishery", "sheep_farm", "weaver"]) build(kind, 2);
        for (const kind of ["fire_station", "healer", "guildhall"]) build(kind);
        // Specialize for the bakers' first port and the shipowners' most expensive port.
        if (s.gold > 500) build("house", shipowners ? 21 : bakers ? 15 : 10);
        if ((bakers || shipowners) && s.gold > 600) {
          for (const [kind, n] of Object.entries({
            iron_mine: 2,
            smithy: 2,
            grain_farm: 3,
            windmill: 3,
            bakery: 3,
            tavern: 3,
            market: 4,
            fishery: shipowners ? 7 : 4,
            woodcutter: shipowners ? 5 : 3,
          }))
            build(kind, n);
        }
        if (shipowners && s.shipping) {
          if (s.shipping.ships.length < PORT_IDS.length && s.goods.wood >= 45 && s.goods.tools > 12)
            shippingAction(s, "build:jolle");
          for (const ship of s.shipping.ships) {
            const port = PORT_IDS[ship.id - 1];
            shippingAction(s, "port:" + ship.id + ":" + port);
            shippingAction(s, "export:" + ship.id + ":wood");
            shippingAction(s, "auto:" + ship.id + ":on");
          }
        }
        if (currentStage(s)) {
          const goods = currentStage(s).cargo;
          for (const [g] of goods) {
            if (s.goods[g] < 20) {
              const type = {
                wood: "woodcutter",
                tools: "smithy",
                ore: "iron_mine",
                fish: "fishery",
                bread: "bakery",
                wool: "sheep_farm",
                cloth: "weaver",
                grain: "grain_farm",
                apples: "orchard",
                cider: "cider_press",
              }[g];
              if (s.gold > 700) build(type, 3);
              if (s.trader.phase === "docked" && s.gold > 900) tradeWithMerchant(s, "buy", g, 5);
            }
          }
          // Rest the inns while the bakers fill the exhibition order.
          if (bakers) {
            const needBread = goods.some(([good,n], j) => good === "bread" && s.expedition.paid[j] < n);
            for (const b of s.buildings) {
              if ((b.type === "tavern" || b.type === "guildhall") && b.paused !== needBread)
                toggleBuildingPause(s,b.id);
            }
            if (needBread) contribute(s,0);
          }
          // A growing port can spend the entire opening on food advice.
          // Prepare festival supplies even when no early hint asked for cider.
          if (shipowners && currentStage(s).goals.some(([goal]) => goal === "feasts")) {
            build("orchard", 3);
            build("cider_press", 3);
          }
          if (shipowners && currentStage(s).goals.some(([goal]) => goal === "citizens")) {
            build("chapel",3);
            build("sheep_farm",5);
            build("weaver",5);
          }
          s.expedition.automatic = true;
        }
        if (s.expedition.stage === 1) chooseCharter(s, shipowners ? "sail" : "work");
        if (ready(s)) {
          finishStage(s);
          if (bakers && s.expedition.stage === STAGES) {
            for (const b of s.buildings) {
              if ((b.type === "tavern" || b.type === "guildhall") && b.paused) toggleBuildingPause(s,b.id);
            }
          }
          if (s.expedition.stage === STAGES) console.log({ commission: i + 1, finishedAtTick: tick });
        }
      }
    }
    if (council && tick % 48 === 0) {
      for (const thread of THREADS) {
        const c = chapter(s, thread);
        if (c === 0) decide(s, thread, 1);
        else if (s.stats.harborStage === 5 && s.goods.wood > 24 && s.goods.tools > 16 && s.gold > 2000)
          decide(s, thread, (i + c) % 2);
      }
    }
    const services = streets.services(s);
    assert(services, "missing street plan on mission " + i);
    stepSimulation(s, services);
    if (s.tick % 4800 === 0) {
      assert(Object.values(s.goods).every((x) => Number.isFinite(x) && x >= 0));
      assert(Number.isFinite(s.gold) && s.gold >= 0);
      const archive = encodeArchive(startArchive(s));
      const other = activeTown(decodeArchive(archive));
      assert.equal(other.tick, s.tick);
      assert.deepEqual(other.expedition, s.expedition);
      assert.deepEqual(other.neighborhood, s.neighborhood);
      assert.deepEqual(other.story, s.story);
      assert.deepEqual(other.shipping, s.shipping);
      assert.deepEqual(other.mobility, s.mobility);
      s = other;
      reloads++;
    }
  }
  assert.equal(s.stats.harborStage, 5, "lighthouse on mission " + i);
  if (bakers || shipowners) assert.equal(s.expedition.stage, STAGES, "commission " + i);
  if (shipowners) assert.equal(shippingSummary(s).ports, 5);
  if(snapshots)writeFileSync(dir+"/"+i+".json",encodeArchive(startArchive(s)),{flag:"wx"});
  simulatedHours += hours;
  voyages += shippingSummary(s).voyages;
  stages += s.expedition.stage;
}
json(dir+"/results.json",{shard,count,council,maps,simulatedHours,reloads,voyages,stages});
console.log({ maps, simulatedHours, reloads, voyages, stages });
