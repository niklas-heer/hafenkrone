// Deterministic playtest of a town's first hour. Needs Node 24 and no dependencies.
//
//   node tools/first-hour.mjs                     20 minutes, card-following players, Kapland
//   node tools/first-hour.mjs --full              every player on every map for an hour, plus long runs
//   node tools/first-hour.mjs --root=<checkout>   the same players against another build
//   node tools/first-hour.mjs --help              all options
//
// Players think once every 15 game seconds at normal speed. They only use actions the
// interface offers: suggested plots, trades at the dock, pausing, research and so on.
// Config overrides apply once before the first move. All later actions use game rules.
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { runFolder } from "./runs.mjs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

const TICKS_PER_SECOND = 4;
const MINUTE = 60 * TICKS_PER_SECOND;
const BEAT = 15 * TICKS_PER_SECOND;
const EARLY = 20 * MINUTE;
/** A shortage counts as over once the good stayed in stock this long. */
const SETTLED = 15 * TICKS_PER_SECOND;

// Frontier seeds read 1 Z S NNNNNNN: size, shape and number. See engine/frontiers.ts.
const MAPS = {
  kapland: { seed: 1_240_001_492, note: "Kapland 128, the map behind Freies Spiel" },
  fjord: { seed: 1_100_001_492, note: "Fjordküste 96" },
  delta: { seed: 1_210_001_492, note: "Flussdelta 128" },
  lagoon: { seed: 1_020_001_492, note: "Lagune 72" },
  lake: { seed: 1_330_001_492, note: "Seenplatte 160" },
  "campaign-2": { seed: 2_010_000_002, note: "rich wool, scarce wood" },
  "campaign-4": { seed: 2_010_000_004, note: "rich ore, scarce wool" },
  "campaign-5": { seed: 2_010_000_005, note: "rich apples, scarce fish" },
  "campaign-44": { seed: 2_010_000_044, note: "rich ore, scarce wool, another coast" },
};

const PROFILES = {
  beginner: {
    note: "builds whatever the goal card suggests, as often as it suggests it",
    play: (p) => p.followCard({ tap: true }),
  },
  capped3: {
    note: "follows the card, but never owns more than 3 of anything except homes",
    play: (p) => p.followCard({ tap: true, cap: 3 }),
  },
  cautious: {
    note: "follows the card with 1 of each workshop and service for 20 minutes",
    play: (p) => p.followCard({ tap: true, cap: p.s.tick < EARLY ? 1 : Infinity }),
  },
  aggressive: { note: "grows as fast as stock allows and keeps no reserve", actions: 3, play: playAggressive },
  stockpile: {
    note: "keeps wood, tools and gold in hand before building",
    reserve: { gold: 400, wood: 15, tools: 6 },
    play: playStockpile,
  },
  decorator: {
    note: "spends every second action on parks and paved streets",
    actions: 2,
    reserve: { gold: 60, wood: 4, tools: 1 },
    play: playDecorator,
  },
  trader: {
    note: "buys materials, sells surplus and runs ships",
    actions: 4,
    reserve: { gold: 100, wood: 4, tools: 2 },
    play: playTrader,
  },
  ...Object.fromEntries(
    ["garden", "trade", "study", "craft", "island"].map((kind) => [
      kind,
      {
        note: "works toward the " + kind + " honor and helps residents",
        actions: 4,
        play: (p) => specialize(p, kind),
      },
    ]),
  ),
  mistakes: { note: "follows the card, but makes six lasting mistakes", play: playMistakes },
};

const CARD_PROFILES = ["beginner", "capped3", "cautious"];
const STRESS = { profiles: ["beginner", "aggressive", "trader"], maps: ["kapland", "campaign-4"] };

// --- Engine ---------------------------------------------------------------------------

async function loadGame(root) {
  const load = (path) => import(pathToFileURL(join(root, "src", path + ".ts")).href);
  const modules = await Promise.all(
    [
      "engine/buildings",
      "engine/campaign",
      "engine/connections",
      "engine/discoveries",
      "engine/neighborhood",
      "engine/roads",
      "engine/shipping",
      "engine/simulation",
      "mobility/runtime",
      "engine/sites",
      "engine/harbor",
      "engine/ambitions",
      "engine/market",
      "engine/works",
      "engine/neighbors",
      "engine/flows",
      "account/archive",
    ].filter(path => existsSync(join(root, "src", path + ".ts"))).map(load),
  );
  // The card's `canAfford` would clash with the shipyard's, so take only what we need.
  const { currentGoal } = await load("ui/advice");
  return Object.assign({}, ...modules, { currentGoal });
}

// --- One player -----------------------------------------------------------------------

class Player {
  constructor(game, state, { actions = 1, reserve = {} }, log) {
    this.game = game;
    this.s = state;
    this.actions = actions;
    this.reserve = { gold: 0, wood: 0, tools: 0, ...reserve };
    this.log = log;
    this.source = "self";
    this.noSite = {};
    this.memory = {};
  }

  startBeat() {
    this.left = this.actions;
    this.done = [];
    this.failed = [];
    this.saving = null;
    this.advice = this.game.currentGoal(this.s).advice;
  }

  /** Books one interface action. Failed taps cost the player a turn as well. */
  book(key, ok, reason) {
    this.left--;
    (ok ? this.done : this.failed).push(ok ? { key, source: this.source } : { key, reason });
    return ok;
  }

  count(type) {
    return this.s.buildings.filter((b) => b.type === type).length;
  }
  working(type) {
    return this.s.buildings.filter((b) => b.type === type && isWorking(b));
  }
  constructing(type) {
    return this.s.buildings.some((b) => b.type === type && b.buildProgress < 100);
  }
  has(cost) {
    const { s, reserve } = this;
    return Object.entries(cost).every(([k, n]) => !n || (k === "gold" ? s.gold : s.goods[k]) - n >= (reserve[k] ?? 0));
  }

  /** Changes with every new or demolished building. */
  layout() {
    return this.s.nextBuildingId + "/" + this.s.buildings.length;
  }

  /** `tap`: try even when the shown cost is out of reach, as an inexperienced player would. */
  build(type, { tap = false } = {}) {
    if (this.left <= 0) return false;
    const { game, s } = this;
    if (!tap && !this.has(game.BUILDING_DEFS[type].cost)) {
      this.saving ??= type;
      return false;
    }
    const layout = this.layout();
    if (!tap && this.noSite[type] === layout) return false;
    const site = game.surveySites(s, type).best;
    if (!site) {
      this.noSite[type] = layout;
      return this.book("build:" + type, false, "no_site");
    }
    const result = game.placeBuilding(s, type, site.x, site.y);
    return this.book("build:" + type, result.ok, result.reason);
  }

  trade(direction, good) {
    if (this.left <= 0 || this.s.trader.phase !== "docked") return false;
    const result = this.game.tradeWithMerchant(this.s, direction, good, 5);
    return this.book(direction + ":" + good, result.ok, result.reason);
  }

