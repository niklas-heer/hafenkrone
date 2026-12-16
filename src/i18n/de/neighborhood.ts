/**
 * German text for the Hafenrat (see `src/engine/neighborhood.ts`).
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
    role: "Gärtnerin",
    title: "Der Hafengarten",
    tagline: "Beete, Bienen und ein Platz zum Verweilen",
    corner: "Gartenecke",
    names: ["Hedda", "Malwine", "Tilde", "Wiebke", "Frauke", "Ilsabe"],
    chapters: [
      {
        title: "Saat aus der Seekiste",
        story: (n) =>
          `${n} hat am Strand eine angespülte Seekiste geöffnet. Darin: Saatgut, in Wachstuch gewickelt und trocken wie am ersten Tag. „Irgendwer hat das sehr geliebt“, sagt sie. „Jetzt sollten wir es auch.“ Wo soll der erste Garten der Insel wachsen?`,
        options: [
          {
            label: "Kräuterbeet vor dem Kontor",
            text: "Thymian, Minze und Ringelblumen, genau dort, wo alle vorbeikommen. Wer am Kontor wartet, zupft sich ein Blatt.",
            piece: "Kräuterbeet",
          },
          {
            label: "Bienenkörbe an der Hecke",
            text: "Sechs Bretter für drei Strohkörbe. Bald summen die Bienen über Apfelblüten und Kornfelder.",
            piece: "Bienenstand",
          },
        ],
      },
      {
        title: "Vier Häuser, eine Regentonne",
        after: [
          (n) => `Seit es das Kräuterbeet gibt, bleiben die Leute am Kontor stehen und reden über das Wetter. ${n} hört lächelnd zu.`,
          (n) => `Die Bienen haben den ersten Honig gegeben. ${n} hat jedem Haus ein Glas vor die Tür gestellt.`,
        ],
        story: (n) =>
          `Vier Häuser, vier Gießkannen und nur eine Regentonne. ${n} schlägt vor, dass die Nachbarschaft sich die Gartenarbeit teilt. Nur wie?`,
        options: [
          {
            label: "Gemüsebeete zur Pacht",
            text: "Jedes Haus pachtet ein Beet für ein paar Kreuzer. Das Geld fließt in die Stadtkasse, das Gemüse in die Töpfe.",
            piece: "Pachtbeete",
          },
          {
            label: "Erdkeller am Hang",
            text: "Zwölf Balken stützen einen kühlen Keller. Darin überstehen Rüben, Äpfel und alles andere den Winter.",
            piece: "Erdkeller",
          },
        ],
      },
      {
        title: "Klee bis zur Hüfte",
        after: [
          (n) => `Die Pachtbeete sind ein Wettbewerb geworden. ${n} vergibt jeden Herbst eine Kürbis-Medaille.`,
          (n) => `Im Erdkeller riecht es nach Äpfeln. ${n} schwört, dass man dort unten besser nachdenken kann.`,
        ],
        story: (n) =>
          `Achtzig Menschen wohnen jetzt auf der Insel, und ${n} kennt alle beim Vornamen. Hinter den Häusern blüht der Klee hüfthoch. „Daraus machen wir etwas“, sagt sie und krempelt die Ärmel hoch.`,
        options: [
          {
            label: "Kleewiese als Festplatz",
            text: "Bänke, Lampions und eine Fischbraterei am Rand. Jedes Stadtfest zieht danach mehr Gäste an, und die lassen Taler da.",
            piece: "Festwiese",
          },
          {
            label: "Heu für Schafe und Felder",
            text: "Der Klee wird gemäht, getrocknet und verfüttert. Die Schafe geben mehr Wolle, der Boden trägt mehr Korn.",
            piece: "Heuschober",
          },
        ],
      },
      {
        title: "Der Rosenbogen",
        after: [
          (n) => `Seit dem Fest auf der Kleewiese trägt ${n} eine Lampionkette als Halstuch. Niemand traut sich, etwas zu sagen.`,
          (n) => `Die Schafe folgen ${n} inzwischen wie Hunde. Sie behauptet, das liege am Klee.`,
        ],
        story: (n) =>
          `Nach dem Stadtfest stand ${n} lange am letzten freien Beet im Hafengarten. „Da fehlt etwas Grünes“, sagt sie. „Etwas, das bleibt, wenn wir alle alt sind.“`,
        options: [
          {
            label: "Duftgarten für alle",
            text: "Rosen, Lavendel und Stoffsegel als Schattendach. Wer hier sitzt, ist mit seiner Stadt zufrieden.",
            piece: "Rosenbogen",
          },
          {
            label: "Gärtnerei mit Marktstand",
            text: "Setzlinge, Apfelbäumchen und Schnittblumen für die ganze Küste. Die Gärtnerei zahlt jede Runde Steuern.",
            piece: "Gewächshaus",
          },
        ],
      },
    ],
    epilogue: (n) => `${n} hat Erde unter den Fingernägeln und einen Garten, von dem man bis zum Festland erzählt.`,
  },
  craft: {
    role: "Zimmermann",
    title: "Die Werkbank",
    tagline: "Späne, Räder und ein Kran am Kai",
    corner: "Werkbogen",
    names: ["Jost", "Hinnerk", "Bendix", "Lorenz", "Fiete", "Ole"],
    chapters: [
      {
        title: "Späne im Wind",
        story: (n) =>
          `Aus dem ersten Holz baut ${n} eine Werkbank am Kai. Über der Tür lässt er Platz für eine große Uhr. „Die Zahnräder schnitze ich selbst.“ „Ich kann euch helfen“, sagt er. „Womit fange ich an?“`,
        options: [
          {
            label: "Leichte Karrenräder",
            text: "Fünf Bretter, gebogen und mit Speichen versehen. Die Karren rollen danach spürbar schneller.",
            piece: "Radmacherbank",
          },
          {
            label: "Ein Schleifstein für die Äxte",
            text: "Kostet nur einen Nachmittag am Bach. Scharfe Äxte schlagen mehr Holz.",
            piece: "Schleifstein",
          },
        ],
      },
      {
        title: "Eine Werkstatt mit Dach",
        after: [
          (n) => `Die Karren quietschen nicht mehr. Die Fuhrleute grüßen ${n} jeden Morgen mit der Mütze.`,
          (n) => `Die Holzfäller schwören auf den Schleifstein. Einer hat ${n} sogar einen Butterkuchen gebacken.`,
        ],
        story: (n) =>
          `Dreißig Leute, und alle haben etwas, das repariert werden muss. ${n} arbeitet noch unter freiem Himmel. Für eine richtige Werkstatt hat er schon einen Plan, und er weiß genau, was er darin zuerst baut.`,
        options: [
          {
            label: "Hohe Regale fürs Kontor",
            text: "Fünfzehn Bretter werden zu Regalen bis unters Dach. Im Lager passt danach mehr hinein.",
            piece: "Hobelbank",
          },
          {
            label: "Eine Werkzeugkiste für alle",
            text: "Eine Leihkiste mit Hämmern, Zangen und Meißeln. Werkzeugschmiede und Erzgruben arbeiten zügiger.",
            piece: "Werkzeugwand",
          },
        ],
      },
      {
        title: "Die Schmiede glüht",
        after: [
          (n) => `Wer etwas sucht, findet es jetzt in den Regalen. ${n} hat jedes Fach mit Kreide beschriftet.`,
          (n) => `Die Werkzeugkiste kommt immer vollständig zurück. ${n} sagt, das sei das schönste Kompliment.`,
        ],
        story: (n) =>
          `Die neue Schmiede ist ${n}s Lieblingsort. Er und die Schmiedin wetten jeden Abend, wer von beiden das schönere Stück macht. Diesmal geht es um etwas Großes.`,
        options: [
          {
            label: "Eisenbeschlagene Karren",
            text: "Eisenreifen für jedes Rad. Die Karren kommen auch auf holprigen Wegen flott voran.",
            piece: "Eisenreifen",
          },
          {
            label: "Ein Zunftschild über der Tür",
            text: "Ein geschmiedetes Schild lockt Kundschaft von nah und fern. Die Stadt nimmt jede Runde mehr Steuern ein.",
            piece: "Zunftschild",
          },
        ],
      },
      {
        title: "Der Hafenkran",
        after: [
          (n) => `Die Eisenreifen klingen auf dem Pflaster wie kleine Glocken. ${n} hört an jedem Rad, wer gerade kommt.`,
          (n) => `Unter dem Zunftschild warten morgens schon Leute. ${n} hat eine Bank davor gestellt.`,
        ],
        story: (n) =>
          `Vierzig Werkzeuge hat die Insel inzwischen selbst geschmiedet. ${n} zeichnet nachts mit Kohle auf ein Brett: einen Kran für den Hafen oder eine Lehrwerkstatt für junge Leute. Beides schafft er nicht.`,
        options: [
          {
            label: "Ein Kran aus Eichenholz",
            text: "Schiffe sind schneller beladen, und die Händler zahlen gern für die Mühe. Jeder Verkauf bringt mehr Taler.",
            piece: "Hafenkran",
          },
          {
            label: "Eine Lehrwerkstatt",
            text: "Brot für die Lehrlinge, Taler für die Meister. Weberei, Backstube und Mostkelter arbeiten danach schneller.",
            piece: "Lehrwerkstatt",
          },
        ],
      },
    ],
    epilogue: (n) => `${n} hat seine Werkbank an einen Lehrling weitergegeben. Er kommt trotzdem jeden Morgen vorbei.`,
  },
  sail: {
    role: "Schifferin",
    title: "Die Seekiste",
    tagline: "Netze, Händler und ein Licht in der Nacht",
    corner: "Leuchtmast",
    names: ["Merle", "Swantje", "Gesa", "Ragna", "Thalke", "Enna"],
    chapters: [
      {
        title: "Netze flicken",
        story: (n) =>
          `${n} kam mit dem ersten Fischerboot und behält das Meer im Blick, selbst wenn sie an Land sitzt. Heute flickt sie Netze und erzählt dabei von Häfen, die keiner von uns gesehen hat.`,
        options: [
          {
            label: "Neue Netze knüpfen",
            text: "Vier Stangen als Spanngestell, dazu feines Garn. Die Fischerhütten fangen mehr.",
            piece: "Netzgestell",
          },
          {
            label: "Seemannsgarn am Abend",
            text: "Sie erzählt am Kai, und wer zuhört, bleibt. Die Häuser sind ein wenig zufriedener.",
            piece: "Erzählbank",
          },
        ],
      },
      {
        title: "Der Händler legt an",
        after: [
          (n) => `Die neuen Netze sind so gut, dass ${n} sie nachts zählt, um sicherzugehen, dass keins fehlt.`,
          (n) => `Zu ${n}s Abenden kommen jetzt auch die Kinder. Die Geschichten sind dadurch nicht kürzer geworden.`,
        ],
        story: (n) =>
          `Zweimal hat die Stadt mit dem fremden Händler gehandelt. ${n} hat zugesehen und die Stirn gerunzelt. „Der lacht sich ins Fäustchen“, sagt sie. „Das können wir besser.“`,
        options: [
          {
            label: "Feilschen lernen",
            text: "Achtzig Taler für ein Hafenbuch mit allen Preisen der Küste. Jeder Verkauf bringt danach mehr.",
            piece: "Preistafel",
          },
          {
            label: "Ein Heringsfest an der Mole",
            text: "Fünfzehn Fische auf den Rost. Seitdem kommen zu jedem Stadtfest Gäste von den Nachbarinseln.",
            piece: "Räucherofen",
          },
        ],
      },
      {
        title: "Ein Licht für die Heimkehr",
        after: [
          (n) => `Der Händler grüßt ${n} jetzt mit Handschlag. Er weiß, dass sie seine Preise kennt.`,
          (n) => `Vom Heringsfest spricht man bis zum Festland. ${n} hat dabei drei Kapitäne kennengelernt.`,
        ],
        story: (n) =>
          `Vier Fahrten sind die Schiffe der Insel schon gesegelt. Abends steht ${n} an der Mole und zählt die Lichter am Horizont. „Unsere Schiffe sollen nach Hause finden“, sagt sie, „auch im dichtesten Nebel.“`,
        options: [
          {
            label: "Leuchtfeuer mit Kupferlinse",
            text: "Werkzeug und Taler für eine Linse, die weit über das Wasser strahlt. Die Schiffe segeln schneller.",
            piece: "Leuchtfeuer",
          },
          {
            label: "Lotsenhaus mit Speicher",
            text: "Holz und Segeltuch für ein Lotsenhaus am Kai. Mehr Lagerplatz und bessere Preise im Handel.",
            piece: "Lotsenhaus",
          },
        ],
      },
    ],
    epilogue: (n) => `${n} fährt nicht mehr selbst hinaus. Aber jedes Schiff, das heimkehrt, grüßt sie mit dem Horn.`,
  },
};

const STAT_TEXT: Record<NeighborhoodStat, (n: number) => string> = {
  festivals: (n) => (n === 1 ? "Ein Stadtfest gefeiert" : `${formatNumber(n)} Stadtfeste gefeiert`),
  tradesCompleted: (n) => (n === 1 ? "Einmal mit dem Händler gehandelt" : `${formatNumber(n)}-mal mit dem Händler gehandelt`),
  contractsCompleted: (n) => (n === 1 ? "Ein Händlerauftrag erfüllt" : `${formatNumber(n)} Händleraufträge erfüllt`),
  upgradesCompleted: (n) => (n === 1 ? "Ein Haus aufgestiegen" : `${formatNumber(n)} Häuser aufgestiegen`),
  toolsProduced: (n) => `${formatNumber(n)} Werkzeuge geschmiedet`,
  breadProduced: (n) => `${formatNumber(n)} Brote gebacken`,
  ciderProduced: (n) => `${formatNumber(n)} Fässer Most gekeltert`,
};

const pct = (v: number) => `${formatNumber(v * 100)} %`;

export const NEIGHBORHOOD = {
  title: "Hafenrat",
  open: "Hafenrat",
  intro: "Mit jedem Beschluss wächst eines der drei Bauwerke am Kai. Lass dir Zeit, die Vorschläge bleiben offen.",
  landmarkName: "Die drei Bauten am Kai",
  landmarkProgress: (stage: number, max: number) => `${stage} von ${max} Stücken gebaut`,
  landmarkDone: "Alle drei Bauten am Kai sind fertig.",
  chapterOf: (i: number, total: number) => `Kapitel ${i} von ${total}`,
  threadDone: "Diese Geschichte ist erzählt.",
  pending: (n: number) => (n === 1 ? "Ein Kapitel wartet" : `${n} Kapitel warten`),
  nonePending: "Gerade wartet kein Kapitel. Die Nachbarn melden sich, wenn die Stadt wächst.",
  effect: "Wirkung",
  hint: "Freigabe",
  cost: "Kosten",
  progress: (current: number, required: number) => `${formatNumber(current)} / ${formatNumber(required)}`,
  choose: "Entscheiden",
  chosen: "Gewählt",
  free: "Kostenlos",
  piece: (piece: string) => `Baut: ${piece}`,
  historyTitle: "Chronik",
  historyEmpty: "Noch keine Entscheidung getroffen.",
  bonusesTitle: "Dauerhafte Vorteile",
  bonusesEmpty: "Noch keine Vorteile.",
  block: {
    locked: "Noch nicht freigeschaltet",
    complete: "Geschichte abgeschlossen",
    cost: (missing: string) => `Es fehlen ${missing}`,
  },
  effects: {
    taxPerCycle: (v: number) => `+${formatNumber(v)} Taler je Steuerrunde`,
    satisfaction: (v: number) => `+${formatNumber(v)} Zufriedenheit in jedem Haus`,
    production: (good: GoodType, v: number) => `${DE.goods[good]}: +${pct(v)} Erzeugung`,
    shipSpeed: (v: number) => `+${pct(v)} Schiffstempo`,
    cartSpeed: (v: number) => `+${pct(v)} Karrentempo`,
    storage: (v: number) => `+${formatNumber(v)} Lagerplatz`,
    tradeIncome: (v: number) => `+${pct(v)} Taler aus Verkäufen`,
    festivalGold: (v: number) => `+${formatNumber(v)} Taler bei jedem Stadtfest`,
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
  if (gold > 0) parts.push(`${formatNumber(gold)} Taler`);
  for (const [good, amount] of Object.entries(goods) as [GoodType, number][]) {
    if (amount > 0) parts.push(`${formatNumber(amount)} ${DE.goods[good]}`);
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
      return "Sofort verfügbar";
    case "building": {
      const name = DE.buildings[feat.building].name;
      return feat.n === 1 ? `${name} in Betrieb` : `${formatNumber(feat.n)}× ${name} in Betrieb`;
    }
    case "population":
      return `${formatNumber(feat.n)} Einwohner`;
    case "tier":
      return `${formatNumber(feat.n)} Häuser ab Stufe ${feat.tier}`;
    case "stat":
      return STAT_TEXT[feat.stat](feat.n);
    case "voyages":
      return feat.n === 1 ? "Eine Fahrt deiner Schiffe" : `${formatNumber(feat.n)} Fahrten deiner Schiffe`;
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
  /** Joined effect lines, e.g. "+3 Taler je Steuerrunde". */
  effect: string;
  effects: string[];
  /** "60 Taler · 12 Holz" or "Kostenlos". */
  cost: string;
  free: boolean;
  /** "Baut: Kräuterbeet". */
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
  /** "Kapitel 2 von 4", or the done text. */
  chapterLabel: string;
  completed: number;
  total: number;
  done: boolean;
  /** Open chapter title, or the thread title when done. */
  chapterTitle: string;
  /** Reaction to the previous pick, then the chapter story; epilogue when done. */
  story: string;
  unlocked: boolean;
  /** Unlock hint, e.g. "4× Wohnhaus in Betrieb". */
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
