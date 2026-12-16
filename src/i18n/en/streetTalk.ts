import type { Gathering } from "../../engine/islandLife.ts";
import type { First } from "../../engine/story.ts";
import type { BuildingType } from "../../engine/types.ts";

type Exchange = readonly [string, string];

// The first voice is the person who stopped. A reply still makes sense if
// the player follows the other person halfway through the exchange.
const news: Record<First, Exchange> = {
  family: ["Where’s the crate with the plates?", "Under the table. It’s holding it up."],
  chain: ["We made this here ourselves?", "We did. See my thumbprint?"],
  upgrade: ["What’s the view like from up there?", "I can see right into your soup pot."],
  contract: ["Did the trader take everything?", "All but the basket. I need that tomorrow."],
  light: ["Have you seen the new light?", "The beam wanders across my bedroom ceiling."],
  sailing: ["How long did you wave for?", "Until the sail was smaller than my thumb."],
  festival: ["Who was dancing on the table?", "Have a look whose shoes are still up there."],
};
const occasions: Record<Gathering, Exchange> = {
  market: ["What did you pay for the apples?", "A song. For the pears they’d rather have money."],
  blossom: ["You’ve got a blossom in your hair.", "It’s staying there. My daughter gave it to me."],
  music: ["Do you know this dance?", "The first step. After that I’m following you."],
  harvest: ["What happened to that huge pumpkin?", "We invited the whole lane to dinner."],
  lanterns: ["Which lantern is yours?", "The wonky one. My grandson’s carrying it tonight."],
};

const seasons: Exchange[][] = [
  [["Can you hear the first blackbird?", "Since five o’clock. It sits right above my bed."],
   ["What’s that in your pocket?", "Peas for sowing. Six left."]],
  [["Barefoot all the way to the beach?", "You’re carrying me over the sand, though."],
   ["How cold is the water?", "Perfectly lovely up to the knees."]],
  [["Have you picked the apples yet?", "Only the ones the wind throws me."],
   ["What are you collecting leaves for?", "A crown. Are you free to be king tomorrow?"]],
  [["Where’s your other glove?", "My brother and I are sharing the pair."],
   ["Your ears are bright red.", "But the bread under my coat is warm."]],
];

const street: Exchange[] = [
  ["Your shoes squeak.", "Only the left one. The right one listens."],
  ["Have you seen the gull with the ribbon?", "It’s got my button now too."],
  ["You’ve still got flour on your nose.", "That was my last bit of cake."],
  ["The air’s ever so salty today.", "I’ve already brought the washing in."],
  ["Whose is the grey cat?", "Mine, until lunchtime."],
  ["Coming down to the water later?", "I’ll just fetch my rod."],
  ["Your little one can whistle already!", "Now he’s practising with the sparrows."],
  ["You’ve still got that old basket.", "It’s on its seventh handle."],
];
const places: Partial<Record<BuildingType, Exchange[]>> = {
  linden: [
    ["Is there room next to you?", "If you can talk the cat round."],
    ["It smells of honey here.", "Close your eyes. Can you hear them?"],
  ],
  rose_garden: [
    ["Which one smells the loveliest?", "The little one at the back, by the arch."],
    ["A petal for your book?", "Yes, for the page with the kiss."],
  ],
  fountain: [
    ["Are you counting the drops?", "Up to twelve. Then I start laughing."],
    ["Are we allowed to cool our feet in here?", "My stockings are already drying."],
  ],
  market: [
    ["What did you swap, then?", "Three apples for an old song."],
    ["How do I find your stall?", "Just follow your nose!"],
  ],
  kontor: [
    ["Can you read the name on the bow?", "Only half. The other half’s wet."],
    ["Who coiled the ropes so neatly?", "The new lad. He can even do plaits."],
  ],
  tavern: [["Another cup?", "Only if you sing the last verse."]],
  bakery: [["The first loaf’s gone already!", "I heard that crust crackle from here."]],
  school: [["What did you learn today?", "How to say your name backwards."]],
};
const nights: Exchange[] = [
  ["Will you light my way to the corner?", "I’ll come a little further with you."],
  ["Did a star just fall into the sea?", "That was my lantern in the water."],
  ["There’s still a light in your window.", "One more page. Maybe two."],
];
const friends: Exchange[] = [
  ["Any room in your cotton reel?", "For your letters, Jette, always."],
  ["Jette, have you got more post?", "Yes. He’s painted the sea this time."],
  ["Got anything for the voyage?", "Something from your kitchen, Alva."],
  ["The jar still smells of cloves.", "Then you know where home is."],
  ["What colour is the new bell?", "Draw it in sunset red, Runa."],
  ["Can you find your way home in the dark?", "Play the first three notes, Bent."],
];
const voices: Exchange[] = [
  ["Somebody wrote to me today!", "About time it was your turn."],
  ["May I see your sleeve?", "Only if you mend it while you’re there."],
  ["Guess what’s in the pot.", "Lift the lid a little!"],
  ["The wind will turn tomorrow.", "You always hear it before the gulls do."],
  ["What do you call this path?", "Round here it’s just the short cut."],
  ["Sing that note again.", "I thought you weren’t even listening."],
];

export function streetTalk(
  place: BuildingType | undefined,
  variant: number,
  night: boolean,
  speaker: number | undefined,
  reunited: boolean,
  season?: number,
  latest?: First,
  occasion?: Gathering,
): Exchange {
  if (speaker !== undefined && reunited) return friends[speaker]!;
  if (latest && variant % 5 === 1) return news[latest];
  if (occasion && variant % 3 === 1) return occasions[occasion];
  if (season !== undefined && variant % 5 === 2) return seasons[season]![variant % 2]!;
  if (speaker !== undefined && variant % 3 === 0) return voices[speaker]!;
  const local = place && places[place];
  const lines = local ?? (night ? nights : street);
  return lines[variant % lines.length]!;
}