  deliver() {
    if (this.left <= 0 || !this.game.fulfillHarborOrder(this.s)) return false;
    this.game.advanceHarborCharter(this.s); // The interface credits the goal at once too.
    return this.book("deliver", true);
  }

  togglePause(b) {
    if (this.left <= 0) return false;
    const key = (b.paused ? "unpause:" : "pause:") + b.type;
    return this.book(key, this.game.toggleBuildingPause(this.s, b.id), "cannot_pause");
  }

  tax(level) {
    if (this.left <= 0 || this.s.taxLevel === level) return false;
    this.game.setTaxLevel(this.s, level);
    return this.book("tax:" + level, true);
  }

  followCard({ tap = false, cap = Infinity } = {}) {
    if (this.left <= 0) return false;
    const { code, params, action } = this.advice;
    this.source = "card";
    let acted = false;
    if (code === "deliver_order") acted = this.deliver();
    else if (code === "buy_material") acted = this.trade("buy", params.good);
    else if (code === "unpause" && action?.kind === "focus") {
      const b = this.s.buildings.find((x) => x.id === action.buildingId);
      if (b?.paused) acted = this.togglePause(b);
    } else if (action?.kind === "tool" && (action.tool === "house" || this.count(action.tool) < cap)) {
      acted = this.build(action.tool, { tap });
    }
    this.source = "self";
    return acted;
  }

  // --- Habits shared by the players who look beyond the card ---

  /** Fires show on the map and as a notice. */
  care() {
    for (const b of this.s.buildings) {
      if (this.left > 0 && b.onFire && this.s.gold >= this.game.EMERGENCY_EXTINGUISH_COST) {
        this.book("extinguish:" + b.type, this.game.extinguishFire(this.s, b.id).ok, "fire");
      }
    }
  }

  /** Keeps workshops in step with the town. Stops to save for the first one missing unless `greedy`. */
  supply({ greedy = false, services = true } = {}) {
    const { s, game } = this;
    const homes = s.buildings.filter((b) => b.type === "house");
    const residents = people(s);
    const settlers = sum(homes, (b) => (b.tier > 1 ? b.residents : 0));
    const treats = this.count("bakery") ? 1 + Math.floor(residents / 110) : 0;
    const cider = this.count("cider_press") ? 1 + Math.floor(residents / 110) : 0;
    const uncovered = (type) =>
      homes.filter((h) => h.buildProgress >= 100 && !game.isCoveredBy(s, h.x + 0.5, h.y + 0.5, type)).length;
    const want = [
      ["fishery", homes.length ? Math.ceil((residents + 8) / 26) : 0],
      ["woodcutter", homes.length ? 1 + Number(homes.length >= 4) + Math.floor(homes.length / 10) : 0],
      ["sheep_farm", Math.ceil(settlers / 28)],
      ["weaver", Math.ceil(settlers / 28)],
      ["grain_farm", treats],
      ["windmill", treats],
      ["bakery", treats],
      ["orchard", cider],
      ["cider_press", cider],
    ];
    // The economy panel names workshops waiting for a carrier. A market sends three more and
    // opens land, so it comes first when goods pile up or a suggestion found no plot.
    const stranded = s.buildings.filter((b) => {
      const def = game.BUILDING_DEFS[b.type];
      return def.produces && isWorking(b) && b.outputBuffer >= def.maxOutputBuffer && s.goods[def.produces] < game.getStorageCapacity(s);
    });
    const layout = this.layout();
    const crowded = want.some(([type, n]) => this.count(type) < n && this.noSite[type] === layout);
    const shops = s.buildings.filter((b) => game.BUILDING_DEFS[b.type].produces).length;
    if (stranded.length >= 3 || crowded) {
      want.unshift(["market", Math.min(this.count("market") + 1, 1 + Math.floor(shops / 6))]);
    }
    if (services) {
      for (const [type, limit] of Object.entries({ chapel: 3, fire_station: 4, healer: 4, tavern: 5 })) {
        const open = type === "chapel" || type === "tavern" ? this.count(type) > 0 : residents >= 50;
        if (open && uncovered(type) >= limit) want.push([type, this.count(type) + 1]);
      }
    }
    for (const [type, n] of want) {
      if (this.left <= 0) return;
      if (this.count(type) >= n || this.constructing(type)) continue;
      if (!this.build(type) && !greedy) return;
    }
  }

  /** New homes wait for food and need a market nearby. */
  home(limit) {
    const { s, game } = this;
    if (this.left <= 0 || this.count("house") >= limit || s.goods.fish < 4 || this.constructing("market")) return false;
    const site = game.surveySites(s, "house").best;
    if (!site || site.reason === "access") return false;
    return this.build(site.value === 0 ? "market" : "house");
  }

  restock({ wood, tools }) {
    const { s, game } = this;
    for (const [good, low] of [
      ["tools", tools],
      ["wood", wood],
    ]) {
      const price = game.TRADER_PRICES[good].buy * 5;
      while (s.goods[good] < low && s.trader.stock[good] > 0 && s.gold >= price + this.reserve.gold) {
        if (!this.trade("buy", good)) break;
      }
    }
  }

  sellAbove(keep) {
    for (const good of ["cider", "bread", "cloth", "tools", "wool", "fish", "flour", "ore", "apples", "grain"]) {
      while (this.left > 0 && this.s.goods[good] >= keep + 5) if (!this.trade("sell", good)) break;
    }
  }

  research(order) {
    const { game, s } = this;
    for (const id of order) {
      if (this.left <= 0) return;
      const { block, cost } = game.discoveryStatus(s, id);
      if (block === null && s.gold >= cost + this.reserve.gold + 250) this.book("research:" + id, game.research(s, id));
    }
    for (const type of ["school", "library"]) {
      if (game.unlockedBuilding(s, type) && !this.count(type)) this.build(type);
    }
  }

  /** Council decisions, once the cost leaves the player's reserve intact. */
  council(option) {
    const { game, s } = this;
    for (const { thread } of game.unlockedChapters(s)) {
      if (this.left <= 0) return;
      const choice = game.threadStatus(s, thread).options[option];
      if (choice.block === null && this.has({ gold: choice.cost.gold, ...choice.cost.goods })) {
        this.book("council:" + thread, game.decide(s, thread, option));
      }
    }
  }

  expedition(charter, keep) {
    const { game, s } = this;
    if (!s.expedition || !game.currentStage(s)) return;
    if (this.left > 0 && s.expedition.stage === 1 && !s.expedition.charter) {
      this.book("charter:" + charter, game.chooseCharter(s, charter));
    }
    if (this.left > 0 && game.contribute(s, keep)) this.book("contribute", true);
    if (this.left > 0 && game.ready(s)) this.book("commission", game.finishStage(s));
  }
}

