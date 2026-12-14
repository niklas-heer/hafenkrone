import type {
  BuildingType,
  CitizenTier,
  GoodType,
  NoticeSeverity,
  PlacementError,
  TaxLevel,
  TraderPhase,
} from "../engine/types.ts";

const NUMBER_FORMAT = new Intl.NumberFormat("de-DE");

/** German number formatting with thousands separators (2.400). */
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
  if (seconds < 5) return "gerade eben";
  if (seconds < 60) return `vor ${Math.floor(seconds / 5) * 5} s`;
  const minutes = Math.floor(seconds / 60);
  return `vor ${minutes} min`;
}

export const DE = {
  appTitle: "Hafenkrone",
  goods: {
    wood: "Holz",
    tools: "Werkzeug",
    fish: "Fisch",
    wool: "Wolle",
    cloth: "Stoff",
  } satisfies Record<GoodType, string>,

  /** Legacy emoji markers, kept for other modules. The HUD uses SVG icons. */
  goodIcons: {
    wood: "🪵",
    tools: "🔨",
    fish: "🐟",
    wool: "🐑",
    cloth: "🧵",
  } satisfies Record<GoodType, string>,

  tiers: {
    1: "Pioniere",
    2: "Siedler",
    3: "Bürger",
  } satisfies Record<CitizenTier, string>,

  /** Singular house label per tier, used in the inspector. */
  tierHouse: {
    1: "Pionierhaus",
    2: "Siedlerhaus",
    3: "Bürgerhaus",
  } satisfies Record<CitizenTier, string>,

  taxes: {
    low: "Niedrig",
    normal: "Mittel",
    high: "Hoch",
  } satisfies Record<TaxLevel, string>,

  taxEffects: {
    low: "Zufriedenere Bewohner, weniger Einnahmen",
    normal: "Ausgewogen",
    high: "Mehr Taler, aber unzufriedene Bewohner",
  } satisfies Record<TaxLevel, string>,

  buildings: {
    kontor: {
      name: "Kontor",
      short: "Kontor",
      desc: "Dein Hafenlager. Hier legt der freie Händler an und Marktkarren sammeln Waren.",
    },
    road: {
      name: "Feldweg",
      short: "Weg",
      desc: "Verbindet Betriebe mit Marktplatz und Kontor. Karren fahren doppelt so schnell.",
    },
    house: {
      name: "Wohnhaus",
      short: "Haus",
      desc: "Bietet Pionieren ein Zuhause. Bei gedeckten Bedürfnissen steigt es zu Siedlern und Bürgern auf.",
    },
    woodcutter: {
      name: "Holzfäller",
      short: "Holz",
      desc: "Schlägt Holz in nahen Wäldern. Am ergiebigsten neben vielen Bäumen.",
    },
    fishery: {
      name: "Fischerhütte",
      short: "Fisch",
      desc: "Muss direkt am Ufer stehen. Versorgt alle Bewohner mit frischem Fisch.",
    },
    sheep_farm: {
      name: "Schaffarm",
      short: "Schafe",
      desc: "Liefert Wolle auf grünen Weiden. Empfindlich bei Trockenheit.",
    },
    weaver: {
      name: "Weberei",
      short: "Weberei",
      desc: "Verarbeitet Wolle aus dem Lager zu feinem Stoff für Siedler und Bürger.",
    },
    market: {
      name: "Marktplatz",
      short: "Markt",
      desc: "Erweitert dein Bauland, erhöht das Lager und sendet eigene Marktkarren aus.",
    },
    chapel: {
      name: "Kapelle",
      short: "Kapelle",
      desc: "Schenkt Gemeinschaft und Glauben. Voraussetzung für den Aufstieg zu Bürgern.",
    },
    fire_station: {
      name: "Feuerwache",
      short: "Feuerwache",
      desc: "Schützt umliegende Gebäude und löscht Brände automatisch.",
    },
    healer: {
      name: "Medicus",
      short: "Medicus",
      desc: "Heilt Krankheiten in der Nachbarschaft und hält die Siedlung gesund.",
    },
  } satisfies Record<BuildingType, { name: string; short: string; desc: string }>,

  placementErrors: {
    out_of_bounds: "Außerhalb der Karte.",
    occupied: "Dieses Feld ist bereits bebaut.",
    invalid_terrain: "Hier lässt sich nicht bauen (Wasser).",
    needs_coast: "Muss direkt am Ufer neben Wasser stehen.",
    outside_territory: "Außerhalb des Einflussbereichs. Baue erst einen Marktplatz.",
    not_enough_gold: "Nicht genügend Taler in der Schatzkammer.",
    not_enough_wood: "Es fehlt an Holz im Lager.",
    not_enough_tools: "Es fehlt an Werkzeug! Kaufe beim freien Händler nach.",
    cannot_build_type: "Dieses Gebäude kann nicht gebaut werden.",
  } satisfies Record<PlacementError, string>,

  traderPhases: {
    away: "Auf hoher See",
    approaching: "Läuft den Hafen an",
    docked: "Liegt am Kontor",
    departing: "Legt wieder ab",
  } satisfies Record<TraderPhase, string>,

  notices: {
    welcome:
      "Willkommen auf Hafenkrone! Lass zwischen den Häusern Platz für die Karren. Auf Feldwegen sind sie doppelt so schnell.",
    trader_arrived:
      "Ein freier Händler hat am Kontor festgemacht! Tippe auf das Schiff oder „Händler“, um zu handeln.",
    trader_departed: "Der freie Händler setzt die Segel und kehrt bald wieder zurück.",
    upgrade_settlers: "Freudige Kunde: Ein Wohnhaus ist zu Siedlern aufgestiegen!",
    upgrade_citizens: "Die Stadt blüht auf: Neue Bürger beziehen ihre Häuser!",
    fire_started:
      "Feuer! Tippe auf das Gebäude, um die Eimerkette zu rufen. Ohne Hilfe bauen die Bewohner es danach wieder auf.",
    fire_extinguished: "Die Eimerkette hat den Brand rechtzeitig gelöscht.",
    fire_put_out_by_station: "Die Feuerwache hat den Brand rasch unter Kontrolle gebracht.",
    building_burned_down: "Ein Gebäude ist abgebrannt.",
    fire_rebuilding: "Das Feuer ist aus. Die Bewohner bauen das Gebäude wieder auf.",
    fish_shortage: "Der Fisch ist aufgebraucht. Prüfe den Weg zur Fischerhütte oder kaufe Fisch beim Händler.",
    cloth_shortage: "Der Stoff ist aufgebraucht. Sieh nach, ob die Weberei genug Wolle bekommt.",
    unreachable: "Die Karren erreichen diesen Betrieb nicht. Halte einen Weg zum Kontor oder zum Markt frei.",
    illness_started:
      "In einem Wohnviertel breitet sich eine Krankheit aus. Ein Medicus schafft Abhilfe.",
    illness_cured: "Der Medicus hat die Kranken erfolgreich geheilt.",
    drought_started:
      "Eine trockene Woche zieht über die Insel. Die Schaffarmen liefern vorübergehend weniger Wolle.",
    drought_ended: "Sanfter Regen fällt auf die Weiden. Die Trockenheit ist vorbei.",
    low_treasury:
      "Die Schatzkammer leert sich. Baue mehr Wohnhäuser oder passe die Steuern an.",
    harbor_1: "Hafenziel erfüllt: Erste Werkstätten! Die Belohnung liegt im Kontor.",
    harbor_2: "Hafenziel erfüllt: Ein lebendiges Dorf! Die Belohnung liegt im Kontor.",
    harbor_3: "Hafenziel erfüllt: Wolle und Webstuhl! Die Belohnung liegt im Kontor.",
    harbor_4: "Hafenziel erfüllt: Die ersten Bürger! Die Belohnung liegt im Kontor.",
    harbor_5: "Der Leuchtturm am Kontor ist entzündet! Deine Hafenstadt strahlt weit übers Meer.",
    order_fulfilled: "Der Händler hat deine Lieferung an Bord genommen und bezahlt.",
  } as Record<string, string>,

  noticeFallback: "Neuigkeiten aus deiner Stadt.",

  severity: {
    info: "Hinweis",
    success: "Erfolg",
    warning: "Warnung",
    danger: "Gefahr",
  } satisfies Record<NoticeSeverity, string>,

  ui: {
    gold: "Taler",
    balance: "Bilanz",
    population: "Bewohner",
    storage: "Lager",
    demolish: "Abriss",
    buildConfirm: "Bauen",
    cancel: "Abbrechen",
    trader: "Händler",
    economy: "Steuern",
    menu: "Menü",
    soundOn: "Ton an",
    soundOff: "Ton aus",
    pause: "Pause",
    resume: "Weiter",
    extinguish: "Eimerkette",
    buy: "Kaufen",
    sell: "Verkaufen",
    saveNow: "Jetzt speichern",
    savedToast: "Spielstand gesichert.",
    newIsland: "Neue Insel beginnen",
    exportSave: "Spielstand exportieren",
    importSave: "Spielstand laden",
    guideTitle: "Kurzanleitung",
    close: "Schließen",
    show: "Zeigen",
    back: "Zurück",
  },

  hud: {
    goldTitle: (net: string) => `Taler in der Schatzkammer. Bilanz je Steuerzyklus: ${net}`,
    populationTitle: (p: number, s: number, b: number) =>
      `Bewohner: ${p} Pioniere, ${s} Siedler, ${b} Bürger`,
    goodTitle: (name: string, have: number, cap: number) => `${name}: ${have} von ${cap} im Lager`,
    storageFull: "Lager voll",
    speedLabels: {
      0: "Pause",
      1: "Normale Geschwindigkeit",
      2: "Schnell",
      3: "Sehr schnell",
    } as Record<0 | 1 | 2 | 3, string>,
    speedGroup: "Spielgeschwindigkeit",
    paused: "Pausiert",
    traderTitle: (phase: string) => `Freier Händler: ${phase}`,
    traderDockedBadge: "Im Hafen",
    harborBook: "Hafenbuch",
    menu: "Menü",
    zoomIn: "Heranzoomen",
    zoomOut: "Herauszoomen",
    rotateLeft: "Kamera links drehen",
    rotateRight: "Kamera rechts drehen",
    closeup: "Nahansicht umschalten",
    centerKontor: "Zum Kontor",
    cameraGroup: "Kamera",
    buildDock: "Baumenü",
    noticesTitle: "Neuigkeiten",
    noticeFocus: "Zur Stelle springen",
    shortcutsHint: "Leertaste: Pause · Esc: Abbrechen · WASD: Kamera",
  },

  goals: {
    sectionLabel: "Hafenziel",
    stageOf: (n: number, total: number) => `Ziel ${n} von ${total}`,
    titles: [
      "Erste Werkstätten",
      "Ein lebendiges Dorf",
      "Wolle und Webstuhl",
      "Die ersten Bürger",
      "Ein Auftrag für das Schiff",
    ],
    descs: [
      "Nimm einen Holzfäller und eine Fischerhütte in Betrieb.",
      "Lass 12 Bewohner auf deiner Insel leben.",
      "Betreibe Schaffarm und Weberei und lagere einen Ballen Stoff.",
      "Lass ein Wohnhaus zu Bürgern aufsteigen.",
      "Erfülle einen Lieferauftrag des freien Händlers.",
    ],
    reward: "Lohn bis zu",
    rewardReceived: "Belohnung (bis zu)",
    done: "Erfüllt",
    current: "Aktuell",
    locked: "Später",
    progress: (current: number, target: number) => `${current} von ${target}`,
    collapse: "Ziel einklappen",
    expand: "Ziel ausklappen",
    openBook: "Alle Ziele",
    sandboxTitle: "Freies Spiel",
    sandboxDesc:
      "Deine Stadt wächst weiter. Mit jedem Schiff kommt ein neuer Auftrag.",
    lighthouseLit: "Leuchtturm entzündet",
    nextStep: "Nächster Schritt",
  },

  advice: {
    build_woodcutter: () => "Baue einen Holzfäller am Waldrand. Viele Bäume bringen mehr Holz.",
    build_fishery: () => "Baue eine Fischerhütte direkt am Ufer.",
    build_house: () => "Baue zwei Wohnhäuser nahe am Kontor. Es dient auch als Markt.",
    build_market: () =>
      "Einige Häuser liegen außerhalb der Marktreichweite. Ein Marktplatz versorgt sie.",
    build_sheep_farm: () => "Baue eine Schaffarm auf einer freien Wiese.",
    build_weaver: () => "Baue eine Weberei. Sie macht aus Wolle feinen Stoff.",
    build_chapel: () => "Siedler wünschen sich eine Kapelle in der Nähe ihrer Häuser.",
    under_construction: (p: { name: string }) =>
      `${p.name} wird gerade gebaut. Die Träger bringen das Material.`,
    unpause: (p: { name: string }) => `${p.name} ist pausiert. Tippe darauf und setze die Arbeit fort.`,
    need_fish: () => "Der Fisch ist aus. Eine weitere Fischerhütte hilft.",
    more_houses: (p: { missing: number }) =>
      `Noch ${p.missing} Bewohner fehlen. Baue weitere Wohnhäuser.`,
    wait_residents: () => "Neue Bewohner ziehen ein, solange Fisch und Markt vorhanden sind.",
    drought_wool: () => "Bei Trockenheit geben die Schafe weniger Wolle. Warte auf Regen oder baue eine zweite Farm.",
    weaving: () => "Die Weberei braucht Wolle. Halte den Weg zur Schaffarm und zum Kontor frei.",
    house_fill: (p: { current: number; target: number }) =>
      `Ein Haus braucht ${p.target} Bewohner zum Aufstieg (jetzt ${p.current}).`,
    raise_satisfaction: (p: { current: number; target: number }) =>
      `Zufriedenheit ${p.current} %, nötig sind ${p.target} %. Senke die Steuern oder decke alle Bedürfnisse.`,
    need_cloth: () => "Siedler brauchen Stoff. Halte Schaffarm und Weberei in Gang.",
    need_wood: (p: { missing: number }) => `Für den Aufstieg fehlen ${p.missing} Holz im Lager.`,
    need_tools: (p: { missing: number }) =>
      `Kaufe beim Händler noch ${p.missing} Werkzeug für den Aufstieg.`,
    upgrading: (p: { pct: number }) => `Ein Haus steigt gerade auf (${p.pct} %).`,
    first_settlers: () =>
      "Zuerst müssen Pioniere zu Siedlern aufsteigen. Volle Häuser mit Fisch und Markt schaffen das.",
    gather_order: (p: { good: string; missing: number }) =>
      `Für den Auftrag fehlen noch ${p.missing} ${p.good}.`,
    deliver_order: (p: { good: string; amount: number; gold: string }) =>
      `Der Händler wartet: Liefere ${p.amount} ${p.good} für ${p.gold} Taler.`,
    await_trader: (p: { time: string }) =>
      `Das Schiff kommt in ${p.time}. Halte die Waren für den Auftrag bereit.`,
    order_done: () => "Auftrag erfüllt. Die Belohnung folgt sofort.",
    resume_play: () => "Ziel erreicht. Tippe auf 1×, um weiterzuspielen und die Belohnung abzuholen.",
    sandbox: () => "Jeder Schiffsbesuch bringt einen neuen Auftrag. Im Hafenbuch siehst du deine Chronik.",
  },

  adviceActions: {
    build: (name: string) => `${name} bauen`,
    trader: "Zum Händler",
    book: "Hafenbuch",
    treasury: "Steuern",
    focus: "Zeigen",
  },

  placement: {
    pickSpot: (name: string) => `${name}: Tippe auf einen Bauplatz.`,
    pickDemolish: "Tippe auf das Gebäude, das weichen soll.",
    readyToBuild: (name: string) => `${name} hier bauen?`,
    confirmHint: "Kosten werden erst beim Bestätigen abgezogen.",
    demolishQuestion: (name: string) => `${name} abreißen?`,
    demolishRefund: (wood: number) => (wood > 0 ? `Du erhältst ${wood} Holz zurück.` : "Es gibt kein Material zurück."),
    demolishResidents: (n: number) => `${n} Bewohner verlieren ihr Zuhause.`,
    nothingToDemolish: "Hier steht nichts, das abgerissen werden kann.",
    kontorStays: "Das Kontor bleibt stehen. Es ist das Herz deines Hafens.",
    missing: (amount: number) => `fehlt ${amount}`,
    keepBuilding: "Gebaut! Tippe auf den nächsten Bauplatz oder beende mit Esc.",
  },

  preview: {
    forest_yield: (p: { pct: number }) => `Waldertrag hier: ${p.pct} %`,
    forest_yield_hint: () => "Weiter im Wald stehen mehr Bäume. Das bringt mehr Holz.",
    fishery_coast: () => "Ufer gefunden. Die Fischer haben Zugang zum Meer.",
    house_market_ok: () => "Im Bereich eines Marktes. Bewohner werden versorgt.",
    house_no_market: () => "Kein Markt in Reichweite. Hier zieht niemand gern ein.",
    house_needs_fish: () => "Es gibt noch keinen Fisch. Baue bald eine Fischerhütte.",
    covers_houses: (p: { count: number; fresh: number }) =>
      p.count === 0
        ? "Erreicht hier noch kein Wohnhaus."
        : p.fresh > 0
          ? `Erreicht ${p.count} Wohnhäuser, davon ${p.fresh} neu versorgt.`
          : `Erreicht ${p.count} Wohnhäuser (alle schon versorgt).`,
    market_storage: (p: { bonus: number }) => `Erweitert das Bauland und das Lager um ${p.bonus}.`,
    drought_now: () => "Gerade herrscht Trockenheit. Die Weide liefert vorerst weniger.",
    weaver_needs_wool: () => "Noch keine Schaffarm. Ohne Wolle steht der Webstuhl still.",
    road_speed: () => "Karren fahren auf Wegen doppelt so schnell.",
  },

  inspector: {
    close: "Inspektor schließen",
    underConstruction: "Im Bau",
    constructionProgress: "Baufortschritt",
    carriersOnTheWay: "Träger bringen das Material.",
    residents: "Bewohner",
    satisfaction: "Zufriedenheit",
    nextTier: (tier: string) => `Aufstieg zu ${tier}`,
    topTier: "Die Bürger haben die höchste Stufe erreicht.",
    upgradeProgress: "Aufstieg",
    materials: "Material beim Aufstieg",
    checklist: {
      residents: (c: number, t: number) => `Haus voll bewohnt (${c}/${t})`,
      market: "Markt in Reichweite",
      fish: "Fisch im Lager",
      cloth: "Stoff im Lager",
      chapel: "Kapelle in Reichweite",
      satisfaction: (c: number, t: number) => `Zufriedenheit ${c} % (nötig ${t} %)`,
    },
    coverage: "Versorgung",
    coverageItems: {
      market: "Markt",
      chapel: "Kapelle",
      fire_station: "Feuerwache",
      healer: "Medicus",
    },
    sick: "Krank",
    healthy: "Gesund",
    produces: "Erzeugt",
    efficiency: "Auslastung",
    output: "Abholbereit",
    input: (good: string) => `Vorrat ${good}`,
    upkeep: "Unterhalt",
    upkeepValue: (n: number) => `${n} Taler`,
    radius: "Reichweite",
    radiusValue: (n: number) => `${n} Felder`,
    housesInRange: "Wohnhäuser in Reichweite",
    forestYield: "Waldertrag",
    pause: "Pausieren",
    resume: "Weiterarbeiten",
    extinguish: (cost: number) => `Eimerkette (${cost} Taler)`,
    demolish: "Abreißen",
    confirmDemolish: "Ja, abreißen",
    keep: "Behalten",
    onFire: "Brennt",
    paused: "Pausiert",
    kontorNote: "Hier legt der Händler an. Das Kontor versorgt alle Häuser in seiner Nähe.",
    kontorRange: "Marktreichweite",
  },

  production: {
    constructing: "Wird gebaut",
    paused: "Pausiert. Tippe auf „Weiterarbeiten“.",
    on_fire: "Brennt! Die Arbeit ruht.",
    storage_full: (good: string) => `Lager voll mit ${good}. Verkaufe beim Händler oder baue einen Markt.`,
    unreachable: "Kein Karren kommt hierher. Lass eine Gasse zum Kontor frei oder baue einen Marktplatz in der Nähe.",
    awaiting_pickup: "Die Waren liegen zur Abholung bereit. Auf Feldwegen kommen die Karren schneller voran.",
    no_input_stock: (good: string) => `${good} fehlt im Lager. Die Werkstatt wartet.`,
    awaiting_input: (good: string) => `Träger bringen ${good}.`,
    few_trees: "Wenig Wald in der Nähe. Ein Platz tiefer im Wald bringt mehr.",
    drought: "Trockenheit: Die Weide liefert weniger Wolle.",
    working: "Arbeitet zuverlässig.",
  },

  trade: {
    title: "Freier Händler",
    status: (phase: string) => phase,
    arrivesIn: (time: string) => `Ankunft in ${time}`,
    departsIn: (time: string) => `Legt ab in ${time}`,
    leavingNow: "Segelt davon",
    orderTitle: "Lieferauftrag",
    orderText: (amount: number, good: string, gold: string) =>
      `${amount} ${good} gegen ${gold} Taler`,
    orderDeliver: "Lieferung übergeben",
    orderFulfilled: "Für diesen Besuch erledigt. Beim nächsten Anlegen gibt es einen neuen Auftrag.",
    orderNeedMore: (missing: number, good: string) => `Es fehlen ${missing} ${good}.`,
    orderWaitDock: "Liefern kannst du, sobald das Schiff am Kontor liegt.",
    orderNone: "Der Händler bringt bei seinem nächsten Besuch einen Auftrag mit.",
    goods: "Waren",
    colGood: "Ware",
    colYours: "Dein Lager",
    colShip: "Schiff",
    colTrade: "Handeln",
    buy: (qty: number, cost: string) => `Kaufe ${qty} · ${cost}`,
    sell: (qty: number, gain: string) => `Verkaufe ${qty} · +${gain}`,
    reasons: {
      trader_away: "Das Schiff liegt nicht am Kontor.",
      ship_empty: "Das Schiff hat nichts mehr davon.",
      storage_full: "Dein Lager ist voll.",
      not_enough_gold: "Nicht genügend Taler.",
      not_enough_goods: "Nicht genügend Waren im Lager.",
    },
    notDocked: "Handeln kannst du, sobald das Schiff am Kontor liegt.",
    pausedNote: "Die Zeit ruht, solange dieses Fenster offen ist.",
  },

  book: {
    title: "Hafenbuch",
    tabs: {
      goals: "Ziele",
      treasury: "Stadtkasse",
      chronicle: "Chronik",
    },
    goalsIntro: "Fünf Schritte zur leuchtenden Hafenstadt. Jede Belohnung kommt einmal und sofort.",
    treasuryIntro: "Steuern bringen Taler, kosten aber Zufriedenheit.",
    income: "Steuern",
    upkeep: "Unterhalt",
    net: "Bilanz je Zyklus",
    taxRate: "Steuersatz",
    stats: "Statistik",
    statLabels: {
      population: "Bewohner",
      peakPopulation: "Höchste Bewohnerzahl",
      buildings: "Gebäude",
      upgrades: (count: number) => count === 1 ? "Aufstieg" : "Aufstiege",
      trades: (count: number) => count === 1 ? "Handelsgeschäft" : "Handelsgeschäfte",
      contracts: (count: number) => count === 1 ? "Erfüllter Auftrag" : "Erfüllte Aufträge",
      deliveries: (count: number) => count === 1 ? "Lieferung der Träger" : "Lieferungen der Träger",
      fires: (count: number) => count === 1 ? "Gelöschter Brand" : "Gelöschte Brände",
      playtime: "Spielzeit",
    },
    playtime: (minutes: number) => `${minutes} min`,
    log: "Logbuch",
    lighthousePending: "Nach dem fünften Ziel wird am Kontor ein Leuchtturm entzündet.",
    logEmpty: "Noch keine Einträge.",
  },

  menu: {
    title: "Menü",
    newIslandQuestion: "Wirklich eine neue Insel beginnen? Der aktuelle Spielstand wird ersetzt.",
    newIslandConfirm: "Ja, neue Insel",
    controls: "Steuerung",
    guide: [
      ["Kamera", "Mit einem Finger verschieben, mit zwei Fingern zoomen und drehen. Am Rechner: WASD, Q/E, Mausrad."],
      ["Bauen", "Gebäude unten wählen, auf einen Bauplatz tippen und mit „Bauen“ bestätigen."],
      ["Aufstieg", "Volle Häuser mit Fisch und Markt werden zu Siedlern. Mit Stoff und Kapelle werden daraus Bürger."],
      ["Schutz", "Feuerwache und Medicus schützen deine Viertel vor Bränden und Krankheit."],
      ["Tasten", "Leertaste pausiert, Esc bricht ab, Enter bestätigt."],
    ] as Array<[string, string]>,
  },

  celebration: {
    title: "Der Leuchtturm strahlt!",
    lead: "Alle fünf Hafenziele sind erfüllt. Über deinem Kontor brennt jetzt ein Leuchtfeuer, das Schiffe sicher heimführt.",
    statsTitle: "Deine Hafenstadt",
    continue: "Weiter bauen",
    sandboxNote: "Das Spiel geht weiter. Jeder Schiffsbesuch bringt einen neuen Auftrag.",
  },

  toasts: {
    saved: "Spielstand gesichert.",
    saveFailed: "Speichern fehlgeschlagen. Exportiere deinen Spielstand im Menü als Datei.",
    exported: "Spielstand exportiert.",
    importInvalid: "Die Datei ist kein gültiger Hafenkrone-Spielstand.",
    imported: "Spielstand erfolgreich geladen!",
    newIsland: "Eine neue Insel erwartet dich!",
    extinguishNoGold: "Nicht genügend Taler für die Eimerkette.",
    tradeFailed: {
      trader_away: "Das Schiff liegt nicht am Kontor.",
      not_enough_gold: "Nicht genügend Taler.",
      not_enough_goods: "Nicht genügend Waren vorhanden.",
      storage_full: "Dein Lager ist voll. Baue einen weiteren Marktplatz.",
    } as Record<string, string>,
    orderDelivered: "Lieferung übergeben. Der Händler zahlt bar.",
    orderFailed: "Der Auftrag kann gerade nicht erfüllt werden.",
    paused: "Pausiert",
    resumed: "Weiter geht's",
  },
};

/** Reward summary appended to harbor goal notices ("150 Taler, 10 Holz, 2 Werkzeug"). */
function rewardSuffix(params: Record<string, string | number> | undefined): string {
  if (!params) return "";
  const parts: string[] = [];
  const gold = Number(params.gold ?? 0);
  const wood = Number(params.wood ?? 0);
  const tools = Number(params.tools ?? 0);
  if (gold > 0) parts.push(`${formatNumber(gold)} ${DE.ui.gold}`);
  if (wood > 0) parts.push(`${wood} ${DE.goods.wood}`);
  if (tools > 0) parts.push(`${tools} ${DE.goods.tools}`);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

export function formatNotice(code: string, params?: Record<string, string | number>): string {
  const text = Object.hasOwn(DE.notices, code) ? DE.notices[code]! : DE.noticeFallback;
  return code.startsWith("harbor_") ? `${text}${rewardSuffix(params)}` : text;
}
