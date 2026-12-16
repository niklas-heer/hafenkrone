import type { Example, ProgressSample } from "../../account/insights.ts";
import { formatNumber } from "./de.ts";

const captains = (n: number) => (n === 1 ? "1 Kapitän" : `${formatNumber(n)} Kapitäne`);

export const ADMIN = {
  invites: "Einladungen",
  views: "Ansicht wählen",
  report: "Bericht",
  islands: "Testinseln",

  // Test islands
  testTitle: "Eine Testinsel öffnen",
  testNote:
    "Jede Testinsel öffnet sich in einem eigenen Tab. Nichts wird gespeichert. Mit „Testinsel“ änderst du Vorräte und Taler. Beim Neuladen beginnst du wieder mit dem Beispiel.",
  open: "Öffnen",
  examples: {
    community: ["Dank an die Nachbarn", "Alle neun Ausbauten sind fertig. Im Hafenbuch kannst du einer Familie ein Geschenk machen."],
    settlement: ["Erste Siedlung", "Die ersten Familien sind eingezogen. Gut, um den Einstieg zu prüfen."],
    town: ["Gewachsene Stadt", "Versorgte Viertel nach dem ersten Stadtfest. Gut für Bau, Wege und Übersicht."],
    market: ["Herbstmarkt", "Markttag im Herbst auf „Klassisch“, mit den Geschichten der Nachbarn."],
    port: ["Handelshafen", "Zwei eigene Schiffe fahren auf festen Routen."],
    crisis: ["Engpass", "Fisch, Holz und Werkzeug sind aufgebraucht. Fischer und Holzfäller stehen still."],
    campaign: ["Gildenreise", "Die erste Etappe eines Gildenauftrags ist geschafft."],
    honors: ["Alle Stadtehren", "Eine späte Stadt mit allen fünf gestifteten Ehren."],
  } satisfies Record<Example, [string, string]>,

  // Overview
  overview: "Auf einen Blick",
  scope: (from: number, to: number, total: number) =>
    from === 1 && to === total
      ? `Die Auswertung umfasst alle Konten (${formatNumber(total)}).`
      : `Die Auswertung gilt nur für diese Seite: Konto ${formatNumber(from)} bis ${formatNumber(to)} von ${formatNumber(total)}.`,
  accounts: "Konten insgesamt",
  accountsNote: "Gäste ohne Konto fehlen hier",
  active: "Zuletzt aktiv",
  activeNote: "in den letzten 7 Tagen gespeichert",
  recording: "Spieltest eingeschaltet",
  received: (n: number) => n ? `Sitzungen von ${captains(n)} in den letzten 28 Tagen` : "Keine Sitzungen in den letzten 28 Tagen",
  sharing: "Teilen Tagesberichte",
  returning: (n: number) => `Davon ${n === 1 ? "hat" : "haben"} ${captains(n)} an mindestens 2 Tagen gespeichert.`,
  sharingNote: "separate Freigabe im Kapitänskonto",
  recordingState: {
    off: "Spieltest aus",
    joined: "Spieltest an, noch keine Sitzung",
    received: "Spieltest an, Sitzung erhalten",
  },
  of: (n: number, total: number) => `${formatNumber(n)} von ${formatNumber(total)}`,

  daily: "Kapitäne pro Tag",
  dailyNote: "Wie viele haben an dem Tag gespeichert? Letzte 28 Tage, nur geteilte Tagesberichte.",
  dailyAlt: (max: number) => `Säulen für 28 Tage. Höchster Wert: ${captains(max)} an einem Tag.`,
  reached: "So weit kommen sie",
  reachedNote: (n: number) => `Geschaffte Schritte der Hafenurkunde auf der zuletzt gespielten Insel (${captains(n)}).`,
  stages: [
    "Holzfäller und Fischer",
    "12 Einwohner",
    "Schafe, Weber und Stoff",
    "Haus der Stufe 3",
    "Erster Handelsauftrag",
  ],
  drop: (step: string, n: number) =>
    `Vor „${step}“ ${n === 1 ? "steht" : "stehen"} gerade ${captains(n)}. Das ist der häufigste Haltepunkt. Prüfe, ob das Ziel klar ist und die Waren dafür reichen.`,
  noDrop: "Alle haben die Hafenurkunde abgeschlossen.",
  shortage: "Was gerade fehlt",
  shortageNote: "Leerer Vorrat beim letzten Speichern. Eine Lieferung kann schon unterwegs sein.",
  noShortage: "Am letzten gespielten Tag fehlte niemandem Fisch, Holz, Werkzeug oder Stoff.",
  few: "Wenige Daten: Bei unter 5 Kapitänen siehst du Einzelfälle und noch keinen Trend.",
  noShared: "Auf dieser Seite teilt niemand Tagesberichte. Spielzeiten und Aktionen findest du unter „Spieltests“.",
  noDays: "Für diese Konten liegen aus den letzten 28 Tagen keine Tagesberichte vor. Aufzeichnungen findest du unter „Spieltests“.",

  // Captains
  captains: "Kapitäne",
  order: "Neue Konten stehen oben.",
  since: (date: string) => `Dabei seit ${date}`,
  savedAt: (when: string) => `Zuletzt gespeichert: ${when}`,
  neverSaved: "Noch nichts in der Cloud gespeichert",
  states: { active: "Aktiv", resting: "Pause", new: "Ohne Spielstand" },
  returned: "Wiedergekommen",
  feedback: (date: string) => `Rückmeldung vom ${date}`,
  private: "Teilt keine Tagesberichte.",
  noHistory: "Tagesberichte sind eingeschaltet. In den letzten 28 Tagen ist keiner eingegangen.",
  details: "Fortschritt und Verlauf",
  asOf: (day: string) => `Stand vom ${day}`,
  modes: {
    cozy: "Gemütlich",
    classic: "Klassisch",
    challenge: "Herausfordernd",
    legacy: "Frühere Spielregeln",
  } satisfies Record<ProgressSample["mode"], string>,
  clock: (year: number, day: number) => `Inseljahr ${formatNumber(year)}, Tag ${day}`,
  charter: "Hafenurkunde",
  charterOf: (n: number) => `${n} von 5 Schritten`,
  next: (step: string) => `Als Nächstes: ${step}`,
  complete: "Der Leuchtturm brennt",
  town: "Stadt",
  journey: "Weg des Kapitäns",
  facts: {
    population: "Einwohner",
    peak: "Höchststand",
    homes: "Häuser",
    buildings: "Gebäude",
    gold: "Taler",
    festivals: "Stadtfeste",
    honors: "Stadtehren",
    works: "Gemeinsame Ausbauten",
    islands: "Inseln",
    voyages: "Handelsreisen",
    discoveries: "Entdeckungen",
    seals: "Gildensiegel",
    letters: "Nachbarschaftsbriefe",
  },
  missing: (goods: string) => `Leerer Vorrat: ${goods}`,
  history: "Einwohner an gespielten Tagen",
  historyNote: "Jede Säule ist ein gespielter Tag. Lücken sind Tage ohne Speicherung.",
  historyAlt: (days: number, max: number) =>
    `${days} gespielte Tage in den letzten 28 Tagen, höchstens ${formatNumber(max)} Einwohner.`,
  bar: (day: string, value: string) => `${day}: ${value}`,
  people: (n: number) => (n === 1 ? "1 Einwohner" : `${formatNumber(n)} Einwohner`),
  captainsOf: captains,
  today: "Heute",
  days: (n: number) => (n === 1 ? "1 Spieltag als Tabelle" : `${n} Spieltage als Tabelle`),
  table: { day: "Tag", island: "Insel", population: "Einwohner", stage: "Schritte", saves: "Speicherungen", missing: "Fehlt" },
  nothing: "–",

  // Patterns: name, what it can mean
  patterns: "Muster",
  noPattern: "Noch kein auffälliges Muster. Dafür braucht es meist mehrere Spieltage.",
  explain: "Was die Muster bedeuten",
  pattern: {
    away: ["Länger nicht da", "Die letzte geteilte Partie ist mindestens 7 Tage her. Schau auf den letzten Stand: Ging etwas schief oder war ein gutes Ziel erreicht?"],
    stuck: ["Kommt nicht weiter", "An 3 Spieltagen in Folge kamen weder Gebäude noch Höchststand noch Hafenschritte dazu. Vielleicht fehlt ein klares nächstes Ziel. Manche genießen auch einfach ihre Stadt."],
    shortage: ["Engpass bleibt", "Dieselbe Ware fehlte an mindestens 2 der letzten 3 Spieltage. Das deutet auf eine Lieferkette hin, die schwer zu durchschauen ist."],
    leaving: ["Einwohner ziehen weg", "Die Stadt hat mindestens ein Fünftel ihres Höchststands verloren. Oft fehlen Waren oder die Zufriedenheit sinkt."],
    growing: ["Stadt wächst", "Die Insel hat seit dem ersten vergleichbaren Spieltag Einwohner gewonnen. Der Einstieg trägt."],
    fresh: ["Insel gewechselt oder neu begonnen", "Im Verlauf wechselt die Insel oder ihre Zeit springt zurück. Das kann Neugier sein oder ein Neustart nach Problemen."],
  },

  limits: "Grenzen dieser Daten",
  limitList: [
    "Spieltests und Tagesberichte sind unabhängig voneinander. Die Diagramme hier beruhen nur auf den freiwilligen Tagesberichten.",
    "Der Verlauf reicht 28 Tage zurück und enthält einen Stand pro Tag. Tage beginnen um Mitternacht UTC.",
    "Speicherungen zeigen, dass gespielt wurde. Wie lange jemand gespielt hat, steht hier nicht.",
    "Ein Muster ist ein Hinweis zum Nachfragen. Den Grund kennt nur der Kapitän.",
  ],
  empty: "Noch hat niemand ein Konto angelegt.",
  emptyPage: "Auf dieser Seite gibt es keine Konten mehr.",

  pages: "Seiten",
  previous: "Vorherige",
  nextPage: "Nächste",
  range: (from: number, to: number, total: number) => `${formatNumber(from)} bis ${formatNumber(to)} von ${formatNumber(total)}`,
};
