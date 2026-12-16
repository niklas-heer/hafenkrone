/** Shopping and pantry of one home, shown in the building inspector. */
export const HOUSEHOLD = {
  title: "Today's shopping",
  follow: "Walk along",
  followLabel: "Walk with someone from this house",
  onTheWay: (n: number, good: string) => `${n} ${good.toLowerCase()} on the way`,
  pantry: (n: number) => `${n} ${n === 1 ? "meal" : "meals"} in the pantry`,
  delivered: (n: number) => `${n} ${n === 1 ? "purchase" : "purchases"} brought home`,
  soldOut: (n: number) => `${n} shopping ${n === 1 ? "trip" : "trips"} with nothing to buy`,
  soldOutWhy: "Fish and bread were sold out.",
  none: "No one has been shopping yet today.",
};