function specialize(p, kind) {
  const { game: g, s } = p;
  p.care();
  if (!s.stats.festivals) {
    p.followCard({ cap: 2 });
    return;
  }
  if (!g.ambitionReady || !g.neighbors)
    throw Error("This revision predates resident projects or ambitions. Use a standard profile.");
  if (s.expedition && p.left && g.currentStage(s)) {
    p.expedition(kind === "trade" ? "sail" : "work", 8);
    const order = g.currentStage(s);
    if (order && p.left) {
      const sites = {
        foresters: "woodcutter",
        markets: "market",
        presses: "cider_press",
        looms: "weaver",
        smiths: "smithy",
        schools: "school",
      };
      for (const [key, count] of order.goals) {
        if (p.left && sites[key] && p.count(sites[key]) < count) p.build(sites[key]);
        if (p.left && key === "orders" && s.trader.phase === "docked") p.deliver();
      }
      if (p.left && s.trader.phase === "docked") {
        const offer = g.exhibitionOffers(s).find((o) => s.gold >= o.price + 400);
        if (offer) p.book(offer.id, g.purchaseForExhibition(s, offer.id));
      }
    }
  }
  if (s.story?.honors[kind] === undefined && s.story?.focus !== kind && p.left)
    p.book("aim:" + kind, g.followAmbition(s, kind));
  if (p.left && g.ambitionReady(s, kind)) p.book("honor:" + kind, g.endow(s, kind));
  for (const [i, n] of g.neighbors(s).entries()) {
    if (!p.left || !n.home || n.opened !== undefined) continue;
    const choice = n.path === undefined ? Number(kind === "trade" || kind === "study") : "open";
    if (g.replyToNeighbor(s, i, n.home, choice)) p.book("letter:" + i + ":" + choice, true);
  }
  if (!p.left) return;
  if (g.bookStall && !s.story?.stall && p.count("market")) {
    const stall = kind === "trade" ? "cloth" : kind === "craft" ? "bread" : "harvest";
    if (g.bookStall(s, stall)) p.book("stall:" + stall, true);
  }
  if (p.left && g.workPlan && s.story?.honors[kind] !== undefined) {
    const target = kind === "trade" ? "quay" : kind === "garden" ? "garden" : "academy";
    const plan = g.workPlan(s, target);
    if (plan && !plan.site && !p.count(g.VENUES[target])) p.build(g.VENUES[target]);
    if (
      plan?.ready &&
      s.gold >= plan.gold + 750 &&
      s.goods.wood >= plan.wood + 8 &&
      s.goods[plan.good] >= plan.goods + 4
    )
      p.book("commission:" + plan.id, !!g.commission(s, plan.id));
  }
  if (!p.left) return;
  p.restock({ wood: 18, tools: 8 });
  if (kind === "trade") {
    if (!p.count("market")) p.build("market");
    if (!p.left) return;
    // Keep one route earning an alliance while another explores a third port.
    if (!s.shipping || s.shipping.ships.length < 2) manageShips(p);
    if (
      s.shipping?.ships.length === 2 &&
      g.shippingSummary(s).ports >= 2 &&
      p.left > 0 &&
      g.shippingAction(s, "build:jolle")
    )
      p.book("build:jolle", true);
    for (const [i, ship] of (s.shipping?.ships ?? []).entries()) {
      // Routes may be edited at sea. Waiting for the one-tick stop missed entire seasons.
      const port =
        i === 2
          ? "salzwiek"
          : i
            ? "birkenholm"
            : g.portOpen(s.shipping, "sonnenkap")
              ? "sonnenkap"
              : "salzwiek";
      const good = i === 2 ? "grain" : i ? "tools" : "wood";
      const command = (id) => p.left > 0 && g.shippingAction(s, id) && p.book(id, true);
      if (ship.status === "docked" && ship.level < 3 && s.gold > 3000) command("upgrade:" + ship.id);
      if (ship.route.port !== port) command("port:" + ship.id + ":" + port);
      if (ship.route.export !== good) command("export:" + ship.id + ":" + good);
      if (ship.route.reserve !== 12) command("reserve:" + ship.id + ":12");
      if (!ship.route.auto) command("auto:" + ship.id + ":on");
    }
    if (s.trader.phase === "docked") p.sellAbove(28);
  }
  if (kind === "garden") {
    // Leave room for eight families before filling the closest plots with parks.
    if (!p.count("market")) p.build("market");
    p.home(10);
    for (const type of ["fountain", "rose_garden", "linden"]) {
      if (p.left && p.has(g.BUILDING_DEFS[type].cost) && g.surveySites(s, type).best?.value) p.build(type);
    }
  }
  if (kind === "study" && p.left) {
    p.research(["tutors", "archives", "stars", "forestry", "craft", "markets"]);
    if (!p.count("observatory") && g.unlockedBuilding(s, "observatory")) p.build("observatory");
  }
  if (kind === "craft" || kind === "island") {
    for (const type of g.INDUSTRY) {
      const target =
        kind === "craft" &&
        ["iron_mine", "smithy", "windmill", "grain_farm", "bakery", "orchard", "cider_press"].includes(type)
          ? 2
          : 1;
      if (p.count(type) < target) p.build(type);
    }
  }
  p.supply();
  p.home(kind === "garden" ? 14 : 10);
  p.research(["forestry", "depots", "craft", "axles", "markets", "tutors", "archives", "stars"]);
  p.council(kind === "garden" ? 0 : 1);
  p.expedition(kind === "trade" ? "sail" : "work", 12);
}

function playAggressive(p) {
  p.care();
  if (p.s.gold < 150 && p.count("house") >= 4) p.tax("high");
  else if (p.s.gold > 800) p.tax("normal");
  p.followCard({ cap: 2 });
  p.restock({ wood: 6, tools: 8 });
  p.supply({ greedy: true });
  if (p.s.stats.harborStage >= 5) {
    p.research(["depots", "axles", "survey", "forestry", "craft", "markets"]);
    p.council(1);
    p.expedition("work", 8);
  }
  while (p.home(60));
}

function playStockpile(p) {
  const early = p.s.tick < EARLY;
  p.care();
  if (p.s.gold > 1500) p.tax("low");
  else if (p.s.gold < 500) p.tax("normal");
  if (p.s.trader.phase === "docked" && p.s.goods[p.s.trader.order?.good] >= (p.s.trader.order?.amount ?? Infinity) + 10) p.deliver();
  // The card may ask for the last tools. This player waits until a reserve remains.
  p.followCard({ cap: early ? 1 : 2 });
  p.restock({ wood: 25, tools: 12 });
  if (early) return;
  p.supply();
  p.council(0);
  p.expedition("work", 25);
  p.research(["depots", "axles", "forestry", "craft", "tutors", "archives"]);
  if (p.s.goods.fish >= 15) p.home(26);
}

