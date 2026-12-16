/** Shopping and pantry of one home, shown in the building inspector. */
export const HOUSEHOLD = {
  title: "Einkauf heute",
  follow: "Mitgehen",
  followLabel: "Jemanden aus diesem Haus begleiten",
  onTheWay: (n: number, good: string) => `${n} ${good} unterwegs`,
  pantry: (n: number) => `${n} ${n === 1 ? "Mahlzeit" : "Mahlzeiten"} im Vorrat`,
  delivered: (n: number) => `${n} ${n === 1 ? "Einkauf" : "Einkäufe"} heimgebracht`,
  soldOut: (n: number) => `${n} ${n === 1 ? "Einkauf" : "Einkäufe"} ohne Ware`,
  soldOutWhy: "Fisch und Brot waren ausverkauft.",
  none: "Noch niemand war heute einkaufen.",
};
