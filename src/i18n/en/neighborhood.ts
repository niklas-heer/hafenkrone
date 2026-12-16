/**
 * English text for the Harbour Council (see `src/engine/neighborhood.ts`).
 *
 * `NEIGHBORHOOD` holds the stories; `neighborhoodView(state)` turns the engine
 * status into ready-to-render cards with effect, hint, progress and cost text.
 */
import {
  CHAPTERS,
  RESIDENT_POOL,
  THREADS,
  history,
  landmark,
  residentIndex,
  threadStatus,
  type Choice,
  type Cost,
  type Effect,
  type Feat,
  type NeighborhoodBonuses,
  type NeighborhoodStat,
  type Shortfall,
  type Thread,
} from "../../engine/neighborhood.ts";
import type { GameState, GoodType } from "../../engine/types.ts";
import { DE, formatNumber } from "./de.ts";

type Story = (name: string) => string;

export interface OptionText {
  label: string;
  text: string;
  /** The contribution to this neighbor’s project. */
  piece: string;
}

export interface ChapterText {
  title: string;
  story: Story;
  /** Reaction to the previous chapter's pick (index = option), absent for the first chapter. */
  after?: readonly [Story, Story];
  options: readonly [OptionText, OptionText];
}

export interface ThreadText {
  role: string;
  title: string;
  tagline: string;
  /** The neighbor’s part of the waterfront. */
  corner: string;
  names: readonly string[];
  chapters: readonly ChapterText[];
  epilogue: Story;
}

