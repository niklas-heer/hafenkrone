/** German copy for the merchant fleet ("Handelsflotte") and its five overseas ports. */
import type { PortId, PortPerk, ShipKind, ShippingLogEntry } from "../../engine/shipping.ts";
import { DE, formatNumber } from "./de.ts";

export interface PortCopy {
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
}

export interface ShipKindCopy {
  readonly name: string;
  readonly description: string;
}

export const SHIP_PORTS: Readonly<Record<PortId, PortCopy>> = {
  salzwiek: {
    name: "Salzwiek",
    tagline: "Salzsieder und Krabbenfischer im Watt",
    description: "Ein flaches Dorf zwischen Prielen und Salzpfannen. Holz und Korn sind hier knapp, Fisch und Wolle gibt es reichlich.",
  },
  birkenholm: {
    name: "Birkenholm",
    tagline: "Waldinsel der Zimmerleute",
    description: "Sägewerke und Bootsbauer unter hellen Birken. Man zahlt gut für Fisch und Stoff und teilt gern seine Schiffspläne.",
  },
  sonnenkap: {
    name: "Sonnenkap",
    tagline: "Obsthänge über warmem Wasser",
    description: "Terrassen voller Apfelbäume und Mostkeller. Wolle und Stoff für die kühlen Nächte sind begehrt.",
  },
  erzfoerde: {
    name: "Erzförde",
    tagline: "Bergwerke an einem tiefen Fjord",
    description: "Hier klingen Hämmer bei Tag und Nacht. Bergleute brauchen Brot, Most und warme Kleidung und verkaufen Erz und Werkzeug günstig.",
  },
  nebelmark: {
    name: "Nebelmark",
    tagline: "Gildenstadt hinter der Nebelbank",
    description: "Die reichste Stadt der Seekarte. Ihre Gilden zahlen am meisten für Werkzeug und Most und handeln mit feinem Stoff und Mehl.",
  },
};

export const SHIP_KIND_COPY: Readonly<Record<ShipKind, ShipKindCopy>> = {
  jolle: { name: "Küstenjolle", description: "Klein, flink und günstig. Ideal für die ersten Fahrten." },
  kogge: { name: "Lastkogge", description: "Bauchig und etwas langsamer, aber mit doppeltem Laderaum." },
  fleute: { name: "Windfleute", description: "Schlank und schnell, mit dem größten Laderaum der Flotte." },
};

export const SHIP_PERKS: Readonly<Record<PortPerk, { name: string; effect: string }>> = {
  pilot: { name: "Lotsen aus Salzwiek", effect: "Alle Schiffe segeln 15 % schneller." },
  shipwright: { name: "Werftmeister aus Birkenholm", effect: "Schiffe und Ausbauten kosten 25 % weniger Taler und Holz." },
  favor: { name: "Fürsprache von Sonnenkap", effect: "Jede Fahrt bringt 50 % mehr Ansehen." },
  brokers: { name: "Makler aus Erzförde", effect: "Alle Häfen zahlen 8 % mehr für deine Waren." },
  convoy: { name: "Geleit der Nebelmark", effect: "Alle Schiffe laden 25 % mehr." },
};

/** Original ship names, handed out in order. */
export const SHIP_NAMES: readonly string[] = [
  "Möwe",
  "Seeschwalbe",
  "Abendstern",
  "Flinke Grete",
  "Kranich",
  "Morgenrot",
  "Bernstein",
  "Lotsenkind",
  "Sturmvogel",
  "Kompassrose",
  "Nordlicht",
  "Hafenkrone",
];

const ROMAN = ["", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];

export function shipName(id: number): string {
  const index = Math.max(0, id - 1);
  const base = SHIP_NAMES[index % SHIP_NAMES.length]!;
  return `${base}${ROMAN[Math.floor(index / SHIP_NAMES.length)] ?? ` ${Math.floor(index / SHIP_NAMES.length) + 1}`}`;
}

export function portName(id: PortId): string {
  return SHIP_PORTS[id].name;
}

const good = (g: string | undefined): string => (g ? (DE.goods as Record<string, string>)[g] ?? g : "");

/** Island hours for a tick count (one tick is one island minute). */
export function formatVoyage(ticks: number): string {
  const hours = Math.round(ticks / 60);
  if (hours < 1) return "unter 1 Stunde";
  return hours === 1 ? "etwa 1 Stunde" : `etwa ${formatNumber(hours)} Stunden`;
}

