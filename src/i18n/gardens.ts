const homes = (n: number) => n === 1 ? "1 Haus" : `${n} Häuser`;

export const GARDEN = {
  tab: "Gärten",
  help: "Rosen, Linde und Brunnen bringen je +2 Zufriedenheit im Umkreis von 5 Feldern. Zusammen geben sie +9.",
  flowers: "Eine Blume markiert jedes Haus, das von diesem Platz profitiert.",
  prize: "Erreiche vier Häuser mit allen drei Gartenarten für das Ehrenzeichen „Gartenstadt“.",
  tooFar: "Zu weit vom Haus entfernt. Wähle eine markierte Stelle oder lass dir einen Platz zeigen.",
  byHome: "Platz am Haus",
  nearHome: "Hier erreichst du das Haus aus dem Brief.",
  missing: "Noch keine Wohnhäuser in Reichweite.",
  overlap: "Alle Häuser in Reichweite haben diese Gartenart schon.",
  impact: (improved: number, completed: number) =>
    completed
      ? [improved > completed ? `${homes(improved - completed)} · +2` : "", `${homes(completed)} · +5 (alle drei Arten, insgesamt +9)`].filter(Boolean).join(" · ")
      : `${homes(improved)} · +2 Zufriedenheit`,
  finished: (count: number) => `Alle drei Gartenarten für ${homes(count)}! +9 Zufriedenheit`,
  house: (bonus: number) => `Gärten · +${bonus} Zufriedenheit`,
  plant: (name: string) => `${name} planen`,
  complete: "Alle drei Gartenarten in Reichweite",
  empty: "Baue ein Wohnhaus in der Nähe. Dann profitieren die Bewohner von deinem Garten.",
  covered: "Alle fertigen Wohnhäuser haben diese Gartenart schon.",
  nextHome: "Haus planen",
};
