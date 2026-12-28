import type {
  BuildingType,
  CitizenTier,
  GoodType,
  NoticeSeverity,
  PlacementError,
  TaxLevel,
  TraderPhase,
} from "../../engine/types.ts";
import { tradeNotice } from "./trade.ts";

const NUMBER_FORMAT = new Intl.NumberFormat("en-GB");

/** British number formatting with thousands separators (2,400). */
export function formatNumber(value: number): string {
  return NUMBER_FORMAT.format(Math.round(value));
}

/** Signed number for balances (+12, −4). */
export function formatSigned(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${formatNumber(rounded)}`;
  if (rounded < 0) return `−${formatNumber(-rounded)}`;
  return "±0";
}

/** Clock-style duration for countdowns (1:05). */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(s / 60);
  const seconds = s % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** Short relative age for notices, in simulation seconds. */
export function formatAge(seconds: number): string {
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${Math.floor(seconds / 5) * 5} s ago`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ago`;
}

const workshopList = new Intl.ListFormat("en-GB");
const workshopPlurals: Partial<Record<BuildingType, string>> = {
  woodcutter: "Woodcutters",
  fishery: "Fishing Huts",
  sheep_farm: "Sheep Farms",
  weaver: "Weavers",
  grain_farm: "Grain Farms",
  windmill: "Windmills",
  bakery: "Bakeries",
  iron_mine: "Iron Mines",
  smithy: "Smithies",
  orchard: "Orchards",
  cider_press: "Cider Presses",
};

function quantity(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** Goods are capitalised as labels, but not in the middle of a sentence. */
const lower = (good: string): string => good.toLowerCase();

/** Names an amount of a good or coins: "1 tool", "5 tools", "12 wood". */
const unit = (n: number, good: string): string =>
  n === 1 ? lower(good).replace(/^(coin|tool|apple)s$/, "$1") : lower(good);

export const DE = {
  percent: (value: number) => `${value}%`,
  appTitle: "Hafenkrone",
  goods: {
    wood: "Wood",
    tools: "Tools",
    fish: "Fish",
    wool: "Wool",
    cloth: "Cloth",
    grain: "Grain",
    flour: "Flour",
    bread: "Bread",
    ore: "Ore",
    apples: "Apples",
    cider: "Cider",
  } satisfies Record<GoodType, string>,

  /** Legacy emoji markers, kept for other modules. The HUD uses SVG icons. */
  goodIcons: {
    wood: "🪵",
    tools: "🔨",
    fish: "🐟",
    wool: "🐑",
    cloth: "🧵",
    grain: "🌾",
    flour: "🥣",
    bread: "🍞",
    ore: "🪨",
    apples: "🍎",
    cider: "🍺",
  } satisfies Record<GoodType, string>,

  tiers: {
    1: "Pioneers",
    2: "Settlers",
    3: "Citizens",
  } satisfies Record<CitizenTier, string>,

  /** Singular house label per tier, used in the inspector. */
  tierHouse: {
    1: "Pioneer House",
    2: "Settler House",
    3: "Citizen House",
  } satisfies Record<CitizenTier, string>,

  taxes: {
    low: "Low",
    normal: "Medium",
    high: "High",
  } satisfies Record<TaxLevel, string>,

  taxEffects: {
    low: "Happier residents, less income",
    normal: "Balanced",
    high: "More coins, but unhappy residents",
  } satisfies Record<TaxLevel, string>,

  buildings: {
    kontor: {
      name: "Trading Post",
      short: "Trading Post",
      desc: "Your harbour warehouse. The free trader docks here, and market carts bring in goods.",
    },
    road: {
      name: "Dirt Road",
      short: "Road",
      desc: "Carts travel twice as fast here as on grass. Use “Road” and “Paving” to upgrade this road.",
    },
    house: {
      name: "House",
      short: "House",
      desc: "Gives Pioneers a home. Once their needs are met, it rises to Settlers and then Citizens.",
    },
    woodcutter: {
      name: "Woodcutter",
      short: "Wood",
      desc: "Fells timber in nearby woods. Works best with plenty of trees around.",
    },
    fishery: {
      name: "Fishing Hut",
      short: "Fish",
      desc: "Must stand right on the shore. Supplies all residents with fresh fish.",
    },
    sheep_farm: {
      name: "Sheep Farm",
      short: "Sheep",
      desc: "Provides wool from green pastures. Sensitive to drought.",
    },
    weaver: {
      name: "Weaver",
      short: "Weaver",
      desc: "Turns wool into fine cloth for Settlers and Citizens.",
    },
    grain_farm: {
      name: "Grain Farm",
      short: "Grain",
      desc: "Ripens golden grain in wide fields. It grows more slowly in a drought.",
    },
    windmill: {
      name: "Windmill",
      short: "Mill",
      desc: "Grinds grain from storage into fine flour.",
    },
    bakery: {
      name: "Bakery",
      short: "Baker",
      desc: "Bakes flour into fragrant bread for the Tavern and Guildhall.",
    },
    iron_mine: {
      name: "Iron Mine",
      short: "Ore",
      desc: "Digs iron ore out of the island rock. The Smithy needs it.",
    },
    smithy: {
      name: "Smithy",
      short: "Smithy",
      desc: "Forges ore into new tools, so building no longer depends on the trader.",
    },
    orchard: {
      name: "Orchard",
      short: "Fruit",
      desc: "Apple trees bear a rich harvest. It is smaller in a drought.",
    },
    cider_press: {
      name: "Cider Press",
      short: "Cider",
      desc: "Presses apples from storage into sweet cider.",
    },
    market: {
      name: "Marketplace",
      short: "Market",
      desc: "Extends your building land, adds storage and sends out its own market carts.",
    },
    chapel: {
      name: "Chapel",
      short: "Chapel",
      desc: "Offers community and faith. Settlers need it to rise to Citizens.",
    },
    fire_station: {
      name: "Fire Station",
      short: "Fire Station",
      desc: "Protects nearby buildings and puts out fires automatically.",
    },
    healer: {
      name: "Physician",
      short: "Physician",
      desc: "Cures illness in the neighbourhood and keeps the settlement healthy.",
    },
    rose_garden: {
      name: "Rose Garden", short: "Roses",
      desc: "Butterflies flutter among fragrant roses. Each kind of garden counts once per house.",
    },
    linden: {
      name: "Village Linden", short: "Linden",
      desc: "By day the linden tree gives shade. In the evening a lantern glows above the bench.",
    },
    fountain: {
      name: "Village Fountain", short: "Fountain",
      desc: "Neighbours meet beside the splashing fountain.",
    },
    tavern: {
      name: "Tavern",
      short: "Tavern",
      desc: "Where the neighbourhood meets. With bread and cider in storage, houses in range pay a prosperity bonus.",
    },
    school: {
      name: "School", short: "School",
      desc: "Lessons give every house in range 8 points of satisfaction."
    },
    library: {
      name: "Library", short: "Library",
      desc: "Each Library adds room for 25 units of every good. The first active Library sends an extra cart to the Trading Post."
    },
    observatory: {
      name: "Observatory", short: "Observatory",
      desc: "Extends your building area by 20 tiles all round. Thanks to precise sea charts, traders pay 25% more for new orders."
    },
    guildhall: {
      name: "Guildhall",
      short: "Guild",
      desc: "Home of the guilds. Expensive, but it raises the prosperity of every house across a wide area, especially Citizens.",
    },
  } satisfies Record<BuildingType, { name: string; short: string; desc: string }>,

  placementErrors: {
    out_of_bounds: "Outside the map.",
    occupied: "This tile is already built on.",
    invalid_terrain: "You can't build here (water).",
    needs_coast: "Must stand right on the shore, next to water.",
    outside_territory: "Outside your territory. Build a Marketplace first.",
    not_enough_gold: "Not enough coins in the treasury.",
    not_enough_wood: "Not enough wood in storage.",
    not_enough_tools: "Not enough tools! Buy more from the free trader.",
    research_required: "Unlock this building under Discoveries first.",
    cannot_build_type: "This building can't be built.",
  } satisfies Record<PlacementError, string>,

  traderPhases: {
    away: "On the high seas",
    approaching: "Approaching the harbour",
    docked: "Docked at the Trading Post",
    departing: "Setting off again",
  } satisfies Record<TraderPhase, string>,

  notices: {
    welcome:
      "Welcome to Hafenkrone! Leave space between the houses for the carts. They are twice as fast on dirt roads.",
    trader_arrived:
      "The trader is here! Tap the ship, or the golden ship icon at the top.",
    trader_departed: "The free trader sets sail and will be back soon.",
    upgrade_settlers: "Happy news: a house has risen to Settlers!",
    upgrade_citizens: "The town is flourishing: new Citizens are moving into their houses!",
    fire_started:
      "Fire! Tap the building to call the bucket brigade. Without help, the residents will rebuild it afterwards.",
    fire_extinguished: "The bucket brigade put out the fire in time.",
    fire_put_out_by_station: "The Fire Station quickly brought the fire under control.",
    building_burned_down: "A building has burned down.",
    fire_rebuilding: "The fire is out. The residents are rebuilding.",
    fish_shortage: "The fish has run out. Check the route to the Fishing Hut or buy fish from the trader.",
    cloth_shortage: "The cloth has run out. Check that the Weaver is getting enough wool.",
    unreachable: "The carts can't reach this workplace. Keep a route to the Trading Post or a market clear.",
    illness_started:
      "Illness is spreading through a neighbourhood. A Physician can help.",
    illness_cured: "The Physician has cured the sick.",
    drought_started:
      "A dry week is passing over the island. For now, the Sheep Farms will provide less wool.",
    drought_ended: "Gentle rain is falling on the pastures. The drought is over.",
    low_treasury:
      "The treasury is running low. Build more houses or adjust your taxes.",
    harbor_1: "Your first workshops are up! Tap “Knowledge” next to the Atlas and use your first insight.",
    harbor_2: "Harbour goal complete: a lively village! Your reward is at the Trading Post.",
    harbor_3: "Harbour goal complete: wool and loom! Your reward is at the Trading Post.",
    harbor_4: "Harbour goal complete: the first Citizens! Your reward is at the Trading Post.",
    harbor_5: "The Lighthouse at the Trading Post is lit! Your harbour town shines far across the sea.",
    order_fulfilled: "The trader has taken your delivery aboard and paid for it.",
  } as Record<string, string>,

  noticeFallback: "News from your town.",

  severity: {
    info: "Note",
    success: "Success",
    warning: "Warning",
    danger: "Danger",
  } satisfies Record<NoticeSeverity, string>,

  ui: {
    gold: "Coins",
    balance: "Balance",
    population: "Residents",
    storage: "Storage",
    demolish: "Demolish",
    buildConfirm: "Build",
    cancel: "Cancel",
    trader: "Trader",
    economy: "Taxes",
    menu: "Menu",
    warehouse: "Storage & economy",
    pause: "Pause",
    resume: "Resume",
    extinguish: "Bucket brigade",
    buy: "Buy",
    sell: "Sell",
    saveNow: "Save now",
    savedToast: "Game saved.",
    newIsland: "Shape a free island",
    discoveries: "Discoveries",
    knowledge: "Knowledge",
    discoveryHint: (points:number) => points === 1 ? "Discoveries · 1 insight" : `Discoveries · ${points} insights`,
    researchFailed: "Check the requirements and your treasury.",
    turn: "Rotate",
    front: "Front",
    left: "Left",
    right: "Right",
    turnLeft: "Rotate left",
    turnRight: "Rotate right",
    standardFace: "Default",
    quayFixed: "The jetty stays by the water.",
    autoFace: "Automatic",
    moveHouse: "Move",
    moveHint: "Choose a new spot. All residents move along for free.",
    moveFailed: "The house can't be moved here right now.",
    direction: ["South", "East", "North", "West"],
    entrance: "Entrance",
    street: "Road access",
    disconnected: "Connect the house to the Trading Post or a market.",
    dirtBonus: "Dirt road · +5 satisfaction",
    stoneBonus: "Paving · +10 satisfaction",
    stone: "Paved Road",
    pavedDesc: "Carts travel fastest here. Pave the whole route to a market or the Trading Post for the full housing bonus.",
    exportSave: "Export saved game",
    importSave: "Load saved game",
    guideTitle: "Quick guide",
    close: "Close",
    show: "Show",
    back: "Back",
  },

  hud: {
    goldTitle: (net: string) => `Coins in the treasury. Balance per tax cycle: ${net}`,
    populationTitle: (p: number, s: number, b: number) =>
      `Residents: ${p} Pioneers, ${s} Settlers, ${b} Citizens`,
    goodTitle: (name: string, have: number, cap: number) => `${name}: ${have} of ${cap} in storage`,
    storageFull: "Storage full",
    speedLabels: {
      0: "Pause",
      1: "Normal speed",
      2: "Double speed",
      3: "Triple speed",
    } as Record<0 | 1 | 2 | 3, string>,
    speedShortcut: (speed: number) => speed === 0 ? "0 or Space" : String(speed),
    speedGroup: "Game speed",
    paused: "Paused",
    traderTitle: (phase: string) => `Free trader: ${phase}`,
    traderDockedBadge: "In harbour",
    harborBook: "Harbour Book",
    menu: "Menu",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    rotateLeft: "Rotate camera left",
    rotateRight: "Rotate camera right",
    tiltUp: "Raise camera",
    tiltDown: "Lower camera",
    closeup: "Toggle close-up view",
    centerKontor: "Go to the Trading Post",
    cameraGroup: "Camera",
    buildDock: "Build menu",
    noticesTitle: "News",
    noticeFocus: "Jump to location",
    shortcutsHint: "Space: pause · Esc: cancel · WASD: camera",
  },

  goals: {
    sectionLabel: "Harbour goal",
    stageOf: (n: number, total: number) => `Goal ${n} of ${total}`,
    titles: [
      "First workshops",
      "A lively village",
      "Wool and loom",
      "The first Citizens",
      "An order for the ship",
    ],
    descs: [
      "Wood for new houses, fish for the families. Carts bring both to the Trading Post.",
      "With fish and a market nearby, 12 people will move in. The Trading Post counts as a market.",
      "The Weaver turns wool into cloth. You can now make plans with the neighbours in the Harbour Council.",
      "Help a family rise to Citizens. You can already research your first ideas in the knowledge tree.",
      "Deliver surplus goods to the trader. The first order lights the Lighthouse.",
    ],
    reward: "Reward up to",
    rewardReceived: "Reward (up to)",
    done: "Complete",
    current: "Current",
    locked: "Later",
    progress: (current: number, target: number) => `${current} of ${target}`,
    collapse: "Collapse goal",
    expand: "Expand goal",
    openBook: "All goals",
    sandboxTitle: "Free play",
    sandboxDesc:
      "Forge tools, bake bread and press cider. A Tavern and a Guildhall will raise your prosperity.",
    lighthouseLit: "Lighthouse lit",
    nextStep: "Next step",
    bottleneck: (good: string) => `Bottleneck: ${lower(good)}`,
  },

  advice: {
    build_woodcutter: () => "Build a Woodcutter at the edge of the woods. More trees bring more wood.",
    build_fishery: () => "Build a Fishing Hut right on the shore.",
    build_house: () => "Build two houses near the Trading Post. It also serves as a market.",
    expand_market: () => "A lot of workplaces share the Trading Post. A Marketplace at the edge of the village sends out three more carts and opens up new building land.",
    build_market: () =>
      "Some houses are outside market range. A Marketplace will supply them.",
    build_sheep_farm: () => "Build a Sheep Farm on an open meadow.",
    build_weaver: () => "Build a Weaver. It turns wool into fine cloth.",
    build_chapel: () => "Settlers would like a Chapel near their houses.",
    build_building: (p: { name: string }) => `Still needed: ${p.name}. Tap “Build ${p.name}”.`,
    under_construction: (p: { name: string }) =>
      `Under construction: ${p.name}. The porters are bringing the materials.`,
    unpause: (p: { name: string }) => `${p.name} is paused. Tap it and resume work.`,
    need_fish: () => "The fish has run out. Another Fishing Hut will help.",
    more_houses: (p: { missing: number }) =>
      `You need ${p.missing} more ${p.missing === 1 ? "resident" : "residents"}. Build more houses.`,
    wait_residents: () => "New residents will move in as long as they have fish and a market.",
    drought_wool: () => "The drought is slowing the sheep down. Wait for rain, and the wool will grow faster again.",
    weaving: () => "The Weaver needs wool. Keep the route to the Sheep Farm and the Trading Post clear.",
    house_fill: (p: { current: number; target: number }) =>
      `A house needs ${p.target} residents to rise (now ${p.current}).`,
    raise_satisfaction: (p: { current: number; target: number }) =>
      `Satisfaction is ${p.current}%, and ${p.target}% is needed. Lower the taxes or meet every need.`,
    sparse_wool: () => "The pastures here give 30% less wool. A second Sheep Farm will keep the Weaver supplied.",
    need_cloth: () => "Settlers need cloth. Keep the Sheep Farm and the Weaver running.",
    need_good: (p: { good: string }) => `There is a shortage of ${lower(p.good)} in storage. “Storage & economy” shows where the chain is stuck.`,
    need_wood: (p: { missing: number }) => `You need ${p.missing} more wood in storage for the upgrade.`,
    need_tools: (p: { missing: number }) =>
      `Buy ${p.missing} more ${p.missing === 1 ? "tool" : "tools"} from the trader for the upgrade.`,
    upgrading: (p: { pct: number }) => `A house is rising right now (${p.pct}%).`,
    first_settlers: () =>
      "Pioneers must rise to Settlers first. Full houses with fish and a market will do it.",
    skip_order: (good: string) => `Better keep your ${lower(good)} for the island. You can skip this order at no cost. The next visit brings a new one.`,
    buy_material: (good: string, n: number) => `You need more ${lower(good)} to keep building. Buy ${n} from the trader.`,
    wait_material: (good: string) => `You need more ${lower(good)} to build. Stock up when the trader next visits.`,
    stock_arriving: (good: string) => `The cart is bringing ${lower(good)} to storage. Wait a moment for the delivery.`,
    input_arriving: (good: string, name: string) => `${name} is waiting for ${lower(good)}. The delivery is already on its way.`,
    input_wait: (good: string, name: string) => `There is ${lower(good)} in storage. The next free cart will take some to “${name}”.`,
    pickup: (good: string, name: string) => `“${name}” has ${lower(good)} ready. Wait a moment for collection.`,
    blocked_pickup: (good: string, name: string) => `“${name}” has ${lower(good)} that no cart can collect. Clear a route to a market or build a Marketplace closer by.`,
    processing: (good: string, name: string) => `${name} is busy making ${lower(good)}. Wait for the next delivery.`,
    blocked_supply: (name: string) => `No cart can reach “${name}”. Clear a route to a market or build a Marketplace closer by.`,
    prepareExpansion: (additions: string[]) =>
      `Add ${workshopList.format(additions)} first to keep building materials in reserve for fishing and weaving.`,
    capacity: (good: string, residents: number, additions: string[]) => {
      const needs = workshopList.format(additions);
      const people = quantity(residents, "resident", "residents");
      if (good === "fish") return `To feed ${people}, add ${needs} on the shore.`;
      if (good === "cloth") return `To clothe ${people}, add ${needs}.`;
      if (good === "wood" || good === "tools") return `For building materials, add ${needs}.`;
      return `To serve ${people}, add ${needs}.`;
    },
    workshopCount: (type: BuildingType, name: string, n: number) => quantity(n, name, workshopPlurals[type] ?? name),
    capacityCount: (name: string, count: number, target: number) =>
      `${name} · ${count} built or planned, ${target} needed`,
    capacity_lack: (missing: number, what: string, name: string, _type: string) => `You need ${formatNumber(missing)} more ${unit(missing, what)} for one ${name}.`,
    wait_gold: () => "You don't have enough coins to build. Check in the treasury whether taxes cover the upkeep.",
    festival_wait: () => "Everything is ready. On the next festival day, the families will share three loaves of bread and three jugs of cider.",
    deliver_order: (p: { good: string; amount: number; gold: string }) =>
      `The trader is waiting: deliver ${p.amount} ${unit(p.amount, p.good)} for ${p.gold} coins.`,
    await_trader: (p: { time: string }) =>
      `The ship arrives in ${p.time}. Then you will see what the trader needs.`,
    order_done: () => "Order complete. The reward follows right away.",
    resume_play: () => "Goal reached. Tap 1× to play on and collect your reward.",
    sandbox: () => "Every ship's visit brings a new order. You can read your chronicle in the Harbour Book.",
    first_batch: (p: { name: string }) => `Wait for the first delivery. Check “${p.name}” to see if any raw materials are missing.`,
    tavern_homes: () => "The Tavern has no neighbours yet. Build a house close to it.",
    guildhall_homes: () => "The Guildhall doesn't reach anyone yet. Build a house close to it.",
    festival_houses: (p: {count:number;target:number}) => `Build houses for the first Town Festival. So far, ${p.count} of ${p.target} houses are in range of a Tavern or Guildhall.`,
    prosperity_next: (p: { name: string }) =>
      `A good building to add next: ${p.name}.`,
    prosperity_goods: () =>
      "Your Tavern or Guildhall is ready. Keep bread and cider in storage, and the prosperity bonus will flow.",
    prosperity_flowing: (p: { bonus: number }) =>
      `Your houses bring in ${p.bonus} extra ${p.bonus === 1 ? "coin" : "coins"} per tax cycle before the families' share.`,
  },

  adviceActions: {
    build: (name: string) => `Build ${name}`,
    trader: "Go to the trader",
    book: "Harbour Book",
    treasury: "Taxes",
    economy: "Go to storage",
    focus: "Show",
  },

  placement: {
    pickSpot: (name: string) => `${name}: tap a building spot.`,
    pickDemolish: "Tap the building you want to remove.",
    readyToBuild: (name: string) => `Build ${name} here?`,
    confirmHint: "You only pay once you confirm.",
    demolishQuestion: (name: string) => `Demolish ${name}?`,
    demolishRefund: (wood: number) => (wood > 0 ? `You get ${wood} wood back.` : "You get no materials back."),
    demolishResidents: (n: number) => n === 1 ? "1 resident will lose their home." : `${n} residents will lose their home.`,
    nothingToDemolish: "There is nothing here to demolish.",
    kontorStays: "The Trading Post stays. It is the heart of your harbour.",
    missing: (amount: number) => `${amount} short`,
    keepBuilding: "Built! Choose the next spot or tap a building to open it.",
  },

  preview: {
    forest_yield: (p: { pct: number }) => `Forest yield here: ${p.pct}%`,
    forest_yield_hint: () => "There are more trees deeper in the woods. They bring more wood.",
    fishery_coast: () => "Shore found. The fishers can reach the sea.",
    house_market_ok: () => "Within range of a market. Residents will be supplied.",
    house_no_market: () => "No market in range. Nobody will want to move in here.",
    house_needs_fish: () => "There is no fish yet. Build a Fishing Hut soon.",
    covers_houses: (p: { count: number; fresh: number }) =>
      p.count === 0
        ? "Doesn't reach any houses here yet."
        : p.fresh > 0
          ? p.count === 1 ? "Serves one more house." : `Reaches ${p.count} houses, ${p.fresh} of them newly served.`
          : p.count === 1 ? "Reaches one house that is already served." : `Reaches ${p.count} houses (all already served).`,
    market_storage: (p: { bonus: number }) => `Extends your building land and adds ${p.bonus} storage.`,
    drought_now: () => "There is a drought right now. Fields and pastures will yield less for a while.",
    weaver_needs_wool: () => "No Sheep Farm yet. Without wool, the loom stands still.",
    needs_input: (p: { good: string; producer: string }) =>
      `Nothing supplies ${lower(p.good)} yet. Build this too: ${p.producer}.`,
    prosperity_goods: () => "With bread and cider in storage, the houses it serves pay a prosperity bonus.",
    road_speed: () => "Carts travel twice as fast on roads.",
  },

  inspector: {
    close: "Close inspector",
    underConstruction: "Under construction",
    constructionProgress: "Construction progress",
    carriersOnTheWay: "Porters are bringing the materials.",
    residents: "Residents",
    satisfaction: "Satisfaction",
    nextTier: (tier: string) => `Rise to ${tier}`,
    topTier: "The Citizens have reached the highest level.",
    upgradeProgress: "Upgrade",
    materials: "Upgrade materials",
    checklist: {
      residents: (c: number, t: number) => `House fully occupied (${c}/${t})`,
      market: "Market in range",
      chapel: "Chapel in range",
      good: (good: string) => `${good} in storage`,
      satisfaction: (c: number, t: number) => `Satisfaction ${c}% (needs ${t}%)`,
    },
    coverage: "Services",
    territory: "Building area",
    coverageItems: {
      market: "Market",
      chapel: "Chapel",
      fire_station: "Fire Station",
      healer: "Physician",
      tavern: "Tavern",
      guildhall: "Guildhall",
      school: "School",
    },
    sick: "Ill",
    healthy: "Healthy",
    produces: "Produces",
    efficiency: "Efficiency",
    output: "Ready to collect",
    input: (good: string) => `${good} supply`,
    inputValue: (have: number, cap: number) => `${have} / ${cap}`,
    rate: "Output",
    rateValue: (perMinute: string) => `≈ ${perMinute} per minute`,
    stock: (good: string) => `${good} in storage`,
    prosperityTitle: "Prosperity",
    prosperityBonus: "Bonus before families' share",
    prosperityNote:
      "Houses in range pay one bonus for bread and another for cider in storage. Citizens pay the most.",
    prosperityMissing: (goods: string[]) => `Missing from storage: ${goods.map(lower).join(" and ")}. Without these goods there is no bonus.`,
    openEconomy: "Storage & economy",
    upkeep: "Upkeep",
    upkeepValue: (n: number) => `${n.toLocaleString("en-GB", {maximumFractionDigits: 1})} ${n === 1 ? "coin" : "coins"}`,
    radius: "Range",
    radiusValue: (n: number) => n === 1 ? "1 tile" : `${n} tiles`,
    housesInRange: "Houses in range",
    forestYield: "Forest yield",
    pause: "Pause",
    resume: "Resume work",
    extinguish: (cost: number) => `Bucket brigade (${cost} coins)`,
    demolish: "Demolish",
    confirmDemolish: "Yes, demolish",
    keep: "Keep",
    onFire: "On fire",
    paused: "Paused",
    kontorNote: "The trader docks here. The Trading Post supplies every house nearby.",
    kontorRange: "Market range",
  },

  production: {
    constructing: "Under construction",
    paused: "Paused. Tap “Resume work”.",
    on_fire: "On fire! Work has stopped.",
    storage_full: (good: string) => `Storage is full of ${lower(good)}. Sell to the trader or build a Marketplace.`,
    unreachable: "No cart can get here. Leave a path to the Trading Post clear or build a Marketplace nearby.",
    awaiting_pickup: "The goods are ready to collect. Carts make better progress on dirt roads.",
    no_input_stock: (good: string) => `No ${lower(good)} in storage. The workshop is waiting.`,
    awaiting_input: (good: string) => `There is ${lower(good)} in storage. The workshop is waiting for a free cart.`,
    incoming_input: (good: string) => `A cart carrying ${lower(good)} is already on its way.`,
    few_trees: "Few trees nearby. A spot deeper in the woods would yield more.",
    drought: (good: string) => `Drought: less ${lower(good)} for now.`,
    working: "Working steadily.",
  },

  trade: {
    title: "Free trader",
    status: (phase: string) => phase,
    arrivesIn: (time: string) => `Arrives in ${time}`,
    departsIn: (time: string) => `Departs in ${time}`,
    leavingNow: "Sailing away",
    orderTitle: "Delivery order",
    orderText: (amount: number, good: string, gold: string) =>
      `${amount} ${unit(amount, good)} for ${gold} coins`,
    orderDeliver: "Hand over delivery",
    orderFulfilled: "Delivery paid. The next visit brings a new order.",
    orderNeedMore: (missing: number, good: string) => `You need ${missing} more ${unit(missing, good)}.`,
    orderWaitDock: "You can deliver once the ship is docked at the Trading Post.",
    orderNone: "The trader will bring an order on the next visit.",
    goods: "Goods",
    colGood: "Good",
    colYours: "Your storage",
    colShip: "Ship",
    colTrade: "Trade",
    buyPlain: "Buy",
    sellPlain: "Sell",
    usedBy: (names: string) => `Raw material for ${names}`,
    keepForWorkshops:
      "One of your workshops needs the goods marked “Raw material”. If you sell them, it will stand still.",
    buy: (qty: number, cost: string) => `Buy ${qty} · ${cost}`,
    sell: (qty: number, gain: string) => `Sell ${qty} · +${gain}`,
    reasons: {
      trader_away: "The ship is not at the Trading Post.",
      ship_empty: "The ship has none left.",
      storage_full: "Your storage is full.",
      not_enough_gold: "Not enough coins.",
      not_enough_goods: "Not enough goods in storage.",
    },
    notDocked: "You can trade once the ship is docked at the Trading Post.",
    pausedNote: "Time stands still while this window is open.",
  },

  book: {
    title: "Harbour Book",
    tabs: {
      goals: "Goals",
      treasury: "Treasury",
      chronicle: "Chronicle",
    },
    goalsIntro: "Five steps to a shining harbour town. Each reward is paid once, right away.",
    share: "Returned to the families",
    shareHint: "The treasury keeps all of the first 50 coins of surplus. Of the rest, 90% goes back to the families. Trade income and festival gifts are all yours.",
    treasuryIntro: "Taxes bring in coins but cost satisfaction.",
    income: "Taxes",
    upkeep: "Upkeep",
    net: "Balance per cycle",
    taxRate: "Tax rate",
    stats: "Statistics",
    statLabels: {
      population: "Residents",
      peakPopulation: "Peak population",
      buildings: "Buildings",
      upgrades: (count: number) => count === 1 ? "House upgrade" : "House upgrades",
      trades: (count: number) => count === 1 ? "Trade" : "Trades",
      contracts: (count: number) => count === 1 ? "Completed order" : "Completed orders",
      deliveries: (count: number) => count === 1 ? "Porter delivery" : "Porter deliveries",
      fires: (count: number) => count === 1 ? "Fire put out" : "Fires put out",
      playtime: "Play time",
    },
    playtime: (minutes: number) => `${minutes} min`,
    log: "Logbook",
    lighthousePending: "After the fifth goal, a Lighthouse will be lit at the Trading Post.",
    logEmpty: "No entries yet.",
  },

  menu: {
    title: "Menu",
    performance: "Performance overlay",
    renderFailed: "The island view stopped working. The game is paused.",
    retryView: "Restore island view",
    modes: { off: "Off", fps: "FPS", bar: "Bar", details: "Details" },
    frame: "Frame",
    loop: "CPU",
    draws: "Draws",
    tris: "Tris",
    crowd: "Crowd",
    submit: "GPU",
    overlayHint: "Tap the gauge button in the top bar or press F8 to cycle Off, FPS, Bar, and Details live in game.",
    newIslandQuestion: "Settle this island? It replaces your current saved game on the free island. The five Atlas islands and your travelling town will be kept.",
    newIslandConfirm: "Settle island",
    controls: "Controls",
    economy: "Storage & economy",
    guide: [
      ["Camera", "Drag with one finger. Pinch or twist with two fingers, or hold plus, minus or a turn arrow. Tap the compass for camera controls. On a computer, use WASD, Q/E and the mouse wheel."],
      ["Building", "Choose a building. Green rings mark good spots. “Show a spot” gives you a suggestion. Confirm with “Build”."],
      ["Rotating", "Choose a building spot or tap a building. Rotate it with “Left” and “Right”, or with R and Shift + R. On the shore, the jetty stays by the water."],
      ["Houses", "An entrance turns to face the nearest road. Tap the house to rotate it or move it for free. “Automatic” makes it follow the road again."],
      ["Discoveries", "Your first harbour goal earns you an insight. Tap “Knowledge” by the Atlas and choose what the town should learn."],
      ["Paving", "An unbroken road to the Trading Post or a market gives a house 5 points of satisfaction. A fully paved route gives 10."],
      ["Roads", "Choose “Road”. Tap a start and a destination. You can tap buildings too. Check the price and tap “Build road”."],
      ["Trades", "How does grain become bread? Tap the storage button at the top. It shows the delivery routes and what your workshops are missing."],
      ["Rising", "Full houses with fish and a market become Settlers. With cloth and a Chapel, they become Citizens."],
      ["Protection", "A Fire Station and a Physician protect your neighbourhoods from fire and illness."],
      ["Prosperity", "After the Lighthouse: bake bread and press cider, and the Tavern and Guildhall will bring bonus coins."],
      ["Keys", "Space pauses and resumes the island. 0 pauses, 1 to 3 set the speed. Esc cancels, Enter confirms."],
    ] as Array<[string, string]>,
  },

  economy: {
    title: "Storage & economy",
    intro: "What your harbour stores, makes and needs, at a glance.",
    stockTitle: "Stock",
    stockCap: (cap: number) => `${cap} of each good`,
    stockHint: "Every Marketplace adds storage.",
    full: "Full",
    empty: "Empty",
    madeBy: (names: string) => `From ${names}`,
    usedBy: (names: string) => `For ${names}`,
    residents: "Residents",
    prosperityUse: "Prosperity",
    buildMaterial: "Building material",
    chainsTitle: "Production chains",
    chainsIntro: "From left to right: from raw material to finished goods.",
    projectDemand: (good: string, total: number, missing: number, construction: number) => {
      if (!total) return `Current plans need no ${lower(good)}.`;
      const stock = missing ? `${formatNumber(missing)} short in storage` : "enough in storage";
      return `${formatNumber(total)} ${unit(total, good)} · ${formatNumber(construction)} for suggested buildings, ${formatNumber(total - construction)} for home upgrades · ${stock}`;
    },
    guestDemand: (good: "bread" | "cider", people: number, daily: number, festivals: number) => people
      ? `Daily needs of ${quantity(people, "guest", "guests")} · ${formatNumber(daily)} ${good === "bread" ? "loaves" : "jugs of cider"}${festivals ? `, including ${festivals} for Town Festivals` : ""}`
      : "No residents served by Taverns or Guildhalls yet.",
    dailyDemand: (good: "cloth" | "fish", people: number, daily: number) => people
      ? `Daily needs of ${quantity(people, "resident", "residents")} · ${formatNumber(daily)} ${good === "cloth" ? "bolts of cloth" : "meals"}`
      : good === "cloth" ? "No residents need cloth yet." : "No residents to feed yet.",
    chainNames: {
      wood: "Wood",
      fish: "Fish",
      cloth: "Cloth",
      tools: "Tools",
      bread: "Bread",
      cider: "Cider",
    },
    chainPurpose: {
      wood: "Building material for every building and every upgrade.",
      fish: "Staple food for all residents.",
      cloth: "Needed by Settlers and Citizens.",
      tools: "Building material for larger buildings. Saves buying from the trader.",
      bread: "For prosperity in the Tavern and Guildhall.",
      cider: "For prosperity in the Tavern and Guildhall.",
    },
    chainState: {
      running: "Running",
      stalled: "Stalled",
      building: "Under construction",
      missing: "Missing",
    },
    working: (n: number) => (n === 1 ? "1 working" : `${n} working`),
    blocked: (n: number) => (n === 1 ? "1 stalled" : `${n} stalled`),
    constructing: (n: number) => `${n} under construction`,
    notBuilt: "Not built yet",
    rate: (perMinute: string) => `≈ ${perMinute}/min`,
    build: (name: string) => `Build ${name}`,
    servicesTitle: "Market & services",
    servicesIntro: "How many of your houses each service reaches.",
    coverage: (covered: number, total: number) => `${covered} of ${total} houses`,
    serviceBenefit: {
      market: "Supplies houses with goods. Extends storage and building land.",
      chapel: "Settlers need it to rise to Citizens.",
      fire_station: "Puts out nearby fires on its own.",
      healer: "Cures illness. Houses with illness pay only half their taxes.",
      tavern: "Prosperity bonus for houses in range.",
      guildhall: "Strong prosperity bonus, especially for Citizens.",
    },
    marketLabel: "Market or Trading Post",
    prosperityTitle: "Prosperity",
    prosperityIntro:
      "Houses in range of a Tavern or Guildhall pay extra coins: once for bread and once for cider in storage. Once there are four houses, the innkeepers set aside three loaves of bread and three jugs of cider in storage for the first festival. After that, the town only celebrates with surplus goods.",
    prosperityGross: "Prosperity (gross)",
    prosperityBonus: (n: number) => `+${n} ${n === 1 ? "coin" : "coins"} per tax cycle before the families' share`,
    prosperityNone: "No bonus yet",
    prosperityStock: (good: string, ok: boolean) => (ok ? `${good} in storage` : `No ${lower(good)}`),
    tavernHouses: (n: number) => (n === 1 ? "1 house near a Tavern" : `${n} houses near a Tavern`),
    guildhallHouses: (n: number) => (n === 1 ? "1 house near the Guildhall" : `${n} houses near the Guildhall`),
    festivalNotice: (gold: number) => `Town Festival! The guests give the town ${formatNumber(gold)} ${gold === 1 ? "coin" : "coins"}.`,
    festivals: (n: number) => (n === 1 ? "1 Town Festival celebrated" : `${n} Town Festivals celebrated`),
    goalTitle: "Beyond the Lighthouse",
    goalIntroLit: "The Lighthouse is lit. Now your town can grow into a prosperous Hafenkrone.",
    goalIntroPending: "There is more to do after the Lighthouse. You can start building for it now.",
    goalSteps: {
      tools: "Forge your own tools",
      bread: "Bake your own bread",
      cider: "Press cider",
      tavern: "A Tavern serves houses",
      guildhall: "A Guildhall crowns the town",
    },
    goalDone: "Your Hafenkrone is complete. Every further house in range raises the bonus.",
    goalProgress: (done: number, total: number) => `${done} of ${total}`,
    missingTitle: "Still missing",
    missingIntro: "These buildings aren't on your island yet. Tap “Build” and choose a spot.",
    missingNone: "Your island has at least one of every building.",
    needsFirst: (name: string) => `Needs supplies from: ${name}`,
  },

  celebration: {
    title: "The Lighthouse is shining!",
    lead: "All five harbour goals are complete. A beacon now burns above your Trading Post and guides ships safely home.",
    statsTitle: "Your harbour town",
    continue: "Keep building",
    sandboxNote: "The game goes on. Every ship's visit brings a new order.",
  },

  toasts: {
    newYear: (year: number) => `Welcome to year ${year} of the Harbour Age!`,
    saved: "Game saved.",
    saveFailed: "Saving failed. Export your saved game as a file from the menu.",
    exported: "Saved game exported.",
    importInvalid: "This file is not a valid Hafenkrone saved game.",
    imported: "Saved game loaded!",
    newIsland: "A new island awaits you!",
    extinguishNoGold: "Not enough coins for the bucket brigade.",
    tradeFailed: {
      trader_away: "The ship is not at the Trading Post.",
      ship_empty: "The ship has none left.",
      not_enough_gold: "Not enough coins.",
      not_enough_goods: "Not enough goods available.",
      storage_full: "Your storage is full. Build another Marketplace.",
    } as Record<string, string>,
    orderFailed: "The order can't be completed right now.",
    paused: "Paused",
    resumed: "On we go",
  },
};

/** Reward summary appended to harbor goal notices ("150 coins, 10 wood, 2 tools"). */
function rewardSuffix(params: Record<string, string | number> | undefined): string {
  if (!params) return "";
  const parts: string[] = [];
  const gold = Number(params.gold ?? 0);
  const wood = Number(params.wood ?? 0);
  const tools = Number(params.tools ?? 0);
  if (gold > 0) parts.push(`${formatNumber(gold)} ${unit(gold, DE.ui.gold)}`);
  if (wood > 0) parts.push(`${wood} ${unit(wood, DE.goods.wood)}`);
  if (tools > 0) parts.push(`${tools} ${unit(tools, DE.goods.tools)}`);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

export function formatNotice(code: string, params?: Record<string, string | number>): string {
  if (code === "trader_rules") return tradeNotice(DE.goods, params, formatSigned(Number(params?.gold ?? 0)), formatNumber);
  if (code === "festival") return DE.economy.festivalNotice(Number(params?.gold ?? 0));
  const text = Object.hasOwn(DE.notices, code) ? DE.notices[code]! : DE.noticeFallback;
  return code.startsWith("harbor_") ? `${text}${rewardSuffix(params)}` : text;
}