export const SHIP = {
  title: "Handelsflotte",
  intro:
    "Deine Schiffe fahren feste Routen: Sie bringen einen Überschuss zu einem Hafen in Übersee und kehren mit Talern oder einer anderen Ware zurück. Eine Reserve bleibt immer im Lager.",
  locked: {
    title: "Die Werft wartet auf den ersten Schritt im Hafenbuch",
    text: "Sobald Holzfäller und Fischerei arbeiten, öffnet die Werft. Dann kannst du Schiffe bauen und Routen nach Übersee planen.",
  },
  stats: {
    ships: "Schiffe",
    voyages: "Fahrten",
    allies: "Verbündete",
    ports: "Häfen besucht",
  },
  fleetOf: (n: number, cap: number) => `${n} von ${cap} Liegeplätzen belegt`,
  guideTitle: "Nächster Schritt",
  guide: {
    build: "Baue in der Werft unten deine erste Küstenjolle.",
    export: (ship: string) => `Wähle für die ${ship} eine Ware, von der du genug im Lager hast.`,
    start: (ship: string) => `Die Route der ${ship} ist bereit. Tippe auf „Route starten“.`,
    waiting: (ship: string, need: number, g: string) => `Die ${ship} wartet, bis ${formatNumber(need)} ${g} über der Reserve im Lager liegen.`,
    storage: (ship: string) => `Die ${ship} kann nicht entladen, das Lager ist voll. Die Ware bleibt an Bord, bis Platz frei wird.`,
    grow: "Ein weiterer Liegeplatz ist frei. Ein zweites Schiff verdoppelt deinen Handel.",
    befriend: (port: string, missing: number, level: string) => `Noch ${formatNumber(missing)} Ansehen, dann bist du in ${port} „${level}“.`,
    done: "Alle Häfen sind verbündet. Deine Flotte segelt unter bester Flagge.",
  },
  first: {
    title: "Dein erstes Schiff",
    build: "Die Küstenjolle fährt für dich in fremde Häfen. Sie nimmt mit, was du übrig hast, und bringt Taler heim.",
    missing: "Was rot markiert ist, fehlt noch. Holz und Werkzeug verkauft auch der Händler.",
    missingGold: "Es fehlen noch Taler. Deine Stadt verdient sie mit der Zeit von allein.",
    buildNow: "Jolle bauen",
    trip: "Vorschlag für die erste Fahrt",
    idea: (n: number, g: string, port: string, keep: number) =>
      `${formatNumber(n)} ${g} nach ${port} bringen. ${formatNumber(keep)} ${g} bleiben immer im Lager.`,
    ideaLater: (g: string, port: string, need: number, keep: number) =>
      `${g} nach ${port} bringen, sobald ${formatNumber(need)} im Lager liegen. ${formatNumber(keep)} bleiben immer zu Hause.`,
    earns: (n: number) => `≈ ${formatNumber(n)} Taler`,
    duration: (time: string) => `${time} Minuten hin und zurück`,
    go: "Fahrt starten",
    again: "Danach fährt das Schiff von allein weiter. Du kannst die Route jederzeit anhalten oder unten selbst planen.",
    leaving: (ship: string) => `Alles bereit. Die ${ship} legt ab, sobald du wieder auf der Insel bist.`,
    waiting: (ship: string, n: number, g: string) => `Die ${ship} wartet auf Ladung. Es fehlen noch ${formatNumber(n)} ${g} im Lager.`,
    pausedHint: "Solange dieses Fenster offen ist, steht die Zeit still.",
    island: "Zur Insel",
    home: (time: string) => `Zurück in ${time}`,
  },
  jump: {fleet:"Flotte",yard:"Werft",chart:"Seekarte",log:"Logbuch"},
  sections: {
    fleet: "Deine Schiffe",
    route: "Route planen",
    ports: "Seekarte",
    yard: "Werft",
    log: "Logbuch",
  },
  noShips: "Noch liegt kein Schiff am Kai.",
  status: {
    docked: "Liegt am Kai",
    idle: "Wartet auf eine Route",
    waiting: "Wartet auf Ladung",
    storage: "Lager voll, wartet",
    outbound: (port: string) => `Segelt nach ${port}`,
    at_port: (port: string) => `Handelt in ${port}`,
    inbound: "Auf dem Heimweg",
    recalled: "Kehrt um",
  },
  level: (n: number) => `Stufe ${n}`,
  cargo: (n: number) => `${formatNumber(n)} Laderaum`,
  aboard: "An Bord",
  voyagesOf: (n: number) => (n === 1 ? "1 Fahrt" : `${formatNumber(n)} Fahrten`),
  earnedOf: (n: number) => `${formatNumber(n)} Taler erlöst`,
  steps: {
    port: "1 · Zielhafen",
    export: "2 · Ausfuhr",
    reserve: "3 · Reserve im Lager",
    back: "4 · Rückfracht",
  },
  hints: {
    port: "Nähere Häfen bedeuten mehr Fahrten, fernere zahlen oft besser.",
    export: "Grün markiert: Der Hafen zahlt gerade gut dafür.",
    reserve: "Diese Menge bleibt immer im Lager, damit deine Bürger und Werkstätten versorgt sind.",
    back: "Taler füllen die Kasse. Eine Ware wird vom Erlös gekauft, nur so viel, wie ins Lager passt.",
  },
  stock: (n: number) => `${formatNumber(n)} im Lager`,
  perUnit: (n: string) => `${n} Taler je Stück`,
  gold: "Taler",
  keepGold: "Erlös als Taler",
  fair: "Markttag",
  fairNote: (g: string) => `Markttag: ${g} gefragt`,
  wanted: "gefragt",
  cheap: "günstig",
  reserveMinus: "Reserve verringern",
  reservePlus: "Reserve erhöhen",
  noExport: "Keine Ausfuhr",
  forecastTitle: "Erwartung für eine volle Fahrt",
  forecast: {
    load: (n: number, g: string) => `${formatNumber(n)} ${g} laden`,
    revenue: (n: number) => `≈ ${formatNumber(n)} Taler Erlös`,
    imports: (n: number, g: string) => `≈ ${formatNumber(n)} ${g} zurück`,
    purse: (n: number) => `≈ ${formatNumber(n)} Taler zurück`,
    time: (t: string) => `Hin und zurück ${t}`,
    gain: (n: number) => `+${formatNumber(n)} Ansehen`,
    ready: (n: number, g: string) => `Bereit: ${formatNumber(n)} ${g} über der Reserve`,
    short: (have: number, need: number, g: string) => `Noch zu wenig: ${formatNumber(have)} von ${formatNumber(need)} ${g} über der Reserve`,
  },
  start: "Route starten",
  stop: "Nach dieser Fahrt anhalten",
  stopNow: "Route anhalten",
  recall: "Zurückrufen",
  recallNote: "Das Schiff kehrt mit seiner Ladung um. Nichts geht verloren.",
  upgrade: "Ausbauen",
  upgradeTo: (n: number) => `Ausbau auf Stufe ${n}`,
  upgradeNote: "+35 % Laderaum und +10 % Fahrt je Stufe",
  maxLevel: "Voll ausgebaut",
  build: "Bauen",
  speed: (n: number) => `Fahrt ${formatNumber(Math.round(n * 100))} %`,
  block: {
    locked: "Werft noch geschlossen",
    plans: (port: string) => `Pläne: „Vertraut“ mit ${port}`,
    fleet: "Alle Liegeplätze belegt",
    cost: "Es fehlen Baustoffe",
  },
  relation: {
    levels: ["Fremd", "Bekannt", "Vertraut", "Verbündet"] as const,
    points: (n: number, next: number | null) => (next === null ? `${formatNumber(n)} Ansehen` : `${formatNumber(n)} / ${formatNumber(next)} Ansehen`),
    visits: (n: number) => (n === 1 ? "1 Besuch" : `${formatNumber(n)} Besuche`),
  },
  rewardsTitle: "Belohnungen",
  rewards: {
    bonus: (pct: number) => `${pct} % bessere Preise`,
    chart: (port: string) => `Seekarte nach ${port}`,
    gift: (gold: number) => `Geschenk: ${formatNumber(gold)} Taler`,
    berth: "Ein weiterer Liegeplatz",
    plans: (kind: string) => `Baupläne: ${kind}`,
  },
  closed: (port: string, level: string) => `Seekarte fehlt: „${level}“ mit ${port}`,
  distance: (t: string) => `Fahrt ${t}`,
  wants: "Kauft gern",
  offers: "Verkauft",
  season: (name: string) => `Preise im ${name}`,
  logEmpty: "Noch keine Einträge. Die erste Fahrt steht bevor.",
} as const;

