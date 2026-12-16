export const SQUARE = {
  title: "Your stall at the weekly market",
  show: "Weekly market",
  empty: "With a Marketplace, you can offer your own goods every week.",
  terms:
    "Every market day at noon we sell 8 units. At least 12 stay in the warehouse. If stocks are too low, we skip the day at no cost.",
  next: "Next sale",
  stop: "Cancel stall",
  pick: "Choose a stall",
  season: "Seasonal harvest",
  missed: "The stall stayed closed last time. Check the Marketplace and your stocks.",
  receipt: (name: string, amount: number) =>
    `Last sale · 8 ${name.toLowerCase()} for ${amount} ${amount === 1 ? "coin" : "coins"}`,
  memories: "I still remember",
  upstairs:
    "I have to turn two corners on the stairs now. But from the new window I can see right across the rooftops.",
  friend: (name: string) =>
    `${name} and I always meet where the music’s playing now. It’s too crowded to talk at the stall.`,
  calling: [
    "When they planted the garden near us, I slipped a leaf into the old envelope. It’s still green.",
    "A bolt of cloth from our market went out today as a sunshade. My brother lay down underneath it and watched the wind.",
    "After our first festival I opened Father’s book. Under “Homesickness” it now says: the crust of a loaf that’s still warm.",
    "Three voyages! These days I draw the coast for my sister from the other side. That’s how it looks when we’re coming home.",
    "Four discoveries, and I’m still drawing the same island. This time the children get to add the prettiest path.",
    "My daughter kept time by the fountain today. The pipers slowed down until she could keep up.",
  ],
  year: [
    "A year here. I was clearing out and came across that envelope again. By now I know the name behind almost every door.",
    "My brother can sew for himself now. For the anniversary he gave me a tiny pair of trousers for the wind.",
    "A year ago we were still a chair short at the table. These days the neighbours don’t even knock.",
    "I unpacked a year ago today. The sea chest’s still there. We eat breakfast off the lid.",
    "My first map now has a crease exactly where we live. You can see how often we’ve looked for the way home.",
    "My daughter’s playing me the tune from the day we moved in. A year on, I can finally manage the harmony.",
  ],
};
