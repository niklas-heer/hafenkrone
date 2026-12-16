import type { Project } from "../../engine/neighbors.ts";

export const PEOPLE = {
  title: "Around the neighbourhood",
  trader: "Go to the trader",
  fleet: "Go to the fleet",
  study: "Go to research",
  nearby: "Plan near the house",
  noPlot: "There’s no safe plot free here. You can move the house or choose a different reply.",
  alarm: "Fire",
  album: "Meet the neighbours",
  welcome: "Jette has moved in. Tap the population count to meet her.",
  intro: "Some letters belong together. Read both, then drop by again.",
  empty: "The windows are still dark. Once the first family moves in, you can visit them here.",
  moving: "Looking for a home",
  move: "As soon as a house is free, the family will move back in. Their letters will stay here.",
  fire: "First the house needs help putting out the fire.",
  visit: "Go to the house",
  walk: "Walk along",
  paused: "Time will run at 1× while you walk along.",
  read: "Open letter",
  ready: "Post for you",
  replied: "Answered",
  chosen: "Your reply",
  switch: "Change reply",
  note: "You can change your reply until you open the letter. There’s no rush, and it won’t cost you anything.",
  answer: "What would you suggest?",
  keepsake: "Keepsake",
  letters: (n: number) => (n === 1 ? "1 letter read" : n + " letters read"),
  letter: (name: string) => "A letter from " + name,
  new: "Say hello",
  invited: "Has a plan",
  onWay: (building: string) => "On the way · " + building,
  at: (building: string) => "Arrived · " + building,
  say: (name: string, phrase: string) => name + " · " + phrase,
  more: "A new story is waiting in the next house to be lived in.",
  someone:
    "Once someone moves into another house, you’ll have a new neighbour to meet. Until then, this letter can stay on the table a little longer.",
  onward: (name: string) => "Drop in on " + name,
  onwardReady: (name: string) => "There’s an envelope on " + name + "’s windowsill. It already has your name on it.",
  onwardNew: (name: string) => name + "’s front door is open a crack. You two haven’t even met yet.",
  onwardPlan: (name: string) => name + " took your advice to heart. Why not see what’s come of it?",
  met: "The island already has this. The letter will be ready for you straight away.",
  metNearby: "There’s already one near the house. The letter will be ready for you straight away.",
  fulfilled: "Already here. The letter is ready.",
  unmet: "Still to do",
  then: (step: string) => "Next step: " + step,
  siteFire: "There’s a fire there right now",
  siteBuilding: "Already being built",
  sitePaused: "Taking a break right now",
  kin: [
    "Lene",
    "Arne",
    "Tjark",
    "Else",
    "Tammo",
    "Frieda",
    "Jan",
    "Mette",
    "Grete",
    "Henning",
    "Ida",
    "Fiete",
    "Hilda",
    "Ole",
    "Klaas",
    "Stine",
  ],
  meeting: (name: string, place: Project) => {
    const places: Partial<Record<Project, string>> = {
      rose_garden: "by the rose garden", linden: "under the village linden",
      bakery: "outside the bakery", cider_press: "by the cider press",
      school: "outside the school", library: "outside the library",
    };
    return "When we have time, " + name + " and I meet " + places[place] + " between four and six in the afternoon.";
  },
  visiting: (name: string) => "Visiting " + name,
  greetings: [
    [
      "I’m delivering the post in person today.",
      "I know the way by the scent alone.",
      "I need a quick breather under the linden.",
    ],
    [
      "The wind’s coming from just the right side today.",
      "I wonder if there’s any blue cloth left over?",
      "Just a tuft of wool. That’s all I need.",
    ],
    [
      "Can you smell that too? I think it’s nearly ready.",
      "The first piece is for Father.",
      "I mustn’t spill the cider again.",
    ],
    [
      "I always spot the masts from here first.",
      "I’m counting sails today.",
      "Perhaps the trader has a shell to spare.",
    ],
    [
      "The lane must start somewhere around here.",
      "I’ve still got ink on my fingers.",
      "This corner’s missing from all the old maps.",
    ],
    [
      "One, two, three … Can you hear the fourth beat?",
      "The little hammer rings a touch brighter.",
      "Now all we need is the sparrow.",
    ],
  ],
  lantern: [
    "The last post goes by lantern light.",
    "It’s no fun threading a needle in the dark.",
    "There’s still a light on in our kitchen.",
    "You can see the light on the quay from far out at sea.",
    "At night I draw in the lights.",
    "I’ll let the bells sleep tonight.",
  ],
  fest: [
    "I’m handing out invitations today!",
    "Look at the pennants dance!",
    "There’s still a place for you at the table.",
    "Even the ship’s crew are here.",
    "I’m putting a star on the map right here.",
    "Can you hear them all clapping in time?",
  ],
  people: [
    {
      name: "Jette Mohn",
      role: "Postwoman",
      title: "The Letter with No Number",
      onward:
        "Pelle’s been holding a wet finger out of the window since first thing this morning. Would you ask him what he’s looking for?",
      opening:
        "“For the house where people love to linger”, it says on this envelope. Nothing else. I thought perhaps it might mean mine.",
      aside: "A letter came today with a feather inside. Not a word with it.",
      sequel: "Pelle has a letterbox now too. It’s an old cotton reel.",
    },
    {
      name: "Pelle Riek",
      role: "Tailor’s apprentice",
      title: "A Handful of Wind",
      onward:
        "Jette spends all day delivering other people’s letters. Go and ask her about her own.",
      opening:
        "My little brother would love to know what the wind looks like. I’ve promised to show him a piece of it.",
      aside: "When I walk, the scissors rattle in my pocket.",
      sequel:
        "Jette brought me my brother’s first letter. Inside was a piece of blue sky, done in coloured pencil.",
    },
    {
      name: "Alva Kruse",
      role: "Innkeeper’s daughter",
      title: "Father’s Recipe Book",
      onward:
        "Sönke sat at our window and stared at the water until his tea went cold. Perhaps he’ll tell you why.",
      opening:
        "Father wrote down every recipe. Only the page for “Homesickness” is blank. I want to find something that tastes of our island.",
      aside: "I write recipes on the backs of old bills.",
      sequel: "Sönke takes a little piece of home aboard every time he sails now.",
    },
    {
      name: "Sönke Seehusen",
      role: "Harbour pilot",
      title: "The Sea in a Jar",
      onward:
        "You can smell the cloves from Alva’s place right out in the street. Ask her about the blank page in the recipe book.",
      opening:
        "My sister lives a long way inland. She’s asking how far the sea goes. I doubt my answer will fit on a postcard.",
      aside: "I can tell where the sandbank is by the colour of the water.",
      sequel: "Alva gave me an empty spice jar. It still smells a little of cloves.",
    },
    {
      name: "Runa Feld",
      role: "Mapmaker",
      title: "The Missing Lane",
      onward:
        "Bent hums at his workbench and always stops at the same spot. Go and have a listen.",
      opening:
        "I’ve drawn the island three times. Three times someone told me the prettiest lane was missing. And each of them meant a different one.",
      aside: "I keep a soft pencil for winding paths.",
      sequel: "My map now shows the place where Bent played his tune for the very first time.",
    },
    {
      name: "Bent Holm",
      role: "Bellfounder",
      title: "The Sound of the Island",
      onward:
        "Runa’s got ink on her sleeve again. She’s looking for a lane that isn’t on any map.",
      opening:
        "Out at sea, I hear our island long before I see it. I want to play that tune for my daughter. But how does it begin?",
      aside: "Hear how the carts keep time on the cobbles?",
      sequel: "Runa draws little notes in the margin of her map. Now we can find the island in the dark.",
    },
  ],
} as const;

