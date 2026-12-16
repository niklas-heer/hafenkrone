import { formatNumber } from "./de.ts";

export const WORK_TEXT = {
  title: "What we’re building together",
  waiting: "After the first Town Festival, you can develop three places here.",
  intro:
    "Every stage takes effect at once. Build at all three places at your own pace. If you move a building, its additions move with it.",
  garden: [
    "Blossom Court by the Fountain",
    "Rose Pillars",
    "Climbing Walk",
    "Gardeners’ Arbour",
    "60 more coins at each Town Festival per stage",
  ],
  quay: [
    "Silk Exchange at the Market",
    "Pennant Masts",
    "Sailcloth Hall",
    "Pilot’s Bell",
    "Your ships sail 8% faster per stage",
  ],
  academy: [
    "School of Roadbuilders",
    "Surveyors’ Poles",
    "Gallery of Stars",
    "Celestial Clock",
    "All carts travel 5% faster per stage",
  ],
  need: (name: string) => `For this you need “${name}” in operation.`,
  build: "Confirm addition",
  finished: "Complete",
  where: "View",
  progress: (n: number, all: number) => `${n} of ${all} stages built`,
  affordable: (name: string) => `Available now: ${name}`,
  saving: (name: string, gold: number) =>
    `Next up: ${name}, ${formatNumber(gold)} more ${Math.round(gold) === 1 ? "coin" : "coins"} needed`,
  giftReady: (name: string) => `The next thank-you for ${name} is ready`,
  later: "Once all nine stages are built, the town can thank its families with gifts.",
  // The first entry is the title. Then one gift for each family, and a second set for their next turn.
  community: [
    "Thanks to the Neighbours",
    "Jette Mohn gets a new postbag. All the neighbours have signed the inside.",
    "Pelle Riek gets a workbench of his own, at exactly the right height.",
    "Alva Kruse gets a long table. Today there’s room for the whole street.",
    "Sönke Seehusen gets a telescope. Every child can have a look through it.",
    "Runa Feld gets paper for a map on which every house has a name.",
    "Bent Holm gets a bell for his front door. You can hear it down on the quay.",
    "Jette Mohn gets a bench for a rest on her post round.",
    "Pelle Riek gets cloth for new pennants. The whole street is helping to sew them.",
    "Alva Kruse gets an oven in the yard for everyone to use.",
    "Sönke Seehusen gets a rowing boat for outings with the neighbours.",
    "Runa Feld gets a display case for the finest island maps.",
    "Bent Holm gets a carillon. Every family may choose a song.",
  ],
  giftIntro:
    "All three places are complete. If you like, the town can now thank its families, one after another.",
  giftEffect:
    "Sick neighbours recover at once and any drought ends. For one island day there will be no new fires, illnesses or droughts.",
  giftNext: (name: string) => `Next up: ${name}`,
  giftBuild: "Confirm gift",
  giftVisit: "Visit the family",
  giftCount: (n: number) => (n === 1 ? "1 gift given" : `${formatNumber(n)} gifts given`),
  giftLatest: (name: string, date: string) => `Most recent: ${name} · ${date}`,
  quiet: (date: string) => `All calm until ${date}. After that you can give the next gift.`,
  noFamily: "Once one of the families you know has a home, you can thank them.",
  step: (n: number) => `Stage ${n} of 3`,
};
