// Development-only district inspector.
export const DISTRICT = {
  title: "District Routes",
  planning: "Planning the day…",
  unavailable: "No daily schedule for this road network.",
  person: "Person",
  focus: "Focus",
  findCart: "Find cart",
  route: ["At home", "On the way to work", "At work", "On the way to market",
    "At the market", "On the way home", "Back home"],
  soldOut: "Sold out",
  paid: "Bought",
  arrived: "Brought home",
  token: "1 market token",
  count: (home: number, work: number, moving: number, shop: number) =>
    `${home} at home · ${work} at work\n${moving} on the move · ${shop} at market`,
  pantry: (n: number, empty: number) => `${n} meals in pantry · ${empty} without shopping`,
  detours: (n: number) => `Detours today · ${n}`,
  carts: (active: number, waiting: number) => `${active} carts on the road · ${waiting} waiting`,
  shopping: (buys: number, deliveries: number, missing: number) =>
    `${buys} purchases · ${deliveries} delivered\n${missing} without a complete route`,
};