function playDecorator(p) {
  const { s, game } = p;
  p.care();
  // Every second beat belongs to the town's looks, before anything useful.
  if ((s.tick / BEAT) % 2 === 1 && p.count("house") >= 2) {
    const parks = ["linden", "rose_garden", "fountain"].sort((a, b) => p.count(a) - p.count(b));
    const park = parks.find((type) => game.surveySites(s, type).best?.value > 0);
    if (park) p.build(park);
    const street = s.buildings.find((b) => b.type === "house" && b.buildProgress >= 100 && game.buildingAccess(s, b) !== "stone");
    if (street && p.left > 0) {
      const plan = game.planConnection(s, street.id, s.gold > 900 ? "stone" : "dirt");
      if (plan && s.gold >= plan.gold + p.reserve.gold) p.book("street:" + plan.kind, game.buildRoad(s, plan), "street");
    }
  }
  p.council(0);
  p.followCard({ cap: 2 });
  p.restock({ wood: 10, tools: 5 });
  p.supply();
  if (s.stats.harborStage >= 5) {
    p.research(["tutors", "archives", "stars", "depots"]);
    p.expedition("work", 12);
  }
  p.home(30);
}

function playTrader(p) {
  const { s, game } = p;
  p.care();
  p.deliver();
  // The first ship needs more wood than a growing town ever leaves over.
  if (s.stats.harborStage >= 5 && game.shippingUnlocked(s) && !s.shipping?.ships.length) {
    p.restock({ wood: 40, tools: 10 });
    manageShips(p);
    return;
  }
  p.followCard({ cap: 2 });
  p.restock({ wood: 15, tools: 8 });
  if (s.trader.phase === "docked") p.sellAbove(30);
  if (s.shipping && (s.tick / BEAT) % 4 === 0) manageShips(p);
  p.supply();
  if (s.stats.harborStage >= 5) {
    p.expedition("sail", 10);
    p.council(0);
    p.research(["forestry", "craft", "markets", "depots", "axles"]);
  }
  p.home(36);
}

function manageShips(p) {
  const { s, game } = p;
  const ships = s.shipping?.ships ?? [];
  const command = (id) => p.left > 0 && game.shippingAction(s, id) && p.book(id.replace(/:\d+/, ""), true);
  if (ships.length < 2) {
    if (!p.has(game.SHIP_KINDS.jolle.cost)) p.saving ??= "jolle";
    else command("build:jolle");
  }
  for (const ship of s.shipping?.ships ?? []) {
    if (ship.status !== "docked") continue;
    if (s.gold > 1500) command("upgrade:" + ship.id);
    const best = game.PORT_IDS.filter((port) => game.portOpen(s.shipping, port))
      .flatMap((port) => Object.keys(game.PORTS[port].wants).map((good) => ({ port, good })))
      .filter(({ good }) => s.goods[good] >= 25)
      .map((o) => ({ ...o, price: game.sellPrice(s, s.shipping, o.port, o.good) }))
      .sort((a, b) => b.price - a.price)[0];
    if (!best) continue;
    if (ship.route.port !== best.port) command(`port:${ship.id}:${best.port}`);
    if (ship.route.export !== best.good) command(`export:${ship.id}:${best.good}`);
    if (ship.route.reserve !== 12) command(`reserve:${ship.id}:12`);
    if (!ship.route.auto) command(`auto:${ship.id}:on`);
  }
}

// --- Mistakes ---------------------------------------------------------------------------

const pausedFarm = (name, from) => ({
  name,
  from,
  when: (p) => p.working("sheep_farm").length > 0 && p.working("weaver").length > 0,
  start: (p) => p.togglePause(p.working("sheep_farm")[0]),
  fix: /^unpause:sheep_farm/,
  patience: 5 * MINUTE,
  rescue(p) {
    const farm = p.s.buildings.find((b) => b.type === "sheep_farm" && b.paused);
    if (farm) p.togglePause(farm);
  },
  repaired: (p) => p.s.goods.cloth > 0 && !p.s.buildings.some((b) => b.paused),
});

/**
 * Each mistake starts once the previous one is repaired or ten minutes old. The card gets
 * the first chance to explain the way out. `rescue` is what a player works out alone after
 * `patience`.
 */
const MISTAKES = [
  pausedFarm("paused_farm", 0),
  {
    name: "too_many_homes",
    from: 10 * MINUTE,
    when: (p) => p.has({ gold: 125, wood: 6 }),
    start: (p) => p.build("house", { tap: true }),
    repeat: 5,
    fix: /^(build:(fishery|market|woodcutter)|buy:)/,
    patience: 2 * MINUTE,
    rescue: (p) => p.supply({ services: false }),
    repaired: (p) =>
      p.s.goods.fish > 0 &&
      p.s.goods.wood >= 5 &&
      p.s.buildings.every((b) => b.type !== "house" || (b.buildProgress >= 100 && b.residents >= 8)),
  },
  {
    name: "sold_materials",
    from: 18 * MINUTE,
    when: (p) => p.s.trader.phase === "docked" && p.s.goods.wood >= 5,
    start(p) {
      // Emptying a full store takes 24 presses, about as many seconds at the dock.
      p.left = 24;
      for (const good of ["tools", "wood"]) while (p.left > 0 && p.s.goods[good] >= 5) if (!p.trade("sell", good)) break;
    },
    fix: /^buy:(wood|tools)/,
    patience: MINUTE,
    rescue: (p) => p.restock({ wood: 8, tools: 4 }),
    repaired: (p) => p.s.goods.wood >= 8 && p.s.goods.tools >= 4,
  },
  {
    name: "high_taxes",
    from: 27 * MINUTE,
    when: () => true,
    start(p) {
      p.memory.people = people(p.s);
      p.tax("high");
    },
    fix: /^tax:normal/,
    patience: 5 * MINUTE,
    rescue: (p) => p.tax("normal"),
    repaired: (p) => p.s.taxLevel === "normal" && people(p.s) >= p.memory.people,
  },
  {
    name: "demolished_woodcutters",
    from: 36 * MINUTE,
    when: (p) => p.count("woodcutter") > 0,
    start(p) {
      const cutters = p.s.buildings.filter((b) => b.type === "woodcutter");
      p.left = cutters.length;
      for (const b of cutters) p.book("demolish:woodcutter", p.game.demolishBuilding(p.s, b.x, b.y).ok);
    },
    fix: /^build:woodcutter/,
    patience: 3 * MINUTE,
    rescue(p) {
      p.restock({ wood: 4, tools: 2 });
      if (!p.constructing("woodcutter")) p.build("woodcutter");
    },
    repaired: (p) => p.working("woodcutter").length > 0 && p.s.goods.wood >= 5,
  },
  pausedFarm("paused_farm_late", 46 * MINUTE),
];

