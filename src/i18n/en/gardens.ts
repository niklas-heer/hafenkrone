const homes = (n: number) => n === 1 ? "1 house" : `${n} houses`;

export const GARDEN = {
  tab: "Gardens",
  help: "Roses, linden and fountain each give +2 satisfaction within 5 tiles. Together they give +9.",
  flowers: "A flower marks every house that benefits from this spot.",
  prize: "Reach four houses with all three kinds of garden to earn the “Garden Town” honour.",
  tooFar: "Too far from the house. Choose a marked spot or ask to be shown one.",
  byHome: "Spot by the house",
  nearHome: "From here you reach the house from the letter.",
  missing: "No houses in range yet.",
  overlap: "Every house in range already has this kind of garden.",
  impact: (improved: number, completed: number) =>
    completed
      ? [improved > completed ? `${homes(improved - completed)} · +2` : "", `${homes(completed)} · +5 (all three kinds, +9 in total)`].filter(Boolean).join(" · ")
      : `${homes(improved)} · +2 satisfaction`,
  finished: (count: number) => `All three kinds of garden for ${homes(count)}! +9 satisfaction`,
  house: (bonus: number) => `Gardens · +${bonus} satisfaction`,
  plant: (name: string) => `Plan ${name}`,
  complete: "All three kinds of garden in range",
  empty: "Build a house nearby. Then its residents will benefit from your garden.",
  covered: "Every finished house already has this kind of garden.",
  nextHome: "Plan a house",
};
