import type { GoodType } from "../../engine/types.ts";

export const TRADE = {
  amount: "Amount per trade",
  amountHint: "The buttons show how much you can actually buy or sell right now.",
  max: "Max.",
  maxLabel: "As much as possible",
  more: (keep: number) => (keep ? `More at once? At least ${keep} stay in storage.` : "More at once?"),
  auto: "Automatic",
  autoBuy: "Buy automatically",
  autoSell: "Sell automatically",
  needed: (order: number, project: number) =>
    `Needed: ${[order ? `${order} for the order` : "", project ? `${project} for a project` : ""].filter(Boolean).join(", ")}`,
  rules: "Automatic trading",
  rulesCount: (n: number) => (n === 0 ? "Off" : n === 1 ? "1 good" : `${n} goods`),
  rulesIntro: (reserve: string) =>
    `Your rules apply the next time the trader docks. First you sell whatever is above your limit. Then you buy up to your target. ${reserve} coins stay in the treasury, and the goods for the delivery order stay in storage.`,
  buyUpTo: "Buy up to",
  sellAbove: "Sell above",
  off: "Off",
  ruleLabel: (good: string, side: string) => `${good}: ${side}`,
};

/** "Traded automatically: 12 wood sold, 5 tools bought (−98 coins)." */
export function tradeNotice(
  names: Record<GoodType, string>,
  params: Record<string, string | number> | undefined,
  gold: string,
  formatNumber: (value: number) => string,
): string {
  const parts: string[] = [];
  for (const good of Object.keys(names) as GoodType[]) {
    const qty = Number(params?.[good] ?? 0);
    const name = names[good].toLowerCase();
    const unit = Math.abs(qty) === 1 ? name.replace(/^(tool|apple)s$/, "$1") : name;
    if (qty) parts.push(`${formatNumber(Math.abs(qty))} ${unit} ${qty > 0 ? "bought" : "sold"}`);
  }
  return `Traded automatically: ${parts.join(", ")} (${gold} coins).`;
}