function playMistakes(p) {
  const { s, log } = p;
  const open = log.mistakes.at(-1);
  const plan = MISTAKES[log.mistakes.length - Number(Boolean(open && !open.over))];
  if (open && !open.over) {
    if (plan.repeat > open.steps) {
      open.steps++;
      plan.start(p);
      return;
    }
    p.followCard({ tap: true, cap: 2 });
    if (s.tick - open.at >= plan.patience) plan.rescue(p);
    const fix = p.done.find((d) => plan.fix.test(d.key));
    if (fix) open.fixedBy ??= fix.source;
    return;
  }
  if (plan && s.tick >= plan.from && plan.when(p)) {
    plan.start(p);
    if (p.done.length) log.mistakes.push({ name: plan.name, at: s.tick, steps: 1, fixedBy: null, repaired: null, since: null, over: false });
    return;
  }
  p.care();
  p.followCard({ tap: true, cap: 2 });
  // Looks around the town about once a minute.
  if ((s.tick / BEAT) % 4 === 0) {
    p.restock({ wood: 4, tools: 2 });
    p.supply();
    p.home(24);
  }
}

function watchMistake(p) {
  const open = p.log.mistakes.at(-1);
  if (!open || open.over) return;
  const plan = MISTAKES[p.log.mistakes.length - 1];
  if ((plan.repeat ?? 1) > open.steps || !plan.repaired(p)) open.since = null;
  else {
    open.since ??= p.s.tick;
    if (p.s.tick - open.since >= SETTLED) open.repaired = open.since;
  }
  open.over = open.repaired !== null || p.s.tick - open.at >= 10 * MINUTE;
}

// --- Measuring ----------------------------------------------------------------------------

/** Time in a bad state, and how long each spell took to recover for good. */
class Spells {
  ticks = 0;
  spells = [];
  update(bad, tick) {
    const open = this.spells.at(-1);
    const running = open && open.end === null;
    if (bad) {
      this.ticks++;
      if (running) open.calm = null;
      else this.spells.push({ start: tick, calm: null, end: null });
    } else if (running) {
      open.calm ??= tick;
      if (tick - open.calm >= SETTLED) open.end = open.calm;
    }
  }
  report(tick) {
    const lengths = this.spells.map((x) => ((x.end ?? x.calm ?? tick) - x.start) / TICKS_PER_SECOND);
    const open = this.spells.filter((x) => x.end === null && x.calm === null).length;
    return { seconds: this.ticks / TICKS_PER_SECOND, spells: lengths.length, longest: Math.max(0, ...lengths), open, lengths };
  }
}