const THREAD_TEXT: Record<Thread, ThreadText> = {
  garden: {
    role: "Gardener",
    title: "The Harbour Garden",
    tagline: "Flower beds, bees and a place to linger",
    corner: "Garden Corner",
    names: ["Hedda", "Malwine", "Tilde", "Wiebke", "Frauke", "Ilsabe"],
    chapters: [
      {
        title: "Seeds from the Sea Chest",
        story: (n) =>
          `${n} has opened a sea chest that washed up on the beach. Inside were seeds, wrapped in oilcloth and as dry as the day they were packed. “Somebody loved these very much,” she says. “Now it’s our turn.” Where should the island’s first garden grow?`,
        options: [
          {
            label: "A herb bed by the Trading Post",
            text: "Thyme, mint and marigolds, right where everyone passes by. Anyone waiting at the Trading Post can pinch a leaf.",
            piece: "Herb bed",
          },
          {
            label: "Beehives by the hedge",
            text: "Six planks for three straw hives. Soon the bees will be humming over apple blossom and cornfields.",
            piece: "Bee stand",
          },
        ],
      },
      {
        title: "Four Houses, One Water Butt",
        after: [
          (n) => `Ever since the herb bed went in, people have been stopping at the Trading Post to talk about the weather. ${n} listens and smiles.`,
          (n) => `The bees have given their first honey. ${n} has left a jar on every doorstep.`,
        ],
        story: (n) =>
          `Four houses, four watering cans and just one water butt. ${n} suggests that the neighbours share the gardening. But how?`,
        options: [
          {
            label: "Vegetable plots to rent",
            text: "Each house rents a plot for a few pennies. The money goes into the town coffers and the vegetables go into the pot.",
            piece: "Rented plots",
          },
          {
            label: "A root cellar in the hillside",
            text: "Twelve beams hold up a cool cellar, where turnips, apples and everything else will keep through the winter.",
            piece: "Root cellar",
          },
        ],
      },
      {
        title: "Clover Up to the Hips",
        after: [
          (n) => `The rented plots have turned into a competition. Every autumn, ${n} awards a medal for the best pumpkin.`,
          (n) => `The root cellar smells of apples. ${n} swears it’s easier to think down there.`,
        ],
        story: (n) =>
          `Eighty people live on the island now, and ${n} knows every one of them by first name. Behind the houses the clover is in flower, hip-high. “We’ll make something of that,” she says, rolling up her sleeves.`,
        options: [
          {
            label: "A clover meadow for festivals",
            text: "Benches, paper lanterns and a fried-fish stall at the edge. Every Town Festival will draw more guests, and they’ll leave their coins behind.",
            piece: "Festival meadow",
          },
          {
            label: "Hay for sheep and fields",
            text: "The clover is mown, dried and fed to the animals. The sheep give more wool and the soil bears more grain.",
            piece: "Hay barn",
          },
        ],
      },
      {
        title: "The Rose Arch",
        after: [
          (n) => `Since the party in the clover meadow, ${n} has been wearing a string of paper lanterns as a scarf. Nobody dares mention it.`,
          (n) => `The sheep now follow ${n} about like dogs. She insists it’s the clover.`,
        ],
        story: (n) =>
          `After the Town Festival, ${n} stood for a long while by the last empty bed in the Harbour Garden. “It wants something green,” she says. “Something that’ll still be here when we’re all old.”`,
        options: [
          {
            label: "A scented garden for everyone",
            text: "Roses, lavender and canvas sails for shade. Anyone who sits here is happy with their town.",
            piece: "Rose arch",
          },
          {
            label: "A nursery with a market stall",
            text: "Seedlings, young apple trees and cut flowers for the whole coast. The nursery pays taxes every cycle.",
            piece: "Greenhouse",
          },
        ],
      },
    ],
    epilogue: (n) => `${n} has soil under her fingernails and a garden they talk about all the way to the mainland.`,
  },
  craft: {
    role: "Carpenter",
    title: "The Workbench",
    tagline: "Wood shavings, wheels and a crane on the quay",
    corner: "Workshop Arch",
    names: ["Jost", "Hinnerk", "Bendix", "Lorenz", "Fiete", "Ole"],
    chapters: [
      {
        title: "Shavings in the Wind",
        story: (n) =>
          `${n} uses the first timber to build a workbench on the quay. Above the door he leaves room for a big clock. “I’ll carve the cogs myself.” He turns to you. “I can lend you a hand,” he says. “Where do I start?”`,
        options: [
          {
            label: "Light cartwheels",
            text: "Five planks, bent to shape and fitted with spokes. The carts will roll along noticeably faster.",
            piece: "Wheelwright’s bench",
          },
          {
            label: "A grindstone for the axes",
            text: "All it costs is an afternoon by the stream. Sharp axes cut more wood.",
            piece: "Grindstone",
          },
        ],
      },
      {
        title: "A Workshop with a Roof",
        after: [
          (n) => `The carts have stopped squeaking. Every morning the carters tip their caps to ${n}.`,
          (n) => `The woodcutters swear by the grindstone. One of them even baked ${n} a butter cake.`,
        ],
        story: (n) =>
          `Thirty people, and every one of them has something that needs mending. ${n} is still working under the open sky. He already has plans for a proper workshop, and he knows exactly what he’ll build in it first.`,
        options: [
          {
            label: "Tall shelves for the Trading Post",
            text: "Fifteen planks become shelves that reach right up to the rafters. The warehouse will hold more.",
            piece: "Planing bench",
          },
          {
            label: "A toolbox for everyone",
            text: "A lending box of hammers, pliers and chisels. The smithies and iron mines will get through their work faster.",
            piece: "Tool wall",
          },
        ],
      },
      {
        title: "The Forge Is Glowing",
        after: [
          (n) => `If you’re looking for something, it’s on the shelves now. ${n} has labelled every compartment in chalk.`,
          (n) => `The toolbox always comes back complete. ${n} says there’s no finer compliment.`,
        ],
        story: (n) =>
          `The new smithy is ${n}’s favourite place. Every evening he and the blacksmith bet on which of them can make the finer piece. This time they’re after something big.`,
        options: [
          {
            label: "Iron-shod carts",
            text: "Iron tyres for every wheel. The carts will make good time even on bumpy tracks.",
            piece: "Iron tyres",
          },
          {
            label: "A guild sign above the door",
            text: "A wrought-iron sign brings in customers from near and far. The town collects more tax every cycle.",
            piece: "Guild sign",
          },
        ],
      },
      {
        title: "The Harbour Crane",
        after: [
          (n) => `The iron tyres ring on the cobbles like little bells. ${n} can tell who’s coming by the sound of the wheels.`,
          (n) => `People are already waiting under the guild sign in the mornings. ${n} has put a bench out for them.`,
        ],
        story: (n) =>
          `The island has now forged forty tools of its own. At night ${n} sketches on a board in charcoal: a crane for the harbour, or a training workshop for young people. He can’t manage both.`,
        options: [
          {
            label: "A crane of solid oak",
            text: "Ships are loaded faster, and the traders gladly pay for the trouble. Every sale brings in more coins.",
            piece: "Harbour crane",
          },
          {
            label: "A training workshop",
            text: "Bread for the apprentices, coins for the masters. The weavers, bakers and cider makers will all work faster.",
            piece: "Training workshop",
          },
        ],
      },
    ],
    epilogue: (n) => `${n} has handed his workbench on to an apprentice. He still drops in every morning.`,
  },
  sail: {
    role: "Skipper",
    title: "The Sea Chest",
    tagline: "Nets, traders and a light in the night",
    corner: "Beacon Mast",
    names: ["Merle", "Swantje", "Gesa", "Ragna", "Thalke", "Enna"],
    chapters: [
      {
        title: "Mending Nets",
        story: (n) =>
          `${n} came over on the first fishing boat and keeps an eye on the sea even when she’s sitting ashore. Today she’s mending nets and telling tales of harbours none of us has ever seen.`,
        options: [
          {
            label: "Make new nets",
            text: "Four poles for a stretching frame, plus some fine twine. The fishing huts will catch more.",
            piece: "Net frame",
          },
          {
            label: "Sailors’ yarns at dusk",
            text: "She tells her stories on the quay, and those who listen stay. Every house is a little happier.",
            piece: "Storyteller’s bench",
          },
        ],
      },
      {
        title: "The Trader Comes Alongside",
        after: [
          (n) => `The new nets are so good that ${n} counts them at night, just to be sure none has gone missing.`,
          (n) => `The children come to ${n}’s evenings now too. That hasn’t made the stories any shorter.`,
        ],
        story: (n) =>
          `The town has traded with the visiting merchant twice now. ${n} watched with a frown. “He’s laughing up his sleeve at us,” she says. “We can do better than that.”`,
        options: [
          {
            label: "Learn to haggle",
            text: "Eighty coins for a harbour ledger listing every price along the coast. After that, every sale brings in more.",
            piece: "Price board",
          },
          {
            label: "A herring feast on the pier",
            text: "Fifteen fish on the grill. From then on, guests from the neighbouring islands come to every Town Festival.",
            piece: "Smokehouse",
          },
        ],
      },
      {
        title: "A Light to Come Home By",
        after: [
          (n) => `The trader greets ${n} with a handshake these days. He knows that she knows his prices.`,
          (n) => `They’re still talking about the herring feast on the mainland. ${n} got to know three captains there.`,
        ],
        story: (n) =>
          `The island’s ships have already made four voyages. In the evenings ${n} stands on the pier and counts the lights on the horizon. “Our ships should be able to find their way home,” she says, “even in the thickest fog.”`,
        options: [
          {
            label: "A lighthouse with a copper lens",
            text: "Tools and coins for a lens that shines far out across the water. The ships will sail faster.",
            piece: "Lighthouse",
          },
          {
            label: "A pilot house with a storeroom",
            text: "Wood and sailcloth for a pilot house on the quay. More storage space and better prices for your goods.",
            piece: "Pilot house",
          },
        ],
      },
    ],
    epilogue: (n) => `${n} no longer goes to sea herself. But every ship that comes home sounds its horn for her.`,
  },
};

