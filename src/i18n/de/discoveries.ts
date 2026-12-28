import type { DiscoveryBranch, DiscoveryId, MilestoneKind } from "../../engine/discoveries.ts";

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export const DISC = {
  title: "Entdeckungen",
  open: "Entdeckungen",
  intro:
    "Jeder Meilenstein bringt eine Erkenntnis. Gib sie mit Talern für eine Entdeckung aus. Danach kosten alle übrigen Entdeckungen je 40 Taler mehr.",
  root: "Kontor",
  rootNote: "Hier beginnt jede Route",
  points: (n: number) => (n === 1 ? "1 Erkenntnis frei" : `${n} Erkenntnisse frei`),
  pointsLabel: (n:number) => n === 1 ? "Erkenntnis frei" : "Erkenntnisse frei",
  pointsShort: "Erkenntnis",
  earned: (earned: number, total: number) => `${earned} von ${total} Meilensteinen erreicht`,
  made: (n: number, total: number) => `${n} von ${total} Entdeckungen gemacht`,
  noPoints: "Erreiche einen weiteren Meilenstein, um die nächste Erkenntnis zu verdienen.",
  tip: {
    label: "Vorschlag",
    depots: "Dein Holzlager ist voll. Mit Speicherbau passt mehr hinein.",
    forestry: "Mit Forstkunde kommt mehr Holz ins Lager. Das hilft beim Bauen und bei deinem ersten Schiff.",
    free: "Du kannst auch jede andere erste Entdeckung wählen.",
    show: (name: string) => `${name} ansehen`,
  },
  tier: ["I", "II", "III"] as const,
  effect: "Wirkung",
  requires: "Voraussetzungen",
  cost: "Kosten",
  onePoint: "1 Erkenntnis",
  gold: (n: string) => `${n} Taler`,
  research: "Erforschen",
  researched: "Erforscht",
  build: (name: string) => `${name} bauen`,
  previous: (name: string) => `${name} erforscht`,
  building: (name: string) => `Eine ${name} ist in Betrieb`,
  pointFree: "Eine freie Erkenntnis",
  goldHave: (n: string) => `${n} Taler in der Kasse`,
  block: {
    previous: (name: string) => `Erst ${name} erforschen`,
    building: (name: string) => `Erst eine ${name} betreiben`,
    points: "Keine Erkenntnis frei",
    gold: (n: string) => `Es fehlen ${n} Taler`,
  },
  branches: {
    learning: { name: "Gelehrte", tagline: "Schule, Bibliothek und Sternwarte" },
    logistics: { name: "Hafenwege", tagline: "Lager, Karren und Land" },
    commerce: { name: "Gewerbe", tagline: "Holz, Werkstätten und Steuern" },
  } satisfies Record<DiscoveryBranch, { name: string; tagline: string }>,
  nodes: {
    tutors: {
      name: "Lehrer",
      effect: "Schaltet die Schule frei (2×2). Häuser bis 12 Felder entfernt erhalten +8 Zufriedenheit.",
    },
    archives: {
      name: "Archive",
      effect:
        "Schaltet die Bibliothek frei (3×3). Jede Bibliothek schafft 25 Plätze je Ware. Die erste aktive Bibliothek bringt dem Kontor einen zusätzlichen Karren.",
    },
    stars: {
      name: "Sternkunde",
      effect:
        "Schaltet die Sternwarte frei (3×3). Sie erweitert dein Gebiet um 20 Felder wie ein Markt. Solange eine arbeitet, zahlen Lieferaufträge 25 % mehr Taler.",
    },
    depots: { name: "Speicherbau", effect: "Dein Lager fasst 30 Waren mehr." },
    axles: { name: "Geölte Achsen", effect: "Alle Karren fahren 25 % schneller." },
    survey: {
      name: "Landvermessung",
      effect: "Kontor und Marktplätze erweitern dein Gebiet um je 4 Felder mehr.",
    },
    forestry: { name: "Forstkunde", effect: "Holzfäller schlagen 20 % mehr Holz." },
    craft: {
      name: "Zunftwissen",
      effect: "Werkstätten, die einen Rohstoff verarbeiten, stellen 20 % mehr her. Das sind Weberei, Mühle, Bäckerei, Schmiede und Mosterei.",
    },
    markets: { name: "Marktordnung", effect: "Deine Steuern bringen 15 % mehr Taler." },
  } satisfies Record<DiscoveryId, { name: string; effect: string }>,
  milestonesTitle: "Meilensteine",
  milestonesNote: "Jeder erreichte Meilenstein bringt dauerhaft eine Erkenntnis.",
  milestoneReward: "+1 Erkenntnis",
  milestoneDone: "Erreicht",
  groups: {
    citizens: "Bewohner",
    harbor: "Hafen und Handel",
    industry: "Gewerbe",
  },
  milestone: {
    population: (n: number) => `${n} Einwohner zugleich`,
    upgrades: (n: number) => plural(n, "Hausaufstieg", "Hausaufstiege"),
    festivals: (n: number) => plural(n, "Stadtfest gefeiert", "Stadtfeste gefeiert"),
    charter: (n: number) => plural(n, "Hafenziel erfüllt", "Hafenziele erfüllt"),
    contracts: (n: number) => plural(n, "Lieferauftrag erfüllt", "Lieferaufträge erfüllt"),
    tools: (n: number) => `${n} Werkzeuge geschmiedet`,
    bread: (n: number) => `${n} Brote gebacken`,
    cider: (n: number) => `${n} Krüge Most gepresst`,
  } satisfies Record<MilestoneKind, (n: number) => string>,
  progress: (current: string, target: string) => `${current} / ${target}`,
};
