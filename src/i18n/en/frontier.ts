/** English copy for the illustrated free-island (frontier) generator modal. */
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
    name: "Fjord Coast",
    tagline: "Deep sea arms & sheltered coves",
    description:
      "Long headlands reach far into calm waters. Deeply carved inlets offer safe harbours, while wooded ridges shape the hinterland.",
    character: "Many harbour bays · distinct districts",
  },
  delta: {
    name: "River Delta",
    tagline: "Branching channels & fertile isles",
    description:
      "Multiple waterways divide the land into fertile alluvial islands and bright sandbanks. Along the river channels there is room for plenty of Fishing Huts.",
    character: "Rich coastline · fertile islands",
  },
  lagoon: {
    name: "Lagoon Ring",
    tagline: "Sweeping arc & calm inner waters",
    description:
      "A wide ring of green meadows and fine beaches encloses a sheltered lagoon. Around the inner basin rises a protected harbour town.",
    character: "Sheltered lagoon · ring-shaped town",
  },
  lake: {
    name: "Lake District",
    tagline: "Woodland lakes and narrow land bridges",
    description:
      "Broad meadows lie between lakes and streams. Keep the narrow land bridges clear for your carts.",
    character: "Wide meadows · quiet lakes",
  },
  cape: {
    name: "Cape Land",
    tagline: "Broad headlands & gentle coves",
    description:
      "Broad, gently rolling headlands reach far into the sea, with sheltered sandy coves between them. The hilly heartland stays open meadow, with wind-tousled copses out on the capes.",
    character: "Abundant building land · sheltered coves",
  },
};

export const FRONTIER_SIZES: Readonly<Record<FrontierSize, FrontierSizeCopy>> = {
  72: {
    label: "Wide Island",
    dimensions: "72 × 72",
    areaBadge: "2.2× Atlas area",
    description:
      "Generous building land with clear routes between Trading Post, fields and harbour town.",
    span: "1.5 times as wide as an Atlas island",
  },
  96: {
    label: "Great Island",
    dimensions: "96 × 96",
    areaBadge: "4× Atlas area",
    description:
      "A vast sea chart for sprawling districts, long trade roads and multiple quarters.",
    span: "twice as wide as an Atlas island",
  },
  128: {
    label: "Archipelago",
    dimensions: "128 × 128",
    areaBadge: "7× Atlas area",
    description:
      "An entire island realm spanning several landscapes. Plan roads and extra Trading Posts early, as distances grow long.",
    span: "2.7 times as wide as an Atlas island",
  },
  160: {
    label: "Continent",
    dimensions: "160 × 160",
    areaBadge: "11× Atlas area",
    description:
      "The largest sea chart for long sessions. Requires a little more processing power on older devices.",
    span: "more than three times as wide as an Atlas island",
  },
};

export const FRONTIER_DE = {
  title: "Free Island",
  destination: ({ shape, size, number }: FrontierSettings) =>
    `${FRONTIER_SHAPES[shape].name} · ${size} × ${size} · Chart No. ${number}`,
  subtitle: "Chart your own sea map",
  previewLabel: "Sea chart preview",
  previewCaption: "The anchor marks where your Trading Post stands.",
  shapeHeading: "Coastline",
  sizeHeading: "Island size",
  sizeHint: "Scale: the dashed square shows a 48 × 48-tile island from the Maritime Atlas.",
  numberHeading: "Chart number",
  numberHint:
    "Choose a number between 1 and 999,999 or roll again. The same choice always creates the same island.",
  numberInputLabel: "Chart number between 1 and 999,999",
  numberBadge: (n: number) => `No. ${n}`,
  applyNumber: "Apply",
  reroll: "Roll again",
  slotNoticeTitle: "One slot for your free island",
  slotNoticeBody:
    "Free islands share a single save slot. The named islands in the Maritime Atlas, your voyage town and all medals stay safe.",
  proceed: "Sail to island",
  proceedHint: "You will confirm departure in the next step.",
  backToMenu: "Back to menu",
  chartAlt: (shapeName: string, size: FrontierSize, number: number) =>
    `Sea chart preview: ${shapeName}, ${size} by ${size} tiles, chart number ${number}`,
  survey: {
    regionLabel: "Sea chart survey",
    sizeLabel: "Chart size",
    landLabel: "Building land",
    forestLabel: "Woodland",
    coastLabel: "Coastline",
    dimensionsValue: (w: number, h: number) => `${w} × ${h}`,
    tilesValue: (count: number) => `${formatNumber(count)} tiles`,
    percentValue: (pct: number) => `${pct}%`,
  },
} as const;