const STAT_TEXT: Record<NeighborhoodStat, (n: number) => string> = {
  festivals: (n) => (n === 1 ? "One Town Festival celebrated" : `${formatNumber(n)} Town Festivals celebrated`),
  tradesCompleted: (n) => (n === 1 ? "Traded with the merchant once" : `Traded with the merchant ${formatNumber(n)} times`),
  contractsCompleted: (n) => (n === 1 ? "One trader’s order fulfilled" : `${formatNumber(n)} trader’s orders fulfilled`),
  upgradesCompleted: (n) => (n === 1 ? "One house upgraded" : `${formatNumber(n)} houses upgraded`),
  toolsProduced: (n) => `${formatNumber(n)} ${n === 1 ? "tool" : "tools"} forged`,
  breadProduced: (n) => `${formatNumber(n)} ${n === 1 ? "loaf" : "loaves"} of bread baked`,
  ciderProduced: (n) => `${formatNumber(n)} ${n === 1 ? "barrel" : "barrels"} of cider pressed`,
};

const pct = (v: number) => `${formatNumber(v * 100)}%`;
const coins = (v: number) => `${formatNumber(v)} ${Math.round(v) === 1 ? "coin" : "coins"}`;

export const NEIGHBORHOOD = {
  title: "Harbour Council",
  open: "Harbour Council",
  intro: "With every decision, one of the three landmarks on the quay grows. Take your time. The proposals will wait for you.",
  landmarkName: "The three landmarks on the quay",
  landmarkProgress: (stage: number, max: number) => `${stage} of ${max} pieces built`,
  landmarkDone: "All three landmarks on the quay are finished.",
  chapterOf: (i: number, total: number) => `Chapter ${i} of ${total}`,
  threadDone: "This story has been told.",
  pending: (n: number) => (n === 1 ? "One chapter is waiting" : `${n} chapters are waiting`),
  nonePending: "No chapters are waiting right now. The neighbours will be in touch as the town grows.",
  effect: "Effect",
  hint: "Unlocks with",
  cost: "Cost",
  progress: (current: number, required: number) => `${formatNumber(current)} / ${formatNumber(required)}`,
  choose: "Decide",
  chosen: "Chosen",
  free: "Free",
  piece: (piece: string) => `Builds: ${piece}`,
  historyTitle: "Chronicle",
  historyEmpty: "No decisions made yet.",
  bonusesTitle: "Lasting benefits",
  bonusesEmpty: "No benefits yet.",
  block: {
    locked: "Not unlocked yet",
    complete: "Story complete",
    cost: (missing: string) => `Still needed: ${missing}`,
  },
  effects: {
    taxPerCycle: (v: number) => `+${coins(v)} per tax cycle`,
    satisfaction: (v: number) => `+${formatNumber(v)} satisfaction in every house`,
    production: (good: GoodType, v: number) => `${DE.goods[good]}: +${pct(v)} production`,
    shipSpeed: (v: number) => `+${pct(v)} ship speed`,
    cartSpeed: (v: number) => `+${pct(v)} cart speed`,
    storage: (v: number) => `+${formatNumber(v)} storage space`,
    tradeIncome: (v: number) => `+${pct(v)} coins from sales`,
    festivalGold: (v: number) => `+${coins(v)} at every Town Festival`,
  },
} as const;

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

