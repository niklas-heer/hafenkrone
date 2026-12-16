export const TOWN = {
  watch: "Watch the island",
  back: "Back to the game",
  watchHint: "A clear view of the island",
  modes: { cozy: "Cosy", classic: "Classic", challenge: "Challenging" },
  describe: {
    cozy: "Plenty of wood and tools, 30% less upkeep. Build at your own pace and try things out.",
    classic: "Upkeep matters. Plan your workplaces and sell your surplus overseas.",
    challenge: "Smaller supplies, 20% more upkeep. Short routes and good trading partners count.",
  },
  selectMode: "Change it under “New game”",
  choose: "How would you like to build?",
  ledger:
    "Part of the surplus stays with the families. The larger the town, the more they keep. Export income goes entirely to the town. Goods in demand earn 25% more overseas.",
  start: (gold: number, wood: number, tools: number) => `${gold} coins · ${wood} wood · ${tools} tools`,
};
