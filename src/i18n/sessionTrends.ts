import { formatNumber } from "./de.ts";

const people = (n: number) => `${formatNumber(n)} Teilnehmer`;
const decimal = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

export const TRENDS = {
  title: "Verlauf nach Tagen",
  note: "Der Zeitraum gilt für alles in diesem Abschnitt. Jede Sitzung zählt an dem Tag, an dem sie begann (UTC).",
  range: "Zeitraum",
  days: (n: number) => `${n} Tage`,
  empty: (n: number) => `In den letzten ${n} Tagen hat keine Sitzung begonnen. Wähle einen längeren Zeitraum.`,

  players: "Aktive Teilnehmer",
  sessions: "Sitzungen",
  active: "Aktive Zeit",
  before: (value: string, n: number) => `${value} in den ${n} Tagen davor`,
  noBefore: "Für einen Vergleich mit den Tagen davor fehlen vollständige Daten.",
  beforeNote: "Der Vergleichszeitraum ist gleich lang und endet zur gleichen Uhrzeit.",

  playersChart: "Aktive Teilnehmer pro Tag",
  activeChart: "Aktive Zeit pro Tag",
  activeNote: "Alle Teilnehmer zusammen.",
  playersNote: "Wer mehrmals am Tag spielt, zählt einmal.",
  slider: (name: string) => `${name}. Mit den Pfeiltasten wählst du einen Tag.`,
  today: "heute",
  legendPartial: "Heller Balken: Werte können noch steigen oder sind unvollständig.",
  legendUnknown: "Graue Fläche: Werte unbekannt.",
  unknown: "Unbekannt",

  day: "Ausgewählter Tag",
  earlier: "Vorheriger Tag",
  later: "Nächster Tag",
  state: {
    full: "",
    today: "Dieser Tag läuft noch.",
    cut: "Der Bericht ist gekürzt. Für diesen Tag können Sitzungen fehlen.",
    before: "Dieser Tag liegt vor der ersten Sitzung im Bericht. Ob die Aufzeichnung damals schon lief, ist hier nicht zu sehen.",
  },
  quiet: "An diesem Tag hat keine aufgezeichnete Sitzung begonnen.",
  facts: {
    players: "Teilnehmer",
    sessions: "Sitzungen",
    active: "Aktive Zeit",
    median: "Mittlere Sitzung",
    steps: "Hafenschritte",
    rejects: "Abgelehnte Versuche",
    errors: "Fehler",
  },
  daySessions: "Sitzungen dieses Tages",
  table: "Alle Tage als Tabelle",
  date: "Tag",

  compare: "Wo kommen sie voran, wo hakt es?",
  compareNote: "Gezählt nach Teilnehmern. Wer mehrere Ansichten oder Spielversionen nutzt, erscheint in jeder davon.",
  by: "Vergleichen nach",
  bys: { layout: "Ansicht", build: "Spielversion" },
  build: (name: string) => `Version ${name}`,
  groupNote: (players: number, sessions: string, time: string) => `${people(players)} · ${sessions} · ${time} aktiv`,
  since: (date: string) => `Im gewählten Zeitraum zuerst gespielt am ${date}`,
  progress: "Hafenschritt geschafft",
  stuck: "Mindestens 3 Ablehnungen in einer Sitzung",
  allDone: "Hafenurkunde schon fertig",
  fewGroup: "Einzelfälle: unter 5 Teilnehmer",
  worst: (n: number) => `Sitzung mit ${formatNumber(n)} Ablehnungen öffnen`,
  moreGroups: (n: number) => `${formatNumber(n)} ältere in der Tabelle`,
  groupTable: "Vergleich als Tabelle",
  group: "Gruppe",
  rate: "Ablehnungen je 10 aktive Minuten",
  withErrors: "Mit Fehler",
  decimal: (n: number) => decimal.format(n),
  short: "Zu kurz",
  shortNote: "„Zu kurz“ heißt: In der Gruppe sind weniger als 10 aktive Minuten aufgezeichnet.",
  compareCaveat:
    "Beim Hafenschritt zählen nur Teilnehmer, deren Hafenurkunde noch offen war. Auch ein Wechsel zu einer anderen Insel kann als Schritt erscheinen. Die Gruppen unterscheiden sich auch durch ihre Teilnehmer und Spieltage. Ein Unterschied belegt deshalb nicht, dass die Ansicht oder Version ihn verursacht.",

  readings: "Was auffällt",
  fewReading: (n: number) => `Im Zeitraum ${n === 1 ? "gibt es nur einen Teilnehmer" : `gibt es nur ${formatNumber(n)} Teilnehmer`}. Öffne einzelne Sitzungen. Für einen Trend reicht das noch nicht.`,
  dominant: (percent: number) => `${percent} % der aktiven Zeit stammen von einem einzigen Teilnehmer. Schau bei der Spielzeit deshalb auch auf die Zahl der Teilnehmer.`,
  friction: (worst: string, a: string, best: string, b: string) =>
    `${worst}: ${a} Teilnehmern hatten eine Sitzung mit mindestens 3 Ablehnungen. ${best}: ${b}. Beginne bei ${worst} mit den auffälligen Sitzungen.`,
  errors: (n: number, total: number) => `Bei ${formatNumber(n)} von ${formatNumber(total)} Teilnehmern ist ein Fehler aufgezeichnet. Prüfe die Spalte „Mit Fehler“ in der Vergleichstabelle.`,
  nothing: "Keine Gruppe mit mindestens 5 Teilnehmern fällt deutlich auf.",

  whole: "Alle Sitzungen im Detail",
  wholeNote: "Ab hier zählt der ganze Bericht, unabhängig vom gewählten Zeitraum.",
};