export function residentName(seed: number, thread: Thread): string {
  const names = THREAD_TEXT[thread].names;
  return names[residentIndex(seed, thread) % Math.min(RESIDENT_POOL, names.length)]!;
}

export function threadText(thread: Thread): Pick<ThreadText, "role" | "title" | "tagline" | "corner"> {
  const t = THREAD_TEXT[thread];
  return { role: t.role, title: t.title, tagline: t.tagline, corner: t.corner };
}

export function effectText(e: Effect): string {
  const f = NEIGHBORHOOD.effects;
  switch (e.hook) {
    case "production":
      return f.production(e.good, e.value);
    case "taxPerCycle":
      return f.taxPerCycle(e.value);
    case "satisfaction":
      return f.satisfaction(e.value);
    case "shipSpeed":
      return f.shipSpeed(e.value);
    case "cartSpeed":
      return f.cartSpeed(e.value);
    case "storage":
      return f.storage(e.value);
    case "tradeIncome":
      return f.tradeIncome(e.value);
    case "festivalGold":
      return f.festivalGold(e.value);
  }
}

function amountsText(gold: number, goods: Partial<Record<GoodType, number>>): string {
  const parts: string[] = [];
  if (gold > 0) parts.push(coins(gold));
  for (const [good, amount] of Object.entries(goods) as [GoodType, number][]) {
    if (amount > 0) parts.push(`${formatNumber(amount)} ${DE.goods[good].toLowerCase()}`);
  }
  return parts.join(" · ");
}

