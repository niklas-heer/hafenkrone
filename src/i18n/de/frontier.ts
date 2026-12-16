/** German copy for the illustrated free-island (frontier) generator modal. */
import { formatNumber } from "./de.ts";

import type { FrontierSettings, FrontierShape } from "../../engine/frontiers.ts";
export type { FrontierShape };
export type FrontierSize = FrontierSettings["size"];

export interface FrontierShapeCopy {
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly character: string;
}

export interface FrontierSizeCopy {
  readonly label: string;
  readonly dimensions: string;
  readonly areaBadge: string;
  readonly description: string;
  /** How far the island reaches, compared with a 48 × 48 Seeatlas island. */
  readonly span: string;
}

export const FRONTIER_SHAPES: Readonly<Record<FrontierShape, FrontierShapeCopy>> = {
  fjord: {
    name: "Fjordküste",
    tagline: "Tiefe Meeresarme & geschützte Buchten",
    description:
      "Langgezogene Landzungen greifen weit ins ruhige Fahrwasser. Tief eingeschnittene Buchten schenken sichere Hafenplätze, während bewaldete Höhenrücken das Hinterland prägen.",
    character: "Viele Hafenbuchten · gegliederte Viertel",
  },
  delta: {
    name: "Flussdelta",
    tagline: "Verzweigte Arme & fruchtbare Inseln",
    description:
      "Mehrere Wasserläufe teilen das Land in fruchtbare Schwemminseln und helle Sandbänke. An den Flussarmen ist Platz für zahlreiche Fischerhütten.",
    character: "Reiche Küstenlinie · fruchtbare Inseln",
  },
  lagoon: {
    name: "Lagunenring",
    tagline: "Geschwungener Bogen & stilles Innenwasser",
    description:
      "Ein weiter Kranz aus grünen Wiesen und feinen Stränden umschließt eine windstille Lagune. Rund um das innere Becken entsteht eine geschützte Hafenstadt.",
    character: "Geschützte Lagune · ringförmige Stadt",
  },
  lake: {
    name: "Seenplatte",
    tagline: "Waldseen und schmale Landbrücken",
    description:
      "Zwischen Seen und Bächen liegen weite Wiesen. Halte die schmalen Landbrücken für deine Karren frei.",
    character: "Weite Wiesen · stille Seen",
  },
  cape: {
    name: "Kapland",
    tagline: "Breite Landzungen & sanfte Buchten",
    description:
      "Breite, sanft gewellte Landzungen ragen weit ins Meer, dazwischen liegen geschützte Sandbuchten. Das hügelige Herzland bleibt offene Wiese, nur draußen auf den Kaps stehen windzerzauste Wäldchen.",
    character: "Viel Bauland · geschützte Buchten",
  },
};

export const FRONTIER_SIZES: Readonly<Record<FrontierSize, FrontierSizeCopy>> = {
  72: {
    label: "Weite Insel",
    dimensions: "72 × 72",
    areaBadge: "2,2× Atlas-Fläche",
    description:
      "Großzügiges Bauland mit übersichtlichen Wegen zwischen Kontor, Feldern und Hafenstadt.",
    span: "1,5-mal so breit wie eine Atlas-Insel",
  },
  96: {
    label: "Großinsel",
    dimensions: "96 × 96",
    areaBadge: "4× Atlas-Fläche",
    description:
      "Riesige Seekarte für ausgedehnte Viertel, lange Handelsstraßen und mehrere Ortsteile.",
    span: "doppelt so breit wie eine Atlas-Insel",
  },
  128: {
    label: "Inselreich",
    dimensions: "128 × 128",
    areaBadge: "7× Atlas-Fläche",
    description:
      "Ein ganzes Inselreich mit mehreren Landschaften. Plane Straßen und weitere Kontore früh, die Wege werden lang.",
    span: "2,7-mal so breit wie eine Atlas-Insel",
  },
  160: {
    label: "Kontinent",
    dimensions: "160 × 160",
    areaBadge: "11× Atlas-Fläche",
    description:
      "Die größte Seekarte für lange Partien. Braucht auf älteren Geräten etwas mehr Rechenleistung.",
    span: "mehr als dreimal so breit wie eine Atlas-Insel",
  },
};

export const FRONTIER_DE = {
  title: "Freie Insel",
  destination: ({ shape, size, number }: FrontierSettings) =>
    `${FRONTIER_SHAPES[shape].name} · ${size} × ${size} · Karte Nr. ${number}`,
  subtitle: "Eigene Seekarte entwerfen",
  previewLabel: "Seekartenvorschau",
  previewCaption: "Der Anker zeigt, wo dein Kontor steht.",
  shapeHeading: "Küstenform",
  sizeHeading: "Inselgröße",
  sizeHint: "Maßstab: Das gestrichelte Quadrat ist eine Insel aus dem Seeatlas mit 48 × 48 Feldern.",
  numberHeading: "Kartennummer",
  numberHint:
    "Wähle eine Nummer zwischen 1 und 999.999 oder würfle neu. Dieselbe Auswahl erzeugt stets dieselbe Insel.",
  numberInputLabel: "Kartennummer zwischen 1 und 999.999",
  numberBadge: (n: number) => `Nr. ${n}`,
  applyNumber: "Übernehmen",
  reroll: "Neu würfeln",
  slotNoticeTitle: "Ein Platz für deine freie Insel",
  slotNoticeBody:
    "Freie Inseln teilen sich genau einen Speicherplatz. Die benannten Inseln im Seeatlas, deine Reisestadt und alle Auszeichnungen bleiben sicher.",
  proceed: "Insel ansteuern",
  proceedHint: "Im nächsten Schritt bestätigst du den Aufbruch.",
  backToMenu: "Zurück zum Menü",
  chartAlt: (shapeName: string, size: FrontierSize, number: number) =>
    `Seekartenvorschau: ${shapeName}, ${size} mal ${size} Felder, Kartennummer ${number}`,
  survey: {
    regionLabel: "Vermessung der Seekarte",
    sizeLabel: "Kartenmaß",
    landLabel: "Baugrund",
    forestLabel: "Waldanteil",
    coastLabel: "Uferlinie",
    dimensionsValue: (w: number, h: number) => `${w} × ${h}`,
    tilesValue: (count: number) => `${formatNumber(count)} Felder`,
    percentValue: (pct: number) => `${pct} %`,
  },
} as const;