// Reply, a concrete condition, an object to keep and a handwritten ending.
export const LETTERS: Record<Project, readonly [string, string, string, string]> = {
  rose_garden: [
    "Let roses bloom along the path.",
    "A rose garden within reach of this house",
    "Pressed rose petal",
    "I sat down on the step and waited. First the baker stopped, then a whole cart. The letter was from my mother. She wanted to know whether I’d arrived. Now I know what to write back.",
  ],
  linden: [
    "Plant a shady spot.",
    "A village linden within reach of this house",
    "Heart-shaped leaf",
    "There was an old man sitting under the linden today. He asked if I was waiting for someone too. Then he pulled a second envelope from his pocket. My father had wanted to surprise me!",
  ],
  weaver: [
    "Sew him a kite.",
    "A Weaver in operation",
    "Blue cloth triangle",
    "On the first try, the kite ended up in the chimney. On the second, my brother stood perfectly still, the string between two fingers. “Now it’s holding me,” he said. This triangle was the very first wingtip.",
  ],
  sheep_farm: [
    "Spin a long woollen thread.",
    "A sheep farm in operation",
    "Knotted woollen thread",
    "We stretched the thread between two poles and tied tufts of wool along it. All of a sudden a wave ran down the whole length of it. My brother called it back three times.",
  ],
  bakery: [
    "Bake a loaf for the journey home.",
    "8 loaves baked on the island",
    "Recipe with a floury smudge",
    "The first crust crackled so loudly that Father came out of the kitchen. He broke the loaf in two and gave me the bigger half. The blank page now says “Share while warm.”",
  ],
  cider_press: [
    "Catch autumn in a bottle.",
    "6 jugs of cider pressed on the island",
    "Carved cork",
    "Father took a sip and remembered the apple tree outside our old house. With the second he told me about falling off the ladder. I’d only ever heard the first half of that story.",
  ],
  kontor: [
    "Collect water from three voyages.",
    "3 voyages completed by your merchant fleet",
    "Little piece of sea glass",
    "Three captains each brought back a drop. My sister held the jar up to the light. “So your sea fits in my hand,” she wrote. She’s coming to fetch the next drop herself.",
  ],
  market: [
    "Ask the trader about two coasts.",
    "2 orders fulfilled for the visiting trader",
    "Two painted shells",
    "The trader drew a coast on each shell. My sister laid them side by side and painted a path between them. At the end of it is our house, with smoke coming from the chimney.",
  ],
  school: [
    "Let the schoolchildren draw.",
    "A school in operation",
    "Map with an ink blot",
    "All the children drew the same short cut right across the paper. I was certain there was a wall there. There’s a little door. I had to duck.",
  ],
  library: [
    "Gather the island’s discoveries.",
    "4 discoveries researched",
    "Folded town map",
    "I held our inventors’ plans up to the window, one on top of the other. Among all those lines, one narrow lane stayed bright. Four little cobblestones from it now sit on my windowsill.",
  ],
  smithy: [
    "Listen to the hammers in the smithy.",
    "25 tools forged on the island",
    "Little tuning hammer",
    "Two bright strokes and one low. I’d been practising all night. When my daughter tapped her cup with a spoon, I finally heard the missing fourth note.",
  ],
  fountain: [
    "Listen to the drops in the fountain.",
    "A fountain within reach of this house",
    "Notes on sailcloth",
    "A sparrow landed in the jet of water, and suddenly there was a rest in the tune. My daughter insisted that the sparrow go on the sheet music. You’ll find it in the third bar.",
  ],
};