export function costText(c: Cost): string {
  return amountsText(c.gold, c.goods) || NEIGHBORHOOD.free;
}

export function shortfallText(s: Shortfall): string {
  return amountsText(s.gold, s.goods);
}

export function featText(feat: Feat): string {
  switch (feat.kind) {
    case "none":
      return "Available now";
    case "building": {
      const name = DE.buildings[feat.building].name;
      return feat.n === 1 ? `${name} in operation` : `${formatNumber(feat.n)}× ${name} in operation`;
    }
    case "population":
      return `${formatNumber(feat.n)} ${feat.n === 1 ? "resident" : "residents"}`;
    case "tier":
      return `${formatNumber(feat.n)} ${feat.n === 1 ? "house" : "houses"} at level ${feat.tier} or above`;
    case "stat":
      return STAT_TEXT[feat.stat](feat.n);
    case "voyages":
      return feat.n === 1 ? "One voyage by your ships" : `${formatNumber(feat.n)} voyages by your ships`;
  }
}

/** One line per active bonus, for a summary panel. */
export function bonusLines(b: NeighborhoodBonuses): string[] {
  const f = NEIGHBORHOOD.effects;
  const lines: string[] = [];
  if (b.taxPerCycle) lines.push(f.taxPerCycle(b.taxPerCycle));
  if (b.satisfaction) lines.push(f.satisfaction(b.satisfaction));
  for (const [good, v] of Object.entries(b.production) as [GoodType, number][]) if (v) lines.push(f.production(good, v));
  if (b.shipSpeed) lines.push(f.shipSpeed(b.shipSpeed));
  if (b.cartSpeed) lines.push(f.cartSpeed(b.cartSpeed));
  if (b.storage) lines.push(f.storage(b.storage));
  if (b.tradeIncome) lines.push(f.tradeIncome(b.tradeIncome));
  if (b.festivalGold) lines.push(f.festivalGold(b.festivalGold));
  return lines;
}

// ---------------------------------------------------------------------------
// UI view
// ---------------------------------------------------------------------------

export interface OptionView {
  option: Choice;
  label: string;
  text: string;
  /** Joined effect lines, e.g. "+3 coins per tax cycle". */
  effect: string;
  effects: string[];
  /** "60 coins · 12 wood" or "Free". */
  cost: string;
  free: boolean;
  /** "Builds: Herb bed". */
  piece: string;
  canChoose: boolean;
  /** Why the button is disabled, or null. */
  blocked: string | null;
}

export interface ThreadView {
  thread: Thread;
  name: string;
  role: string;
  title: string;
  tagline: string;
  /** "Chapter 2 of 4", or the done text. */
  chapterLabel: string;
  completed: number;
  total: number;
  done: boolean;
  /** Open chapter title, or the thread title when done. */
  chapterTitle: string;
  /** Reaction to the previous pick, then the chapter story; epilogue when done. */
  story: string;
  unlocked: boolean;
  /** Unlock hint, e.g. "4× House in operation". */
  hint: string;
  current: number;
  required: number;
  /** "3 / 4". */
  progress: string;
  options: OptionView[];
}

