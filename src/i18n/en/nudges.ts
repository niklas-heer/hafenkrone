/** Short, optional suggestions for quiet moments. Each has a title and one line of context. */
export const NUDGES = {
  label: "Suggestion",
  dismiss: "Hide suggestion",
  resume: "Welcome back",
  post: (name: string) => [`${name} has written to you`, "Your advice helped. The letter is ready to read."],
  meet: (name: string) => [`Meet ${name}`, "Someone in the neighbourhood would like your advice."],
  /** One line per later resident, in album order. The title stays `meet(name)[0]`. */
  meetNext: [
    "A letter without a house number is looking for its home.",
    "How do you show a little brother the wind?",
    "In the recipe book, the page for “Homesickness” is still blank.",
    "How do you fit the sea into a letter?",
    "The loveliest lane is missing from the Island Map.",
    "What does our island sound like? The opening is still missing.",
  ],
  market: {
    watch: ["It's market day", "Drop by the town before 2 pm."],
    book: ["It's market day", "You can still offer your own goods until noon."],
  },
  stall: ["A stall for your goods", "Choose what you would like to sell at the weekly market."],
  dream: ["The Lighthouse is lit", "What should your island become known for?"],
  discoveries: ["Time for a discovery", "You have enough insights for your first one. Take your pick."],
  shipping: ["Cast off!", "Send your first ship out with goods you can spare."],
  campaign: ["A guild invites you", "Build a festival hall on a distant island. Your town here stays saved."],
  garden: ["A garden for the neighbourhood", "While the work goes on, there is time for a few roses."],
  council: ["The neighbours are asking you", "A decision is waiting for you. There is no rush."],
  walk: ["Who is out and about?", "Open the Island Map and walk with someone."],
} as const;
