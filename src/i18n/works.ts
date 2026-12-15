export const WORK_TEXT = {
  title: "Was wir gemeinsam bauen",
  waiting: "Nach dem ersten Stadtfest kannst du hier drei Orte ausbauen.",
  intro:
    "Jede Stufe wirkt sofort. Bau in deinem Tempo an allen drei Orten. Ziehen die Einrichtungen um, ziehen ihre Ausbauten mit.",
  garden: [
    "Blütenhof am Brunnen",
    "Rosenpfeiler",
    "Rankengang",
    "Laube der Gärtner",
    "Je Stufe 60 Taler mehr beim Stadtfest",
  ],
  quay: [
    "Seidenbörse am Markt",
    "Wimpelmasten",
    "Segeltuchhalle",
    "Lotsenglocke",
    "Je Stufe 8 % mehr Fahrt für deine Schiffe",
  ],
  academy: [
    "Schule der Wegebauer",
    "Messlatten",
    "Sternengalerie",
    "Himmelsuhr",
    "Je Stufe 5 % mehr Tempo für alle Karren",
  ],
  need: (name: string) => `Hierfür brauchst du „${name}“ in Betrieb.`,
  build: "Ausbau bestätigen",
  finished: "Vollendet",
  where: "Ansehen",
  step: (n: number) => `Stufe ${n} von 3`,
};
