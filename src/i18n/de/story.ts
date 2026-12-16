import type { Ambition, First } from "../../engine/story.ts";
import { formatNumber } from "./de.ts";

export const MEMORY: Record<First, string> = {
  family: "Im ersten Haus brennt Licht. Eine Familie ist eingezogen.",
  chain: "Aus der ersten Lieferung ist in der Werkstatt etwas Neues entstanden.",
  upgrade: "Die ersten Nachbarn bauen ihr Haus aus.",
  contract: "Der erste Auftrag ist erfüllt. Unser Hafen hat einen Handelspartner.",
  light: "Weit draußen auf See sieht man jetzt unser Leuchtfeuer.",
  sailing: "Leinen los! Das erste eigene Handelsschiff sticht in See.",
  festival: "Heute teilen die Nachbarn Brot und Most beim ersten Stadtfest.",
};
export const TITLES: Record<Ambition, [string, string, string]> = {
  garden: [
    "Stadt der Gärten",
    "Rosen, Linden und Wasserspiele vor jeder Haustür.",
    "Alle Wohnhäuser erhalten 5 Punkte Zufriedenheit.",
  ],
  trade: ["Tor zum Meer", "Schicke eigene Schiffe zu neuen Handelspartnern.", "Die Flotte segelt 15 % schneller."],
  craft: [
    "Stadt der Meister",
    "Vom Korn bis zum Brot zählt jedes Stück aus eigener Herstellung.",
    "Verarbeitende Betriebe arbeiten 7 % schneller.",
  ],
  study: [
    "Stadt der Gelehrten",
    "Erkunde im Wissensbaum den Weg von der Schule zur Sternwarte.",
    "Zwei zusätzliche Karren unterstützen das Kontor.",
  ],
  island: [
    "Aus eigener Kraft",
    "Versorge eine große Stadt mit allen heimischen Warenketten.",
    "Im Lager ist Platz für 50 weitere Stück je Ware.",
  ],
};
export const TASKS: Record<string, string> = {
  parks: "Bewohnte Häuser mit allen drei Gartenarten",
  festivals: "Stadtfeste",
  ports: "Besuchte Häfen",
  voyages: "Handelsreisen",
  allies: "Verbündete Häfen",
  tools: "Werkzeug geschmiedet",
  bread: "Brote gebacken",
  cider: "Most gekeltert",
  discoveries: "Entdeckungen",
  campus: "Schule, Bibliothek und Sternwarte in Betrieb",
  people: "Bewohner",
  chains: "Verschiedene Warenbetriebe in Betrieb",
  stores: "Je Fisch, Stoff, Werkzeug, Brot und Most im Lager",
};
export const STORY = {
  memories: "Die ersten Meilensteine",
  title: "Inselträume",
  lead: "Was soll deine Stadt berühmt machen? Alle Ziele zählen zugleich. Du kannst jederzeit wechseln.",
  sellTools:
    "Das Werkzeuglager ist voll. Verkaufe ein paar Werkzeuge oder nutze sie zum Bauen, damit die Schmiede weiterarbeitet.",
  mark: "Im Blick behalten",
  clear: "Zur Seite legen",
  honors: "Stadtehre",
  fund: "Stadtehre stiften",
  done: "Gestiftet",
  book: "Zu den Inselträumen",
  replay: "Leuchtfeuer feiern",
  then: "Bleibende Wirkung",
  endow: "Stiften",
  expense: (n: number) => `Kostet ${formatNumber(n)} Taler`,
  granted: (name: string) => `Die Stadt trägt jetzt den Titel „${name}“.`,
  price: (n: number) => `${formatNumber(n)} Taler`,
  cost: (n: number) => `Für die Stiftung fehlen noch ${formatNumber(n)} Taler.`,
  confirm: (n: number) => `Die Stiftung kostet einmalig ${formatNumber(n)} Taler. Das Wappen bleibt auf deiner Insel.`,
  readyLabel: "Bereite Stadtehren",
  readyTag: "Bereit zur Stiftung",
  readyEyebrow: "Stadtehre bereit!",
  readyCount: (n: number) => (n === 1 ? "1 Stadtehre bereit" : `${formatNumber(n)} Stadtehren bereit`),
  readyCountBang: (n: number) => `${formatNumber(n)} Stadtehren bereit!`,
  readyBannerShort: (name: string) => `${name} bereit`,
  readyOne: (cost: number) => `Alle Ziele erfüllt · Stiftung für ${formatNumber(cost)} Taler`,
  readyMany: "Im Hafenbuch siehst du die Vorteile und Kosten.",
  readyAlso: (n: number) =>
    n === 1 ? "Eine weitere Stadtehre ist bereit." : `${formatNumber(n)} weitere Stadtehren sind bereit.`,
  readyCalloutOne: "Stadtehre bereit zur Stiftung!",
  readyCalloutMany: (n: number) => `${formatNumber(n)} Stadtehren bereit zur Stiftung!`,
  readyCalloutLeadOne: "Deine Stadt hat alle Ziele erfüllt. Prüfe die Kosten und stifte das Wappen.",
  readyCalloutLeadMany:
    "Deine Stadt hat mehrere Titel verdient. Wähle eine Stadtehre, prüfe die Kosten und stifte ihr Wappen.",
  confirmHeading: "Stadtehre stiften",
  confirmOpenAbove: "Bestätigung oben geöffnet",
  claimOne: (cost: number) => `Stadtehre stiften · ${formatNumber(cost)} Taler`,
  chooseHonor: "Stadtehre auswählen",
  readyOthersLabel: (names: string) => `Bereit zur Stiftung: ${names}`,
  harborReadyTitle: (names: string, count: number) =>
    count === 1
      ? `Hafenbuch · Stadtehre bereit: ${names}`
      : `Hafenbuch · ${formatNumber(count)} Stadtehren bereit: ${names}`,
  later: "Hinweis schließen",
  steps: [
    ["Warenwege", "Tippe oben auf Holz. Im Lager siehst du, was fertig ist und was der Karren noch bringt."],
    [
      "Nachbarn",
      "Im Hafenrat erzählen dir die ersten Nachbarn von ihren Plänen. Du entscheidest, wann du ihnen hilfst.",
    ],
    [
      "Wissen",
      "Mit dem Wachstum verdient die Stadt Wissen. Entdecke zum Beispiel bessere Achsen für schnellere Karren.",
    ],
    ["Handel", "Das Schiff kauft Überschüsse. Für einen Auftrag darfst du auch auf den nächsten Besuch warten."],
    ["Stadtfest", "Ab vier Häusern legen die Wirte für das erste Fest drei Brote und drei Krüge Most im Lager zurück."],
  ] as const,
  routes: "Die helle Spur zeigt den Weg des Karrens.",
  review: "Erste Schritte nachlesen",
  progress: (n: number, m: number) => `${formatNumber(n)} von ${formatNumber(m)}`,
};