function play(game, job) {
  const { createInitialState, stepSimulation, computeEconomySummary, BUILDING_DEFS } = game;
  const profile = PROFILES[job.profile];
  const streets = game.StreetRuntime && new game.StreetRuntime(() => {});
  const s = job.raw ? game.activeTown(game.decodeArchive(job.raw)) : createInitialState(job.seed, undefined, job.config?.mode);
  const start = s.tick;
  const end = start + job.minutes * MINUTE;
  for (const [key, value] of Object.entries(job.config ?? {})) {
    if (key === "mode") continue;
    if (key === "gold") s.gold = value;
    else if (key === "tax") game.setTaxLevel(s, value);
    else s.goods[key] = value;
  }
  game.sampleStock?.(s);
  const goods = game.goodFlow
    ? Object.fromEntries(Object.keys(s.goods).map((g) => [g, { made: 0, used: 0 }]))
    : {};
  const legs = new Map(),
    delays = [],
    gaps = [];
  let lastAction = start;
  const initialGold = s.gold;
  let operatingGold = 0;
  const log = { mistakes: [] };
  const p = new Player(game, s, profile, log);
  const spells = Object.fromEntries(["wood", "tools", "fish", "cloth", "treasury"].map((k) => [k, new Spells()]));
  const workshops = { ticks: 0, idle: 0, reasons: {}, types: {} };
  const builds = { placed: 0, failed: 0, reasons: {}, types: {} };
  const otherFailures = {};
  const waiting = { beats: 0, waits: 0, failed: 0, saving: 0, nothing: 0, longest: 0, advice: {} };
  const stages = [];
  const timeline = [];
  const trace = job.history ?? [];
  const money = [];
  let festival = s.stats.festivals ? 0 : null;
  while (stages.length < (s.stats.harborStage ?? 0)) stages.push(0);
  let streak = 0;
  let atLighthouse = null;
  let early = null;

  const snapshot = () => ({
    woodEmptySeconds: spells.wood.ticks / TICKS_PER_SECOND,
    toolsEmptySeconds: spells.tools.ticks / TICKS_PER_SECOND,
    fishShortSeconds: spells.fish.ticks / TICKS_PER_SECOND,
    clothShortSeconds: spells.cloth.ticks / TICKS_PER_SECOND,
    workshopIdleShare: share(workshops.idle, workshops.ticks),
    failedBuilds: builds.failed,
    waitingShare: share(waiting.waits, waiting.beats),
  });

  while (s.tick < end) {
    if ((s.tick - start) % BEAT === 0) {
      p.startBeat();
      try {
        profile.play(p);
      } catch (error) {
        trace.push({ tick: s.tick, done: p.done, failed: p.failed });
        throw error;
      }
      if (p.done.length) {
        gaps.push((s.tick - lastAction) / TICKS_PER_SECOND);
        lastAction = s.tick;
      }
      waiting.beats++;
      for (const { key } of p.done) if (key.startsWith("build:")) builds.placed++;
      for (const { key, reason } of p.failed) {
        if (!key.startsWith("build:")) {
          add(otherFailures, `${key} ${reason}`);
          continue;
        }
        builds.failed++;
        add(builds.reasons, reason);
        add(builds.types, key.slice(6));
      }
      if (p.done.length) streak = 0;
      else {
        waiting.waits++;
        waiting[p.failed.length ? "failed" : p.saving ? "saving" : "nothing"]++;
        add(waiting.advice, p.advice.code);
        waiting.longest = Math.max(waiting.longest, ++streak * 15);
      }
      if (job.trace) trace.push(traceLine(p));
    }

    // Read the buffers production is about to see, then ask the engine whether it worked.
    const before = s.buildings
      .filter((b) => BUILDING_DEFS[b.type].produces && b.buildProgress >= 100)
      .map((b) => [b, idleReason(b, BUILDING_DEFS[b.type])]);
    stepSimulation(s, streets?.services(s));
    if (s.tick % game.TAX_CYCLE_TICKS === 0)
      operatingGold += computeEconomySummary(s).netPerCycle;
    // Time loaded goods legs only, excluding empty returns and pre-existing trips.
    for (const cart of s.carts) {
      if (cart.amount > 0 && ["collect", "supply"].includes(cart.role)) {
        const key = cart.id + "/" + cart.state;
        if (!legs.has(key)) legs.set(key, { start: s.tick, seen: s.tick });
        legs.get(key).seen = s.tick;
      }
    }
    for (const [key, leg] of legs)
      if (leg.seen !== s.tick) {
        if (leg.start > start + 1) delays.push((s.tick - leg.start) / TICKS_PER_SECOND);
        legs.delete(key);
      }
    for (const [b, reason] of before) {
      const type = (workshops.types[b.type] ??= { ticks: 0, idle: 0 });
      workshops.ticks++;
      type.ticks++;
      if (b.efficiency > 0) continue;
      workshops.idle++;
      type.idle++;
      add(workshops.reasons, reason);
    }

    let residents = 0;
    let settlers = 0;
    for (const b of s.buildings) {
      if (b.type !== "house" || b.buildProgress < 100) continue;
      residents += b.residents;
      if (b.tier > 1) settlers += b.residents;
    }
    spells.wood.update(s.goods.wood < 1, s.tick);
    spells.tools.update(s.goods.tools < 1, s.tick);
    spells.fish.update(residents > 0 && s.goods.fish < 1, s.tick);
    spells.cloth.update(settlers > 0 && s.goods.cloth < 1, s.tick);
    spells.treasury.update(s.gold < 1, s.tick);
    watchMistake(p);
    while (stages.length < (s.stats.harborStage ?? 0)) stages.push((s.tick - start) / TICKS_PER_SECOND);
    if (stages.length === 5) atLighthouse ??= share(waiting.waits, waiting.beats);
    if (s.stats.festivals) festival ??= (s.tick - start) / TICKS_PER_SECOND;
    if (s.tick - start === EARLY) early = snapshot();
    if ((s.tick - start) % MINUTE === 0) {
      for (const [key, row] of Object.entries(goods)) {
        const flow = game.goodFlow(s, key);
        row.made += flow.made;
        row.used += flow.used;
      }
      const net = computeEconomySummary(s).netPerCycle;
      const { wood, tools, fish, cloth, bread, cider } = s.goods;
      money.push({ gold: s.gold, net });
      timeline.push([
        (s.tick - start) / MINUTE,
        Math.round(s.gold),
        net,
        residents,
        wood,
        tools,
        fish,
        cloth,
        bread,
        cider,
      ]);
      if (![s.gold, ...Object.values(s.goods)].every((n) => Number.isFinite(n) && n >= 0)) {
        throw new Error(`impossible stock in minute ${s.tick / MINUTE}`);
      }
    }
  }

  const reports = Object.fromEntries(Object.entries(spells).map(([k, v]) => [k, v.report(s.tick)]));
  const shortages = ["wood", "tools", "fish", "cloth"].flatMap((k) => reports[k].lengths);
  for (const r of Object.values(reports)) delete r.lengths;
  const { treasury, ...stock } = reports;
  const homes = s.buildings.filter((b) => b.type === "house");
  const counts = {};
  for (const b of s.buildings) add(counts, b.type);
  return {
    ...identity(job),
    startTick: start,
    initialGold,
    operatingGold,
    mode: s.mode ?? "legacy",
    goods,
    deliveries: {
      completedLegs: delays.length,
      medianSeconds: median(delays),
      longestSeconds: Math.max(0, ...delays),
    },
    decisions: {
      beats: gaps.length,
      medianSeconds: median(gaps.slice(1)),
      longestSeconds: Math.max((s.tick - lastAction) / TICKS_PER_SECOND, ...gaps),
    },
    lighthouseSeconds: stages[4] ?? null,
    firstFestivalSeconds: festival,
    stageSeconds: stages,
    stock: { wood: stock.wood, tools: stock.tools },
    food: { fish: stock.fish, cloth: stock.cloth },
    workshops: {
      totalMinutes: round(workshops.ticks / MINUTE),
      idleMinutes: round(workshops.idle / MINUTE),
      idleShare: share(workshops.idle, workshops.ticks),
      idleReasons: mapValues(workshops.reasons, (n) => round(n / MINUTE)),
      types: mapValues(workshops.types, (t) => ({
        totalMinutes: round(t.ticks / MINUTE),
        idleShare: share(t.idle, t.ticks),
      })),
    },
    builds,
    otherFailures,
    waiting: {
      ...waiting,
      share: share(waiting.waits, waiting.beats),
      shareToLighthouse: atLighthouse,
      longestSeconds: waiting.longest,
      longest: undefined,
    },
    lateGold: { ...lateGold(money), emptySeconds: treasury.seconds },
    recovery: {
      spells: shortages.length,
      medianSeconds: median(shortages),
      longestSeconds: Math.max(0, ...shortages),
    },
    mistakes: log.mistakes.map(({ name, at, repaired, fixedBy }) => ({
      name,
      atSeconds: at / TICKS_PER_SECOND,
      recoverySeconds: repaired === null ? null : (repaired - at) / TICKS_PER_SECOND,
      fixedBy,
    })),
    first20: early,
    final: {
      population: sum(homes, (b) => b.residents),
      homesByTier: [1, 2, 3].map((tier) => homes.filter((b) => b.tier === tier).length),
      satisfaction: round(mood(s)),
      gold: Math.round(s.gold),
      goods: s.goods,
      buildings: counts,
      festivals: s.stats.festivals ?? 0,
      contracts: s.stats.contractsCompleted ?? 0,
      voyages: s.shipping?.voyages ?? 0,
      discoveries: s.discoveries?.length ?? 0,
      projects: game.neighbors?.(s).filter((n) => n.opened !== undefined).length ?? null,
      honors: Object.keys(s.story?.honors ?? {}),
      districts: s.story?.works ?? {},
      market: s.story?.marketDay,
      objectives: game.objectives && game.isAmbition(job.profile) ? game.objectives(s, job.profile) : [],
      houseBudgets: Math.floor(s.gold / BUILDING_DEFS.house.cost.gold),
      councilDecisions: p.game.history(s).length,
      commissionStage: s.expedition?.stage ?? null,
      tasks:s.expedition && game.currentStage(s)?.goals.map(([key,n])=>[key,game.metricValue(s,key),n]),
      cargo:s.expedition && game.currentStage(s)?.cargo.map(([good,n],i)=>[good,s.expedition.paid[i],n]),
      advice: game.currentGoal(s).advice.code,
    },
    timeline: {
      columns: ["minute", "gold", "net", "people", "wood", "tools", "fish", "cloth", "bread", "cider"],
      rows: timeline,
    },
    // Equal digests mean the towns ended tick for tick the same.
    digest: createHash("sha256").update(JSON.stringify(s)).digest("hex").slice(0, 16),
    ...(job.trace ? { trace } : {}),
  };
}

function idleReason(b, def) {
  if (b.onFire) return "fire";
  if (b.paused) return "paused";
  if (b.outputBuffer >= (def.maxOutputBuffer ?? 4)) return "output_full";
  if (def.consumes && b.inputBuffer < 1) return "no_input";
  return "other";
}

/** The last third of a run, minute by minute. */
function lateGold(money) {
  const late = money.slice(Math.floor((money.length * 2) / 3) - 1);
  const steps = late.slice(1).map((m, i) => m.gold - late[i].gold);
  return {
    fromMinute: money.length - late.length + 1,
    min: Math.round(Math.min(...late.map((m) => m.gold))),
    end: Math.round(late.at(-1).gold),
    perMinute: round((late.at(-1).gold - late[0].gold) / Math.max(1, steps.length)),
    losingMinutes: steps.filter((n) => n < 0).length,
    minutes: steps.length,
    lowestNetPerCycle: Math.min(...late.map((m) => m.net)),
    medianNetPerCycle: median(late.map((m) => m.net)),
  };
}

