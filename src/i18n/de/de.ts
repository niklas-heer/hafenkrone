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

const workshopList = new Intl.ListFormat("de-DE");
const workshopPlurals: Partial<Record<BuildingType, string>> = {
  woodcutter: "Holzfäller",
  fishery: "Fischerhütten",
  sheep_farm: "Schaffarmen",
  weaver: "Webereien",
  grain_farm: "Kornhöfe",
  windmill: "Windmühlen",
  bakery: "Bäckereien",
  iron_mine: "Erzgruben",
  smithy: "Schmieden",
  orchard: "Obstgärten",
  cider_press: "Mostereien",
};

function quantity(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

export const DE = {
  percent: (value: number) => `${value} %`,
  appTitle: "Hafenkrone",
  goods: {
    wood: "Holz",
    tools: "Werkzeug",
    fish: "Fisch",
    wool: "Wolle",
    cloth: "Stoff",
    grain: "Korn",
    flour: "Mehl",
    bread: "Brot",
    ore: "Erz",
    apples: "Äpfel",
    cider: "Most",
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
      desc: "Karren fahren hier doppelt so schnell wie auf der Wiese. Mit „Weg“ und „Pflaster“ kannst du diese Straße ausbauen.",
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
      desc: "Verarbeitet Wolle zu feinem Stoff für Siedler und Bürger.",
    },
    grain_farm: {
      name: "Kornhof",
      short: "Korn",
      desc: "Lässt goldenes Korn auf weiten Feldern reifen. Bei Trockenheit wächst es langsamer.",
    },
    windmill: {
      name: "Windmühle",
      short: "Mühle",
      desc: "Mahlt Korn aus dem Lager zu feinem Mehl.",
    },
    bakery: {
      name: "Bäckerei",
      short: "Bäcker",
      desc: "Backt aus Mehl duftendes Brot für Taverne und Gildehaus.",
    },
    iron_mine: {
      name: "Erzgrube",
      short: "Erz",
      desc: "Fördert Eisenerz aus dem Inselgestein. Die Schmiede braucht es.",
    },
    smithy: {
      name: "Schmiede",
      short: "Schmiede",
      desc: "Schmiedet aus Erz neues Werkzeug. So hängt dein Bau nicht mehr am Händler.",
    },
    orchard: {
      name: "Obstgarten",
      short: "Obst",
      desc: "Apfelbäume tragen reiche Ernte. Bei Trockenheit fällt sie kleiner aus.",
    },
    cider_press: {
      name: "Mosterei",
      short: "Most",
      desc: "Presst Äpfel aus dem Lager zu süßem Most.",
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
    rose_garden: {
      name: "Rosengarten", short: "Rosen",
      desc: "Zwischen duftenden Rosen flattern Schmetterlinge. Jede Gartenart zählt pro Haus einmal.",
    },
    linden: {
      name: "Dorflinde", short: "Linde",
      desc: "Tagsüber spendet die Linde Schatten. Abends leuchtet eine Laterne über der Bank.",
    },
    fountain: {
      name: "Dorfbrunnen", short: "Brunnen",
      desc: "Am plätschernden Brunnen trifft sich die Nachbarschaft.",
    },
    tavern: {
      name: "Taverne",
      short: "Taverne",
      desc: "Treffpunkt der Nachbarschaft. Mit Brot und Most im Lager zahlen Häuser in Reichweite einen Wohlstandsbonus.",
    },
    school: {
      name: "Schule", short: "Schule",
      desc: "Der Unterricht bringt jedem Wohnhaus im Umkreis 8 Punkte Zufriedenheit."
    },
    library: {
      name: "Bibliothek", short: "Bibliothek",
      desc: "Jede Bibliothek schafft Platz für 25 Einheiten je Ware. Die erste aktive Bibliothek schickt einen zusätzlichen Karren zum Kontor."
    },
    observatory: {
      name: "Sternwarte", short: "Sternwarte",
      desc: "Erweitert dein Baugebiet um 20 Felder im Umkreis. Dank genauer Seekarten zahlen Händler für neue Aufträge 25 % mehr."
    },
    guildhall: {
      name: "Gildehaus",
      short: "Gilde",
      desc: "Sitz der Zünfte. Teuer, aber es hebt den Wohlstand aller Häuser in weiter Reichweite, vor allem der Bürger.",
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
    research_required: "Schalte dieses Gebäude zuerst unter Entdeckungen frei.",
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
      "Der Händler ist da! Tippe auf sein Schiff oder oben auf das goldene Schiffssymbol.",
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
    harbor_1: "Erste Werkstätten errichtet! Tippe auf „Wissen“ neben dem Atlas und nutze deine erste Erkenntnis.",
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
    warehouse: "Lager & Wirtschaft",
    pause: "Pause",
    resume: "Weiter",
    extinguish: "Eimerkette",
    buy: "Kaufen",
    sell: "Verkaufen",
    saveNow: "Jetzt speichern",
    savedToast: "Spielstand gesichert.",
    newIsland: "Freie Insel gestalten",
    discoveries: "Entdeckungen",
    knowledge: "Wissen",
    discoveryHint: (points:number) => points === 1 ? "Entdeckungen · 1 Erkenntnis" : `Entdeckungen · ${points} Erkenntnisse`,
    researchFailed: "Prüfe die Voraussetzungen und deine Stadtkasse.",
    turn: "Drehen",
    front: "Vorderseite",
    left: "Links",
    right: "Rechts",
    turnLeft: "Nach links drehen",
    turnRight: "Nach rechts drehen",
    standardFace: "Standard",
    quayFixed: "Der Anleger bleibt am Wasser.",
    autoFace: "Automatisch",
    moveHouse: "Versetzen",
    moveHint: "Wähle einen neuen Platz. Alle Bewohner ziehen kostenlos mit.",
    moveFailed: "Hier lässt sich das Haus gerade nicht versetzen.",
    direction: ["Süd", "Ost", "Nord", "West"],
    entrance: "Eingang",
    street: "Anbindung",
    disconnected: "Verbinde das Haus mit dem Kontor oder Markt.",
    dirtBonus: "Feldweg · +5 Zufriedenheit",
    stoneBonus: "Pflaster · +10 Zufriedenheit",
    stone: "Pflasterstraße",
    pavedDesc: "Hier fahren Karren am schnellsten. Pflastere den ganzen Weg zum Markt oder Kontor für den vollen Wohnbonus.",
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
      1: "Normales Tempo",
      2: "Doppeltes Tempo",
      3: "Dreifaches Tempo",
    } as Record<0 | 1 | 2 | 3, string>,
    speedShortcut: (speed: number) => speed === 0 ? "0 oder Leertaste" : String(speed),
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
    tiltUp: "Kamera anheben",
    tiltDown: "Kamera absenken",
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
      "Holz für neue Häuser, Fisch für die Familien. Karren holen beides ins Kontor.",
      "Mit Fisch und einem Markt in der Nähe ziehen 12 Menschen ein. Das Kontor zählt als Markt.",
      "Die Weberei macht aus Wolle Stoff. Im Hafenrat kannst du jetzt mit den Nachbarn planen.",
      "Lass eine Familie zu Bürgern aufsteigen. Im Wissensbaum kannst du schon die ersten Ideen erforschen.",
      "Liefere dem Händler einen Überschuss. Der erste Auftrag entzündet das Leuchtfeuer.",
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
      "Schmiede Werkzeug, backe Brot und keltere Most. Mit Taverne und Gildehaus steigt dein Wohlstand.",
    lighthouseLit: "Leuchtturm entzündet",
    nextStep: "Nächster Schritt",
    bottleneck: (good: string) => `Engpass: ${good}`,
  },

  advice: {
    build_woodcutter: () => "Baue einen Holzfäller am Waldrand. Viele Bäume bringen mehr Holz.",
    build_fishery: () => "Baue eine Fischerhütte direkt am Ufer.",
    build_house: () => "Baue zwei Wohnhäuser nahe am Kontor. Es dient auch als Markt.",
    expand_market: () => "So viele Betriebe teilen sich das Kontor. Ein Markt am Dorfrand schickt drei weitere Karren los und schafft neues Bauland.",
    build_market: () =>
      "Einige Häuser liegen außerhalb der Marktreichweite. Ein Marktplatz versorgt sie.",
    build_sheep_farm: () => "Baue eine Schaffarm auf einer freien Wiese.",
    build_weaver: () => "Baue eine Weberei. Sie macht aus Wolle feinen Stoff.",
    build_chapel: () => "Siedler wünschen sich eine Kapelle in der Nähe ihrer Häuser.",
    build_building: (p: { name: string }) => `Als Nächstes fehlt: ${p.name}. Tippe auf „${p.name} bauen“.`,
    under_construction: (p: { name: string }) =>
      `${p.name} wird gerade gebaut. Die Träger bringen das Material.`,
    unpause: (p: { name: string }) => `${p.name} ist pausiert. Tippe darauf und setze die Arbeit fort.`,
    need_fish: () => "Der Fisch ist aus. Eine weitere Fischerhütte hilft.",
    more_houses: (p: { missing: number }) =>
      `Noch ${p.missing} Bewohner fehlen. Baue weitere Wohnhäuser.`,
    wait_residents: () => "Neue Bewohner ziehen ein, solange Fisch und Markt vorhanden sind.",
    drought_wool: () => "Die Trockenheit bremst die Schafe. Warte auf Regen, dann wächst die Wolle wieder schneller.",
    weaving: () => "Die Weberei braucht Wolle. Halte den Weg zur Schaffarm und zum Kontor frei.",
    house_fill: (p: { current: number; target: number }) =>
      `Ein Haus braucht ${p.target} Bewohner zum Aufstieg (jetzt ${p.current}).`,
    raise_satisfaction: (p: { current: number; target: number }) =>
      `Zufriedenheit ${p.current} %, nötig sind ${p.target} %. Senke die Steuern oder decke alle Bedürfnisse.`,
    sparse_wool: () => "Die Weiden geben hier 30 % weniger Wolle. Eine zweite Schaffarm versorgt die Weberei.",
    need_cloth: () => "Siedler brauchen Stoff. Halte Schaffarm und Weberei in Gang.",
    need_good: (p: { good: string }) => `${p.good} fehlt im Lager. Unter „Lager & Wirtschaft“ siehst du, wo die Kette hakt.`,
    need_wood: (p: { missing: number }) => `Für den Aufstieg fehlen ${p.missing} Holz im Lager.`,
    need_tools: (p: { missing: number }) =>
      `Kaufe beim Händler noch ${p.missing} Werkzeug für den Aufstieg.`,
    upgrading: (p: { pct: number }) => `Ein Haus steigt gerade auf (${p.pct} %).`,
    first_settlers: () =>
      "Zuerst müssen Pioniere zu Siedlern aufsteigen. Volle Häuser mit Fisch und Markt schaffen das.",
    skip_order: (good: string) => `Behalte lieber ${good} für die Insel. Du kannst diesen Auftrag ohne Nachteil auslassen. Beim nächsten Besuch gibt es einen neuen.`,
    buy_material: (good: string, n: number) => `Für den Weiterbau fehlt ${good}. Kaufe beim Händler ${n} Stück.`,
    wait_material: (good: string) => `Zum Bauen fehlt ${good}. Kaufe beim nächsten Besuch Vorrat vom Händler.`,
    stock_arriving: (good: string) => `Der Karren bringt gerade ${good} ins Lager. Warte kurz auf die Lieferung.`,
    input_arriving: (good: string, name: string) => `${name} wartet auf ${good}. Die Lieferung ist schon unterwegs.`,
    input_wait: (good: string, name: string) => `${good} liegt im Lager. Der nächste freie Karren bringt es zum Betrieb „${name}“.`,
    pickup: (good: string, name: string) => `Bei „${name}“ liegt ${good} bereit. Warte kurz auf die Abholung.`,
    blocked_pickup: (good: string, name: string) => `${good} liegt bei „${name}“ fest. Öffne einen Weg zum Markt oder baue einen Markt näher am Betrieb.`,
    processing: (good: string, name: string) => `${name} stellt gerade ${good} her. Warte auf die nächste Lieferung.`,
    blocked_supply: (name: string) => `Kein Karren erreicht den Betrieb „${name}“. Öffne einen Weg zum Markt oder baue einen Markt näher am Betrieb.`,
    prepareExpansion: (additions: string[]) =>
      `Baue zuerst ${workshopList.format(additions)}. So bleibt beim Ausbau Material für Fisch und Stoff übrig.`,
    capacity: (good: string, residents: number, additions: string[]) => {
      const needs = workshopList.format(additions);
      const people = `${formatNumber(residents)} Einwohner`;
      if (good === "fish") return `Für ${people} brauchst du noch ${needs} am Ufer.`;
      if (good === "cloth") return `Stoff für ${people}. Baue noch ${needs}.`;
      if (good === "wood" || good === "tools") return `Für das Baumaterial brauchst du noch ${needs}.`;
      return `Für die Bewirtung von ${formatNumber(residents)} Gästen brauchst du noch ${needs}.`;
    },
    workshopCount: (type: BuildingType, name: string, n: number) => quantity(n, name, workshopPlurals[type] ?? name),
    capacityCount: (name: string, count: number, target: number) =>
      `${name} · ${count} gebaut oder geplant, ${target} benötigt`,
    capacity_lack: (missing: number, what: string, name: string, type: string) => `Für ${["woodcutter", "grain_farm", "orchard"].includes(type) ? "einen" : "eine"} ${name} ${missing === 1 ? "fehlt" : "fehlen"} noch ${formatNumber(missing)} ${what}.`,
    wait_gold: () => "Für den Bau fehlen Taler. Prüfe in der Stadtkasse, ob die Steuern den Unterhalt decken.",
    festival_wait: () => "Alles ist bereit. Beim nächsten Festtermin teilen die Familien drei Brote und drei Krüge Most.",
    deliver_order: (p: { good: string; amount: number; gold: string }) =>
      `Der Händler wartet: Liefere ${p.amount} ${p.good} für ${p.gold} Taler.`,
    await_trader: (p: { time: string }) =>
      `Das Schiff kommt in ${p.time}. Dann siehst du, was der Händler braucht.`,
    order_done: () => "Auftrag erfüllt. Die Belohnung folgt sofort.",
    resume_play: () => "Ziel erreicht. Tippe auf 1×, um weiterzuspielen und die Belohnung abzuholen.",
    sandbox: () => "Jeder Schiffsbesuch bringt einen neuen Auftrag. Im Hafenbuch siehst du deine Chronik.",
    first_batch: (p: { name: string }) => `Warte auf die erste Lieferung. Bei „${p.name}“ siehst du, ob noch Rohstoffe fehlen.`,
    tavern_homes: () => "Die Taverne hat noch keine Nachbarn. Baue ein Wohnhaus in ihrer Nähe.",
    guildhall_homes: () => "Das Gildehaus erreicht noch niemanden. Baue ein Wohnhaus in seiner Nähe.",
    festival_houses: (p: {count:number;target:number}) => `Baue Wohnhäuser für das erste Stadtfest. Bisher liegen ${p.count} von ${p.target} Häusern im Umkreis von Taverne oder Gildehaus.`,
    prosperity_next: (p: { name: string }) =>
      `Als Nächstes lohnt sich der Bau von „${p.name}“.`,
    prosperity_goods: () =>
      "Taverne oder Gildehaus stehen. Halte Brot und Most im Lager, dann fließt der Wohlstandsbonus.",
    prosperity_flowing: (p: { bonus: number }) =>
      `Deine Häuser bringen ${p.bonus} Taler extra je Steuerzyklus vor dem Familienanteil.`,
  },

  adviceActions: {
    build: (name: string) => `${name} bauen`,
    trader: "Zum Händler",
    book: "Hafenbuch",
    treasury: "Steuern",
    economy: "Zum Lager",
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
    keepBuilding: "Gebaut! Wähle den nächsten Platz oder tippe auf ein Gebäude, um es zu öffnen.",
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
          ? p.count === 1 ? "Versorgt ein weiteres Wohnhaus." : `Erreicht ${p.count} Wohnhäuser, davon ${p.fresh} neu versorgt.`
          : p.count === 1 ? "Erreicht ein bereits versorgtes Wohnhaus." : `Erreicht ${p.count} Wohnhäuser (alle schon versorgt).`,
    market_storage: (p: { bonus: number }) => `Erweitert das Bauland und das Lager um ${p.bonus}.`,
    drought_now: () => "Gerade herrscht Trockenheit. Felder und Weiden liefern vorerst weniger.",
    weaver_needs_wool: () => "Noch keine Schaffarm. Ohne Wolle steht der Webstuhl still.",
    needs_input: (p: { good: string; producer: string }) =>
      `Noch kein Betrieb liefert ${p.good}. Baue dazu: ${p.producer}.`,
    prosperity_goods: () => "Mit Brot und Most im Lager zahlen versorgte Häuser einen Wohlstandsbonus.",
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
      chapel: "Kapelle in Reichweite",
      good: (good: string) => `${good} im Lager`,
      satisfaction: (c: number, t: number) => `Zufriedenheit ${c} % (nötig ${t} %)`,
    },
    coverage: "Versorgung",
    territory: "Baugebiet",
    coverageItems: {
      market: "Markt",
      chapel: "Kapelle",
      fire_station: "Feuerwache",
      healer: "Medicus",
      tavern: "Taverne",
      guildhall: "Gildehaus",
      school: "Schule",
    },
    sick: "Krank",
    healthy: "Gesund",
    produces: "Erzeugt",
    efficiency: "Auslastung",
    output: "Abholbereit",
    input: (good: string) => `Vorrat ${good}`,
    inputValue: (have: number, cap: number) => `${have} / ${cap}`,
    rate: "Leistung",
    rateValue: (perMinute: string) => `≈ ${perMinute} je Minute`,
    stock: (good: string) => `${good} im Lager`,
    prosperityTitle: "Wohlstand",
    prosperityBonus: "Bonus vor Familienanteil",
    prosperityNote:
      "Häuser in Reichweite zahlen für Brot und für Most im Lager je einen Bonus. Bürger zahlen am meisten.",
    prosperityMissing: (goods: string[]) => `Im Lager fehlt: ${goods.join(" und ")}. Ohne die Waren gibt es keinen Bonus.`,
    openEconomy: "Lager & Wirtschaft",
    upkeep: "Unterhalt",
    upkeepValue: (n: number) => `${n.toLocaleString("de-DE", {maximumFractionDigits: 1})} Taler`,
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
    awaiting_input: (good: string) => `${good} liegt im Lager. Der Betrieb wartet auf einen freien Karren.`,
    incoming_input: (good: string) => `Ein Karren mit ${good} ist schon unterwegs.`,
    few_trees: "Wenig Wald in der Nähe. Ein Platz tiefer im Wald bringt mehr.",
    drought: (good: string) => `Trockenheit: Hier wächst vorerst weniger ${good}.`,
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
    orderFulfilled: "Lieferung bezahlt. Beim nächsten Anlegen gibt es einen neuen Auftrag.",
    orderNeedMore: (missing: number, good: string) => `Es fehlen ${missing} ${good}.`,
    orderWaitDock: "Liefern kannst du, sobald das Schiff am Kontor liegt.",
    orderNone: "Der Händler bringt bei seinem nächsten Besuch einen Auftrag mit.",
    goods: "Waren",
    colGood: "Ware",
    colYours: "Dein Lager",
    colShip: "Schiff",
    colTrade: "Handeln",
    buyPlain: "Kaufen",
    sellPlain: "Verkaufen",
    usedBy: (names: string) => `Rohstoff für ${names}`,
    keepForWorkshops:
      "Waren mit dem Hinweis „Rohstoff“ braucht eine deiner Werkstätten. Verkaufst du sie, steht sie still.",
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
    share: "An die Familien zurück",
    shareHint: "Von den ersten 50 Talern Überschuss behält die Stadtkasse alles. Vom Rest gehen 90 % an die Familien zurück. Handel und Festgeschenke bleiben ganz bei dir.",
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
    performance: "Leistungsanzeige",
    renderFailed: "Die Inselansicht ist ausgefallen. Das Spiel pausiert.",
    retryView: "Inselansicht wiederherstellen",
    modes: { off: "Aus", fps: "FPS", bar: "Leiste", details: "Details" },
    frame: "Bild",
    loop: "CPU",
    draws: "Draws",
    tris: "Tris",
    crowd: "Menge",
    submit: "GPU",
    overlayHint: "Tippe oben auf den Tacho oder drücke F8, um Aus, FPS, Leiste und Details direkt im Spiel durchzuschalten.",
    newIslandQuestion: "Diese Insel besiedeln? Der bisherige Spielstand auf der freien Insel wird ersetzt. Die fünf Atlasinseln und deine Reisestadt bleiben erhalten.",
    newIslandConfirm: "Insel besiedeln",
    controls: "Steuerung",
    economy: "Lager & Wirtschaft",
    guide: [
      ["Kamera", "Ziehe die Insel mit einem Finger. Mit zwei Fingern kannst du zoomen und drehen. Oder halte Plus, Minus oder einen Drehpfeil gedrückt. Der Kompass zeigt die Kameratasten. Am Rechner helfen WASD, Q/E und das Mausrad."],
      ["Bauen", "Wähle ein Gebäude. Grüne Ringe zeigen gute Plätze. Mit „Platz zeigen“ bekommst du einen Vorschlag. Bestätige mit „Bauen“."],
      ["Drehen", "Wähle einen Bauplatz oder tippe ein Gebäude an. Drehe es mit „Links“ und „Rechts“ oder mit R und Umschalt + R. Am Ufer bleibt der Steg am Wasser."],
      ["Wohnhäuser", "Ein Eingang richtet sich zum nächsten Weg aus. Tippe auf das Haus, um es zu drehen oder kostenlos zu versetzen. Mit „Automatisch“ folgt es wieder der Straße."],
      ["Entdeckungen", "Mit dem ersten Hafenziel verdienst du eine Erkenntnis. Tippe auf „Wissen“ beim Atlas und wähle, was die Stadt lernen soll."],
      ["Pflaster", "Eine durchgehende Straße zum Kontor oder Markt bringt einem Haus 5 Punkte Zufriedenheit, ein durchgehend gepflasterter Weg 10."],
      ["Wege", "Wähle „Weg“. Tippe auf Start und Ziel, auch direkt auf Gebäude. Prüfe den Preis und tippe auf „Weg bauen“."],
      ["Gewerbe", "Wie wird aus Korn Brot? Tippe oben auf das Lager. Dort siehst du die Lieferwege und was den Betrieben fehlt."],
      ["Aufstieg", "Volle Häuser mit Fisch und Markt werden zu Siedlern. Mit Stoff und Kapelle werden daraus Bürger."],
      ["Schutz", "Feuerwache und Medicus schützen deine Viertel vor Bränden und Krankheit."],
      ["Wohlstand", "Nach dem Leuchtturm: Brot und Most backen und pressen, dann bringen Taverne und Gildehaus Bonustaler."],
      ["Tasten", "Leertaste hält die Insel an und lässt sie weiterlaufen. 0 pausiert, 1 bis 3 wählen das Tempo. Esc bricht ab, Enter bestätigt."],
    ] as Array<[string, string]>,
  },

  economy: {
    title: "Lager & Wirtschaft",
    intro: "Was dein Hafen lagert, herstellt und braucht, auf einen Blick.",
    stockTitle: "Lagerbestand",
    stockCap: (cap: number) => `${cap} je Ware`,
    stockHint: "Jeder Marktplatz vergrößert das Lager.",
    full: "Voll",
    empty: "Leer",
    madeBy: (names: string) => `Aus ${names}`,
    usedBy: (names: string) => `Für ${names}`,
    residents: "Bewohner",
    prosperityUse: "Wohlstand",
    buildMaterial: "Baustoff",
    chainsTitle: "Produktionsketten",
    chainsIntro: "Von links nach rechts: vom Rohstoff zur fertigen Ware.",
    projectDemand: (good: string, total: number, missing: number, construction: number) => {
      if (!total) return `Für die aktuellen Pläne brauchst du kein ${good}.`;
      const stock = missing ? `${formatNumber(missing)} ${missing === 1 ? "fehlt" : "fehlen"} im Lager` : "genug im Lager";
      return `${formatNumber(total)} ${good} · ${formatNumber(construction)} für Bauvorschläge, ${formatNumber(total - construction)} für den Hausausbau · ${stock}`;
    },
    guestDemand: (good: "bread" | "cider", people: number, daily: number, festivals: number) => people
      ? `Tagesbedarf für ${formatNumber(people)} ${people === 1 ? "Gast" : "Gäste"} · ${formatNumber(daily)} ${good === "bread" ? "Brote" : "Krüge Most"}${festivals ? `, davon ${festivals} für Stadtfeste` : ""}`
      : "Noch keine Gäste in Tavernen oder Gildehäusern.",
    dailyDemand: (good: "cloth" | "fish", people: number, daily: number) => people
      ? `Tagesbedarf für ${formatNumber(people)} Einwohner · ${formatNumber(daily)} ${good === "cloth" ? "Ballen Stoff" : "Mahlzeiten"}`
      : good === "cloth" ? "Noch braucht niemand Stoff." : "Noch wohnen hier keine Familien.",
    chainNames: {
      wood: "Holz",
      fish: "Fisch",
      cloth: "Stoff",
      tools: "Werkzeug",
      bread: "Brot",
      cider: "Most",
    },
    chainPurpose: {
      wood: "Baustoff für jedes Gebäude und jeden Aufstieg.",
      fish: "Grundnahrung aller Bewohner.",
      cloth: "Bedarf von Siedlern und Bürgern.",
      tools: "Baustoff für größere Gebäude. Spart den Einkauf beim Händler.",
      bread: "Für den Wohlstand in Taverne und Gildehaus.",
      cider: "Für den Wohlstand in Taverne und Gildehaus.",
    },
    chainState: {
      running: "Läuft",
      stalled: "Stockt",
      building: "Im Bau",
      missing: "Fehlt",
    },
    working: (n: number) => (n === 1 ? "1 arbeitet" : `${n} arbeiten`),
    blocked: (n: number) => (n === 1 ? "1 stockt" : `${n} stocken`),
    constructing: (n: number) => `${n} im Bau`,
    notBuilt: "Noch nicht gebaut",
    rate: (perMinute: string) => `≈ ${perMinute}/min`,
    build: (name: string) => `${name} bauen`,
    servicesTitle: "Markt & Dienste",
    servicesIntro: "Wie viele deiner Wohnhäuser jedes Angebot erreicht.",
    coverage: (covered: number, total: number) => `${covered} von ${total} Häusern`,
    serviceBenefit: {
      market: "Versorgt Häuser mit Waren. Erweitert Lager und Bauland.",
      chapel: "Siedler brauchen sie für den Aufstieg zu Bürgern.",
      fire_station: "Löscht Brände in der Nähe von selbst.",
      healer: "Heilt Krankheiten. Kranke Häuser zahlen nur halbe Steuern.",
      tavern: "Wohlstandsbonus für Häuser in Reichweite.",
      guildhall: "Starker Wohlstandsbonus, vor allem für Bürger.",
    },
    marketLabel: "Markt oder Kontor",
    prosperityTitle: "Wohlstand",
    prosperityIntro:
      "Häuser im Umkreis einer Taverne oder eines Gildehauses zahlen zusätzliche Taler: einmal für Brot und einmal für Most im Lager. Ab vier Häusern legen die Wirte für das erste Fest drei Brote und drei Krüge Most im Lager zurück. Danach feiert die Stadt nur mit Überschüssen.",
    prosperityGross: "Wohlstand (brutto)",
    prosperityBonus: (n: number) => `+${n} Taler je Steuerzyklus vor Familienanteil`,
    prosperityNone: "Noch kein Bonus",
    prosperityStock: (good: string, ok: boolean) => (ok ? `${good} im Lager` : `${good} fehlt`),
    tavernHouses: (n: number) => (n === 1 ? "1 Haus an einer Taverne" : `${n} Häuser an einer Taverne`),
    guildhallHouses: (n: number) => (n === 1 ? "1 Haus am Gildehaus" : `${n} Häuser am Gildehaus`),
    festivalNotice: (gold: number) => `Stadtfest! Die Gäste schenken der Stadt ${formatNumber(gold)} Taler.`,
    festivals: (n: number) => (n === 1 ? "1 Stadtfest gefeiert" : `${n} Stadtfeste gefeiert`),
    goalTitle: "Über den Leuchtturm hinaus",
    goalIntroLit: "Der Leuchtturm brennt. Jetzt wächst deine Stadt zur wohlhabenden Hafenkrone.",
    goalIntroPending: "Nach dem Leuchtturm geht es weiter. Du kannst schon jetzt vorbauen.",
    goalSteps: {
      tools: "Werkzeug selbst schmieden",
      bread: "Eigenes Brot backen",
      cider: "Most pressen",
      tavern: "Eine Taverne versorgt Häuser",
      guildhall: "Ein Gildehaus krönt die Stadt",
    },
    goalDone: "Deine Hafenkrone ist vollendet. Jedes weitere Haus in Reichweite steigert den Bonus.",
    goalProgress: (done: number, total: number) => `${done} von ${total}`,
    missingTitle: "Was noch fehlt",
    missingIntro: "Diese Gebäude stehen noch nicht auf deiner Insel. Tippe auf „Bauen“ und wähle einen Platz.",
    missingNone: "Jedes Gebäude steht mindestens einmal auf deiner Insel.",
    needsFirst: (name: string) => `Braucht Nachschub von: ${name}`,
  },

  celebration: {
    title: "Der Leuchtturm strahlt!",
    lead: "Alle fünf Hafenziele sind erfüllt. Über deinem Kontor brennt jetzt ein Leuchtfeuer, das Schiffe sicher heimführt.",
    statsTitle: "Deine Hafenstadt",
    continue: "Weiter bauen",
    sandboxNote: "Das Spiel geht weiter. Jeder Schiffsbesuch bringt einen neuen Auftrag.",
  },

  toasts: {
    newYear: (year: number) => `Willkommen im Jahr ${year} der Hafenzeit!`,
    saved: "Spielstand gesichert.",
    saveFailed: "Speichern fehlgeschlagen. Exportiere deinen Spielstand im Menü als Datei.",
    exported: "Spielstand exportiert.",
    importInvalid: "Die Datei ist kein gültiger Hafenkrone-Spielstand.",
    imported: "Spielstand erfolgreich geladen!",
    newIsland: "Eine neue Insel erwartet dich!",
    extinguishNoGold: "Nicht genügend Taler für die Eimerkette.",
    tradeFailed: {
      trader_away: "Das Schiff liegt nicht am Kontor.",
      ship_empty: "Das Schiff hat nichts mehr davon.",
      not_enough_gold: "Nicht genügend Taler.",
      not_enough_goods: "Nicht genügend Waren vorhanden.",
      storage_full: "Dein Lager ist voll. Baue einen weiteren Marktplatz.",
    } as Record<string, string>,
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
  if (code === "trader_rules") return tradeNotice(DE.goods, params, formatSigned(Number(params?.gold ?? 0)), formatNumber);
  if (code === "festival") return DE.economy.festivalNotice(Number(params?.gold ?? 0));
  const text = Object.hasOwn(DE.notices, code) ? DE.notices[code]! : DE.noticeFallback;
  return code.startsWith("harbor_") ? `${text}${rewardSuffix(params)}` : text;
}
