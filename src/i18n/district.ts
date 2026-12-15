// Development-only district inspector.
export const DISTRICT = {
  title: "Wege im Viertel",
  planning: "Der Tagesplan entsteht …",
  unavailable: "Kein Tagesplan für dieses Straßennetz.",
  person: "Person",
  focus: "Anzeigen",
  route: ["Zu Hause", "Auf dem Weg zur Arbeit", "Bei der Arbeit", "Auf dem Weg zum Markt",
    "Auf dem Markt", "Auf dem Heimweg", "Wieder zu Hause"],
  soldOut: "Ausverkauft",
  paid: "Gekauft",
  arrived: "Heimgebracht",
  token: "1 Einkaufstaler",
  count: (home: number, work: number, moving: number, shop: number) =>
    `${home} zu Hause · ${work} bei der Arbeit\n${moving} unterwegs · ${shop} am Markt`,
  shopping: (buys: number, deliveries: number, missing: number) =>
    `${buys} Einkäufe · ${deliveries} geliefert\n${missing} ohne vollständigen Weg`,
};