export function relationLevelName(level: number): string {
  return SHIP.relation.levels[Math.max(0, Math.min(3, level))]!;
}

/** One line in the fleet logbook. */
export function formatShippingLog(entry: ShippingLogEntry): string {
  const ship = entry.ship ? shipName(entry.ship) : "";
  const port = entry.port ? portName(entry.port) : "";
  const amount = formatNumber(entry.amount ?? 0);
  const gold = formatNumber(entry.gold ?? 0);
  switch (entry.code) {
    case "built":
      return `Die ${ship} läuft vom Stapel.`;
    case "upgraded":
      return `Die ${ship} ist jetzt auf Stufe ${entry.level ?? 1} ausgebaut.`;
    case "sailed":
      return `Die ${ship} segelt mit ${amount} ${good(entry.good)} nach ${port}.`;
    case "sold":
      return `Die ${ship} verkauft in ${port} ${amount} ${good(entry.good)} für ${gold} Taler.`;
    case "returned":
      return `Die ${ship} ist aus ${port} zurück.`;
    case "recalled":
      return `Die ${ship} wurde zurückgerufen.`;
    case "storage":
      return `Die ${ship} wartet mit Ladung am Kai, bis im Lager Platz ist.`;
    case "level":
      return `${port} nennt dich jetzt „${relationLevelName(entry.level ?? 0)}“.`;
    case "gift":
      return `${port} schenkt dir ${gold} Taler.`;
  }
}