function traceLine(p) {
  const { s } = p;
  const g = s.goods;
  const moves = [
    ...p.done.map((d) => d.key + (d.source === "card" ? "" : "*")),
    ...p.failed.map((f) => `${f.key}=${f.reason}`),
  ];
  if (!moves.length) moves.push(p.saving ? "saving for " + p.saving : "wait");
  return (
    `${clock(s.tick / TICKS_PER_SECOND)} ${s.stats.harborStage ?? 0} ${p.advice.code.padEnd(18)} ${moves.join(", ").padEnd(34)} ` +
    `gold ${Math.round(s.gold)} wood ${g.wood} tools ${g.tools} fish ${g.fish} wool ${g.wool} cloth ${g.cloth} bread ${g.bread} cider ${g.cider}`
  );
}

// --- Small helpers ---------------------------------------------------------------------

function isWorking(b) {
  return b.buildProgress >= 100 && !b.paused && !b.onFire;
}
function sum(list, value) {
  return list.reduce((n, x) => n + value(x), 0);
}
function people(s) {
  return sum(s.buildings, (b) => (b.type === "house" && b.buildProgress >= 100 ? b.residents : 0));
}
function mood(s) {
  const homes = s.buildings.filter((b) => b.type === "house" && b.buildProgress >= 100);
  return homes.length ? sum(homes, (b) => b.satisfaction) / homes.length : 0;
}
function add(counts, key) {
  counts[key] = (counts[key] ?? 0) + 1;
}
function mapValues(object, value) {
  return Object.fromEntries(Object.entries(object).map(([k, v]) => [k, value(v)]));
}
function round(n) {
  return Math.round(n * 10) / 10;
}
function share(part, total) {
  return total ? Math.round((part / total) * 1000) / 1000 : 0;
}
function median(list) {
  const known = list.filter((n) => n !== null && n !== undefined).sort((a, b) => a - b);
  if (!known.length) return null;
  const mid = known.length >> 1;
  return known.length % 2 ? known[mid] : (known[mid - 1] + known[mid]) / 2;
}
function clock(seconds) {
  if (seconds === null) return "never";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
function identity({ group, profile, map, seed, minutes }) {
  return { group, profile, map, seed, minutes };
}

// --- Report ----------------------------------------------------------------------------

/** Medians over maps; "never" sorts last so a missed lighthouse cannot improve the median. */
function aggregate(runs) {
  const late = (key) => {
    const value = median(runs.map((r) => r[key] ?? Infinity));
    return { reached: runs.filter((r) => r[key] !== null).length, median: Number.isFinite(value) ? value : null };
  };
  const mid = (value) => median(runs.map(value));
  return {
    runs: runs.length,
    lighthouseSeconds: late("lighthouseSeconds"),
    firstFestivalSeconds: late("firstFestivalSeconds"),
    woodEmptySeconds: mid((r) => r.stock.wood.seconds),
    toolsEmptySeconds: mid((r) => r.stock.tools.seconds),
    fishShortSeconds: mid((r) => r.food.fish.seconds),
    clothShortSeconds: mid((r) => r.food.cloth.seconds),
    workshopMinutes: mid((r) => r.workshops.totalMinutes),
    workshopIdleMinutes: mid((r) => r.workshops.idleMinutes),
    workshopIdleShare: mid((r) => r.workshops.idleShare),
    failedBuilds: mid((r) => r.builds.failed),
    waitingShare: mid((r) => r.waiting.share),
    waitingShareFirst20: mid((r) => r.first20?.waitingShare),
    lateGoldPerMinute: mid((r) => r.lateGold.perMinute),
    lateGoldMin: Math.min(...runs.map((r) => r.lateGold.min)),
    recoveryMedianSeconds: mid((r) => r.recovery.medianSeconds),
    recoveryLongestSeconds: Math.max(...runs.map((r) => r.recovery.longestSeconds)),
  };
}

function table(head, rows) {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (r) => r.map((c, i) => (i < 2 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join("  ");
  return [line(head), ...rows.map(line)].join("\n");
}

const percent = (n) => (n === null || n === undefined ? "-" : Math.round(n * 100) + "%");
const HEAD = [
  "player", "map", "light", "festival", "wood=0", "tools=0", "no fish", "no cloth", "shops min", "idle min", "idle",
  "failed", "wait 20", "wait", "late g/min", "late min", "recov med", "recov max",
];

function summarize(result) {
  const groups = [...new Set(result.runs.map((r) => r.group))];
  const parts = [];
  for (const group of groups) {
    const runs = result.runs.filter((r) => r.group === group && !r.error);
    if (!runs.length) continue;
    parts.push(`\n${group}: ${runs[0].minutes} minutes per town`);
    parts.push(
      table(
        HEAD,
        runs.map((r) => [
          r.profile, r.map, clock(r.lighthouseSeconds), clock(r.firstFestivalSeconds),
          clock(r.stock.wood.seconds), clock(r.stock.tools.seconds), clock(r.food.fish.seconds), clock(r.food.cloth.seconds),
          Math.round(r.workshops.totalMinutes), Math.round(r.workshops.idleMinutes), percent(r.workshops.idleShare),
          r.builds.failed, percent(r.first20?.waitingShare), percent(r.waiting.share),
          Math.round(r.lateGold.perMinute), r.lateGold.min,
          r.recovery.spells ? clock(r.recovery.medianSeconds) : "-", clock(r.recovery.longestSeconds),
        ]),
      ),
    );
    const totals = result.totals[group];
    if (runs.length > Object.keys(totals).length) {
      parts.push(`\n${group}: median town per player ("late min" is the lowest, "recov max" the longest)`);
      parts.push(
        table(
          HEAD,
          Object.entries(totals).map(([name, t]) => [
            name, `${t.runs} towns`,
            `${clock(t.lighthouseSeconds.median)} ${t.lighthouseSeconds.reached}/${t.runs}`,
            `${clock(t.firstFestivalSeconds.median)} ${t.firstFestivalSeconds.reached}/${t.runs}`,
            clock(t.woodEmptySeconds), clock(t.toolsEmptySeconds), clock(t.fishShortSeconds), clock(t.clothShortSeconds),
            Math.round(t.workshopMinutes), Math.round(t.workshopIdleMinutes), percent(t.workshopIdleShare),
            t.failedBuilds, percent(t.waitingShareFirst20), percent(t.waitingShare),
            Math.round(t.lateGoldPerMinute), t.lateGoldMin,
            t.recoveryMedianSeconds === null ? "-" : clock(t.recoveryMedianSeconds), clock(t.recoveryLongestSeconds),
          ]),
        ),
      );
    }
    const slips = runs.flatMap((r) => r.mistakes.map((m) => ({ ...m, map: r.map })));
    if (slips.length) {
      parts.push(`\n${group}: recovery from mistakes`);
      parts.push(
        table(
          ["mistake", "map", "made at", "recovered after", "first step from"],
          slips.map((m) => [m.name, m.map, clock(m.atSeconds), clock(m.recoverySeconds), m.fixedBy ?? (m.recoverySeconds === null ? "nobody" : "time")]),
        ),
      );
    }
  }
  for (const r of result.runs) if (r.error) parts.push(`FAILED ${r.profile} on ${r.map}: ${r.error}`);
  return parts.join("\n");
}

// --- Command line ------------------------------------------------------------------------

const HELP = `Usage: node tools/first-hour.mjs [options]

  --mode=classic      cozy, classic or challenge (default legacy)
  --full              all players, all maps, 60 minutes, plus the long runs
  --root=DIR          checkout whose src/ is played (default: this repository)
  --profiles=a,b      ${Object.keys(PROFILES).join(", ")} or all
  --maps=a,b          ${Object.keys(MAPS).join(", ")}, any seed, or all
  --minutes=N         game minutes per town (default 20, with --full 60)
  --stress=N          add long runs of N minutes (default 0, with --full 150)
  --out=FILE          where to write the JSON (default: a new directory in .lab/first-hour/)
  --trace             print every 15-second decision and keep it in the JSON
  --jobs=N            worker threads (default: all but two cores)
  --list              describe players and maps

Times are game minutes at normal speed. "wait" is the share of 15-second beats without a
successful action. "wait 20" covers the first 20 minutes. A * in a trace marks an action
the player chose without the goal card.

Recovery from a mistake includes the time a player needs to notice it without the card:
one to five minutes, see MISTAKES. "never" means not within ten minutes or the run.`;

function parseArguments() {
  const options = {};
  for (const arg of process.argv.slice(2)) {
    const [, name, value] = /^--([a-z]+)(?:=(.*))?$/.exec(arg) ?? [];
    const known = ["mode", "full", "root", "profiles", "maps", "minutes", "stress", "out", "trace", "jobs", "list", "help"];
    if (!known.includes(name)) throw new Error(`Unknown option ${arg}. See --help.`);
    options[name] = value ?? true;
  }
  return options;
}

function pick(value, fallback, all, label) {
  const names = value === undefined ? fallback : value === "all" ? Object.keys(all) : String(value).split(",");
  for (const name of names) {
    if (!Object.hasOwn(all, name) && !(label === "map" && /^\d+$/.test(name))) throw new Error(`Unknown ${label} ${name}. See --list.`);
  }
  return names;
}

function number(value, fallback, label, least) {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(n) || n < least) throw new Error(`--${label} needs a whole number from ${least}.`);
  return n;
}

async function main() {
  const options = parseArguments();
  if (options.help) return console.log(HELP);
  if (options.list) {
    for (const [name, { note }] of Object.entries(PROFILES)) console.log(name.padEnd(12), note);
    for (const [name, { seed, note }] of Object.entries(MAPS)) console.log(name.padEnd(12), seed, note);
    return;
  }
  const root = resolve(options.root ?? join(fileURLToPath(import.meta.url), "../.."));
  if (options.mode && !["cozy","classic","challenge"].includes(options.mode)) throw Error("Unknown economy mode");
  const profiles = pick(options.profiles, options.full ? Object.keys(PROFILES) : CARD_PROFILES, PROFILES, "profile");
  const maps = pick(options.maps, options.full ? Object.keys(MAPS) : ["kapland"], MAPS, "map");
  const minutes = number(options.minutes, options.full ? 60 : 20, "minutes", 3);
  const stress = number(options.stress, options.full ? 150 : 0, "stress", 0);
  if (stress && stress < 3) throw new Error("--stress needs at least 3 minutes.");
  const job = (group, length) => (map, profile) => ({
    group,
    profile,
    map,
    seed: MAPS[map]?.seed ?? Number(map),
    minutes: length,
    config: {mode:options.mode},
    trace: Boolean(options.trace),
  });
  const cross = (players, places, make) => players.flatMap((profile) => places.map((map) => make(map, profile)));
  const jobs = cross(profiles, maps, job("first hour", minutes));
  if (stress) jobs.push(...cross(STRESS.profiles, STRESS.maps, job("long run", stress)));

  const started = performance.now();
  const threads = Math.min(jobs.length, number(options.jobs, Math.max(1, availableParallelism() - 2), "jobs", 1));
  const runs = await runAll(jobs, root, threads);
  const totals = {};
  for (const r of runs) if (!r.error) ((totals[r.group] ??= {})[r.profile] ??= []).push(r);
  for (const group of Object.values(totals)) for (const name in group) group[name] = aggregate(group[name]);
  const result = { harness: "first-hour", root, beatSeconds: 15, totals, runs };

  const out = resolve(typeof options.out === "string" ? options.out : join(runFolder("first-hour"), "results.json"));
  writeFileSync(out, JSON.stringify(result, null, 1) + "\n",{flag:"wx"});
  if (options.trace) for (const r of runs) if (r.trace) console.log(`\n${r.profile} on ${r.map}, ${r.group}\n${r.trace.join("\n")}`);
  console.log(`Playing ${root}`);
  console.log(summarize(result));
  console.log(`\nJSON: ${out}`);
  console.error(`${runs.length} towns in ${((performance.now() - started) / 1000).toFixed(0)} s on ${threads} threads`);
  if (runs.some((r) => r.error)) process.exitCode = 1;
}

/** Hands out towns one by one. Results keep the order of `jobs`, whoever finishes first. */
function runAll(jobs, root, threads) {
  const results = new Array(jobs.length);
  let next = 0;
  let finished = 0;
  const worker = () =>
    new Promise((done, fail) => {
      const thread = new Worker(new URL(import.meta.url), { workerData: { root } });
      let current;
      const feed = () => {
        current = next++;
        if (current < jobs.length) thread.postMessage(jobs[current]);
        else thread.terminate().then(done);
      };
      thread.on("message", (result) => {
        results[current] = result;
        finished++;
        if (process.stderr.isTTY) process.stderr.write(`\r${finished}/${jobs.length} towns`);
        feed();
      });
      thread.on("error", fail);
      feed();
    });
  return Promise.all(Array.from({ length: threads }, worker)).then(() => {
    if (process.stderr.isTTY) process.stderr.write("\r");
    return results;
  });
}

export {play,loadGame,MAPS,PROFILES};
if (isMainThread) {
  if(resolve(process.argv[1]??"")===fileURLToPath(import.meta.url)) await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  const game = loadGame(workerData.root);
  parentPort.on("message", async (job) => {
    const engine = await game;
    try {
      parentPort.postMessage(play(engine, job));
    } catch (error) {
      parentPort.postMessage({ ...identity(job), error: String(error?.stack ?? error) });
    }
  });
}