export function threadView(state: GameState, thread: Thread): ThreadView {
  const st = threadStatus(state, thread);
  const t = THREAD_TEXT[thread];
  const name = residentName(state.seed, thread);
  const base = { thread, name, role: t.role, title: t.title, tagline: t.tagline, completed: st.completed, total: st.total };
  if (st.current === null) {
    return {
      ...base,
      chapterLabel: NEIGHBORHOOD.threadDone,
      done: true,
      chapterTitle: t.title,
      story: t.epilogue(name),
      unlocked: false,
      hint: "",
      current: 0,
      required: 0,
      progress: "",
      options: [],
    };
  }
  const ch = t.chapters[st.current]!;
  const reaction = st.previous !== null && ch.after ? ch.after[st.previous](name) : "";
  const feat = st.feat!;
  return {
    ...base,
    chapterLabel: NEIGHBORHOOD.chapterOf(st.current + 1, st.total),
    done: false,
    chapterTitle: ch.title,
    story: reaction ? `${reaction} ${ch.story(name)}` : ch.story(name),
    unlocked: feat.met,
    hint: featText(st.featDef!),
    current: feat.current,
    required: feat.required,
    progress: st.featDef!.kind === "none" ? "" : NEIGHBORHOOD.progress(feat.current, feat.required),
    options: st.options.map((o) => {
      const text = ch.options[o.option];
      const effects = o.effects.map(effectText);
      return {
        option: o.option,
        label: text.label,
        text: text.text,
        effect: effects.join(" · "),
        effects,
        cost: costText(o.cost),
        free: o.free,
        piece: NEIGHBORHOOD.piece(text.piece),
        canChoose: o.block === null,
        blocked:
          o.block === null
            ? null
            : o.block === "locked"
              ? NEIGHBORHOOD.block.locked
              : o.block === "cost"
                ? NEIGHBORHOOD.block.cost(shortfallText(o.missing))
                : NEIGHBORHOOD.block.complete,
      };
    }),
  };
}

export interface HistoryView {
  thread: Thread;
  name: string;
  chapterTitle: string;
  choice: string;
  effect: string;
  piece: string;
  tick: number;
}

export function historyView(state: GameState): HistoryView[] {
  return history(state).map((h) => {
    const ch = THREAD_TEXT[h.thread].chapters[h.chapter]!;
    const effects = CHAPTERS[h.thread][h.chapter]!.options[h.option].effects;
    return {
      thread: h.thread,
      name: residentName(state.seed, h.thread),
      chapterTitle: ch.title,
      choice: ch.options[h.option].label,
      effect: effects.map(effectText).join(" · "),
      piece: ch.options[h.option].piece,
      tick: h.tick,
    };
  });
}

export interface NeighborhoodView {
  title: string;
  intro: string;
  threads: ThreadView[];
  /** Chapters unlocked and waiting for a decision. */
  pending: number;
  pendingText: string;
  landmark: { name: string; stage: number; max: number; text: string; pieces: string[] };
  history: HistoryView[];
}

export function neighborhoodView(state: GameState): NeighborhoodView {
  const threads = THREADS.map((t) => threadView(state, t));
  const pending = threads.filter((t) => !t.done && t.unlocked).length;
  const lm = landmark(state);
  return {
    title: NEIGHBORHOOD.title,
    intro: NEIGHBORHOOD.intro,
    threads,
    pending,
    pendingText: pending > 0 ? NEIGHBORHOOD.pending(pending) : NEIGHBORHOOD.nonePending,
    landmark: {
      name: NEIGHBORHOOD.landmarkName,
      stage: lm.stage,
      max: lm.max,
      text: lm.complete ? NEIGHBORHOOD.landmarkDone : NEIGHBORHOOD.landmarkProgress(lm.stage, lm.max),
      pieces: lm.pieces.map((p) => THREAD_TEXT[p.thread].chapters[p.chapter]!.options[p.option].piece),
    },
    history: historyView(state),
  };
}

/** Raw story table, exported for tests and tooling. */
export const NEIGHBORHOOD_STORIES: Readonly<Record<Thread, ThreadText>> = THREAD_TEXT;
