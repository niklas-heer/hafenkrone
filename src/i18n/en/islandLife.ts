import type { Gathering } from "../../engine/islandLife.ts";
import { DAYS_PER_YEAR } from "../../engine/calendar.ts";

export const LIFE = {
  events: {
    market: "Weekly market",
    blossom: "Blossom festival",
    music: "Summer music",
    harvest: "Harvest festival",
    lanterns: "Lantern parade",
  } satisfies Record<Gathering, string>,
  outing: "Island stroll",
  quay: "Gulls on the quay",
  home: "On the doorstep",
  keepsakes: [
    "Ida’s postbag",
    "Mats’s kite",
    "Nils’s bread basket",
    "Enno’s sailing boat",
    "Liv’s island map",
    "Fenna’s bells",
  ],
  show: (item: string) => "See " + item,
  rain: "Rain shower",
  bow: "Rainbow",
  watch: "Watch",
  hours: (from: number, to: number) => `${from}:00–${to}:00`,
  now: "Now",
  paused: "The stroll will start at normal speed.",
  date: (day: number, today: number) =>
    day === today
      ? "today"
      : day === today + 1
        ? "tomorrow"
        : "Day " +
          ((day % DAYS_PER_YEAR) + 1) +
          (Math.floor(day / DAYS_PER_YEAR) > Math.floor(today / DAYS_PER_YEAR) ? " next year" : ""),
  shower: (hour: number) => "Showers from " + hour + ":00, then a rainbow",
  dry: "It will stay dry today.",
  after: "The shower has passed.",
  family: "Family album",
  first: "The next island day will bring an entry for the family album.",
  later: "The story continues next island year.",
  day: "The day after",
  years: (years: number) => (years === 1 ? "One year later" : years + " years later"),
};

export const FAMILIES = [
  [
    "My niece Ida has moved in with a suitcase full of empty envelopes.",
    "Ida takes the morning post as far as the corner all by herself now. I wait until she waves to me.",
    "Today Ida wrote her very first letter of her own. The envelope says “To the whole island”.",
    "Ida knows every dog on the round. Tomorrow I get to carry her bag for the first time.",
  ],
  [
    "My little brother Mats sleeps up under the roof now. First thing he did was measure the window for his kite.",
    "Mats mended the kite himself. The seam’s crooked and holds better than mine.",
    "On the way home, Mats carried a child on his shoulders so they could hold the string.",
    "Now the little ones bring their broken kites to Mats. He charges one apple per repair.",
  ],
  [
    "My sister is back, with little Nils. Father has added a third board to the kitchen table.",
    "Nils stands on the flour sack and turns the spoon. All Father does now is hold the pot.",
    "Nils measures with shells instead of spoons. His first recipe is hanging above the stove.",
    "Nils woke us with warm rolls this morning. Father slipped a second one into his pocket when he thought nobody was looking.",
  ],
  [
    "My sister has sent her son Enno to us for the summer. He’s never seen a ship before.",
    "Enno’s back. This time he recognised the harbour entrance from the ferry.",
    "Enno’s practising knots at the kitchen table. We can’t get the chairs apart any more.",
    "Enno got to take the mooring line today. I was so excited I threw my hat in the water.",
  ],
  [
    "My little sister Liv shares my room now. She drew her bed on my map straight away.",
    "Liv maps all the puddles. When the sun shines, she has the day off.",
    "Liv’s first map is finished. It shows the shortest way from every front door to a friend.",
    "We’ve sewn our maps together at the edges. Liv is already carrying on across the back.",
  ],
  [
    "My daughter Fenna has pulled her stool up beside my workbench.",
    "Fenna can tell which bell I’m holding by its sound. Even with her eyes shut.",
    "Today Fenna made up a song for two little bells. I play the rests.",
    "The whole family hummed Fenna’s song at supper. Even the kettle whistled along.",
  ],
] as const;
