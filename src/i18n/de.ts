import type {
  BuildingType,
  CitizenTier,
  GoodType,
  PlacementError,
  TaxLevel,
  TraderPhase,
} from "../engine/types.ts";

export const DE = {
  appTitle: "Hafenkrone",
  goods: {
    wood: "Holz",
    tools: "Werkzeug",
    fish: "Fisch",
    wool: "Wolle",
    cloth: "Stoff",
  } satisfies Record<GoodType, string>,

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

  taxes: {
    low: "Niedrig",
    normal: "Mittel",
    high: "Hoch",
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
      short: "Feuerw.",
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
      "Willkommen auf Hafenkrone! Baue zuerst Holzfäller, eine Fischerhütte am Ufer und erste Wohnhäuser.",
    trader_arrived:
      "Ein freier Händler hat am Kontor festgemacht! Tippe auf das Schiff oder „Händler“, um Werkzeug und Waren zu handeln.",
    trader_departed: "Der freie Händler setzt die Segel und kehrt bald wieder zurück.",
    upgrade_settlers: "Freudige Kunde: Ein Wohnhaus ist zu Siedlern aufgestiegen!",
    upgrade_citizens: "Die Stadt blüht auf: Neue Bürger beziehen ihre Häuser!",
    fire_started:
      "Feuer in der Siedlung! Tippe auf das brennende Gebäude für die Eimerkette oder baue eine Feuerwache.",
    fire_extinguished: "Die Eimerkette hat den Brand rechtzeitig gelöscht.",
    fire_put_out_by_station: "Die Feuerwache hat den Brand rasch unter Kontrolle gebracht.",
    building_burned_down: "Ein Gebäude ist den Flammen zum Opfer gefallen.",
    illness_started:
      "In einem Wohnviertel breitet sich eine Krankheit aus. Ein Medicus schafft Abhilfe.",
    illness_cured: "Der Medicus hat die Kranken erfolgreich geheilt.",
    drought_started:
      "Eine trockene Woche zieht über die Insel. Die Schaffarmen liefern vorübergehend weniger Wolle.",
    drought_ended: "Sanfter Regen fällt auf die Weiden — die Trockenheit ist vorbei.",
    low_treasury:
      "Die Schatzkammer leert sich. Baue mehr Wohnhäuser oder passe die Steuern an.",
  } as Record<string, string>,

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
  },
};

export function formatNotice(code: string): string {
  return DE.notices[code] ?? code;
}
